import crypto from "node:crypto";
import { config } from "../config.js";
import { resolveTarget } from "../carriers/index.js";
import {
  SESSION_COOKIE,
  SESSION_TTL_MS,
  normalizeEmail,
  loginCooldownLeft,
  createMagicToken,
  consumeMagicToken,
  createSession,
  destroySession,
  currentUser,
  parcelLimit,
  userParcels,
  applyPaidPeriod,
  parseCookies,
  serializeCookie,
  isHttps,
} from "./auth.js";
import { sendMail, mailLayout } from "./mail.js";
import { createPayment, fetchPayment, paymentsEnabled, isSucceeded } from "../payments/yookassa.js";
import { checkNow } from "./watcher.js";
import { loginPage, cabinetPage, messagePage } from "./pages.js";

/* ---------- утилиты ---------- */

export function csrfTokenFor(req) {
  const sid = parseCookies(req.headers.cookie)[SESSION_COOKIE];
  if (!sid) return "";
  return crypto.createHash("sha256").update("csrf:" + sid).digest("hex").slice(0, 32);
}

function secureFlag(req) {
  return isHttps(req);
}

function setCookie(res, cookie) {
  const prev = res.getHeader("Set-Cookie");
  const list = prev ? (Array.isArray(prev) ? prev : [prev]) : [];
  list.push(cookie);
  res.setHeader("Set-Cookie", list);
}

function redirect(res, location, status = 303, extra = {}) {
  res.writeHead(status, { Location: location, "Cache-Control": "no-store", ...extra });
  res.end();
}

/** Вставляет скрытое поле CSRF во все POST-формы отрендеренной страницы. */
function injectCsrf(body, token) {
  if (!token) return body;
  return body.replace(/<form\b([^>]*method="post"[^>]*)>/gi, `<form$1><input type="hidden" name="csrf" value="${token}" />`);
}

function page(req, res, body, status = 200, extra = {}) {
  res.writeHead(status, {
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "no-store",
    "Referrer-Policy": "same-origin",
    "X-Frame-Options": "SAMEORIGIN",
    ...extra,
  });
  res.end(injectCsrf(body, csrfTokenFor(req)));
}

function okRedirect(res, flag) {
  redirect(res, `/app?ok=${encodeURIComponent(flag)}`);
}

function errRedirect(res, flag) {
  redirect(res, `/app?err=${encodeURIComponent(flag)}`);
}

/** Помечает текущий снимок событий как уже известный (без писем). */
function markSeen(parcel) {
  parcel.seenEvents = (parcel.snapshot?.events || [])
    .map((ev) => ev.id || ev.uid || [ev.date, ev.time, ev.title, ev.location, ev.status].filter(Boolean).join("|"))
    .filter(Boolean)
    .slice(-300);
  return parcel;
}

/* ограничение на вход: не больше 5 писем в час на пару IP+адрес */
const loginAttempts = new Map();
function tooManyLogins(ip, email) {
  const now = Date.now();
  const key = `${ip}|${email}`;
  const rec = loginAttempts.get(key) || { count: 0, reset: now + 3_600_000 };
  if (now > rec.reset) {
    rec.count = 0;
    rec.reset = now + 3_600_000;
  }
  rec.count++;
  loginAttempts.set(key, rec);
  if (loginAttempts.size > 5000) {
    for (const [k, v] of loginAttempts) if (now > v.reset) loginAttempts.delete(k);
  }
  return rec.count > 5;
}

/* ---------- маршруты ---------- */

