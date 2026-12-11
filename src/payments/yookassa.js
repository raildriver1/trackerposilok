import crypto from "node:crypto";
import { config } from "../config.js";

export function paymentsEnabled() {
  const { shopId, secret } = config.yookassa;
  return Boolean(shopId && secret && config.publicBaseUrl);
}

function authHeader() {
  return "Basic " + Buffer.from(`${config.yookassa.shopId}:${config.yookassa.secret}`).toString("base64");
}

async function request(path, { method = "GET", body, idempotenceKey } = {}) {
  const url = `${config.yookassa.apiBase}${path}`;
  const res = await fetch(url, {
    method,
    headers: {
      Authorization: authHeader(),
      "Content-Type": "application/json",
      ...(idempotenceKey ? { "Idempotence-Key": idempotenceKey } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(20_000),
  });

  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    // не JSON — значит что-то сломалось на стороне API
  }

  if (!res.ok) {
    const description = json?.description || json?.type || `HTTP ${res.status}`;
    const err = new Error(`ЮKassa: ${description}`);
    err.status = res.status;
    err.payload = json;
    throw err;
  }
  return json;
}

/**
 * Создаёт платёж за одну проверку посылки.
 * Возвращает объект платежа ЮKassa (нужен confirmation.confirmation_url).
 *
 * @param {{ returnKey: string, number: string, carrier?: string, priceRub?: number }} args
 */
export async function createPayment({ returnKey, number, carrier, priceRub }) {
  const amount = Number(priceRub || config.yookassa.checkPriceRub).toFixed(2);
  const description = `Проверка посылки по трек-номеру — ${amount} ₽`;

  return request("/payments", {
    method: "POST",
    // Ключ идемпотентности привязан к заказу: повторная отправка формы
    // не создаст второй платёж, а вернёт тот же.
    idempotenceKey: `order-${returnKey}`,
    body: {
      amount: { value: amount, currency: "RUB" },
      capture: true,
      description,
      confirmation: {
        type: "redirect",
        return_url: `${config.publicBaseUrl}/pay/return?k=${encodeURIComponent(returnKey)}`,
      },
      // Чек не передаётся: магазин работает без фискализации
      // (fiscalization_enabled: false), а email мы не собираем.
      metadata: {
        returnKey,
        number,
        ...(carrier ? { carrier } : {}),
      },
    },
  });
}

export async function fetchPayment(paymentId) {
  return request(`/payments/${encodeURIComponent(paymentId)}`);
}

/**
 * Возврат за неоказанную услугу. Используется, если перевозчик
 * технически не отдал данные после успешной оплаты.
 */
export async function createRefund({ paymentId, priceRub, returnKey }) {
  const amount = Number(priceRub || config.yookassa.checkPriceRub).toFixed(2);
  return request("/refunds", {
    method: "POST",
    idempotenceKey: `refund-${returnKey}`,
    body: {
      payment_id: paymentId,
      amount: { value: amount, currency: "RUB" },
    },
  });
}

export function isSucceeded(payment) {
  return payment?.status === "succeeded" && payment?.paid === true;
}

export function isCanceled(payment) {
  return payment?.status === "canceled";
}
