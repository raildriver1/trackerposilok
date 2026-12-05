import { config } from "../config.js";
import { request } from "../lib/http.js";
import { finalize } from "../lib/normalize.js";
import { invalidNumber, notConfigured, notFound, upstream } from "../lib/errors.js";

/**
 * Wildberries НЕ отдаёт публичный трекинг по номеру заказа: статусы лежат в
 * `wbx-status-tracker.wildberries.ru/api/v5/statuses` и требуют авторизации
 * покупателя (Bearer-токен из localStorage `wbx__tokenData` + номер шарда из
 * этого же JWT). Без входа аккаунта API отвечает `result:41`.
 *
 * Поэтому адаптер работает в режиме «подключённый аккаунт»:
 *   WB_TOKEN  — JWT покупателя (Authorization: Bearer …)
 *   WB_SHARD  — необязательно; по умолчанию берётся из поля shard_key токена
 *
 * Публичной страницы `wildberries.ru/tracking` больше нет (редиректит на
 * главную), поэтому прежний браузерный скрейп удалён как нерабочий.
 */

const STATUS_RULES = [
  [/доставлен|вручен|получен|выдан/i, "delivered"],
  [/возврат/i, "returned"],
  [/отмен|отказ|неудач|утрат|брак/i, "failed"],
  [/готов к получению|приходите за товаром|можно забрать|ожидает в пункте|прибыл в пункт|в пункте выдачи/i, "ready_for_pickup"],
  [/курьер|доставка к клиенту|везёт/i, "out_for_delivery"],
  [/в пути|транзит|передан|отправлен|прибыл|сортиров|перемещ/i, "in_transit"],
  [/принят|создан|оформлен|собран|ожидает/i, "accepted"],
];

function statusFromText(text) {
  const s = String(text || "");
  for (const [re, status] of STATUS_RULES) if (re.test(s)) return status;
  return "unknown";
}

function shardFromToken(token) {
  try {
    const part = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    const payload = JSON.parse(Buffer.from(part, "base64").toString("utf8"));
    return payload?.shard_key ?? null;
  } catch {
    return null;
  }
}

/** Чистый парсер ответа wbx-status-tracker — для тестов. */
export function parseWildberries(payload, number) {
  // Ответ: [ [ { rid, date (наносекунды), status_name, place_name, is_final }, … ], … ]
  const groups = Array.isArray(payload) ? payload : [];
  const events = [];

  for (const list of groups) {
    for (const s of Array.isArray(list) ? list : []) {
      const ns = s?.date;
      const at = ns ? new Date(Number(String(ns).slice(0, 13))).toISOString() : null;
      events.push({
        at,
        status: statusFromText(s?.status_name),
        code: null,
        title: s?.status_name ? String(s.status_name).trim() : null,
        location: s?.place_name ? String(s.place_name).trim() : null,
        raw: s,
      });
    }
  }

  if (events.length === 0) {
    return { found: false, events: [], status: "unknown", statusText: null };
  }

  const sorted = [...events].sort((a, b) => {
    if (!a.at && !b.at) return 0;
    if (!a.at) return 1;
    if (!b.at) return -1;
    return new Date(a.at) - new Date(b.at);
  });
  const latest = sorted[sorted.length - 1];
  return { found: true, events, status: latest.status, statusText: latest.title };
}

export const wildberries = {
  id: "wildberries",
  name: "Wildberries",
  site: "https://www.wildberries.ru",
  modes: ["api"],
  configured: () => Boolean(config.wildberries.token),
  hint:
    "WB не даёт трекинг без входа в аккаунт. Нужен WB_TOKEN (JWT из localStorage " +
    "wbx__tokenData) и WB_SHARD. Публичного трекинга по номеру заказа нет.",

  async track(number) {
    if (!this.configured()) throw notConfigured("Wildberries (нужен вход в аккаунт WB)");
    if (!/^[A-Za-z0-9-]{6,40}$/.test(number)) throw invalidNumber("Похоже, номер Wildberries некорректен.");

    const shard = config.wildberries.shard || shardFromToken(config.wildberries.token);
    if (!shard) throw upstream("Wildberries: в токене нет shard_key, задайте WB_SHARD.");

    const url = `https://wbx-status-tracker.wildberries.ru/api/v5/statuses?shard=${encodeURIComponent(shard)}&lang=ru`;
    const res = await request(url, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        Authorization: `Bearer ${config.wildberries.token}`,
      },
      body: JSON.stringify({ ids: [number] }),
      timeoutMs: config.requestTimeoutMs,
      retries: 1,
    });

    if (res.status === 401 || res.status === 403) {
      throw notConfigured("Wildberries (токен устарел — обновите WB_TOKEN)");
    }
    if (!res.ok) throw upstream("Wildberries: трекер вернул ошибку", { status: res.status });

    let payload;
    try {
      payload = JSON.parse(res.text);
    } catch {
      throw upstream("Wildberries: трекер вернул не JSON");
    }

    // result:41 — заказ не найден или нет доступа.
    if (payload && !Array.isArray(payload) && payload.result) {
      throw notFound("Wildberries не нашёл заказ с таким номером.");
    }

    const parsed = parseWildberries(payload, number);
    if (!parsed.found) throw notFound("Wildberries пока не вернул статусы по этому заказу.");

    const data = finalize({
      carrier: "wildberries",
      carrierName: "Wildberries",
      number,
      events: parsed.events,
      raw: payload,
    });

    data.source = "wildberries-account";
    data.sourceStatus = parsed.statusText;
    data.trackingState = data.status === "delivered" ? "delivered" : "active";
    return data;
  },
};
