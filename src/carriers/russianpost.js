import { config } from "../config.js";
import { request } from "../lib/http.js";
import { notConfigured, notFound, upstream, invalidNumber } from "../lib/errors.js";
import { normalizeRussianPost } from "../lib/normalize.js";

function basicAuth(login, password) {
  return Buffer.from(`${login}:${password}`).toString("base64");
}

export const russianpost = {
  id: "russianpost",
  name: "Почта России",
  site: "https://www.pochta.ru/tracking",
  modes: ["api"],
  configured: () => Boolean(config.russianpost.token),
  hint: "Заполните RP_TOKEN (и RP_LOGIN/RP_PASSWORD для X-User-Authorization). Регистрация: otpravka.pochta.ru.",

  async track(number) {
    if (!this.configured()) throw notConfigured(this.name);
    if (!/^[A-Za-z0-9-]{6,40}$/.test(number)) throw invalidNumber("Похоже, номер Почты России некорректен.");

    const headers = {
      Authorization: `AccessToken ${config.russianpost.token}`,
      Accept: "application/json;charset=UTF-8",
    };
    if (config.russianpost.login && config.russianpost.password) {
      headers["X-User-Authorization"] = `Basic ${basicAuth(config.russianpost.login, config.russianpost.password)}`;
    }

    const url = `${config.russianpost.base}/1.0/rtm/${encodeURIComponent(number)}`;
    const res = await request(url, { headers, timeoutMs: config.requestTimeoutMs });

    if (res.status === 401 || res.status === 403) {
      throw upstream("Почта России: токен отклонён, проверьте RP_TOKEN / RP_LOGIN / RP_PASSWORD", {
        status: res.status,
      });
    }
    if (res.status === 404) throw notFound("Почта России не нашла отправление с таким номером.");
    if (!res.ok) {
      throw upstream("Почта России вернула ошибку", { status: res.status, body: res.text.slice(0, 300) });
    }

    const data = res.json ?? res.text;
    const ops = Array.isArray(data) ? data : data?.operations || [];
    if (!ops.length) throw notFound("Почта России: по номеру пока нет событий.");

    return normalizeRussianPost({ ...(Array.isArray(data) ? { operations: data } : data), barcode: number });
  },
};
