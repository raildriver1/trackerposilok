import path from "node:path";

const str = (v, d = "") => (v == null || v === "" ? d : String(v));
const bool = (v, d = false) => (v == null || v === "" ? d : /^(1|true|yes|on)$/i.test(String(v)));
const num = (v, d) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : d;
};

function parseGeneric(raw) {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    console.warn("[config] GENERIC_CARRIERS: некорректный JSON, пропускаю");
    return [];
  }
}

export const config = {
  port: num(process.env.PORT, 8080),
  host: str(process.env.HOST, "0.0.0.0"),
  cacheTtlSec: num(process.env.CACHE_TTL_SEC, 300),
  requestTimeoutMs: num(process.env.REQUEST_TIMEOUT_MS, 15000),
  rateLimitPerMin: num(process.env.RATE_LIMIT_PER_MIN, 120),
  userAgent: str(process.env.USER_AGENT, "TrackingService/1.0"),

  // SOCKS/HTTP-прокси для браузерных адаптеров (Ozon/5Post).
  // Ozon отдаёт антибот-403 IP-адресам дата-центров (Германия), поэтому
  // реальный трекинг работает только через российский residential-прокси.
  // Формат: socks5://user:pass@host:port  или  http://host:port
  browserProxy: str(process.env.BROWSER_PROXY),

  cdek: {
    clientId: str(process.env.CDEK_CLIENT_ID),
    clientSecret: str(process.env.CDEK_CLIENT_SECRET),
    sandbox: bool(process.env.CDEK_SANDBOX, false),
  },

  russianpost: {
    token: str(process.env.RP_TOKEN),
    login: str(process.env.RP_LOGIN),
    password: str(process.env.RP_PASSWORD),
    base: "https://otpravka-api.pochta.ru",
    // Добирать полную историю из ГдеПосылки, когда публичный API даёт только 2 события
    enrich: bool(process.env.RP_PUBLIC_ENRICH, true),
  },

  boxberry: {
    token: str(process.env.BOXBERRY_TOKEN),
    base: "https://api.boxberry.ru/json.php",
  },

  ozon: {
    mode: str(process.env.OZON_MODE, "browser"),
    url: str(process.env.OZON_TRACK_URL, "https://tracking.ozon.ru/?track={number}"),
  },

  cainiao: {
    // Публичный трекинг Cainiao (AliExpress), ключи не нужны.
    base: str(process.env.CAINIAO_BASE, "https://global.cainiao.com/global/detail.json"),
  },

  wildberries: {
    // Публичного трекинга нет: нужен вход в аккаунт WB (JWT + shard).
    token: str(process.env.WB_TOKEN),
    shard: str(process.env.WB_SHARD),
  },

  yandexmarket: {
    mode: str(process.env.YM_MODE, "api"),
    apiKey: str(process.env.YM_API_KEY),
    campaignId: str(process.env.YM_CAMPAIGN_ID),
    base: "https://api.partner.market.yandex.ru",
  },

  trackgo: {
    apiKey: str(process.env.TRACKGO_API_KEY),
    base: str(process.env.TRACKGO_BASE, "https://tracking.trackgo.app"),
    language: str(process.env.TRACKGO_LANGUAGE, "ru"),
    // Обновления уже запрошенных треков у TrackGo бесплатны, но кэш источника ~3 часа.
    forceFresh: bool(process.env.TRACKGO_FRESH, false),
  },

  generic: parseGeneric(process.env.GENERIC_CARRIERS),

  // --- аккаунты, подписка, почта ---
  dataDir: str(process.env.DATA_DIR, path.resolve(process.cwd(), "var")),

  // Публичный адрес сайта: нужен для ссылок в письмах и return_url ЮKassa.
  publicBaseUrl: str(process.env.PUBLIC_BASE_URL, "").replace(/\/+$/, ""),

  mail: {
    host: str(process.env.SMTP_HOST),
    port: num(process.env.SMTP_PORT, 465),
    secure: bool(process.env.SMTP_SECURE, num(process.env.SMTP_PORT, 465) === 465),
    starttls: bool(process.env.SMTP_STARTTLS, true),
    user: str(process.env.SMTP_USER),
    pass: str(process.env.SMTP_PASS),
    from: str(process.env.MAIL_FROM),
    fromName: str(process.env.MAIL_FROM_NAME, "МояПосылка"),
  },

  yookassa: {
    shopId: str(process.env.YOOKASSA_SHOP_ID),
    secret: str(process.env.YOOKASSA_SECRET_KEY),
    apiBase: str(process.env.YOOKASSA_API_BASE, "https://api.yookassa.ru/v3"),
    priceRub: num(process.env.SUBSCRIPTION_PRICE_RUB, 299),
    // Проверять, что вебхук пришёл из сети ЮKassa (её IP опубликованы).
    checkIp: bool(process.env.YOOKASSA_CHECK_IP, true),
  },

  watcherEnabled: bool(process.env.WATCHER_ENABLED, true),

  legal: {
    fio: str(process.env.LEGAL_FIO, "Укажите ФИО"),
    inn: str(process.env.LEGAL_INN, "Укажите ИНН"),
    email: str(process.env.LEGAL_EMAIL, "support@xn----gtbcnlbesfjqhefv9jm.online"),
  },
};
