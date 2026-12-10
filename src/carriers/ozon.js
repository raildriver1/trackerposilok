import { config } from "../config.js";
import { fetchInSession } from "./browser.js";
import { finalize } from "../lib/normalize.js";
import { invalidNumber, notFound, upstream } from "../lib/errors.js";

/**
 * Ozon Track — публичный гостевой трекер, ключи/регистрация не нужны.
 *
 *   GET https://tracking.ozon.ru/p-api/ozon-track-bff/tracking/<номер>
 *
 * Прямой fetch отдаёт 307 `?__rr=` (антибот). Реальный браузер решает
 * челлендж `abt/result`, ставит cookie, и тот же same-origin fetch
 * возвращает JSON. Сессия переиспользуется (см. fetchInSession).
 *
 * Схема ответа:
 *   { deliveryType, deliveryDateBegin, deliveryDateEnd,
 *     items: [ { event: "Created", moment: "2024-…Z" }, … ] }
 *
 * Номер отправления (posting) — 13 или 15 цифр; гостевой трекер хочет
 * его с разделителями: 12345678-1234-5 (13) / 1234567890-1234-5 (15).
 */

const ORIGIN = "https://tracking.ozon.ru";
const BFF = `${ORIGIN}/p-api/ozon-track-bff/tracking`;

// Пустые служебные статусы Ozon, которые не являются событиями.
const PLACEHOLDERS = new Set([
  "FantomDelivery",
  "OnTheWayToImportCustomsClearancePhantomStatus",
  "InCustomsClearancePhantomStatus",
]);

/** Стадия по коду события (коды из скрипта трекера Ozon). */
const CODE_STAGE = {
  Created: "registered",
  TransferringToDelivery: "registered",
  WayToCity: "accepted",
  ParcelDepartureFromCarrier: "in_transit",
  ArrivedToOutwardExchangeOffice: "customs",
  OutFromOutwardExchangeOffice: "in_transit",
  ArrivedAtDestinationCountry: "in_transit",
  CustomsClearanceStarted: "customs",
  CustomsClearanceInProcess: "customs",
  CustomsClearanceCompleted: "in_transit",
  CustomsRefusedParcelRelease: "customs",
  SentToSortingCenter: "in_transit",
  SentToSortingCentre: "in_transit",
  ReleasedFromSortingCenter: "in_transit",
  ReleasedFromSortingCentre: "in_transit",
  AwaitingRecipientCity: "in_transit",
  InTransitRecipientCity: "in_transit",
  ParcelIsOnTheWay: "in_transit",
  SubmittedForCourierDelivery: "out_for_delivery",
  AvailableForPickup: "ready_for_pickup",
  PickedUpByTheCustomer: "delivered",
  DeliveredByCourier: "delivered",
  Received: "delivered",
  Cancelled: "exception",
  ReturnedToSender: "returned",
  Returned: "returned",
};

/** Русская формулировка по коду (fallback — сам код). */
const CODE_TEXT = {
  Created: "Заказ создан",
  TransferringToDelivery: "Передаётся в доставку",
  WayToCity: "Заказ принят перевозчиком",
  ParcelDepartureFromCarrier: "Заказ везут на таможню в стране отправления",
  ArrivedToOutwardExchangeOffice: "Заказ на экспортном таможенном оформлении",
  OutFromOutwardExchangeOffice: "Заказ покинул зону экспортного оформления",
  ArrivedAtDestinationCountry: "Заказ привезли в страну назначения",
  CustomsClearanceStarted: "Заказ передан на импортное оформление",
  CustomsClearanceInProcess: "Заказ проходит импортное оформление",
  CustomsClearanceCompleted: "Заказ выпущен импортной таможней",
  CustomsRefusedParcelRelease: "Импортная таможня задержала заказ",
  SentToSortingCenter: "Заказ отправили на сортировочный терминал",
  SentToSortingCentre: "Заказ отправили на сортировочный терминал",
  ReleasedFromSortingCenter: "Заказ покинул сортировочный терминал",
  ReleasedFromSortingCentre: "Заказ покинул сортировочный терминал",
  AwaitingRecipientCity: "Заказ ожидает отправки в город получателя",
  InTransitRecipientCity: "Заказ везут в город получателя",
  ParcelIsOnTheWay: "Заказ везут",
  SubmittedForCourierDelivery: "Заказ передали в курьерскую доставку",
  AvailableForPickup: "Заказ в пункте выдачи",
  PickedUpByTheCustomer: "Заказ получен в пункте выдачи",
  DeliveredByCourier: "Заказ успешно доставлен получателю",
  Received: "Заказ получен",
  Cancelled: "Заказ отменён",
  ReturnedToSender: "Заказ возвращён отправителю",
  Returned: "Заказ возвращён",
};

const STAGE_STATUS = {
  registered: "created",
  accepted: "accepted",
  in_transit: "in_transit",
  customs: "in_transit",
  out_for_delivery: "out_for_delivery",
  ready_for_pickup: "ready_for_pickup",
  delivered: "delivered",
  returned: "returned",
  exception: "failed",
};

/** Приводит 13/15-значный posting к формату гостевого трекера. */
export function ozonPosting(raw) {
  const digits = String(raw || "").replace(/[\s-]/g, "");
  if (!/^\d{13}$/.test(digits) && !/^\d{15}$/.test(digits)) return null;
  return `${digits.slice(0, -5)}-${digits.slice(-5, -1)}-${digits.slice(-1)}`;
}

