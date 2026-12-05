import { config } from "../config.js";
import { request } from "../lib/http.js";
import { invalidNumber, notFound, upstream } from "../lib/errors.js";
import { finalize } from "../lib/normalize.js";

/**
 * Публичный JSON-API личного кабинета СДЭК (тот же, что использует страница
 * «Отследить заказ» на my.cdek.ru). Ключи и регистрация НЕ нужны.
 *
 *   GET https://my.cdek.ru/api/lkfl/v3/tracing/trackInfoBeta/<номер>
 *
 * Проверено на реальном заказе 10192604102: 200 OK, ~100–200 мс,
 * полная история (создан → в пути по городам → готов к выдаче → вручён).
 *
 * 404/500 — номер не найден или опечатка; 200 + data.trackingDetails — данные.
 */

const BASE = "https://my.cdek.ru/api/lkfl/v3/tracing/trackInfoBeta";

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const STATUS_RULES = [
  [/delivered_to_recipient|\bdelivered\b|вруч|доставлен получателю/, "delivered"],
  [/ready_for_pick_up|ready_to|заберите|готов к выдаче/, "ready_for_pickup"],
  [/return|refus|возврат|отказ/, "returned"],
  [/not_delivered|cancelled|lost|problem|fail|недостав|утрат/, "failed"],
  [/^created\b|\bcreated\b|создан/, "created"],
  [/accepted_for_delivery|принят на доставку/, "accepted"],
  [/sent|transit|arrived|in_progress|отправлен|прибыл|в пути|поступил/, "in_transit"],
  [/accepted|received_at|transmitted|принят/, "accepted"],
];

function statusFrom(code, name) {
  const s = `${code || ""} ${name || ""}`.toLowerCase().replace(/ё/g, "е");
  for (const [re, status] of STATUS_RULES) if (re.test(s)) return status;
  return "unknown";
}

export function parseCdekPublic(payload, number) {
  const d = payload?.data;
  if (!d) {
    return { found: false, events: [], status: "unknown", statusText: null };
  }

  const events = [];
  const push = (at, code, title, location) => {
    if (!at) return;
    events.push({
      at,
      status: statusFrom(code, title),
      code: code || null,
      title: title || code || null,
      location: location || null,
      raw: null,
    });
  };

  const cityTo = d.cityTo?.name || d.receiverAddress || d.receiverOffice?.city || null;
  const cityFrom = d.cityFrom?.name || d.senderAddress || null;

  for (const group of Array.isArray(d.trackingDetails) ? d.trackingDetails : []) {
    const statuses = Array.isArray(group?.statuses) ? group.statuses : [];

    if (statuses.length > 0) {
      for (const groupStatus of statuses) {
        const city = groupStatus?.city?.name || null;
        for (const change of Array.isArray(groupStatus?.cityChangelist) ? groupStatus.cityChangelist : []) {
          push(change.timestamp, change.code, change.name, city);
        }
      }
      continue;
    }

    // Вехи без разбивки по городам: «Создан», «Вручён» и т.п.
    const code = String(group?.code || "");
    const location = /DELIVERED/i.test(code) ? cityTo : /CREATED/i.test(code) ? cityFrom : null;
    push(group?.timestamp, group?.code, group?.name, location);
  }

  // Если истории нет, но текущий статус есть — показываем хотя бы его.
  if (events.length === 0 && d.status?.timestamp) {
    push(d.status.timestamp, d.status.code, d.status.name, cityTo);
  }

  const hasData = events.length > 0 || Boolean(d.status?.code);
  if (!hasData) {
    return { found: false, events: [], status: "unknown", statusText: null };
  }

  return {
    found: true,
    events,
    status: statusFrom(d.status?.code, d.status?.name),
    statusText: d.status?.name || null,
    orderNumber: d.orderNumber || payload?.orderNumber || number,
    from: cityFrom,
    to: cityTo,
    eta: d.tariffDateEnd || null,
  };
}

async function fetchCdek(number) {
  const url = `${BASE}/${encodeURIComponent(number)}`;
  const res = await request(url, {
    headers: {
      Accept: "application/json",
      "Accept-Language": "ru-RU,ru;q=0.9",
      Referer: "https://my.cdek.ru/",
      "User-Agent": UA,
    },
    timeoutMs: config.requestTimeoutMs,
    retries: 1,
  });

  if (res.status === 404 || res.status === 500) {
    let message = null;
    try {
      message = JSON.parse(res.text)?.message;
    } catch {
      // ignore
    }
    throw notFound(message || "СДЭК не нашёл заказ с таким номером.");
  }
  if (!res.ok) {
    throw upstream("СДЭК: публичный API вернул ошибку", {
      status: res.status,
      body: String(res.text).slice(0, 200),
    });
  }

  try {
    return JSON.parse(res.text);
  } catch {
    throw upstream("СДЭК: публичный API вернул не JSON", { body: String(res.text).slice(0, 200) });
  }
}

export async function fetchCdekPublic(number) {
  const payload = await fetchCdek(number);
  const parsed = parseCdekPublic(payload, number);

  if (!parsed.found) {
    throw notFound("СДЭК не нашёл заказ с таким номером.");
  }

  const data = finalize({
    carrier: "cdek",
    carrierName: "СДЭК",
    number: parsed.orderNumber || number,
    events: parsed.events,
    eta: parsed.eta,
    raw: {
      source: "my.cdek.ru",
      orderNumber: parsed.orderNumber,
      from: parsed.from,
      to: parsed.to,
      status: parsed.statusText,
    },
  });

  data.source = "cdek-public";
  data.sourceStatus = parsed.statusText;
  data.trackingState = data.status === "delivered" ? "delivered" : "active";
  return data;
}

export const cdekPublic = {
  id: "cdek-public",
  name: "СДЭК (публичный API, без ключа)",
  site: "https://www.cdek.ru/ru/tracking",
  modes: ["public"],
  configured: () => true,
  hint: "Без ключа: JSON-API my.cdek.ru, тот же, что у страницы отслеживания. Полная история по номеру заказа.",

  async track(number) {
    if (!/^[A-Za-z0-9-]{6,40}$/.test(number)) throw invalidNumber("Похоже, номер СДЭК некорректен.");
    return fetchCdekPublic(number);
  },
};
