import { config } from "../config.js";
import { request } from "../lib/http.js";
import { notConfigured, notFound, upstream, invalidNumber } from "../lib/errors.js";
import { normalizeCdek } from "../lib/normalize.js";

let tokenCache = { token: null, expiresAt: 0 };

function baseUrl() {
  return config.cdek.sandbox ? "https://api.edu.cdek.ru" : "https://api.cdek.ru";
}

async function getToken() {
  if (tokenCache.token && Date.now() < tokenCache.expiresAt) return tokenCache.token;

  const body = new URLSearchParams({
    grant_type: "client_credentials",
    client_id: config.cdek.clientId,
    client_secret: config.cdek.clientSecret,
  }).toString();

  const res = await request(`${baseUrl()}/v2/oauth/token?parameters`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json",
    },
    body,
    timeoutMs: config.requestTimeoutMs,
  });

  if (!res.ok || !res.json?.access_token) {
    throw upstream("СДЭК: не удалось получить OAuth-токен", {
      status: res.status,
      body: res.text.slice(0, 300),
    });
  }

  const ttl = Number(res.json.expires_in) || 3600;
  tokenCache = {
    token: res.json.access_token,
    expiresAt: Date.now() + Math.max(60, ttl - 60) * 1000,
  };
  return tokenCache.token;
}

export const cdek = {
  id: "cdek",
  name: "СДЭК",
  site: "https://www.cdek.ru/ru/tracking",
  modes: ["api"],
  configured: () => Boolean(config.cdek.clientId && config.cdek.clientSecret),
  hint: "Заполните CDEK_CLIENT_ID и CDEK_CLIENT_SECRET (lk.cdek.ru → Интеграция).",

  async track(number) {
    if (!this.configured()) throw notConfigured(this.name);
    if (!/^[A-Za-z0-9-]{6,40}$/.test(number)) throw invalidNumber("Похоже, номер СДЭК некорректен.");

    const token = await getToken();
    const isIm = /^IM/i.test(number);
    const param = isIm ? "im_number" : "cdek_number";
    const url = `${baseUrl()}/v2/orders?${param}=${encodeURIComponent(number)}`;

    const res = await request(url, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/json",
      },
      timeoutMs: config.requestTimeoutMs,
    });

    if (res.status === 401) {
      tokenCache = { token: null, expiresAt: 0 };
      throw upstream("СДЭК: токен отклонён, проверьте ключи API", { status: 401 });
    }
    if (res.status === 404 || res.status === 400) {
      throw notFound("СДЭК не нашёл заказ с таким номером.");
    }
    if (!res.ok || !res.json) {
      throw upstream("СДЭК вернул ошибку", { status: res.status, body: res.text.slice(0, 300) });
    }

    const entity = res.json.entity || res.json;
    if (!entity) throw notFound("СДЭК: пустой ответ по заказу.");

    return normalizeCdek(entity);
  },
};
