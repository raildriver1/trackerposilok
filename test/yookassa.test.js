import test from "node:test";
import assert from "node:assert/strict";

// config читает окружение при импорте, поэтому задаём переменные ДО динамического импорта.
process.env.YOOKASSA_SHOP_ID = "shop_1";
process.env.YOOKASSA_SECRET_KEY = "secret_1";
process.env.PUBLIC_BASE_URL = "https://example.ru";
process.env.CHECK_PRICE_RUB = "10";

const { createPayment, createRefund, fetchPayment, paymentsEnabled, isSucceeded, isCanceled } = await import(
  "../src/payments/yookassa.js"
);

function stubFetch(handler) {
  const calls = [];
  globalThis.fetch = async (url, opts) => {
    calls.push({ url, opts });
    return handler(url, opts);
  };
  return calls;
}

function jsonResponse(status, payload) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => JSON.stringify(payload),
  };
}

test("paymentsEnabled: true при наличии shopId, secret и публичного адреса", () => {
  assert.equal(paymentsEnabled(), true);
});

test("createPayment: 10 ₽ за одну проверку, без чека, Basic-auth и Idempotence-Key", async () => {
  const calls = stubFetch(() =>
    jsonResponse(200, {
      id: "pay_123",
      status: "pending",
      confirmation: { type: "redirect", confirmation_url: "https://yoomoney.ru/checkout/pay_123" },
    })
  );

  const payment = await createPayment({ returnKey: "rk-1", number: "80512525079806", carrier: "russianpost-public" });
  assert.equal(payment.id, "pay_123");
  assert.equal(payment.confirmation.confirmation_url, "https://yoomoney.ru/checkout/pay_123");

  assert.equal(calls.length, 1);
  const { url, opts } = calls[0];
  assert.equal(url, "https://api.yookassa.ru/v3/payments");
  assert.equal(opts.method, "POST");

  const expectedAuth = "Basic " + Buffer.from("shop_1:secret_1").toString("base64");
  assert.equal(opts.headers.Authorization, expectedAuth);
  assert.ok(opts.headers["Idempotence-Key"], "должен быть Idempotence-Key для защиты от дублей");

  const body = JSON.parse(opts.body);
  assert.equal(body.amount.value, "10.00");
  assert.equal(body.amount.currency, "RUB");
  assert.equal(body.capture, true);
  assert.equal(body.confirmation.type, "redirect");
  assert.equal(body.confirmation.return_url, "https://example.ru/pay/return?k=rk-1");
  assert.equal(body.metadata.returnKey, "rk-1");
  assert.equal(body.metadata.number, "80512525079806");
  assert.equal(body.metadata.carrier, "russianpost-public");
  assert.match(body.description, /10/);
  assert.equal(body.receipt, undefined, "магазин без фискализации: чек не передаём");
});

test("createPayment: ошибка API пробрасывается с описанием", async () => {
  stubFetch(() => jsonResponse(400, { type: "error", description: "Неверный магазин" }));
  await assert.rejects(() => createPayment({ returnKey: "rk", number: "123456" }), /Неверный магазин/);
});

test("createRefund: возврат 10 ₽ по payment_id", async () => {
  const calls = stubFetch(() => jsonResponse(200, { id: "ref_1", status: "succeeded" }));
  const refund = await createRefund({ paymentId: "pay_9", priceRub: 10, returnKey: "rk-9" });
  assert.equal(refund.id, "ref_1");
  assert.equal(calls[0].url, "https://api.yookassa.ru/v3/refunds");
  const body = JSON.parse(calls[0].opts.body);
  assert.equal(body.payment_id, "pay_9");
  assert.equal(body.amount.value, "10.00");
  assert.equal(calls[0].opts.headers["Idempotence-Key"], "refund-rk-9");
});

test("fetchPayment: GET по id и isSucceeded по статусу+paid", async () => {
  const calls = stubFetch(() => jsonResponse(200, { id: "pay_9", status: "succeeded", paid: true }));
  const p = await fetchPayment("pay_9");
  assert.equal(calls[0].url, "https://api.yookassa.ru/v3/payments/pay_9");
  assert.equal(calls[0].opts.method, "GET");
  assert.equal(isSucceeded(p), true);
  assert.equal(isSucceeded({ status: "pending", paid: false }), false);
  assert.equal(isSucceeded({ status: "succeeded", paid: false }), false);
  assert.equal(isCanceled({ status: "canceled" }), true);
  assert.equal(isCanceled({ status: "pending" }), false);
});
