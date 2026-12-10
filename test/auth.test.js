import test from "node:test";
import assert from "node:assert/strict";
import {
  normalizeEmail,
  createMagicToken,
  consumeMagicToken,
  loginCooldownLeft,
  findOrCreateUser,
  createSession,
  currentUser,
  destroySession,
  subscriptionActive,
  subscriptionDaysLeft,
  parcelLimit,
  applyPaidPeriod,
  LIMITS,
  SESSION_COOKIE,
} from "../src/account/auth.js";

function fakeStore() {
  return {
    data: { users: {}, sessions: {}, magic: {}, parcels: {}, payments: {} },
    saves: 0,
    save() {
      this.saves++;
    },
  };
}

test("normalizeEmail: принимает нормальные адреса, отклоняет мусор", () => {
  assert.equal(normalizeEmail("  User@Example.COM "), "user@example.com");
  assert.equal(normalizeEmail("a.b+c@sub.domain.ru"), "a.b+c@sub.domain.ru");
  assert.equal(normalizeEmail("no-at-sign"), null);
  assert.equal(normalizeEmail("a@b"), null); // нет точки в домене
  assert.equal(normalizeEmail("a@@b.ru"), null);
  assert.equal(normalizeEmail("a..b@x.ru"), null); // двойная точка
  assert.equal(normalizeEmail(""), null);
});

test("magic-токен: одноразовый вход и создание пользователя", () => {
  const store = fakeStore();
  const { token, exp } = createMagicToken(store, "u@test.ru");
  assert.ok(exp > Date.now());
  // в базе хранится только хеш, а не сам токен
  assert.equal(Object.keys(store.data.magic).length, 1);
  assert.ok(!Object.keys(store.data.magic).includes(token));

  const user = consumeMagicToken(store, token);
  assert.ok(user);
  assert.equal(user.email, "u@test.ru");
  assert.equal(Object.keys(store.data.users).length, 1);

  // повторное использование того же токена невозможно
  assert.equal(consumeMagicToken(store, token), null);
  // и в базе снова тот же пользователь (не дубль)
  assert.equal(findOrCreateUser(store, "u@test.ru").id, user.id);
  assert.equal(Object.keys(store.data.users).length, 1);
});

test("loginCooldownLeft: защищает от повторной отправки письма", () => {
  const store = fakeStore();
  assert.equal(loginCooldownLeft(store, "x@test.ru"), 0);
  createMagicToken(store, "x@test.ru");
  assert.ok(loginCooldownLeft(store, "x@test.ru") > 0);
});

test("лимиты: 3 бесплатно, 50 по подписке", () => {
  const store = fakeStore();
  const user = findOrCreateUser(store, "lim@test.ru");
  assert.equal(parcelLimit(user), LIMITS.freeParcels);
  assert.equal(LIMITS.freeParcels, 3);
  assert.equal(LIMITS.paidParcels, 50);

  applyPaidPeriod(store, user, { paymentId: "pay_1" });
  assert.ok(subscriptionActive(user));
  assert.equal(parcelLimit(user), 50);
  assert.ok(subscriptionDaysLeft(user) >= 29);
});

test("applyPaidPeriod: активация идемпотентна по paymentId (двойной вебхук не даёт 60 дней)", () => {
  const store = fakeStore();
  const user = findOrCreateUser(store, "idem@test.ru");

  applyPaidPeriod(store, user, { paymentId: "pay_X" });
  const untilAfterFirst = user.sub.until;

  // второй вызов с тем же paymentId не должен продлевать период
  applyPaidPeriod(store, user, { paymentId: "pay_X" });
  assert.equal(user.sub.until, untilAfterFirst);

  // а новый платёж продлевает от текущего конца
  applyPaidPeriod(store, user, { paymentId: "pay_Y" });
  assert.ok(user.sub.until > untilAfterFirst);
});

test("сессии: создание, чтение по cookie, выход", () => {
  const store = fakeStore();
  const user = findOrCreateUser(store, "sess@test.ru");
  const token = createSession(store, user.id, { headers: { "user-agent": "test" } });

  const req = { headers: { cookie: `${SESSION_COOKIE}=${token}` } };
  assert.equal(currentUser(store, req).id, user.id);

  // нет cookie — нет пользователя
  assert.equal(currentUser(store, { headers: {} }), null);

  destroySession(store, req);
  assert.equal(currentUser(store, req), null);
});
