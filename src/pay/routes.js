import { config } from "../config.js";
import { getCarrier, resolveTarget } from "../carriers/index.js";
import { AppError } from "../lib/errors.js";
import { trackNumber } from "../lib/tracking.js";
import { createOrder, getOrder, pruneOrders, publicOrder } from "../lib/orders.js";
import { createPayment, createRefund, fetchPayment, isCanceled, isSucceeded, paymentsEnabled } from "../payments/yookassa.js";

/* ---------- вспомогательные ---------- */

function sendJson(res, status, payload, extraHeaders = {}) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    ...extraHeaders,
  });
  res.end(JSON.stringify(payload));
}

function fail(res, status, code, message) {
  return sendJson(res, status, { ok: false, error: { code, message } });
}

/* Не больше 10 попыток оплаты в минуту с одного IP. */
const checkoutBuckets = new Map();
function checkoutLimited(ip) {
  const now = Date.now();
  const b = checkoutBuckets.get(ip) || { count: 0, reset: now + 60_000 };
  if (now > b.reset) {
    b.count = 0;
    b.reset = now + 60_000;
  }
  b.count++;
  checkoutBuckets.set(ip, b);
  if (checkoutBuckets.size > 5000) {
    for (const [k, v] of checkoutBuckets) if (now > v.reset) checkoutBuckets.delete(k);
  }
  return b.count > 10;
}

function carrierName(id) {
  return getCarrier(id)?.name || "Служба доставки";
}

function carrierSite(id) {
  return getCarrier(id)?.site || null;
}

/* ---------- заказ и платёж ---------- */

async function checkout({ req, res, store, readJson, readForm, ip }) {
  if (!paymentsEnabled()) {
    return fail(res, 503, "payments_disabled", "Оплата временно недоступна. Попробуйте позже.");
  }
  if (checkoutLimited(ip)) {
    return fail(res, 429, "rate_limited", "Слишком много попыток оплаты. Подождите минуту.");
  }

  let input;
  const type = String(req.headers["content-type"] || "");
  try {
    input = type.includes("application/json") ? await readJson(req) : await readForm(req);
  } catch {
    return fail(res, 400, "invalid_request", "Не удалось прочитать форму.");
  }

  const rawNumber = String(input.number || input.track || "").trim().replace(/\s+/g, "");
  const carrier = String(input.carrier || "auto").toLowerCase();
  if (!rawNumber) return fail(res, 400, "invalid_number", "Введите трек-номер.");
  if (rawNumber.length > 64) return fail(res, 400, "invalid_number", "Трек-номер слишком длинный.");

  let target;
  try {
    target = resolveTarget(carrier, rawNumber);
  } catch (e) {
    return fail(res, e.status || 400, e.code || "invalid_number", e.message || "Проверьте трек-номер.");
  }

  pruneOrders(store);

  const order = createOrder(store, {
    number: target.number,
    carrier: target.adapter.id,
    priceRub: config.yookassa.checkPriceRub,
  });

  try {
    const payment = await createPayment({
      returnKey: order.key,
      number: target.number,
      carrier: target.adapter.id,
      priceRub: order.priceRub,
    });
    order.paymentId = payment.id;
    order.status = payment.status || "pending";
    if (isSucceeded(payment)) {
      order.status = "paid";
      order.paidAt = Date.now();
    }
    store.save();

    const url = payment.confirmation?.confirmation_url;
    if (!url) throw new Error("ЮKassa не вернула confirmation_url");

    return sendJson(res, 200, {
      ok: true,
      data: {
        key: order.key,
        url,
        priceRub: order.priceRub,
        number: order.number,
        carrierName: carrierName(order.carrier),
      },
    });
  } catch (e) {
    console.error("[checkout] платёж не создан:", e.message);
    order.status = "failed";
    order.lastError = e.message;
    store.save();
    return fail(res, 502, "payment_failed", "Не удалось создать платёж. Попробуйте ещё раз.");
  }
}

/* ---------- проверка статуса платежа ---------- */

