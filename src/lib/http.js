import { AppError } from "./errors.js";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * HTTP-запрос с таймаутом, ретраями и мягким разбором JSON.
 * @returns {Promise<{status:number, ok:boolean, headers:Headers, text:string, json:any}>}
 */
export async function request(
  url,
  {
    method = "GET",
    headers = {},
    body,
    timeoutMs = 15000,
    retries = 2,
    retryDelayMs = 400,
    retryOn = [408, 425, 429, 500, 502, 503, 504],
  } = {},
) {
  let lastError;

  for (let attempt = 0; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const res = await fetch(url, {
        method,
        headers,
        body,
        signal: controller.signal,
        redirect: "follow",
      });
      clearTimeout(timer);

      const text = await res.text();
      let json = null;
      if (text) {
        try {
          json = JSON.parse(text);
        } catch {
          // не JSON — оставляем как текст
        }
      }

      if (retryOn.includes(res.status) && attempt < retries) {
        lastError = new AppError(
          "upstream_error",
          `Перевозчик ответил HTTP ${res.status}`,
          502,
          { status: res.status, body: text.slice(0, 500) },
        );
        await sleep(retryDelayMs * (attempt + 1));
        continue;
      }

      return { status: res.status, ok: res.ok, headers: res.headers, text, json };
    } catch (e) {
      clearTimeout(timer);
      lastError = e;
      if (attempt < retries) {
        await sleep(retryDelayMs * (attempt + 1));
        continue;
      }
    }
  }

  throw new AppError(
    "network_error",
    `Сетевая ошибка при обращении к перевозчику: ${lastError?.message || "unknown"}`,
    504,
  );
}
