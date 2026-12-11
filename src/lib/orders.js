import crypto from "node:crypto";

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

/** Сколько живёт неоплаченный заказ и сколько — оплаченный результат. */
export const UNPAID_TTL_MS = DAY;
export const PAID_TTL_MS = 90 * DAY;

export function newOrderKey() {
  return crypto.randomBytes(16).toString("hex");
}

export function createOrder(store, { number, carrier, priceRub }) {
  const order = {
    key: newOrderKey(),
    number,
    carrier,
    priceRub,
    status: "new",
    paymentId: null,
    createdAt: Date.now(),
    paidAt: null,
    checkedAt: null,
    result: null,
    lastError: null,
    refundId: null,
  };
  store.data.orders[order.key] = order;
  store.save();
  return order;
}

export function getOrder(store, key) {
  if (!key || typeof key !== "string") return null;
  const order = store.data.orders[key];
  if (!order) return null;
  if (isExpired(order)) {
    delete store.data.orders[key];
    store.save();
    return null;
  }
  return order;
}

export function isExpired(order, now = Date.now()) {
  const paidLike = ["paid", "refunded", "refund_failed"].includes(order.status);
  // Для оплаченных отсчёт идёт от оплаты, чтобы обещанные 90 дней
  // не «съедались» временем, которое заказ провисел неоплаченным.
  if (paidLike) return now - (order.paidAt || order.createdAt || 0) > PAID_TTL_MS;
  return now - (order.createdAt || 0) > UNPAID_TTL_MS;
}

/** Удаляет просроченные заказы, чтобы db.json не рос бесконечно. */
export function pruneOrders(store, now = Date.now()) {
  let removed = 0;
  for (const [key, order] of Object.entries(store.data.orders)) {
    if (isExpired(order, now)) {
      delete store.data.orders[key];
      removed++;
    }
  }
  if (removed) store.save();
  return removed;
}

/** Отдаёт наружу только то, что нужно странице результата. */
export function publicOrder(order) {
  if (!order) return null;
  return {
    number: order.number,
    carrier: order.carrier,
    priceRub: order.priceRub,
    status: order.status,
    paidAt: order.paidAt,
    checkedAt: order.checkedAt,
  };
}
