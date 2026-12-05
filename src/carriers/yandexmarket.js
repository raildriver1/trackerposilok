import { config } from "../config.js";
import { request } from "../lib/http.js";
import { notConfigured, notFound, upstream, unsupported } from "../lib/errors.js";
import { finalize } from "../lib/normalize.js";

export const yandexmarket = {
  id: "yandexmarket",
  name: "Яндекс Маркет",
  site: "https://market.yandex.ru",
  modes: ["api"],
  configured: () => Boolean(config.yandexmarket.apiKey && config.yandexmarket.campaignId),
  hint:
    "Гостевого трекинга у Яндекс Маркета нет: статус заказа виден только в аккаунте покупателя " +
    "или через Partner API продавца — нужны YM_API_KEY и YM_CAMPAIGN_ID (partner.market.yandex.ru).",

  async track(number) {
    if (!this.configured()) throw notConfigured(this.name);
    if (!/^[A-Za-z0-9-]{6,40}$/.test(number)) throw unsupported("Маркет: укажите номер заказа из кабинета.");

    const base = config.yandexmarket.base.replace(/\/$/, "");
    const campaign = encodeURIComponent(config.yandexmarket.campaignId);
    const orderId = encodeURIComponent(number);

    const res = await request(`${base}/campaigns/${campaign}/orders/${orderId}`, {
      headers: {
        "Api-Key": config.yandexmarket.apiKey,
        Accept: "application/json",
      },
      timeoutMs: config.requestTimeoutMs,
    });

    if (res.status === 401 || res.status === 403) {
      throw upstream("Яндекс Маркет: ключ API отклонён", { status: res.status });
    }
    if (res.status === 404) throw notFound("Яндекс Маркет не нашёл заказ с таким номером.");
    if (!res.ok || !res.json) {
      throw upstream("Яндекс Маркет вернул ошибку", { status: res.status, body: res.text.slice(0, 300) });
    }

    const order = res.json.order || res.json;
    const delivery = order.delivery || order.deliveryInfo || {};
    const trackingNumber = delivery.trackingNumber || order.trackingNumber || null;

    const statusMap = {
      PROCESSING: "accepted",
      DELIVERY: "in_transit",
      DELIVERED: "delivered",
      CANCELLED: "failed",
      RETURNED: "returned",
      PENDING: "created",
    };
    const rawStatus = String(order.status || "").toUpperCase();
    const status = statusMap[rawStatus] || "unknown";

    const at = order.statusUpdateDate || order.updateDate || order.createdAt || null;
    const events = at
      ? [
          {
            at,
            status,
            code: rawStatus || null,
            title: order.substatus || order.status || null,
            location: delivery.deliveryServiceId || null,
            raw: { status: order.status, substatus: order.substatus, trackingNumber },
          },
        ]
      : [];

    return finalize({
      carrier: "yandexmarket",
      carrierName: "Яндекс Маркет",
      number,
      events,
      eta: delivery.estimatedDeliveryDate || delivery.deliveryDate || null,
      raw: order,
    });
  },
};
