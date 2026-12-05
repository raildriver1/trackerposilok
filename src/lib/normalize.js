export const STATUS_TEXT = {
  created: "Заказ создан",
  accepted: "Принято перевозчиком",
  in_transit: "В пути",
  ready_for_pickup: "Готов к выдаче",
  out_for_delivery: "Курьер в пути",
  delivered: "Доставлено",
  returned: "Возврат отправителю",
  failed: "Проблема с доставкой",
  unknown: "Статус неизвестен",
};

const CDEK_MAP = [
  [/^CREATED$/i, "created"],
  [/ACCEPTED|RECEIVED_AT_SHIPMENT|TRANSMITTED_TO_TRANSIT|RECEIVED_AT_TRANSIT/i, "accepted"],
  [/DELIVERED_TO_RECIPIENT|^DELIVERED$/i, "delivered"],
  [/RETURNED|RETURN_/i, "returned"],
  [/NOT_DELIVERED|REFUSED|CANCELLED|LOST|PROBLEM/i, "failed"],
  [/SENT_TO_HEAD|IN_TRANSIT|ARRIVED|TRANSMITTED_FOR_DELIVERY|SENT_TO_CITY|SENT_TO_ORIGIN|SENT_TO_RECIPIENT/i, "in_transit"],
];

const RP_MAP = [
  [/информация о посылке|ожидает отправки|зарегистр|электронн/i, "accepted"],
  [/вручен|выдан|доставлен получателю|^доставлено$/i, "delivered"],
  [/возврат|возвращ/i, "returned"],
  [/неудачн|отказ|утрат|недостав|не вручен/i, "failed"],
  [/курьер|доставка/i, "out_for_delivery"],
  [/прибыл|в пути|передан|отправлен|сортиров|обработк|покинул|ожидает|досыл/i, "in_transit"],
  [/принят/i, "accepted"],
];

const BOXBERRY_MAP = [
  [/вручен|выдан|получен/i, "delivered"],
  [/возврат/i, "returned"],
  [/отказ|неудач|утрат|недостав/i, "failed"],
  [/курьер/i, "out_for_delivery"],
  [/транзит|сортиров|передан|отправлен|прибыл|в пути|доставка в/i, "in_transit"],
  [/принят|загружен|поступил/i, "accepted"],
];

function mapByRules(codeOrTitle, rules) {
  const s = String(codeOrTitle || "");
  for (const [re, status] of rules) {
    if (re.test(s)) return status;
  }
  return "unknown";
}

export function iso(value) {
  if (!value) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString();
  const s = String(value).trim();
  if (!s) return null;

  // Уже ISO
  if (/^\d{4}-\d{2}-\d{2}T/.test(s)) {
    const d = new Date(s);
    return Number.isNaN(d.getTime()) ? s : d.toISOString();
  }

  // "01.02.2026 12:30" / "01.02.2026 12:30:00"
  const ru = s.match(/^(\d{2})\.(\d{2})\.(\d{4})(?:\s+(\d{2}):(\d{2})(?::(\d{2}))?)?/);
  if (ru) {
    const [, dd, mm, yyyy, hh = "00", mi = "00", ss = "00"] = ru;
    const d = new Date(Date.UTC(+yyyy, +mm - 1, +dd, +hh, +mi, +ss));
    return Number.isNaN(d.getTime()) ? s : d.toISOString();
  }

  // "2026-02-01 12:30:00" (без T)
  const isoSpace = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:\s+(\d{2}):(\d{2})(?::(\d{2}))?)?/);
  if (isoSpace) {
    const [, yyyy, mm, dd, hh = "00", mi = "00", ss = "00"] = isoSpace;
    const d = new Date(Date.UTC(+yyyy, +mm - 1, +dd, +hh, +mi, +ss));
    return Number.isNaN(d.getTime()) ? s : d.toISOString();
  }

  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? s : d.toISOString();
}

function buildEvent({ at, status, code, title, location, raw }) {
  return {
    at: iso(at),
    status: status || "unknown",
    code: code ? String(code) : null,
    title: title ? String(title) : null,
    location: location ? String(location) : null,
    raw: raw ?? null,
  };
}