export async function handleAppRoutes(ctx) {
  const { req, res, url, store, readForm } = ctx;
  const path = url.pathname;

  // --- вход ---
  if (path === "/login" && req.method === "GET") {
    if (currentUser(store, req)) return redirect(res, "/app");
    return page(req, res, loginPage({ err: url.searchParams.get("err") }));
  }

  if (path === "/auth/login" && req.method === "POST") {
    const form = await readForm(req);
    const email = normalizeEmail(form.email);
    if (!email) return page(req, res, loginPage({ err: "login_failed", email: form.email }), 400);

    const wait = loginCooldownLeft(store, email);
    if (tooManyLogins(ctx.ip, email) || wait > 0) {
      // Не раскрываем, существует ли аккаунт: всегда «проверьте почту».
      return page(req, res, loginPage({ sent: true, email }));
    }

    const { token, exp } = createMagicToken(store, email);
    const base = config.publicBaseUrl || `http://${req.headers.host}`;
    const link = `${base}/auth/verify?t=${encodeURIComponent(token)}`;
    const { text, html: mailHtml } = mailLayout({
      title: "Ссылка для входа",
      intro: "Нажмите кнопку ниже, чтобы войти в личный кабинет МояПосылка. Пароль не нужен.",
      lines: [
        `Ссылка действует 30 минут — до ${new Date(exp).toLocaleString("ru-RU", { timeZone: "Europe/Moscow" })} по Москве.`,
      ],
      cta: { label: "Войти в кабинет", url: link },
      note: "Если вы не запрашивали вход, просто проигнорируйте письмо — без клика ничего не произойдёт.",
    });

    const result = await sendMail({ to: email, subject: "Вход в МояПосылка — ссылка внутри", text, html: mailHtml });
    if (!result.ok) console.error("[auth] письмо не отправлено:", result.error);

    return page(req, res, loginPage({ sent: true, email }));
  }

  if (path === "/auth/verify" && req.method === "GET") {
    const user = consumeMagicToken(store, url.searchParams.get("t"));
    if (!user) return page(req, res, loginPage({ err: "login_failed" }), 400);
    const sid = createSession(store, user.id, req);
    setCookie(
      res,
      serializeCookie(SESSION_COOKIE, sid, {
        maxAgeSec: Math.floor(SESSION_TTL_MS / 1000),
        secure: secureFlag(req),
      })
    );
    return redirect(res, "/app");
  }

  if (path === "/auth/logout" && req.method === "POST") {
    destroySession(store, req);
    setCookie(res, serializeCookie(SESSION_COOKIE, "", { maxAgeSec: 0, secure: secureFlag(req) }));
    return redirect(res, "/");
  }

  // --- дальше всё требует авторизации ---
  const user = currentUser(store, req);
  const needAuth =
    path === "/app" || path.startsWith("/parcels") || path.startsWith("/billing") || path.startsWith("/settings");
  if (needAuth && !user) return redirect(res, "/login");

  if (path.startsWith("/parcels") || path.startsWith("/billing") || path.startsWith("/settings")) {
    if (req.method !== "POST") return redirect(res, "/app");
    const form = await readForm(req);
    if (form.csrf !== csrfTokenFor(req)) return errRedirect(res, "csrf");

    if (path === "/parcels") return addParcel({ store, res, user, form });
    const mRefresh = path.match(/^\/parcels\/([^/]+)\/refresh$/);
    if (mRefresh) return refreshParcelRoute({ store, res, user, id: mRefresh[1] });
    const mDelete = path.match(/^\/parcels\/([^/]+)\/delete$/);
    if (mDelete) return deleteParcel({ store, res, user, id: mDelete[1] });
    if (path === "/settings/notifications") return toggleNotifications({ store, res, user });
    if (path === "/billing/checkout") return checkout({ res, store, user });
  }

  if (path === "/app" && req.method === "GET") {
    const parcels = userParcels(store, user);
    return page(req, res, cabinetPage(user, parcels, { ok: url.searchParams.get("ok"), err: url.searchParams.get("err") }));
  }

  // --- возврат из ЮKassa ---
  if (path === "/pay/return" && req.method === "GET") {
    const rec = store.data.payments[url.searchParams.get("k")] || null;
    if (!rec?.paymentId) {
      return page(
        req,
        res,
        messagePage({
          title: "Платёж не найден",
          message: "Ссылка устарела. Если деньги списались — напишите нам, разберёмся.",
          tone: "err",
          link: { href: "/app", label: "В кабинет" },
        })
      );
    }
    let payment;
    try {
      payment = await fetchPayment(rec.paymentId);
    } catch {
      return page(
        req,
        res,
        messagePage({
          title: "Не удалось проверить платёж",
          message: "ЮKassa не ответила. Обновите страницу через минуту — статус подтянется автоматически.",
          tone: "err",
          link: { href: "/app", label: "В кабинет" },
        })
      );
    }
    if (isSucceeded(payment)) {
      applyPaidPeriod(store, store.data.users[rec.userId], { paymentId: payment.id });
      rec.status = "succeeded";
      rec.paidAt = Date.now();
      store.save();
      return page(
        req,
        res,
        messagePage({
          title: "Оплата прошла",
          message: "Подписка активирована на 30 дней. Уведомления начнут приходить при следующем изменении статуса.",
          link: { href: "/app", label: "Перейти в кабинет" },
        })
      );
    }
    return page(
      req,
      res,
      messagePage({
        title: "Оплата не завершена",
        message: `Статус платежа: ${payment?.status || "неизвестен"}. Деньги не списаны, можно попробовать снова из кабинета.`,
        tone: "err",
        link: { href: "/app", label: "Вернуться в кабинет" },
      })
    );
  }

  return false;
}

/* ---------- обработчики ---------- */

