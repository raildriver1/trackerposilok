import { config } from "../config.js";
import { finalize } from "../lib/normalize.js";
import { browserUnavailable, captchaRequired, invalidNumber, notFound, upstream } from "../lib/errors.js";

/**
 * 5Post (fivepost.ru) — трекинг только по **номеру заказа** и только через сайт
 * 5Post: публичного API «по URL» нет, а поиск защищён Google reCAPTCHA.
 *
 * Настоящий запрос сайта (пойман в браузере на живом номере):
 *
 *   POST https://api-omni.x5.ru/site/api/v1/internal-frontend-api/search-orders-by-filters
 *   { createDateFrom, clientOrderId, isEqualClientOrderId: true,
 *     "g-recaptcha-response": "<токен>" }
 *
 * Без токена сервер отвечает 400 «Captcha response is empty». Поэтому токен
 * добываем в реальном браузере (grecaptcha.execute, action
 * TRACKING/LOAD_ORDERS_BY_NUMBER) и делаем запрос из той же вкладки.
 * Важно: api-omni.x5.ru отвечает «Access-Control-Allow-Origin: *», поэтому
 * запрос шлём БЕЗ credentials — иначе браузер режет ответ как CORS-ошибку.
 *
 * Ответ: { content: [ { orderId (UUID), clientOrderId, orderClientStatus,
 *   executionStatus (человеческий статус по-русски), status (NEW/IN_PROCESS/
 *   CANCELLED…), createDate, statusAssignmentDate, statusChanges: [
 *     { changeDate, executionStatus, orderClientStatus, executionStatusOriginal }
 *   ], receiverLocationAddress, receiverLocationName, ... } ], totalElements }.
 * content[0].statusChanges — это вся история перемещений.
 * Пустой content — сайт 5Post не нашёл заказ.
 */

const ORIGIN = "https://fivepost.ru/tracking/";
const ENDPOINT = "https://api-omni.x5.ru/site/api/v1/internal-frontend-api/search-orders-by-filters";
const RECAPTCHA_SITE_KEY = "6Lf7XN8ZAAAAANuPZ9QKHDiuXUQvsvf6nRoNE-gj";
const RECAPTCHA_ACTION = "TRACKING/LOAD_ORDERS_BY_NUMBER";

const BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

/* ------------------------------------------------------------------ */
/*  Маппинг статусов 5Post                                              */
/* ------------------------------------------------------------------ */

/**
 * Статус по человеческому тексту 5Post (executionStatus), коду
 * (orderClientStatus / executionStatusOriginal) и «ведру» (status).
 * Сначала самые специфичные правила, иначе — общие.
 */
function statusFromText(text, code, bucket) {
  const low = `${text || ""} ${code || ""} ${bucket || ""}`.toLowerCase();

  if (/отмен|cancel|reject|problem|неудач|утрат|\bincident\b/.test(low)) return "failed";
  if (/возврат|return/.test(low)) return "returned";
  if (/выдан|получен|вручен|delivered|issued|withdrawn/.test(low)) return "delivered";
  if (
    /готов к выдаче|ожидает в пункте|поступил в пункт|прибыл в пункт|в пункте выдачи|received_in_store|ready_for_pickup|ready_to_be_issued/.test(
      low,
    )
  ) {
    return "ready_for_pickup";
  }
  if (/курьер|delivering|out_for_delivery/.test(low)) return "out_for_delivery";
  if (
    /покинул|передан|отправлен|в пути|склад|хаб|hub|сортиров|shipped|transferred|in_transit|received_in_warehouse|ready_to_be_shipped/.test(
      low,
    )
  ) {
    return "in_transit";
  }
  if (/создан|ожидается передача|created|approved|подтвержд/.test(low)) return "created";
  return "unknown";
}

