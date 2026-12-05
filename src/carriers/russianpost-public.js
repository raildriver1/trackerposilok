import { config } from "../config.js";
import { request } from "../lib/http.js";
import { invalidNumber, upstream } from "../lib/errors.js";
import { finalize } from "../lib/normalize.js";
import { fetchGdeposylka } from "./gdeposylka.js";

/**
 * Публичный JSON-API сайта Почты России. Ключ и регистрация НЕ нужны,
 * cookie/браузер тоже не нужны. Проверено: 200 OK, ~100–300 мс.
 *
 *   GET https://www.pochta.ru/api/tracking/api/v1/trackings/by-barcodes
 *       ?language=ru&track-numbers=<трек>
 *
 * Ответ: detailedTrackings[0].trackingItem с полями
 *   commonStatus        — «Вручено 26 сентября», «В пути» и т.п. (человеческий статус)
 *   globalStatus        — ARCHIVED / IN_PROGRESS / ...
 *   trackingItemOperationGroupStatuses[].originTrackingHistoryItems[] — события
 *   trackingHistoryItemList — плоский список операций (если групп нет)
 *
 * Для валидного по контрольной сумме, но неизвестного номера: 200 + пустая история
 * и commonStatus=null. Для неверного формата: 400 «Трек-номер не соответствует формату».
 */

const BASE = "https://www.pochta.ru/api/tracking/api/v1/trackings/by-barcodes";

/**
 * Кэш полной истории: успешный ответ ГдеПосылки живёт 30 минут,
 * неудачный (капча/ошибка) — 10 минут, чтобы не долбить источник повторно.
 */
const HISTORY_TTL = 30 * 60_000;
const HISTORY_FAIL_TTL = 10 * 60_000;
const historyCache = new Map();

function readHistory(number) {
  const hit = historyCache.get(number);
  if (!hit) return null;
  if (Date.now() > hit.expiresAt) {
    historyCache.delete(number);
    return null;
  }
  return hit;
}

function writeHistory(number, events, source, ttl) {
  historyCache.set(number, { events, source, expiresAt: Date.now() + ttl });
}

const STATUS_RULES = [
  [/вручен|получен[оа]?\s+адресатом|выдан/i, "delivered"],
  [/возврат|возвращ|не вручен/i, "returned"],
  [/неудач|отказ|утрат|недостав|аннулир/i, "failed"],
  [/курьер|доставка/i, "out_for_delivery"],
  [/прибыл|покинул|в пути|сортиров|передан|отправлен|обработк|ждать|ожидает|досыл|таможн/i, "in_transit"],
  [/принят|оформлен|зарегистр|присвоен|информация/i, "accepted"],
];

const CODE_RULES = [
  [/GIVING|DELIVER|ISSUED/i, "delivered"],
  [/RETURN|REFUS/i, "returned"],
  [/FAIL|LOST|UNDELIVER|CANCEL/i, "failed"],
  [/RECEPTION|ACCEPT|REGISTER/i, "accepted"],
  [/TRANSIT|ROUTE|SORT|SEND|FORWARD|CUSTOMS|ARRIV/i, "in_transit"],
];

function statusFromText(text) {
  const s = String(text || "");
  for (const [re, status] of STATUS_RULES) if (re.test(s)) return status;
  return "unknown";
}

function statusFromCode(code) {
  const s = String(code || "");
  for (const [re, status] of CODE_RULES) if (re.test(s)) return status;
  return "unknown";
}

function better(a, b) {
  return a && a !== "unknown" ? a : b || "unknown";
}

function placeOf(item) {
  if (!item) return null;
  if (item.description) return String(item.description);
  return item.cityName || null;
}

function eventOf(item, status) {
  return {
    at: item.date || item.operationDate || null,
    status,
    code: null,
    title: item.humanStatus || item.humanOperationStatus || null,
    location: placeOf(item),
    raw: item,
  };
}

/** Разбор ответа публичного API, экспортируется для тестов. */
export function parseRussianPostPublic(payload, number) {
  const item = payload?.detailedTrackings?.[0]?.trackingItem || null;
  if (!item) {
    return { found: false, hasData: false, events: [], status: "unknown", commonStatus: null };
  }

  const events = [];
  const groups = Array.isArray(item.trackingItemOperationGroupStatuses)
    ? item.trackingItemOperationGroupStatuses
    : [];

  for (const group of groups) {
    const groupStatus = statusFromCode(group?.code);
    for (const op of Array.isArray(group?.originTrackingHistoryItems) ? group.originTrackingHistoryItems : []) {
      events.push({
        ...eventOf(op, better(groupStatus, statusFromText(op.humanStatus))),
        code: group?.code || null,
      });
    }
  }

  if (events.length === 0 && Array.isArray(item.trackingHistoryItemList)) {
    for (const op of item.trackingHistoryItemList) {
      events.push(eventOf(op, statusFromText(op.humanStatus)));
    }
  }

  const commonStatus = item.commonStatus ?? null;
  const hasData = events.length > 0 || Boolean(commonStatus);
  const status = better(statusFromText(commonStatus), events[events.length - 1]?.status);

  return {
    found: hasData,
    hasData,
    events,
    status,
    commonStatus,
    globalStatus: item.globalStatus ?? null,
    barcode: item.barcode || number,
    title: item.title || null,
    mailType: item.mailTypeText || null,
    weight: item.weight ?? null,
  };
}

