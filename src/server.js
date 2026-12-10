import http from "node:http";
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// --- загрузка .env до импорта config ---
function loadEnv() {
  const envPath = path.resolve(process.cwd(), ".env");
  if (!existsSync(envPath)) return;
  for (const line of readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (!m) continue;
    let value = m[2];
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (process.env[m[1]] == undefined) process.env[m[1]] = value;
  }
}
loadEnv();

const { config } = await import("./config.js");
const { listCarriers, resolveTarget, getCarrier } = await import("./carriers/index.js");
const { TtlCache } = await import("./lib/cache.js");
const { AppError } = await import("./lib/errors.js");
const { getStore } = await import("./lib/store.js");
const { handleAppRoutes, handleYookassaWebhook } = await import("./account/routes.js");

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.resolve(__dirname, "..", "public");
const cache = new TtlCache(config.cacheTtlSec * 1000);
const store = getStore(config.dataDir);

// --- реквизиты для юридических страниц (задаются переменными окружения) ---
const LEGAL_TOKENS = {
  "{{ФИО}}": config.legal.fio,
  "{{ИНН}}": config.legal.inn,
  "{{EMAIL}}": config.legal.email,
};
function renderHtml(buf) {
  let html = buf.toString("utf8");
  for (const [token, value] of Object.entries(LEGAL_TOKENS)) {
    html = html.split(token).join(value);
  }
  return html;
}

// --- простой rate limit по IP ---
const buckets = new Map();
function rateLimited(ip) {
  const now = Date.now();
  const b = buckets.get(ip) || { count: 0, reset: now + 60_000 };
  if (now > b.reset) {
    b.count = 0;
    b.reset = now + 60_000;
  }
  b.count++;
  buckets.set(ip, b);
  if (buckets.size > 10_000) {
    for (const [k, v] of buckets) if (now > v.reset) buckets.delete(k);
  }
  return b.count > config.rateLimitPerMin;
}

function send(res, status, payload, extraHeaders = {}) {
  const body = typeof payload === "string" ? payload : JSON.stringify(payload);
  res.writeHead(status, {
    "Content-Type": typeof payload === "string" ? "text/plain; charset=utf-8" : "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "X-Content-Type-Options": "nosniff",
    ...extraHeaders,
  });
  res.end(body);
}

function sendJson(res, status, payload) {
  send(res, status, payload);
}

async function readBody(req, limit = 64 * 1024) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new AppError("payload_too_large", "Слишком большой запрос", 413);
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

async function readForm(req) {
  const body = await readBody(req, 32 * 1024);
  const params = new URLSearchParams(body);
  const out = {};
  for (const [k, v] of params) out[k] = v;
  return out;
}

async function readJson(req) {
  const body = await readBody(req, 64 * 1024);
  return body ? JSON.parse(body) : {};
}

function errorPayload(e) {
  const err = e instanceof AppError ? e : new AppError("internal_error", "Внутренняя ошибка сервиса", 500);
  return {
    ok: false,
    error: {
      code: err.code,
      message: err.message,
      ...(err.details ? { details: err.details } : {}),
    },
  };
}