const CODE_LABEL = {
  CREATED: "Заказ создан",
  APPROVED: "Ожидается передача заказа в 5post",
  RECEIVED_IN_WAREHOUSE_BY_PLACES: "Принят на складе",
  RECEIVED_IN_WAREHOUSE_IN_DETAILS: "Обрабатывается на складе",
  PRESORTED: "Прошёл предсортировку",
  SORTED_IN_WAREHOUSE: "Отсортирован на складе",
  PLACED_IN_CONSOLIDATION_CELL_IN_WAREHOUSE: "Собран на складе",
  COMPLECTED_IN_WAREHOUSE: "Собран на складе",
  READY_TO_BE_SHIPPED_FROM_WAREHOUSE: "Покинул склад",
  READY_TO_BE_SHIPPED_FROM_WAREHOUSE_LAST_MILE: "Покинул склад. Ожидайте поступления в пункт выдачи",
  TRANSFERRED_TO_DELIVERY_SERVICE: "Передан службе доставки",
  SHIPPED_FROM_STORE: "Покинул магазин",
  SHIPPED: "Отправлен",
  IN_TRANSIT: "В пути",
  DELIVERING: "Курьер в пути",
  RECEIVED_IN_STORE: "Прибыл в пункт выдачи",
  READY_FOR_PICKUP: "Готов к выдаче",
  WITHDRAWN_FROM_PICKUP_POINT: "Получен",
  DELIVERED: "Доставлен",
  CANCELLED: "Отменён",
  PROBLEM: "Проблема с доставкой",
  RETURN: "Возврат",
};

function labelFromCode(code) {
  return CODE_LABEL[String(code || "").toUpperCase()] || null;
}

function pointOf(order) {
  return order?.receiverLocationAddress || order?.receiverLocationName || null;
}

/** Разбор ответа 5Post — экспортируется для тестов. */
export function parseFivepost(payload, number) {
  const orders = Array.isArray(payload?.content) ? payload.content : [];
  if (orders.length === 0) {
    return { found: false, orders: [], events: [], status: "unknown", currentText: null };
  }

  const multi = orders.length > 1;
  const events = [];
  const summaries = [];

  for (const o of orders) {
    const tag = multi ? ` · ${o.clientOrderId || o.orderId || ""}` : "";
    const changes = Array.isArray(o.statusChanges) ? o.statusChanges : [];

    const sortedChanges = [...changes].sort((a, b) => {
      const ta = a.changeDate ? new Date(a.changeDate).getTime() : 0;
      const tb = b.changeDate ? new Date(b.changeDate).getTime() : 0;
      return ta - tb;
    });

    if (sortedChanges.length) {
      // statusChanges — вся история. Текст статуса сайт отдаёт по-русски.
      for (const ch of sortedChanges) {
        const code = ch.orderClientStatus || ch.executionStatusOriginal || null;
        events.push({
          at: ch.changeDate || null,
          status: statusFromText(ch.executionStatus, code, ch.status),
          code,
          title: `${ch.executionStatus || labelFromCode(code) || "Статус"}${tag}`,
          location: null,
          raw: { order: o.clientOrderId || o.orderId, status: code },
        });
      }
    } else {
      // Истории нет — собираем из верхнеуровневых полей.
      if (o.createDate) {
        events.push({
          at: o.createDate,
          status: "created",
          code: "CREATED",
          title: `Заказ создан${tag}`,
          location: null,
          raw: { order: o.clientOrderId || o.orderId, field: "createDate" },
        });
      }
      events.push({
        at: o.statusAssignmentDate || o.createDate || null,
        status: statusFromText(o.executionStatus, o.orderClientStatus || o.executionStatusOriginal, o.status),
        code: o.orderClientStatus || o.executionStatusOriginal || null,
        title: `${o.executionStatus || labelFromCode(o.orderClientStatus) || "Текущий статус"}${tag}`,
        location: pointOf(o),
        raw: { order: o.clientOrderId || o.orderId },
      });
    }

    summaries.push({
      clientOrderId: o.clientOrderId || null,
      orderId: o.orderId || null,
      status: statusFromText(o.executionStatus, o.orderClientStatus || o.executionStatusOriginal, o.status),
      statusCode: o.orderClientStatus || o.executionStatusOriginal || null,
      statusText: o.executionStatus || null,
      orderStatus: o.status || null,
      orderType: o.orderType || null,
      deliveryType: o.receiverLocationInnerType || null,
      place: pointOf(o),
      receiverName: o.receiverName || null,
      senderName: o.senderName || o.partner || null,
      partner: o.partner || null,
      createDate: o.createDate || null,
      statusAssignmentDate: o.statusAssignmentDate || null,
      lastStatusChangeDate: o.lastStatusChangeDate || o.statusAssignmentDate || null,
      plannedReceiptDate: o.plannedReceiptDate || null,
      expectedReceiptDate: o.expectedReceiptDate || null,
    });
  }

  const sorted = [...events].sort((a, b) => {
    if (!a.at && !b.at) return 0;
    if (!a.at) return 1;
    if (!b.at) return -1;
    return new Date(a.at) - new Date(b.at);
  });

  const currentText = orders.map((o) => o.executionStatus).find((s) => Boolean(s)) || null;
  const status = sorted.length ? sorted[sorted.length - 1].status : "unknown";

  return { found: true, orders: summaries, events: sorted, status, currentText };
}