async function fetchPublic(number) {
  const url = `${BASE}?${new URLSearchParams({ language: "ru", "track-numbers": number }).toString()}`;
  const res = await request(url, {
    headers: { Accept: "application/json" },
    timeoutMs: config.requestTimeoutMs,
    retries: 1,
  });

  if (res.status === 400) {
    const msg = (() => {
      try {
        return JSON.parse(res.text)?.humanReadableMessage;
      } catch {
        return null;
      }
    })();
    throw invalidNumber(
      msg === "Трек-номер не соответствует формату"
        ? "Почта России: номер не соответствует формату (не сходится контрольная сумма)."
        : msg || "Почта России: номер не соответствует формату.",
    );
  }
  if (!res.ok) {
    throw upstream("Почта России: публичный API вернул ошибку", {
      status: res.status,
      body: String(res.text).slice(0, 200),
    });
  }

  try {
    return JSON.parse(res.text);
  } catch {
    throw upstream("Почта России: публичный API вернул не JSON", { body: String(res.text).slice(0, 200) });
  }
}

/**
 * Почта России без ключей и без браузера.
 *
 * 1. Публичный JSON-API сайта — даёт актуальный статус и последние операции.
 * 2. Если операций мало, добираем полную историю из ГдеПосылки (если она доступна)
 *    и объединяем: статус берём из первоисточника, историю — оттуда, где её больше.
 */
export async function fetchRussianPostPublic(number) {
  const payload = await fetchPublic(number);
  const parsed = parseRussianPostPublic(payload, number);

  let events = parsed.events;
  let historySource = "pochta-public";
  let mergedFrom = null;
  let historyLimited = false;

  if (parsed.hasData && events.length < 5) {
    const cached = readHistory(number);

    if (cached?.events?.length > events.length) {
      // Ранее уже получили полную историю — переиспользуем её.
      events = cached.events;
      historySource = cached.source;
      mergedFrom = cached.source;
    } else if (!cached && config.russianpost.enrich) {
      try {
        const extra = await fetchGdeposylka(number, "russianpost");
        if (extra?.events?.length > events.length) {
          events = extra.events;
          historySource = "gdeposylka";
          mergedFrom = "gdeposylka";
          writeHistory(number, events, "gdeposylka", HISTORY_TTL);
        }
      } catch {
        // Полная история — необязательный бонус: капча/ошибка источника
        // не должна ломать проверку по официальному API Почты России.
        writeHistory(number, null, null, HISTORY_FAIL_TTL);
        historyLimited = true;
      }
    } else if (cached && !cached.events) {
      historyLimited = true;
    }
  }

  const data = finalize({
    carrier: "russianpost",
    carrierName: "Почта России",
    number: parsed.barcode || number,
    events,
    raw: {
      source: historySource,
      mergedFrom,
      commonStatus: parsed.commonStatus,
      globalStatus: parsed.globalStatus,
      title: parsed.title,
      mailType: parsed.mailType,
      weight: parsed.weight,
    },
  });

  data.source = historySource;
  data.sourceStatus = parsed.commonStatus;
  data.historyLimited = historyLimited;
  data.trackingState = parsed.hasData ? (data.status === "delivered" ? "delivered" : "active") : "no_data_yet";
  if (!parsed.hasData) {
    data.statusText = "Данных по отправлению пока нет";
  }
  return data;
}

export const russianpostPublic = {
  id: "russianpost-public",
  name: "Почта России (публичный API, без ключа)",
  site: "https://www.pochta.ru/tracking",
  modes: ["public"],
  configured: () => true,
  hint: "Без ключа и регистрации: JSON-API www.pochta.ru. Для валидного номера без данных возвращает state=no_data_yet, а не «не найдено».",

  async track(number) {
    if (!/^[A-Za-z0-9-]{6,40}$/.test(number)) throw invalidNumber("Похоже, номер некорректен.");
    return fetchRussianPostPublic(number);
  },
};
