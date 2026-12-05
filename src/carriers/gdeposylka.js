import { config } from "../config.js";
import { request } from "../lib/http.js";
import { captchaRequired, invalidNumber, notFound, unsupported, upstream } from "../lib/errors.js";
import { finalize } from "../lib/normalize.js";
import { detectCarrier } from "../lib/detect.js";

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";

/**
 * Предохранитель: если ГдеПосылка показала капчу, не долбим её повторно
 * с каждого запроса (иначе IP «залипает» и капча возвращается дольше).
 */
const BLOCK_MS = 15 * 60_000;
let blockedUntil = 0;

export function gdeposylkaBlockedForMs() {
  return Math.max(0, blockedUntil - Date.now());
}

export function resetGdeposylkaBlock() {
  blockedUntil = 0;
}

function blockGdeposylka() {
  blockedUntil = Date.now() + BLOCK_MS;
}

const CAPTCHA_MESSAGE =
  "Источник истории временно ограничил автоматические запросы. Проверка Почты России работает, повторите позже.";

const SLUG_BY_ID = {
  russianpost: "russian-post",
  cdek: "cdek",
  boxberry: "boxberry",
  dpd: "dpd",
  "5post": "5post",
  ozon: "ozon",
  wildberries: "wildberries",
  yandexmarket: "yandex",
};

const CARRIER_MAP = {
  "russian-post": { id: "russianpost", name: "Почта России" },
  cdek: { id: "cdek", name: "СДЭК" },
  boxberry: { id: "boxberry", name: "Boxberry" },
  dpd: { id: "dpd", name: "DPD" },
  "dpd-ru": { id: "dpd", name: "DPD" },
  "5post": { id: "5post", name: "5Post" },
  ozon: { id: "ozon", name: "Ozon" },
  wildberries: { id: "wildberries", name: "Wildberries" },
  yandex: { id: "yandexmarket", name: "Яндекс Маркет" },
};

const STATUS_RULES = [
  [/информация о посылке|ожидает отправки|зарегистр/i, "accepted"],
  [/доставлен|вручен|выдан/i, "delivered"],
  [/возврат|возвращ/i, "returned"],
  [/неудач|отказ|утрат|не найден|не доставлен/i, "failed"],
  [/курьер|доставка/i, "out_for_delivery"],
  [/в пути|прибыл|покинул|передан|отправлен|сортиров|досыл/i, "in_transit"],
  [/принят/i, "accepted"],
];

function statusFrom(text) {
  for (const [re, status] of STATUS_RULES) if (re.test(text)) return status;
  return "unknown";
}

function stripHtml(s) {
  return String(s || "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#039;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

/** Экспортируется отдельно, чтобы покрыть парсер тестом без сети. */
export function parseGdeposylka(html, number) {
  const courierSlug =
    html.match(/\/courier\/([a-z0-9-]+)\/tracking\//)?.[1] ||
    html.match(/\/courier\/([a-z0-9-]+)"/)?.[1] ||
    null;

  const courierName =
    html.match(/<a href="\/courier\/([a-z0-9-]+)"[\s\S]*?<span itemprop="name">([^<]+)<\/span>/)?.[2] || null;

  const events = [];
  const re =
    /<time class="datetime2" datetime="([^"]+)">[\s\S]*?<strong class="checkpoint-status">([\s\S]*?)<\/strong>\s*<em class="text-muted">([\s\S]*?)<\/em>/g;
  let m;
  while ((m = re.exec(html))) {
    const title = stripHtml(m[2]);
    const location = stripHtml(m[3]);
    events.push({
      at: m[1],
      status: statusFrom(title),
      code: null,
      title,
      location: location || null,
      raw: null,
    });
  }

  const headerMatch = html.match(/<div class="status">[\s\S]*?<p class="title">([\s\S]*?)<\/p>/);
  const header = headerMatch ? stripHtml(headerMatch[1]) : null;

  const notFound = /не найден|не удалось найти|нет данных/i.test(html) && events.length === 0;
  const captcha = /не робот|recaptcha|hcaptcha|капч/i.test(html) && events.length === 0;

  return {
    courierSlug,
    courierName,
    header,
    events,
    captcha,
    found: !notFound && !captcha && (events.length > 0 || Boolean(header)),
  };
}

export function mapGdeposylkaCarrier(slug, fallbackName) {
  return CARRIER_MAP[slug] || { id: "gdeposylka", name: fallbackName || "ГдеПосылка" };
}

function buildResult(slug, fallbackName, number, parsed) {
  const target = mapGdeposylkaCarrier(slug, fallbackName);
  const data = finalize({
    carrier: target.id,
    carrierName: target.name,
    number,
    events: parsed.events,
    raw: {
      source: "gdeposylka",
      courierSlug: slug,
      courierName: parsed.courierName,
      header: parsed.header,
    },
  });
  data.aggregator = "gdeposylka";
  data.detectedCarrier = { id: target.id, name: target.name, slug };
  return data;
}

async function getResultPage(slug, number) {
  const url = `https://gdeposylka.ru/courier/${slug}/tracking/${encodeURIComponent(number)}`;
  const res = await request(url, {
    headers: { Accept: "text/html,application/xhtml+xml", "Accept-Language": "ru-RU,ru;q=0.9", Referer: "https://gdeposylka.ru/", "User-Agent": UA },
    timeoutMs: config.requestTimeoutMs,
    retries: 1,
  });
  if (res.status === 404) return { status: 404, parsed: parseGdeposylka(res.text, number) };
  if (!res.ok) throw upstream("ГдеПосылка вернула ошибку", { status: res.status, body: res.text.slice(0, 200) });
  return { status: res.status, parsed: parseGdeposylka(res.text, number) };
}

/**
 * ГдеПосылка: только прямой GET страницы результата по известному slug.
 * POST публичной формы (/form) сознательно не используется: он почти сразу
 * выдаёт капчу «не робот» и блокирует IP, из-за чего потом перестаёт
 * работать и безобидный GET.
 */
export async function fetchGdeposylka(number, carrierId) {
  if (gdeposylkaBlockedForMs() > 0) {
    throw captchaRequired(CAPTCHA_MESSAGE);
  }

  const knownId = carrierId || detectCarrier(number);
  const slug = knownId ? SLUG_BY_ID[knownId] : null;

  if (!slug) {
    throw unsupported(
      `Не удалось определить службу доставки по номеру «${number}». Выберите службу вручную или проверьте номер.`,
    );
  }

  const { status, parsed } = await getResultPage(slug, number);
  if (status !== 404 && parsed.found) {
    return buildResult(slug, null, number, parsed);
  }
  if (status === 200 && parsed.captcha) {
    blockGdeposylka();
    throw captchaRequired(CAPTCHA_MESSAGE);
  }
  if (parsed.captcha) {
    blockGdeposylka();
    throw captchaRequired(CAPTCHA_MESSAGE);
  }
  throw notFound("ГдеПосылка не нашла отправление с таким номером.");
}

export const gdeposylka = {
  id: "gdeposylka",
  name: "ГдеПосылка (агрегатор)",
  site: "https://gdeposylka.ru",
  modes: ["public"],
  configured: () => true,
  hint: "Работает без ключа: прямой GET страницы результата по slug. Перевозчик должен определяться по формату номера.",

  async track(number) {
    if (!/^[A-Za-z0-9-]{6,40}$/.test(number)) throw invalidNumber("Похоже, номер некорректен.");
    return fetchGdeposylka(number);
  },
};
