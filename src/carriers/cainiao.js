import { config } from "../config.js";
import { request } from "../lib/http.js";
import { invalidNumber, notFound, upstream } from "../lib/errors.js";
import { finalize } from "../lib/normalize.js";

/**
 * Cainiao Global (AliExpress) — публичный JSON-API, ключ и браузер НЕ нужны.
 *
 *   GET https://global.cainiao.com/global/detail.json
 *       ?mailNos=<номер>&lang=ru&language=ru
 *
 * Проверено вживую (2026): 200 OK, ~200–500 мс, реальная история доставки.
 * Ответ: { success: true, module: [ { mailNo, status, statusDesc, realMailNo,
 *   originCountry, destCountry, destCpInfo:{cpName}, detailList: [ {
 *     time (мс), timeStr, desc (англ.), standerdDesc (локализовано),
 *     descTitle, timeZone, actionCode, group:{ nodeCode, nodeDesc } } ] } ] }
 *
 * Для неизвестного номера: success=true и пустой detailList. Если Cainiao
 * переупаковал посылку (realMailNo = «Latest Tracking Number: <новый>»),
 * запрос повторяется по новому номеру.
 */

const BASE = () =>
  config.cainiao.base || "https://global.cainiao.com/global/detail.json";

/** Статус события по actionCode/nodeCode/тексту. */
function statusFromItem(item) {
  const code = String(item?.actionCode || "");
  const node = String(item?.group?.nodeCode || "");
  const text = `${item?.standerdDesc || ""} ${item?.desc || ""} ${item?.group?.nodeDesc || ""}`;

  if (/GTMS_SIGNED/i.test(code) || /AE_GROUP_DELIVERED/i.test(node)) return "delivered";
  if (/RETURN|REFUS/i.test(code) || /AE_GROUP_RETURN/i.test(node) || /возврат|return to sender/i.test(text)) {
    return "returned";
  }
  if (/AE_GROUP_STA_SIGNED/i.test(node) || /GTMS_STA_SIGNED/i.test(code) || /pick-up|pick up|прибыл в пункт|ожидает получен|awaiting for you/i.test(text)) {
    return "ready_for_pickup";
  }
  if (/CANCEL|FAIL|LOST|EXCEPT/i.test(code) || /отмен|неудач|утрат|аннулир|cancelled|cannot be delivered/i.test(text)) {
    return "failed";
  }
  if (/AE_GROUP_DELIVERING/i.test(node) || /out for delivery|delivering|курьер|в доставке/i.test(text)) {
    return "out_for_delivery";
  }
  if (
    /TRANSIT|DEPART|ARRIV|SHIP|ROUTE|SORT|FORWARD|CUSTOMS|DESPATCH/i.test(code) ||
    /in transit|transit|departed|arrived|в пути|отправлен|передан|сортиров|таможн|прибыл/i.test(text)
  ) {
    return "in_transit";
  }
  if (/PU_PICKUP_SUCCESS|ACCEPT|RECEIV|принят|received by logistics|picked up/i.test(code + " " + text)) {
    return "accepted";
  }
  return "unknown";
}

function eventOf(item) {
  const status = statusFromItem(item);
  return {
    at: item?.time ? new Date(Number(item.time)).toISOString() : item?.timeStr || null,
    status,
    code: item?.actionCode || item?.group?.nodeCode || null,
    title: item?.standerdDesc || item?.desc || item?.group?.nodeDesc || null,
    location: null,
    raw: item,
  };
}

function extractRealMailNo(module) {
  const raw = module?.realMailNo || "";
  const m = String(raw).match(/\b([A-Z0-9]{9,})\b/);
  return m ? m[1] : null;
}

/** Разбор ответа Cainiao — экспортируется для тестов. */
export function parseCainiao(payload, number) {
  const module = Array.isArray(payload?.module) ? payload.module[0] : null;
  if (!module) {
    return { found: false, events: [], status: "unknown", statusDesc: null, realMailNo: null, carrierName: null };
  }

  const items = Array.isArray(module.detailList) ? module.detailList : [];
  const events = items.map(eventOf);

  // API отдаёт события от новых к старым — приводим к возрастанию,
  // чтобы «последнее» событие и статус считались стабильно.
  events.sort((a, b) => {
    if (!a.at && !b.at) return 0;
    if (!a.at) return 1;
    if (!b.at) return -1;
    return new Date(a.at) - new Date(b.at);
  });

  const moduleStatus =
    /DELIVERED/i.test(module.status || "") ? "delivered" : null;

  return {
    found: events.length > 0,
    events,
    status: moduleStatus || (events.length ? events[events.length - 1].status : "unknown"),
    statusDesc: module.statusDesc || null,
    realMailNo: extractRealMailNo(module),
    carrierName: module.destCpInfo?.cpName || null,
    mailNo: module.mailNo || number,
    originCountry: module.originCountry || null,
    destCountry: module.destCountry || null,
  };
}

async function fetchDetail(number) {
  const url = `${BASE()}?${new URLSearchParams({ mailNos: number, lang: "ru", language: "ru" }).toString()}`;
  const res = await request(url, {
    headers: { Accept: "application/json" },
    timeoutMs: config.requestTimeoutMs,
    retries: 1,
  });

  if (!res.ok) {
    throw upstream("Cainiao вернул ошибку", { status: res.status, body: String(res.text).slice(0, 200) });
  }

  try {
    return JSON.parse(res.text);
  } catch {
    throw upstream("Cainiao вернул не JSON", { body: String(res.text).slice(0, 200) });
  }
}

async function trackCainiao(number) {
  if (!/^[A-Za-z0-9][A-Za-z0-9-]{5,39}$/.test(number)) throw invalidNumber("Похоже, номер Cainiao/AliExpress некорректен.");

  let payload = await fetchDetail(number);
  let parsed = parseCainiao(payload, number);

  // Cainiao переупаковал посылку — добираем события по актуальному номеру.
  if (!parsed.found && parsed.realMailNo && parsed.realMailNo !== number) {
    payload = await fetchDetail(parsed.realMailNo);
    const second = parseCainiao(payload, number);
    if (second.found) {
      second.realMailNo = parsed.realMailNo;
      parsed = second;
    }
  }

  if (!parsed.found) {
    throw notFound("Cainiao: по этому номеру нет событий. Проверьте номер или подождите, пока посылка принята.");
  }

  const data = finalize({
    carrier: "cainiao",
    carrierName: "Cainiao / AliExpress",
    number,
    events: parsed.events,
    raw: payload,
  });

  data.source = "cainiao-global";
  data.sourceStatus = parsed.statusDesc;
  data.delivery = parsed.carrierName;
  data.realMailNo = parsed.realMailNo && parsed.realMailNo !== number ? parsed.realMailNo : null;
  data.trackingState = data.status === "delivered" ? "delivered" : "active";
  return data;
}

function makeCainiao({ id, name }) {
  return {
    id,
    name,
    site: "https://global.cainiao.com/",
    modes: ["public"],
    configured: () => true,
    hint:
      "Публичный трекинг Cainiao без ключей: номер LP…/YT…/CN… и подобные (стандартная доставка " +
      "AliExpress). Локализованные статусы, история доставки до вручения.",
    async track(number) {
      return trackCainiao(number);
    },
  };
}

export const cainiao = makeCainiao({ id: "cainiao", name: "Cainiao (AliExpress Global)" });
export const aliexpress = makeCainiao({ id: "aliexpress", name: "AliExpress (через Cainiao)" });