async function handleTrack(res, carrier, number, cacheable = true) {
  const requested = String(carrier || "auto").toLowerCase();
  const target = resolveTarget(carrier, number);

  const runAdapter = async (adapter, num) => {
    const key = `${adapter.id}:${num}`;
    if (cacheable) {
      const hit = cache.get(key);
      if (hit) return { data: hit, cached: true };
    }
    const data = await adapter.track(num);
    cache.set(key, data);
    return { data, cached: false };
  };

  // Международные номера формата UPU (RA…RU, LP…): Почта России их не всегда
  // трекает, но Cainiao (AliExpress) — часто да. Если у Почты нет данных и
  // суффикс не «RU», добираем историю из Cainiao.
  const isInternationalUpu = /^[A-Z]{2}\d{9}[A-Z]{2}$/i.test(target.number);
  const looksLikeRussian = /RU$/i.test(target.number);

  if (
    requested === "auto" &&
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
      return sendJson(res, 200, { ok: true, data: { ...primaryData, cached: false } });
    }

    const cainiaoAdapter = getCarrier("cainiao");
    if (cainiaoAdapter) {
      try {
        const cn = (await runAdapter(cainiaoAdapter, target.number)).data;
        if (cn?.events?.length) return sendJson(res, 200, { ok: true, data: { ...cn, cached: false } });
      } catch {
        // Cainiao — необязательный фолбэк: его ошибку не пробрасываем.
      }
    }

    if (primaryData) return sendJson(res, 200, { ok: true, data: { ...primaryData, cached: false } });
    throw primaryErr || new AppError("not_found", "Не удалось найти отправление с таким номером.", 404);
  }

  const { data, cached } = await runAdapter(target.adapter, target.number);
  return sendJson(res, 200, { ok: true, data: { ...data, cached } });
}

