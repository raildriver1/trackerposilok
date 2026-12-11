import test from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { Store } from "../src/lib/store.js";
import { createOrder, getOrder, pruneOrders, publicOrder, UNPAID_TTL_MS, PAID_TTL_MS } from "../src/lib/orders.js";

function tmpStore() {
  const dir = path.join(os.tmpdir(), `mp-orders-${crypto.randomUUID()}`);
  return new Store(dir);
}

test("Store: новая база содержит только orders и version 2", () => {
  const store = tmpStore();
  assert.deepEqual(Object.keys(store.data).sort(), ["orders", "version"]);
  assert.equal(store.data.version, 2);
  store.close();
});

test("Store: save + flush пишет db.json и перечитывается новым экземпляром", () => {
  const dir = path.join(os.tmpdir(), `mp-orders-${crypto.randomUUID()}`);
  const store = new Store(dir);
  const order = createOrder(store, { number: "80512525079806", carrier: "russianpost-public", priceRub: 10 });
  store.flush();

  const again = new Store(dir);
  assert.equal(again.data.orders[order.key].number, "80512525079806");
  again.close();
  store.close();
});

test("Store: старый db.json с аккаунтами читается, но лишние разделы отбрасываются", () => {
  const dir = path.join(os.tmpdir(), `mp-orders-${crypto.randomUUID()}`);
  const store = new Store(dir);
  store.data = { version: 1, users: { u1: { id: "u1" } }, sessions: {}, parcels: {}, payments: {} };
  store.flush();
  store.close();

  const again = new Store(dir);
  assert.deepEqual(Object.keys(again.data).sort(), ["orders", "version"]);
  assert.equal(again.data.orders && typeof again.data.orders, "object");
  again.close();
});

test("createOrder: ключ случайный, статус new, цена сохраняется", () => {
  const store = tmpStore();
  const order = createOrder(store, { number: "80512525079806", carrier: "russianpost-public", priceRub: 10 });
  assert.match(order.key, /^[0-9a-f]{32}$/);
  assert.equal(order.status, "new");
  assert.equal(order.priceRub, 10);
  assert.equal(order.paidAt, null);
  assert.equal(getOrder(store, order.key).number, "80512525079806");
  store.close();
});

test("getOrder: несуществующий и просроченный заказ возвращают null", () => {
  const store = tmpStore();
  assert.equal(getOrder(store, "nope"), null);
  assert.equal(getOrder(store, null), null);

  const order = createOrder(store, { number: "80512525079806", carrier: "cdek-public", priceRub: 10 });
  order.createdAt = Date.now() - UNPAID_TTL_MS - 1000;
  assert.equal(getOrder(store, order.key), null);
  assert.equal(store.data.orders[order.key], undefined);
  store.close();
});

test("pruneOrders: удаляет старые неоплаченные и старые оплаченные, свежие оставляет", () => {
  const store = tmpStore();
  const fresh = createOrder(store, { number: "111111", carrier: "cdek-public", priceRub: 10 });
  const oldUnpaid = createOrder(store, { number: "222222", carrier: "cdek-public", priceRub: 10 });
  oldUnpaid.createdAt = Date.now() - UNPAID_TTL_MS - 10;
  const oldPaid = createOrder(store, { number: "333333", carrier: "cdek-public", priceRub: 10 });
  oldPaid.status = "paid";
  oldPaid.paidAt = Date.now() - PAID_TTL_MS - 10;
  oldPaid.createdAt = oldPaid.paidAt;

  assert.equal(pruneOrders(store), 2);
  assert.ok(store.data.orders[fresh.key]);
  assert.equal(store.data.orders[oldUnpaid.key], undefined);
  assert.equal(store.data.orders[oldPaid.key], undefined);
  store.close();
});

test("isExpired: у оплаченного заказа 90 дней считаются от оплаты, а не от создания", () => {
  const store = tmpStore();
  const slowPay = createOrder(store, { number: "444444", carrier: "cdek-public", priceRub: 10 });
  slowPay.createdAt = Date.now() - 200 * 24 * 60 * 60 * 1000; // заказ провисел 200 дней
  slowPay.status = "paid";
  slowPay.paidAt = Date.now() - 1000;
  assert.ok(getOrder(store, slowPay.key));

  slowPay.paidAt = Date.now() - PAID_TTL_MS - 1000;
  assert.equal(getOrder(store, slowPay.key), null);
  store.close();
});

test("publicOrder: не отдаёт наружу внутренние поля", () => {
  const store = tmpStore();
  const order = createOrder(store, { number: "80512525079806", carrier: "russianpost-public", priceRub: 10 });
  order.status = "paid";
  const pub = publicOrder(order);
  assert.equal(pub.number, "80512525079806");
  assert.equal(pub.status, "paid");
  assert.equal(pub.result, undefined);
  assert.equal(pub.lastError, undefined);
  assert.equal(pub.key, undefined);
  store.close();
});
