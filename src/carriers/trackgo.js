import { config } from "../config.js";
import { request } from "../lib/http.js";
import { invalidNumber, notConfigured, notFound, upstream } from "../lib/errors.js";
import { finalize } from "../lib/normalize.js";
import { detectCarrier } from "../lib/detect.js";

/**
 * TrackGo API (https://trackgo.ru/apidoc)
 * GET {base}/api/tracking/?track_code=<n>&language=ru&apikey=<key>
 * Тарифы: Mini 0₽ / 500 треков в месяц, Pro 2₽ за уникальный трек (501–5000),
 * Enterprise 1₽ (5001+). Повторные обновления уже запрошенных треков бесплатны.
 * Покрытие РФ: Почта России, СДЭК, Boxberry, Ozon, 5Post, DPD, ПЭК.
 */

const CARRIER_MAP = {
  "russian-post": { id: "russianpost", name: "Почта России" },
  "cdek": { id: "cdek", name: "СДЭК" },
  "boxberry": { id: "boxberry", name: "Boxberry" },
  "ozon": { id: "ozon", name: "Ozon" },
  "5post": { id: "5post", name: "5Post" },
  "dpd": { id: "dpd", name: "DPD" },
  "pec": { id: "pec", name: "ПЭК" },
  "dpd-ru": { id: "dpd", name: "DPD" },
};

// Алиас TrackGo по id нашего сервиса (параметр couriers).
const ALIAS_BY_ID = {
  russianpost: "russian-post",
  cdek: "cdek",
  boxberry: "boxberry",
  ozon: "ozon",
  "5post": "5post",
  dpd: "dpd",
};

const STATUS_RULES = [
  [/получен[оа]?\s+адресатом|вручен|выдан[оа]?|доставлен[оа]?$/i, "delivered"],
  [/возврат|возвращ/i, "returned"],
  [/неудач|отказ|утрат|недостав|аннулир/i, "failed"],
  [/курьер|в доставке/i, "out_for_delivery"],
  [/прибыл|покинул|в пути|сортиров|передан|отправлен|обработк|таможн|экспорт|импорт|досыл/i, "in_transit"],
  [/принят|зарегистр|информация о|ожидает отправки/i, "accepted"],
];

const KNOWN_STATUSES = new Set([
  "created",
  "accepted",
  "in_transit",
  "out_for_delivery",
  "delivered",
  "returned",
  "failed",
  "unknown",
]);

function statusFromText(text) {
  const s = String(text || "");
  for (const [re, status] of STATUS_RULES) if (re.test(s)) return status;
  return "unknown";
}

function statusOf(value, title) {
  const s = String(value || "").toLowerCase().trim();
  if (KNOWN_STATUSES.has(s)) return s;
  if (s && KNOWN_STATUSES.has(s.replace(/\s+/g, "_"))) return s.replace(/\s+/g, "_");
  return statusFromText(title);
}

function placeOf(location) {
  if (!location) return null;
  if (typeof location === "string") return location;
  return (
    location.full_address ||
    [location.city || location.settlement_or_city, location.region].filter(Boolean).join(", ") ||
    location.address ||
    null
  );
}

function eventTitle(item) {
  if (!item) return null;
  const n = item.name;
  if (typeof n === "string") return n;
  return n?.original || n?.translated || item.title || null;
}

/** Разбор ответа TrackGo, экспортируется для тестов без сети. */
export function parseTrackgo(payload, number) {
  const track = payload?.track || payload?.data?.track || payload?.data || null;
  if (!track || typeof track !== "object") {
    return { found: false, events: [], service: null, status: "unknown" };
  }

  const events = [];
  for (const item of Array.isArray(track.events) ? track.events : []) {
    const title = eventTitle(item);
    events.push({
      at: item.date || item.operation_date || item.time,
      status: statusOf(item.status, title),
      code: item.code || null,
      title,
      location: placeOf(item.location) || placeOf(item.post_office?.location),
      raw: item,
    });
  }

  const last = track.last_event;
  if (events.length === 0 && last) {
    const title = eventTitle(last);
    events.push({
      at: last.date,
      status: statusOf(last.status, title),
      code: null,
      title,
      location: placeOf(last.location) || placeOf(last.post_office?.location),
      raw: last,
    });
  }

  const service =
    track.service ||
    (Array.isArray(track.events) ? track.events.find((e) => e.service)?.service : null) ||
    last?.service ||
    null;

  return {
    found: true,
    events,
    service,
    status: statusOf(track.status, eventTitle(events[events.length - 1]?.raw)),
    trackCode: track.track_code || number,
    route: track.route || null,
  };
}

