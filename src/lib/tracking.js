import { getCarrier, resolveTarget } from "../carriers/index.js";
import { AppError } from "./errors.js";

/**
 * Проверяет отправление через адаптер перевозчика.
 * Не пишет в HTTP-ответ: возвращает { data, cached }, чтобы один и тот же
 * код использовали и публичный API, и страница оплаченной проверки.
 */
export async function trackNumber({ carrier = "auto", number, cache, cacheable = true }) {
  const target = resolveTarget(carrier, number);

  const runAdapter = async (adapter, num) => {
    const key = `${adapter.id}:${num}`;
    if (cacheable && cache) {
      const hit = cache.get(key);
      if (hit) return { data: hit, cached: true };
    }
    const data = await adapter.track(num);
    if (cache) cache.set(key, data);
    return { data, cached: false };
  };

  // Международные номера формата UPU (RA…RU, LP…): Почта России их не всегда
  // трекает, но Cainiao (AliExpress) — часто да. Если у Почты нет данных и
  // суффикс не «RU», добираем историю из Cainiao.
  const isInternationalUpu = /^[A-Z]{2}\d{9}[A-Z]{2}$/i.test(target.number);
  const looksLikeRussian = /RU$/i.test(target.number);

  if (
    String(carrier || "auto").toLowerCase() === "auto" &&
    ["russianpost", "russianpost-public"].includes(target.adapter.id) &&
    isInternationalUpu &&
    !looksLikeRussian
  ) {
    let primaryData = null;
    let primaryErr = null;
    try {
      primaryData = (await runAdapter(target.adapter, target.number)).data;
    } catch (e) {
      primaryErr = e;
    }

    if (primaryData?.events?.length) {
      return { data: { ...primaryData, cached: false }, cached: false };
    }

    const cainiaoAdapter = getCarrier("cainiao");
    if (cainiaoAdapter) {
      try {
        const cn = (await runAdapter(cainiaoAdapter, target.number)).data;
        if (cn?.events?.length) return { data: { ...cn, cached: false }, cached: false };
      } catch {
        // Cainiao — необязательный фолбэк: его ошибку не пробрасываем.
      }
    }

    if (primaryData) return { data: { ...primaryData, cached: false }, cached: false };
    throw primaryErr || new AppError("not_found", "Не удалось найти отправление с таким номером.", 404);
  }

  return runAdapter(target.adapter, target.number);
}