async function refreshOrderPayment(order) {
  if (!order.paymentId) return null;
  if (["refunded", "refund_failed", "failed", "canceled"].includes(order.status)) return null;
  let payment;
  try {
    payment = await fetchPayment(order.paymentId);
  } catch (e) {
    console.warn("[result] не удалось получить платёж:", e.message);
    return null;
  }
  if (isSucceeded(payment)) {
    order.status = "paid";
    order.paidAt = order.paidAt || Date.now();
  } else if (isCanceled(payment)) {
    order.status = "canceled";
  } else if (payment?.status) {
    order.status = payment.status;
  }
  return payment;
}

/* ---------- результат проверки ---------- */

function noDataPayload(order) {
  return {
    number: order.number,
    carrier: order.carrier,
    carrierName: carrierName(order.carrier),
    sourceUrl: carrierSite(order.carrier),
    status: "unknown",
    statusText: "Данных пока нет",
    trackingState: "no_data_yet",
    events: [],
    fetchedAt: new Date().toISOString(),
    sourceStatus: "Перевозчик не вернул событий по этому номеру",
  };
}

async function refundOrder(store, order, reason) {
  if (!order.paymentId || !["paid"].includes(order.status)) return;
  order.lastError = reason;
  try {
    const refund = await createRefund({
      paymentId: order.paymentId,
      priceRub: order.priceRub,
      returnKey: order.key,
    });
    order.refundId = refund.id;
    order.status = "refunded";
    console.log("[refund] возврат создан:", refund.id, "заказ", order.key);
  } catch (e) {
    console.error("[refund] возврат не создан:", e.message);
    order.status = "refund_failed";
  }
  store.save();
}

async function buildResult(store, order, { fresh = false, cache } = {}) {
  const resultFresh = order.result && Date.now() - (order.checkedAt || 0) < 45_000;
  if (resultFresh && !fresh) return order.result;

  try {
    const { data } = await trackNumber({
      carrier: order.carrier,
      number: order.number,
      cache,
      cacheable: !fresh,
    });
    order.result = { ...data, paid: true, recheckFree: true, sourceUrl: carrierSite(order.carrier) };
    order.checkedAt = Date.now();
    order.lastError = null;
    store.save();
    return order.result;
  } catch (e) {
    if (e instanceof AppError && e.status === 404) {
      order.result = { ...noDataPayload(order), paid: true, recheckFree: true };
      order.checkedAt = Date.now();
      store.save();
      return order.result;
    }
    await refundOrder(store, order, e.message);
    throw e;
  }
}

async function result(ctx) {
  const { res, url, store, cache } = ctx;
  const order = getOrder(store, url.searchParams.get("k"));
  if (!order) {
    return fail(res, 404, "order_not_found", "Ссылка на проверку не найдена или устарела.");
  }

  if (order.status !== "paid" && !["refunded", "refund_failed"].includes(order.status)) {
    await refreshOrderPayment(order);
    store.save();
  }

  if (order.status === "canceled") {
    return fail(res, 402, "payment_canceled", "Платёж отменён. Деньги не списаны.");
  }
  if (order.status === "refunded") {
    return fail(res, 402, "refunded", "Не удалось получить данные, оплата возвращена. Попробуйте позже.");
  }
  if (order.status === "refund_failed") {
    return fail(
      res,
      502,
      "refund_failed",
      `Не удалось получить данные. Напишите на ${config.legal.email} — вернём деньги вручную.`,
    );
  }
  if (order.status !== "paid") {
    return fail(res, 402, "payment_pending", "Платёж ещё обрабатывается. Это обычно занимает несколько секунд.");
  }

  try {
    const data = await buildResult(store, order, { fresh: url.searchParams.get("fresh") === "1", cache });
    return sendJson(res, 200, {
      ok: true,
      data: { ...data, order: publicOrder(order) },
    });
  } catch (e) {
    if (e instanceof AppError && e.status === 404) {
      return sendJson(res, 200, { ok: true, data: { ...noDataPayload(order), paid: true, recheckFree: true } });
    }
    // Если данные не получены, деньги уже вернулись — говорим об этом прямо.
    if (order.status === "refunded") {
      return fail(res, 402, "refunded", "Служба доставки не отдала данные, оплата возвращена автоматически. Попробуйте позже.");
    }
    if (order.status === "refund_failed") {
      return fail(
        res,
        502,
        "refund_failed",
        `Не удалось получить данные. Напишите на ${config.legal.email} — вернём деньги вручную.`,
      );
    }
    console.error("[result] проверка не удалась:", e.message);
    return fail(
      res,
      502,
      "carrier_error",
      "Перевозчик не ответил. Повторите проверку через минуту — она бесплатна.",
    );
  }
}