export function mapTrackgoCarrier(service, fallbackName) {
  const slug = String(service || "").toLowerCase();
  return CARRIER_MAP[slug] || { id: "trackgo", name: fallbackName || "TrackGo" };
}

function buildResult(number, parsed) {
  const target = mapTrackgoCarrier(parsed.service, null);
  const data = finalize({
    carrier: target.id,
    carrierName: target.name,
    number: parsed.trackCode || number,
    events: parsed.events,
    raw: { source: "trackgo", service: parsed.service, route: parsed.route },
  });
  data.aggregator = "trackgo";
  data.detectedCarrier = { id: target.id, name: target.name, slug: parsed.service };
  return data;
}

/**
 * Трек через TrackGo. Ключ обязателен (выдаётся вручную: trackgo.ru/integration).
 * Возвращает нормализованный результат; при неизвестном номере — notFound.
 */
export async function fetchTrackgo(number, carrierId) {
  if (!config.trackgo.apiKey) throw notConfigured("trackgo");

  const params = new URLSearchParams({
    track_code: number,
    language: config.trackgo.language,
    apikey: config.trackgo.apiKey,
  });

  const resolvedId = carrierId || detectCarrier(number);
  const alias = resolvedId ? ALIAS_BY_ID[resolvedId] : null;
  if (alias) params.set("couriers", alias);
  if (config.trackgo.forceFresh) params.set("new", "1");

  const url = `${config.trackgo.base.replace(/\/+$/, "")}/api/tracking/?${params.toString()}`;
  const res = await request(url, {
    headers: { Accept: "application/json" },
    timeoutMs: config.requestTimeoutMs,
    retries: 1,
  });

  let json = null;
  try {
    json = JSON.parse(res.text);
  } catch {
    throw upstream("TrackGo вернул не JSON", { status: res.status, body: String(res.text).slice(0, 200) });
  }

  if (res.status === 401 || /api[_ ]?token|api key|apikey|invalid/i.test(String(json?.error || ""))) {
    throw upstream("TrackGo отклонил API-ключ", { status: res.status, error: json?.error });
  }
  if (res.status === 429 || /limit|too many/i.test(String(json?.error || ""))) {
    throw upstream("TrackGo: превышен лимит запросов", { status: res.status, rateLimited: true });
  }
  if (!res.ok && !json?.track) {
    throw upstream("TrackGo вернул ошибку", { status: res.status, error: json?.error });
  }
  if (json?.error && !json?.track) {
    const msg = String(json.error);
    if (/not found|не найден|no data|empty/i.test(msg)) {
      throw notFound("TrackGo не нашёл отправление с таким номером.");
    }
    throw upstream("TrackGo вернул ошибку", { error: msg });
  }

  const parsed = parseTrackgo(json, number);
  if (!parsed.found || parsed.events.length === 0) {
    throw notFound("TrackGo не нашёл отправление с таким номером.");
  }
  return buildResult(number, parsed);
}

export const trackgo = {
  id: "trackgo",
  name: "TrackGo (агрегатор API)",
  site: "https://trackgo.ru",
  modes: ["api"],
  configured: () => Boolean(config.trackgo.apiKey),
  hint: "Ключ выдаётся вручную (trackgo.ru/integration). 500 треков/мес бесплатно, далее 2₽ за уникальный трек; обновления бесплатны.",

  async track(number, carrierId) {
    if (!/^[A-Za-z0-9/-]{6,40}$/.test(number)) throw invalidNumber("Похоже, номер некорректен.");
    return fetchTrackgo(number, carrierId);
  },
};
