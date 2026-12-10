import crypto from "node:crypto";
import { config } from "../config.js";
import { getStore } from "../lib/store.js";
import { sendMail, mailLayout } from "../account/mail.js";
import { getCarrier } from "../carriers/index.js";

const PAID_INTERVAL_MS = 15 * 60 * 1000;
const FREE_INTERVAL_MS = 6 * 60 * 60 * 1000;

let timer = null;
let running = false;

function splitParcels(store) {
  const now = Date.now();
  const users = store.data.users;
  const paid = [];
  const free = [];
  for (const parcel of Object.values(store.data.parcels)) {
    const user = users[parcel.userId];
    if (user && user.sub && user.sub.until > now) paid.push(parcel);
    else free.push(parcel);
  }
  return { paid, free };
}

export function evKey(ev) {
  if (!ev) return null;
  if (ev.id || ev.uid) return `id:${ev.id || ev.uid}`;
  const parts = [ev.date || "", ev.time || "", ev.title || "", ev.location || "", ev.status || ""];
  if (!parts.some(Boolean)) return null;
  return crypto.createHash("sha1").update(parts.join("|")).digest("hex").slice(0, 24);
}

/** Новые события относительно уже разосланных. Мутирует parcel.seenEvents. */
function takeFreshEvents(parcel, events) {
  const seen = new Set(parcel.seenEvents || []);
  const fresh = [];
  for (const ev of events) {
    const key = evKey(ev);
    if (!key) continue;
    if (!seen.has(key)) fresh.push(ev);
    seen.add(key);
  }
  if (!fresh.length) return null;
  parcel.seenEvents = [...seen].slice(-300);
  return fresh;
}

async function refreshParcel(store, parcel, { notify }) {
  const adapter = getCarrier(parcel.carrier);
  if (!adapter || !adapter.configured) {
    parcel.lastCheckAt = Date.now();
    parcel.lastError = "Служба не настроена";
    store.save();
    return { skipped: true };
  }

  let data;
  try {
    data = await adapter.track(parcel.number);
  } catch (e) {
    parcel.lastCheckAt = Date.now();
    parcel.lastError = e.message || "не удалось получить данные";
    store.save();
    return { error: parcel.lastError };
  }

  const events = Array.isArray(data?.events) ? data.events : [];
  parcel.lastCheckAt = Date.now();
  parcel.lastError = null;
  parcel.snapshot = {
    status: data?.status || (events[0]?.status ? String(events[0].status) : ""),
    statusText: data?.statusText || "",
    events: events.slice(0, 20),
    fetchedAt: Date.now(),
  };
  store.save();

  if (!notify) return { ok: true, events: events.length, changed: false };

  const fresh = takeFreshEvents(parcel, events);
  if (!fresh) return { ok: true, events: events.length, changed: false };

  const user = store.data.users[parcel.userId];
  if (user && user.notif?.email !== false) {
    await notifyUser(user, parcel, fresh);
    parcel.lastNotifiedAt = Date.now();
  }
  store.save();
  return { ok: true, events: events.length, changed: true };
}

async function notifyUser(user, parcel, freshEvents) {
  const latest = freshEvents[0];
  const title = `Статус посылки изменился: ${parcel.number}`;
  const lines = [
    `<b>${esc(latest.title || "Новое событие")}</b>${latest.date ? ` — ${esc(latest.date)}` : ""}`,
  ];
  if (latest.location) lines.push(`Место: ${esc(latest.location)}`);
  if (freshEvents.length > 1) lines.push(`Всего новых событий: ${freshEvents.length}`);

  const { text, html } = mailLayout({
    title,
    intro: `По вашей посылке ${parcel.number} появилось новое событие.`,
    lines,
    cta: {
      label: "Открыть в кабинете",
      url: `${config.publicBaseUrl}/app?p=${encodeURIComponent(parcel.id)}`,
    },
    note: "Уведомления можно отключить в кабинете.",
  });

  await sendMail({ to: user.email, subject: title, text, html });
}

function esc(s) {
  return String(s || "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

export function startWatcher() {
  if (timer) return;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      const store = getStore();
      const { paid, free } = splitParcels(store);
      const now = Date.now();

      for (const parcel of paid) {
        if (now - (parcel.lastCheckAt || 0) < PAID_INTERVAL_MS) continue;
        await refreshParcel(store, parcel, { notify: true });
      }
      for (const parcel of free) {
        if (now - (parcel.lastCheckAt || 0) < FREE_INTERVAL_MS) continue;
        await refreshParcel(store, parcel, { notify: false });
      }
    } catch (e) {
      console.error("[watcher] ошибка цикла:", e.message);
    } finally {
      running = false;
    }
  };
  timer = setInterval(tick, 60 * 1000);
  timer.unref?.();
  setTimeout(tick, 5_000).unref?.();
}

export function stopWatcher() {
  if (timer) clearInterval(timer);
  timer = null;
}

/** Ручное обновление из кабинета: без писем, только свежий снимок. */
export async function checkNow(store, parcel) {
  return refreshParcel(store, parcel, { notify: false });
}