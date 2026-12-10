import crypto from "node:crypto";

export const SESSION_COOKIE = "mp_sid";
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const MAGIC_TTL_MS = 30 * 60 * 1000;
const LOGIN_COOLDOWN_MS = 60 * 1000;

const sha256 = (value) => crypto.createHash("sha256").update(value).digest("hex");
const randomToken = () => crypto.randomBytes(32).toString("base64url");

export function normalizeEmail(raw) {
  const email = String(raw || "").trim().toLowerCase();
  if (!email || email.length > 254) return null;
  // Достаточно строгая проверка: одна @, локальная часть, домен с точкой и TLD.
  if (!/^[a-z0-9!#$%&'*+/=?^_`{|}~.-]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(email)) return null;
  if (email.includes("..")) return null;
  return email;
}

export function parseCookies(header) {
  const out = {};
  if (!header) return out;
  for (const part of String(header).split(";")) {
    const idx = part.indexOf("=");
    if (idx < 0) continue;
    const name = part.slice(0, idx).trim();
    const value = part.slice(idx + 1).trim();
    if (name) out[name] = decodeURIComponent(value);
  }
  return out;
}

export function serializeCookie(name, value, { maxAgeSec, httpOnly = true, secure = false, path = "/" } = {}) {
  const parts = [`${name}=${encodeURIComponent(value)}`, `Path=${path}`, "SameSite=Lax"];
  if (httpOnly) parts.push("HttpOnly");
  if (secure) parts.push("Secure");
  if (typeof maxAgeSec === "number") parts.push(`Max-Age=${maxAgeSec}`);
  return parts.join("; ");
}

export function isHttps(req) {
  const proto = String(req.headers["x-forwarded-proto"] || "").split(",")[0].trim();
  return proto === "https";
}

function purgeExpired(store) {
  const now = Date.now();
  const { sessions, magic } = store.data;
  for (const [k, v] of Object.entries(sessions)) if (!v || v.exp <= now) delete sessions[k];
  for (const [k, v] of Object.entries(magic)) if (!v || v.exp <= now) delete magic[k];
}

/**
 * Создаёт одноразовую ссылку входа. Возвращает токен (для письма), а в базе
 * лежит только его хеш — по украденному db.json войти нельзя.
 */
export function createMagicToken(store, email) {
  purgeExpired(store);
  const now = Date.now();
  const token = randomToken();
  store.data.magic[sha256(token)] = { email, exp: now + MAGIC_TTL_MS, createdAt: now };
  store.save();
  return { token, exp: now + MAGIC_TTL_MS };
}

export function loginCooldownLeft(store, email) {
  const now = Date.now();
  for (const v of Object.values(store.data.magic)) {
    if (v && v.email === email && now - v.createdAt < LOGIN_COOLDOWN_MS) {
      return LOGIN_COOLDOWN_MS - (now - v.createdAt);
    }
  }
  return 0;
}

export function findOrCreateUser(store, email) {
  const users = store.data.users;
  for (const user of Object.values(users)) {
    if (user.email === email) return user;
  }
  const user = {
    id: crypto.randomUUID(),
    email,
    createdAt: Date.now(),
    sub: { until: 0, plan: null, lastPaymentId: null },
    notif: { email: true },
  };
  users[user.id] = user;
  store.save();
  return user;
}

export function consumeMagicToken(store, token) {
  purgeExpired(store);
  if (!token) return null;
  const key = sha256(String(token));
  const entry = store.data.magic[key];
  if (!entry) return null;
  delete store.data.magic[key];
  store.save();
  return findOrCreateUser(store, entry.email);
}

export function createSession(store, userId, req) {
  const token = randomToken();
  store.data.sessions[sha256(token)] = {
    userId,
    exp: Date.now() + SESSION_TTL_MS,
    createdAt: Date.now(),
    ua: String(req.headers["user-agent"] || "").slice(0, 200),
  };
  store.save();
  return token;
}

export function destroySession(store, req) {
  const token = parseCookies(req.headers.cookie)[SESSION_COOKIE];
  if (!token) return false;
  const key = sha256(token);
  if (store.data.sessions[key]) {
    delete store.data.sessions[key];
    store.save();
    return true;
  }
  return false;
}

export function currentUser(store, req) {
  const token = parseCookies(req.headers.cookie)[SESSION_COOKIE];
  if (!token) return null;
  const session = store.data.sessions[sha256(token)];
  if (!session) return null;
  if (session.exp <= Date.now()) {
    delete store.data.sessions[sha256(token)];
    store.save();
    return null;
  }
  return store.data.users[session.userId] || null;
}

export function subscriptionActive(user) {
  return Boolean(user && user.sub && user.sub.until > Date.now());
}

export function subscriptionDaysLeft(user) {
  if (!subscriptionActive(user)) return 0;
  return Math.max(1, Math.ceil((user.sub.until - Date.now()) / (24 * 60 * 60 * 1000)));
}

export const LIMITS = { freeParcels: 3, paidParcels: 50 };

export function parcelLimit(user) {
  return subscriptionActive(user) ? LIMITS.paidParcels : LIMITS.freeParcels;
}

export function userParcels(store, user) {
  return Object.values(store.data.parcels)
    .filter((p) => p.userId === user.id)
    .sort((a, b) => b.createdAt - a.createdAt);
}

/** Продлевает подписку на 30 дней от максимума (сейчас, текущий конец). */
export function applyPaidPeriod(store, user, { paymentId, days = 30 }) {
  if (!user) return null;
  const payments = store.data.payments;
  if (paymentId && payments[paymentId]?.appliedAt) return user; // идемпотентность вебхука
  const base = Math.max(Date.now(), user.sub?.until || 0);
  const until = base + days * 24 * 60 * 60 * 1000;
  user.sub = { until, plan: "monthly", lastPaymentId: paymentId || user.sub?.lastPaymentId || null };
  if (paymentId) {
    payments[paymentId] = { ...(payments[paymentId] || {}), userId: user.id, appliedAt: Date.now(), until };
  }
  store.save();
  return user;
}

export function signInRedirect(req, path = "/app") {
  return isHttps(req) ? path : path;
}