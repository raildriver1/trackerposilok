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
 * Создаёт платёж и возвращает ссылку на оплату.
 * @param {{ userId: string, email: string, returnKey: string }} args
 */
export async function createPayment({ userId, email, returnKey }) {
  const amount = Number(config.yookassa.priceRub).toFixed(2);
  const description = `Подписка «МояПосылка» на 30 дней (${amount} ₽)`;

  return request("/payments", {
    method: "POST",
    idempotenceKey: crypto.randomUUID(),
    body: {
      amount: { value: amount, currency: "RUB" },
      capture: true,
      description,
      confirmation: {
        type: "redirect",
        return_url: `${config.publicBaseUrl}/pay/return?k=${encodeURIComponent(returnKey)}`,
      },
      metadata: { userId, returnKey },
      receipt: {
        customer: { email },
        items: [
          {
            description: "Доступ к подписке «МояПосылка», 30 дней",
            quantity: "1.00",
            amount: { value: amount, currency: "RUB" },
            vat_code: 1,
            payment_subject: "service",
            payment_mode: "full_payment",
          },
        ],
      },
    },
  });
}

export async function fetchPayment(paymentId) {
  return request(`/payments/${encodeURIComponent(paymentId)}`);
}

export function isSucceeded(payment) {
  return payment?.status === "succeeded" && payment?.paid === true;
}