/* ------------------------------------------------------------------ */
/*  Браузерная сессия 5Post (свой контекст, отдельно от Ozon)           */
/* ------------------------------------------------------------------ */

let session = null;
let chain = Promise.resolve();
const SESSION_TTL_MS = 15 * 60 * 1000;

function startOfDayMinus180() {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - 180);
  return d.toISOString();
}

async function launch() {
  let pw;
  try {
    pw = await import("playwright");
  } catch {
    throw browserUnavailable();
  }

  const browser = await pw.chromium.launch({
    headless: true,
    args: ["--no-sandbox", "--disable-blink-features=AutomationControlled"],
    proxy: config.browserProxy ? { server: config.browserProxy } : undefined,
  });
  const context = await browser.newContext({
    locale: "ru-RU",
    timezoneId: "Europe/Moscow",
    viewport: { width: 1280, height: 900 },
    userAgent: BROWSER_UA,
    extraHTTPHeaders: { "Accept-Language": "ru-RU,ru;q=0.9,en;q=0.8" },
  });

  // Фронт fivepost.ru отдаётся не из всех сетей (гео-фильтр/дата-центры часто
  // режут его), но сам поиск идёт на api-omni.x5.ru и reCAPTCHA грузится с
  // google.com — они доступны. Поэтому открываем локальную страницу-заглушку
  // именно на origin https://fivepost.ru: reCAPTCHA инициализируется с
  // правильным доменом, а запрос уходит в реальный API 5Post.
  const stubHtml =
    `<!doctype html><html><head><meta charset="utf-8"><title>5Post</title>` +
    `<script src="https://www.google.com/recaptcha/api.js?render=${RECAPTCHA_SITE_KEY}"></script>` +
    `</head><body></body></html>`;
  await context.route("https://fivepost.ru/**", (route) =>
    route.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: stubHtml }),
  );

  const page = await context.newPage();

  await page.goto(ORIGIN, { waitUntil: "domcontentloaded", timeout: 45000 }).catch(() => {});
  // ждём, пока reCAPTCHA загрузится и будет готова выдавать токены
  await page
    .waitForFunction(() => window.grecaptcha && typeof window.grecaptcha.execute === "function", { timeout: 20000 })
    .catch(() => {});
  await page.waitForTimeout(800);

  return { browser, page, expiresAt: Date.now() + SESSION_TTL_MS };
}

async function invalidate() {
  const s = session;
  session = null;
  if (s?.browser) await s.browser.close().catch(() => {});
}

/** Закрыть браузер 5Post при остановке сервера. */
export async function closeFivepostSession() {
  await invalidate();
}

async function getSession() {
  if (session && Date.now() > session.expiresAt) await invalidate();
  if (!session) session = await launch();
  return session;
}