async function addParcel({ store, res, user, form }) {
  const number = String(form.number || "").replace(/\s+/g, "");
  if (!number) return errRedirect(res, "empty");
  const mine = userParcels(store, user);
  if (mine.length >= parcelLimit(user)) return errRedirect(res, "limit");
  if (mine.some((p) => p.number === number)) return errRedirect(res, "exists");

  let target;
  try {
    target = resolveTarget("auto", number);
  } catch {
    return errRedirect(res, "number");
  }

  const parcel = {
    id: crypto.randomUUID(),
    userId: user.id,
    number: target.number,
    carrier: target.adapter.id,
    carrierName: target.adapter.name,
    label: String(form.label || "").trim().slice(0, 40),
    createdAt: Date.now(),
    lastCheckAt: 0,
    lastError: null,
    snapshot: null,
    seenEvents: [],
  };
  store.data.parcels[parcel.id] = parcel;
  store.save();

  try {
    await checkNow(store, parcel);
    markSeen(parcel);
    store.save();
  } catch {
    // нет данных — догоним по расписанию
  }

  return okRedirect(res, "added");
}

async function refreshParcelRoute({ store, res, user, id }) {
  const parcel = store.data.parcels[id];
  if (!parcel || parcel.userId !== user.id) return errRedirect(res, "internal");
  try {
    await checkNow(store, parcel);
    markSeen(parcel);
    store.save();
  } catch {
    // ошибка уже записана в parcel.lastError
  }
  return okRedirect(res, "refreshed");
}

function deleteParcel({ store, res, user, id }) {
  const parcel = store.data.parcels[id];
  if (parcel && parcel.userId === user.id) {
    delete store.data.parcels[id];
    store.save();
  }
  return okRedirect(res, "deleted");
}

function toggleNotifications({ store, res, user }) {
  user.notif = { ...(user.notif || {}), email: user.notif?.email === false };
  store.save();
  return okRedirect(res, user.notif.email ? "notify_on" : "notify_off");
}

async function checkout({ res, store, user }) {
  if (!paymentsEnabled()) return errRedirect(res, "payments");

  const returnKey = crypto.randomUUID();
  store.data.payments[returnKey] = { userId: user.id, status: "creating", createdAt: Date.now() };
  store.save();

  try {
    const payment = await createPayment({ userId: user.id, email: user.email, returnKey });
    store.data.payments[returnKey].paymentId = payment.id;
    store.data.payments[returnKey].status = payment.status;
    store.save();
    const url = payment.confirmation?.confirmation_url;
    if (!url) throw new Error("нет confirmation_url");
    return redirect(res, url, 303);
  } catch (e) {
    console.error("[billing] платёж не создан:", e.message);
    store.data.payments[returnKey].status = "failed";
    store.save();
    return errRedirect(res, "pay_failed");
  }
}

/* ---------- вебхук ЮKassa ---------- */

const YOOKASSA_NETS = [
  "185.71.76.",
  "185.71.77.",
  "77.75.153.",
  "77.75.156.11",
  "77.75.156.35",
  "77.75.154.",
  "2a02:5180::",
];

function ipLooksYookassa(ip) {
  const value = String(ip || "").replace(/^::ffff:/, "");
  return YOOKASSA_NETS.some((prefix) => value.startsWith(prefix));
}

export async function handleYookassaWebhook({ req, res, store, readJson }) {
  let body;
  try {
    body = await readJson(req);
  } catch {
    res.writeHead(400, { "Content-Type": "application/json" });
    return res.end('{"ok":false}');
  }

  const event = body?.event;
  const paymentId = body?.object?.id;
  if (!event || !paymentId) {
    res.writeHead(400, { "Content-Type": "application/json" });
    return res.end('{"ok":false}');
  }

  // Подписи у ЮKassa нет: проверяем, что адрес из её сети, и перепроверяем
  // платёж через API — подделать уведомление с чужого IP так нельзя.
  if (
    config.yookassa.checkIp &&
    !ipLooksYookassa(req.socket.remoteAddress) &&
    !ipLooksYookassa(req.headers["x-forwarded-for"])
  ) {
    console.warn("[webhook] запрос не из сети ЮKassa:", req.socket.remoteAddress);
    res.writeHead(403, { "Content-Type": "application/json" });
    return res.end('{"ok":false}');
  }

  if (event !== "payment.succeeded" && event !== "payment.canceled") {
    res.writeHead(200, { "Content-Type": "application/json" });
    return res.end('{"ok":true}');
  }

  let payment;
  try {
    payment = await fetchPayment(paymentId);
  } catch (e) {
    console.error("[webhook] не смог получить платёж:", e.message);
    res.writeHead(500, { "Content-Type": "application/json" });
    return res.end('{"ok":false}');
  }

  const returnKey = payment?.metadata?.returnKey;
  const userId = payment?.metadata?.userId;
  const rec = returnKey ? store.data.payments[returnKey] : null;

  if (isSucceeded(payment)) {
    const owner = (userId && store.data.users[userId]) || (rec && store.data.users[rec.userId]);
    if (owner) applyPaidPeriod(store, owner, { paymentId: payment.id });
    if (rec) {
      rec.status = "succeeded";
      rec.paidAt = Date.now();
      store.save();
    }
  } else if (rec) {
    rec.status = payment.status;
    store.save();
  }

  res.writeHead(200, { "Content-Type": "application/json" });
  res.end('{"ok":true}');
}