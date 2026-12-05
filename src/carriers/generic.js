import { config } from "../config.js";
import { request } from "../lib/http.js";
import { invalidNumber, upstream, notFound } from "../lib/errors.js";
import { normalizeGeneric } from "../lib/normalize.js";

/**
 * Конфигурируемый адаптер из GENERIC_CARRIERS.
 * Позволяет подключить любой источник, отдающий JSON, без правки кода.
 */
function buildAdapter(spec) {
  return {
    id: String(spec.id).toLowerCase(),
    name: spec.name || spec.id,
    site: spec.site || null,
    modes: ["api"],
    configured: () => true,
    hint: "GENERIC_CARRIERS: проверьте url/headers/eventsPath/map.",
    isGeneric: true,
    spec,

    async track(number) {
      if (!/^[A-Za-z0-9-]{6,40}$/.test(number)) throw invalidNumber("Некорректный номер отправления.");

      const url = spec.url.replace("{number}", encodeURIComponent(number));
      const res = await request(url, {
        method: spec.method || "GET",
        headers: { Accept: "application/json", ...(spec.headers || {}) },
        body: spec.body ? spec.body.replace("{number}", number) : undefined,
        timeoutMs: config.requestTimeoutMs,
      });

      if (res.status === 404) throw notFound(`${this.name}: отправление не найдено.`);
      if (!res.ok || !res.json) {
        throw upstream(`${this.name} вернул ошибку`, { status: res.status, body: res.text.slice(0, 300) });
      }

      return normalizeGeneric(
        this.id,
        this.name,
        number,
        res.json,
        spec.eventsPath,
        spec.map || {},
      );
    },
  };
}

export const genericAdapters = config.generic.map(buildAdapter);