/* ---------- возврат из ЮKassa ---------- */

function payReturn({ res, url, store }) {
  const key = url.searchParams.get("k") || "";
  const order = getOrder(store, key);
  const location = order ? `/?k=${encodeURIComponent(order.key)}#result` : "/?pay=notfound#result";
  res.writeHead(303, { Location: location, "Cache-Control": "no-store" });
  res.end();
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
  const value = String(ip || "").trim().replace(/^::ffff:/, "");
  return YOOKASSA_NETS.some((prefix) => value.startsWith(prefix));
}

/**
 * За прокси реальный адрес клиента — последняя запись X-Forwarded-For:
 * её дописывает Apache, а всё, что левее, мог прислать сам клиент.
 */
function forwardedClientIp(req) {
  const header = String(req.headers["x-forwarded-for"] || "");
  if (!header) return req.socket.remoteAddress;
  const parts = header.split(",").map((s) => s.trim()).filter(Boolean);
  return parts.length ? parts[parts.length - 1] : req.socket.remoteAddress;
}

async function webhook({ req, res, store, readJson }) {
  let body;
  try {
    body = await readJson(req);
  } catch {
    return sendJson(res, 400, { ok: false });
  }

  const event = body?.event;
  const paymentId = body?.object?.id;
  if (!event || !paymentId) return sendJson(res, 400, { ok: false });

  // Подписи у ЮKassa нет: проверяем, что адрес из её сети, и перепроверяем
  // платёж через API — подделать уведомление с чужого IP так нельзя.
  if (
    config.yookassa.checkIp &&
    !ipLooksYookassa(req.socket.remoteAddress) &&
    !ipLooksYookassa(forwardedClientIp(req))
  ) {
    console.warn("[webhook] запрос не из сети ЮKassa:", req.socket.remoteAddress);
    return sendJson(res, 403, { ok: false });
  }

  if (!["payment.succeeded", "payment.canceled"].includes(event)) {
    return sendJson(res, 200, { ok: true });
  }

  let payment;
  try {
    payment = await fetchPayment(paymentId);
  } catch (e) {
    console.error("[webhook] не смог получить платёж:", e.message);
    return sendJson(res, 500, { ok: false });
  }

  const order = payment?.metadata?.returnKey ? getOrder(store, payment.metadata.returnKey) : null;
  if (order) {
    if (isSucceeded(payment)) {
      order.status = "paid";
      order.paidAt = order.paidAt || Date.now();
    } else if (isCanceled(payment)) {
      order.status = "canceled";
    }
    order.paymentId = payment.id;
    store.save();
  }
  return sendJson(res, 200, { ok: true });
}

/* ---------- роутер ---------- */

export async function handlePayRoutes(ctx) {
  const { req, res, url } = ctx;
  const path = url.pathname;

  if (path === "/api/checkout" && req.method === "POST") {
    return checkout(ctx);
  }

  if ((path === "/api/result" || path === "/api/track") && req.method === "GET") {
    if (path === "/api/track" && !url.searchParams.get("k")) {
      return fail(
        res,
        402,
        "payment_required",
        `Проверка по трек-номеру стоит ${config.yookassa.checkPriceRub} ₽. Оплатите проверку на главной странице.`,
      );
    }
    return result(ctx);
  }

  if (path === "/pay/return" && req.method === "GET") {
    return payReturn(ctx);
  }

  if ((path === "/pay/webhook" || path === "/api/yookassa/webhook") && req.method === "POST") {
    return webhook(ctx);
  }

  return false;
}