function stageFor(code) {
  if (!code) return null;
  if (CODE_STAGE[code]) return CODE_STAGE[code];
  if (/^Received|Delivered|PickedUp/i.test(code)) return "delivered";
  if (/Cancel|Refus|Fail|Lost/i.test(code)) return "exception";
  if (/Return/i.test(code)) return "returned";
  if (/Available|ReadyForPickup|PickUp/i.test(code)) return "ready_for_pickup";
  if (/Courier|OutForDelivery/i.test(code)) return "out_for_delivery";
  if (/Customs/i.test(code)) return "customs";
  if (/Sorting|Transit|OnTheWay|Sent|Released|City|WayTo/i.test(code)) return "in_transit";
  if (/Created|Transferring/i.test(code)) return "registered";
  return null;
}

/** Чистый парсер ответа BFF (без сети) — удобно тестировать. */
export function parseOzon(payload, number) {
  if (!payload || typeof payload !== "object") {
    return { found: false, events: [], status: "unknown", statusText: null };
  }

  const rawItems = Array.isArray(payload.items) ? payload.items : [];
  const deliveryType = String(payload.deliveryType || "");
  const pickup = deliveryType === "PVZ" || deliveryType === "Post" ||
    rawItems.some((it) => it?.event === "AvailableForPickup");

  const events = [];
  for (const item of rawItems) {
    const code = item?.event;
    if (typeof code !== "string" || !code || PLACEHOLDERS.has(code)) continue;

    const stage = stageFor(code);
    let status = stage ? STAGE_STATUS[stage] || "in_transit" : "unknown";
    // Received у ПВЗ/почты — это «получено в пункте», у курьера — «доставлено».
    if (code === "Received" && !pickup) status = "delivered";

    events.push({
      at: item?.moment || null,
      status,
      code,
      title: CODE_TEXT[code] || code,
      location: null,
      raw: item,
    });
  }

  if (events.length === 0) {
    return { found: false, events: [], status: "unknown", statusText: null };
  }

  // Последнее по времени событие — текущий статус.
  const sorted = [...events].sort((a, b) => {
    if (!a.at && !b.at) return 0;
    if (!a.at) return 1;
    if (!b.at) return -1;
    return new Date(a.at) - new Date(b.at);
  });
  const latest = sorted[sorted.length - 1];

  return {
    found: true,
    events,
    status: latest.status,
    statusText: latest.title,
    eta: payload.deliveryDateEnd || payload.deliveryDateBegin || null,
    deliveryType: deliveryType || null,
    pickup,
  };
}

async function fetchOzon(posting) {
  const apiUrl = `${BFF}/${encodeURIComponent(posting)}`;
  const res = await fetchInSession({
    origin: ORIGIN,
    apiUrl,
    timeoutMs: Math.max(config.requestTimeoutMs, 30000),
  });

  if (res.status === 404) {
    let message = null;
    try {
      message = JSON.parse(res.text)?.message;
    } catch {
      // ignore
    }
    throw notFound(message || "Ozon не нашёл отправление с таким номером.");
  }

  if (res.status === 307 || res.status === 403 || res.status === 498 || res.status === 0) {
    throw upstream(
      "Ozon не принимает автоматические запросы с этого сервера. Проверьте номер на сайте Ozon — ссылка ниже.",
      {
        status: res.status,
        body: String(res.text || "").slice(0, 200),
        site: "https://tracking.ozon.ru",
      },
    );
  }

  if (res.status !== 200) {
    throw upstream("Ozon: трекер вернул ошибку", {
      status: res.status,
      body: String(res.text || "").slice(0, 200),
      site: "https://tracking.ozon.ru",
    });
  }

  try {
    return JSON.parse(res.text);
  } catch {
    throw upstream("Ozon: трекер вернул не JSON", { body: String(res.text || "").slice(0, 200) });
  }
}

export const ozon = {
  id: "ozon",
  name: "Ozon",
  site: "https://tracking.ozon.ru",
  modes: ["browser"],
  configured: () => true,
  hint:
    "Публичный гостевой трекер Ozon. Нужен номер отправления (posting) из 13 или 15 цифр. " +
    "Требуется Playwright: npm run install:browser.",

  async track(number) {
    const posting = ozonPosting(number);
    if (!posting) {
      throw invalidNumber(
        "Ozon: это номер заказа, а трекеру Ozon нужен номер отправления (13 или 15 цифр). " +
          "Его показывает приложение Ozon: заказ → «Отследить» → «Трек-номер».",
      );
    }

    const payload = await fetchOzon(posting);
    const parsed = parseOzon(payload, posting);

    if (!parsed.found) {
      throw notFound("Ozon пока не вернул события по этому отправлению.");
    }

    const data = finalize({
      carrier: "ozon",
      carrierName: "Ozon",
      number: posting,
      events: parsed.events,
      eta: parsed.eta,
      raw: {
        deliveryType: parsed.deliveryType,
        pickup: parsed.pickup,
        deliveryDateBegin: payload.deliveryDateBegin || null,
        deliveryDateEnd: payload.deliveryDateEnd || null,
      },
    });

    data.source = "ozon-public";
    data.sourceStatus = parsed.statusText;
    data.trackingState = data.status === "delivered" ? "delivered" : "active";
    return data;
  },
};