function sortAndDedupe(events) {
  const sorted = [...events].sort((a, b) => {
    if (!a.at && !b.at) return 0;
    if (!a.at) return 1;
    if (!b.at) return -1;
    return new Date(a.at) - new Date(b.at);
  });

  const seen = new Set();
  return sorted.filter((e) => {
    const key = `${e.code || ""}|${e.status}|${e.at || ""}|${e.title || ""}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * Финальная сборка нормализованного ответа.
 */
export function finalize({ carrier, carrierName, number, events, eta = null, raw = null }) {
  const list = sortAndDedupe(events || []);
  const checkpoint = list.length ? list[list.length - 1] : null;
  const status = checkpoint?.status && checkpoint.status !== "unknown" ? checkpoint.status : "unknown";

  return {
    carrier,
    carrierName,
    number: String(number ?? ""),
    status,
    statusText: STATUS_TEXT[status] || STATUS_TEXT.unknown,
    checkpoint,
    events: list,
    eta,
    fetchedAt: new Date().toISOString(),
    raw,
  };
}

export function normalizeCdek(entity) {
  const statuses = Array.isArray(entity?.statuses) ? entity.statuses : [];
  const events = statuses.map((s) =>
    buildEvent({
      at: s.date_time || s.dateTime || s.date,
      status: mapByRules(s.code || s.name, CDEK_MAP),
      code: s.code,
      title: s.name || s.code,
      location: [s.city, s.city_name, s.region].filter(Boolean).join(", ") || null,
      raw: s,
    }),
  );

  return finalize({
    carrier: "cdek",
    carrierName: "СДЭК",
    number: entity?.cdek_number || entity?.number,
    events,
    raw: entity,
  });
}

export function normalizeRussianPost(input) {
  const ops = Array.isArray(input)
    ? input
    : Array.isArray(input?.operations)
      ? input.operations
      : Array.isArray(input?.trackingOperations)
        ? input.trackingOperations
        : [];

  const events = ops.map((o) =>
    buildEvent({
      at: o.operationDate || o.date || o.operationDateTime,
      status: mapByRules(o.operationType || o.name || o.operation || o.status, RP_MAP),
      code: o.operationTypeCode || o.code || o.operationType,
      title: o.operationType || o.name || o.operation,
      location: o.operationPlaceName || o.place || o.location,
      raw: o,
    }),
  );

  return finalize({
    carrier: "russianpost",
    carrierName: "Почта России",
    number: input?.barcode || input?.number || "",
    events,
    raw: input,
  });
}

export function normalizeBoxberry(list, number) {
  const arr = Array.isArray(list) ? list : [];
  const events = arr.map((s) =>
    buildEvent({
      at: s.Date ? `${s.Date} ${s.Time || "00:00"}`.trim() : s.date,
      status: mapByRules(s.Name || s.Comment || s.status, BOXBERRY_MAP),
      code: s.StatusCode || s.statusCode,
      title: s.Name || s.status,
      location: s.Comment || s.place,
      raw: s,
    }),
  );

  return finalize({
    carrier: "boxberry",
    carrierName: "Boxberry",
    number,
    events,
    raw: list,
  });
}

/**
 * Универсальный маппинг для GENERIC_CARRIERS: пользователь задаёт поля объекта.
 */
export function normalizeGeneric(carrier, carrierName, number, payload, eventsPath, map) {
  const arr = getPath(payload, eventsPath);
  const list = Array.isArray(arr) ? arr : arr ? [arr] : [];
  const events = list.map((item) =>
    buildEvent({
      at: getPath(item, map?.at),
      status: mapStatusValue(getPath(item, map?.status)),
      code: getPath(item, map?.code),
      title: getPath(item, map?.title),
      location: getPath(item, map?.location),
      raw: item,
    }),
  );

  return finalize({ carrier, carrierName, number, events, raw: payload });
}

function mapStatusValue(v) {
  const s = String(v || "").toLowerCase();
  const table = {
    delivered: "delivered",
    "доставлено": "delivered",
    "вручено": "delivered",
    "в пути": "in_transit",
    in_transit: "in_transit",
    transit: "in_transit",
    accepted: "accepted",
    "принято": "accepted",
    created: "created",
    "создано": "created",
    returned: "returned",
    "возврат": "returned",
    failed: "failed",
    "ошибка": "failed",
    out_for_delivery: "out_for_delivery",
    "курьер в пути": "out_for_delivery",
  };
  return table[s] || (String(v || "").trim() ? "unknown" : "unknown");
}

export function getPath(obj, path) {
  if (!path) return undefined;
  return path.split(".").reduce((acc, key) => (acc == null ? undefined : acc[key]), obj);
}