const server = http.createServer(async (req, res) => {
  const start = Date.now();
  const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
  const ip = req.headers["x-forwarded-for"]?.split(",")[0]?.trim() || req.socket.remoteAddress || "-";

  try {
    if (req.method === "OPTIONS") {
      return send(res, 204, "");
    }

    // --- вебхук ЮKassa (POST JSON, без cookie и CSRF) ---
    if ((url.pathname === "/pay/webhook" || url.pathname === "/api/yookassa/webhook") && req.method === "POST") {
      return await handleYookassaWebhook({ req, res, store, readJson });
    }

    // --- аккаунт, кабинет, оплата (HTML-формы) ---
    const appHandled = await handleAppRoutes({
      req,
      res,
      url,
      store,
      readForm,
      ip,
    });
    if (appHandled !== false) return;

    if (req.method !== "GET" && req.method !== "HEAD") {
      return sendJson(res, 405, {
        ok: false,
        error: { code: "method_not_allowed", message: "Поддерживается только GET." },
      });
    }

    if (url.pathname === "/healthz") {
      return sendJson(res, 200, {
        ok: true,
        data: { status: "ok", uptimeSec: Math.round(process.uptime()), version: "1.1.0" },
      });
    }

    if (url.pathname === "/api/carriers" || url.pathname === "/api/v1/carriers") {
      return sendJson(res, 200, { ok: true, data: listCarriers() });
    }

    // /api/track/:carrier/:number  и  /api/v1/track/:carrier/:number
    const m = url.pathname.match(/^\/api(?:\/v1)?\/track\/([^/]+)\/([^/]+)$/);
    if (m) {
      if (rateLimited(ip)) {
        return sendJson(res, 429, {
          ok: false,
          error: { code: "rate_limited", message: "Слишком много запросов. Попробуйте позже." },
        });
      }
      return await handleTrack(res, decodeURIComponent(m[1]), decodeURIComponent(m[2]));
    }

    // /api/track?number=...&carrier=auto
    if (url.pathname === "/api/track" || url.pathname === "/api/v1/track") {
      if (rateLimited(ip)) {
        return sendJson(res, 429, {
          ok: false,
          error: { code: "rate_limited", message: "Слишком много запросов. Попробуйте позже." },
        });
      }
      const number = url.searchParams.get("number") || url.searchParams.get("track");
      const carrier = url.searchParams.get("carrier") || "auto";
      if (!number) {
        return sendJson(res, 400, {
          ok: false,
          error: { code: "invalid_number", message: "Передайте номер: ?number=..." },
        });
      }
      return await handleTrack(res, carrier, number);
    }

    // --- статика: логотипы, шрифты и картинки ---
    if (url.pathname.startsWith("/img/") || url.pathname.startsWith("/fonts/")) {
      const rel = decodeURIComponent(url.pathname).replace(/^[/\\]+/, "");
      const file = path.resolve(PUBLIC_DIR, rel);
      const inside = file === PUBLIC_DIR || file.startsWith(PUBLIC_DIR + path.sep);
      if (inside && existsSync(file)) {
        const MIME = {
          ".svg": "image/svg+xml",
          ".png": "image/png",
          ".jpg": "image/jpeg",
          ".jpeg": "image/jpeg",
          ".webp": "image/webp",
          ".ico": "image/x-icon",
          ".css": "text/css; charset=utf-8",
          ".js": "text/javascript; charset=utf-8",
          ".woff2": "font/woff2",
          ".woff": "font/woff",
          ".ttf": "font/ttf",
          ".otf": "font/otf",
        };
        const ext = path.extname(file).toLowerCase();
        res.writeHead(200, {
          "Content-Type": MIME[ext] || "application/octet-stream",
          "Cache-Control": "public, max-age=86400",
          "Access-Control-Allow-Origin": "*",
        });
        return res.end(readFileSync(file));
      }
      return sendJson(res, 404, { ok: false, error: { code: "not_found", message: "Файл не найден." } });
    }

    // --- статика ---
    if (url.pathname === "/" || url.pathname === "/index.html") {
      const file = path.join(PUBLIC_DIR, "index.html");
      if (existsSync(file)) {
        const html = renderHtml(readFileSync(file));
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Access-Control-Allow-Origin": "*" });
        return res.end(html);
      }
    }

    // --- статические страницы, CSS и JS в корне (оферта, политика, реквизиты, theme.js) ---
    if (/^\/[A-Za-z0-9._-]+\.(html|css|js)$/.test(url.pathname)) {
      const rel = decodeURIComponent(url.pathname).replace(/^[/\\]+/, "");
      const file = path.resolve(PUBLIC_DIR, rel);
      const inside = file.startsWith(PUBLIC_DIR + path.sep);
      if (inside && existsSync(file)) {
        const ext = path.extname(file).toLowerCase();
        const types = {
          ".css": "text/css; charset=utf-8",
          ".js": "text/javascript; charset=utf-8",
          ".html": "text/html; charset=utf-8",
        };
        const body = ext === ".html" ? renderHtml(readFileSync(file)) : readFileSync(file);
        res.writeHead(200, {
          "Content-Type": types[ext] || "application/octet-stream",
          "Cache-Control": ext === ".html" ? "no-cache" : "public, max-age=86400",
          "Access-Control-Allow-Origin": "*",
        });
        return res.end(body);
      }
    }

    return sendJson(res, 404, {
      ok: false,
      error: { code: "not_found", message: "Маршрут не найден." },
    });
  } catch (e) {
    const err = e instanceof AppError ? e : new AppError("internal_error", e.message || "Внутренняя ошибка", 500);
    if (!(e instanceof AppError)) console.error("[error]", e);
    return sendJson(res, err.status || 500, errorPayload(err));
  } finally {
    if (process.env.LOG_REQUESTS === "1") {
      console.log(`${req.method} ${url.pathname} ${res.statusCode} ${Date.now() - start}ms`);
    }
  }
});

server.listen(config.port, config.host, () => {
  console.log(`tracking-service слушает http://${config.host}:${config.port}`);
  console.log(`Перевозчики: ${listCarriers().map((c) => `${c.id}${c.configured ? "" : " (не настроен)"}`).join(", ")}`);
});

if (config.watcherEnabled) {
  const { startWatcher } = await import("./account/watcher.js");
  startWatcher();
  console.log("[watcher] опрос посылок запущен");
}

for (const sig of ["SIGINT", "SIGTERM"]) {
  process.on(sig, async () => {
    console.log(`\n${sig}: завершаюсь`);
    try {
      store.close();
    } catch {
      // ignore
    }
    try {
      const { closeBrowserSession } = await import("./carriers/browser.js");
      await closeBrowserSession();
      const { closeFivepostSession } = await import("./carriers/fivepost.js");
      await closeFivepostSession();
    } catch {
      // браузер мог не запускаться
    }
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 3000).unref();
  });
}