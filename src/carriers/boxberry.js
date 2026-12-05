import { config } from "../config.js";
import { request } from "../lib/http.js";
import { notConfigured, notFound, upstream, invalidNumber } from "../lib/errors.js";
import { normalizeBoxberry } from "../lib/normalize.js";

export const boxberry = {
  id: "boxberry",
  name: "Boxberry",
  site: "https://boxberry.ru/tracking",
  modes: ["api"],
  configured: () => Boolean(config.boxberry.token),
  hint: "Заполните BOXBERRY_TOKEN (account.boxberry.ru → API).",

  async track(number) {
    if (!this.configured()) throw notConfigured(this.name);
    if (!/^[A-Za-z0-9-]{6,40}$/.test(number)) throw invalidNumber("Похоже, номер Boxberry некорректен.");

    const url =
      `${config.boxberry.base}?method=ListStatuses` +
      `&token=${encodeURIComponent(config.boxberry.token)}` +
      `&orders=${encodeURIComponent(number)}`;

    const res = await request(url, {
      headers: { Accept: "application/json" },
      timeoutMs: config.requestTimeoutMs,
    });

    if (!res.ok) {
      throw upstream("Boxberry вернул ошибку", { status: res.status, body: res.text.slice(0, 300) });
    }

    const data = res.json;
    if (data && !Array.isArray(data) && data.err) {
      if (/заблокирован|токен|token/i.test(String(data.err))) {
        throw upstream(`Boxberry: ${data.err}`, { status: 401 });
      }
      throw notFound(`Boxberry: ${data.err}`);
    }
    if (!Array.isArray(data) || data.length === 0) {
      throw notFound("Boxberry не нашёл отправление с таким номером.");
    }

    return normalizeBoxberry(data, number);
  },
};