async function queryOnce(number) {
  const s = await getSession();
  const page = s.page;

  const body = {
    createDateFrom: startOfDayMinus180(),
    clientOrderId: number,
    isEqualClientOrderId: true,
  };

  const res = await page
    .evaluate(
      async ({ endpoint, siteKey, action, body }) => {
        let token = "";
        try {
          token = await new Promise((resolve, reject) => {
            const g = window.grecaptcha;
            if (!g || !g.execute) return reject(new Error("grecaptcha недоступна"));
            const p = g.execute(siteKey, { action });
            if (p && typeof p.then === "function") p.then(resolve).catch(reject);
            else resolve(p);
          });
        } catch (e) {
          return { status: 0, text: String(e), gotToken: false };
        }
        if (!token) return { status: 0, text: "recaptcha token empty", gotToken: false };

        try {
          const r = await fetch(endpoint, {
            method: "POST",
            headers: { "Content-Type": "application/json", Accept: "*/*" },
            body: JSON.stringify({ ...body, "g-recaptcha-response": token }),
          });
          return { status: r.status, text: await r.text(), gotToken: true };
        } catch (e) {
          return { status: 0, text: String(e), gotToken: true };
        }
      },
      { endpoint: ENDPOINT, siteKey: RECAPTCHA_SITE_KEY, action: RECAPTCHA_ACTION, body },
    )
    .catch((e) => ({ status: 0, text: String(e?.message || e), gotToken: false }));

  return res;
}

async function queryFivepost(number) {
  const run = async () => {
    let res = await queryOnce(number);

    // 400 «Captcha response is empty» — токен протух, обновляем сессию и пробуем ещё раз.
    const emptyCaptcha = res.status === 400 && /captcha/i.test(res.text);
    if (emptyCaptcha || res.status === 0) {
      await invalidate();
      res = await queryOnce(number);
    }

    if (res.status === 400 && /captcha/i.test(res.text)) {
      throw captchaRequired("5Post временно отклонил проверку «не робот». Попробуйте ещё раз через минуту.");
    }
    if (res.status === 406) {
      throw upstream("5Post отклонил запрос (защита). Попробуйте позже.", { status: 406 });
    }
    if (res.status < 200 || res.status >= 300) {
      throw upstream("5Post вернул ошибку", { status: res.status, body: String(res.text).slice(0, 200) });
    }

    let json;
    try {
      json = JSON.parse(res.text);
    } catch {
      throw upstream("5Post вернул не JSON", { body: String(res.text).slice(0, 200) });
    }
    return json;
  };

  const queued = chain.then(run, run);
  chain = queued.then(() => {}, () => {});
  return queued;
}

export const fivepost = {
  id: "fivepost",
  name: "5Post",
  site: "https://fivepost.ru/tracking/",
  modes: ["public"],
  configured: () => true,
  hint:
    "5Post ищет только по номеру заказа (как в приложении/на сайте 5Post). Нужен Playwright " +
    "(npm run install:browser): поиск защищён Google reCAPTCHA, запрос идёт из реального браузера.",
  async track(number) {
    if (!/^[A-Za-z0-9-]{6,40}$/.test(number)) throw invalidNumber("Похоже, номер заказа 5Post некорректен.");

    const payload = await queryFivepost(number);
    const parsed = parseFivepost(payload, number);

    if (!parsed.found) {
      throw notFound(`5Post: заказ ${number} не найден (ответ сайта fivepost.ru).`);
    }

    const data = finalize({
      carrier: "fivepost",
      carrierName: "5Post",
      number,
      events: parsed.events,
      raw: payload,
    });

    const primary = parsed.orders[0] || null;
    data.source = "fivepost-site";
    data.sourceStatus = parsed.currentText || null;
    data.orders = parsed.orders;
    data.destination = primary?.place || null;
    data.pointType = primary?.deliveryType || null;
    data.partner = primary?.partner || primary?.senderName || null;
    // У 5Post есть свой человеческий статус — показываем именно его.
    if (parsed.currentText) data.statusText = parsed.currentText;
    data.trackingState = data.status === "delivered" ? "delivered" : "active";
    return data;
  },
};
