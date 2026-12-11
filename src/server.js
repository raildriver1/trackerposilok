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
const { listCarriers } = await import("./carriers/index.js");
const { TtlCache } = await import("./lib/cache.js");
const { getStore } = await import("./lib/store.js");
const { pruneOrders } = await import("./lib/orders.js");
const { handlePayRoutes } = await import("./pay/routes.js");

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.resolve(__dirname, "..", "public");
const cache = new TtlCache(config.cacheTtlSec * 1000);
const store = getStore(config.dataDir);

// Чистим просроченные заказы при старте и раз в сутки.
pruneOrders(store);
setInterval(() => pruneOrders(store), 24 * 60 * 60 * 1000).unref?.();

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

// --- простой rate limit по IP для публичных GET-запросов ---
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
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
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
    if (size > limit) {
      const err = new Error("Слишком большой запрос");
      err.status = 413;
      throw err;
    }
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

const server = http.createServer(async (req, res) => {
  const start = Date.now();
  const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
  const ip = req.headers["x-forwarded-for"]?.split(",")[0]?.trim() || req.socket.remoteAddress || "-";

  try {
    if (req.method === "OPTIONS") {
      return send(res, 204, "");
    }

    // --- оплата проверки, результат, вебхук ЮKassa ---
    const payHandled = await handlePayRoutes({
      req,
      res,
      url,
      store,
      cache,
      readForm,
      readJson,
      ip,
    });
    if (payHandled !== false) return;

    if (req.method !== "GET" && req.method !== "HEAD") {
      return sendJson(res, 405, {
        ok: false,
        error: { code: "method_not_allowed", message: "Метод не поддерживается." },
      });
    }

    if (url.pathname === "/healthz") {
      return sendJson(res, 200, {
        ok: true,
        data: { status: "ok", uptimeSec: Math.round(process.uptime()), version: "2.0.0" },
      });
    }

    if (url.pathname === "/api/carriers" || url.pathname === "/api/v1/carriers") {
      return sendJson(res, 200, { ok: true, data: listCarriers() });
    }

    // Публичный трекинг закрыт: проверка выполняется только по оплаченному
    // заказу. /api/track?k=... обслуживается в pay/routes.js выше.
    const trackPath = url.pathname.match(/^\/api(?:\/v1)?\/track(?:\/([^/]+)\/([^/]+))?$/);
    if (trackPath) {
      if (rateLimited(ip)) {
        return sendJson(res, 429, {
          ok: false,
          error: { code: "rate_limited", message: "Слишком много запросов. Попробуйте позже." },
        });
      }
      return sendJson(res, 402, {
        ok: false,
        error: {
          code: "payment_required",
          message: `Проверка по трек-номеру стоит ${config.yookassa.checkPriceRub} ₽. Введите номер на главной странице и оплатите проверку.`,
        },
      });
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

    // --- главная ---
    if (url.pathname === "/" || url.pathname === "/index.html") {
      const file = path.join(PUBLIC_DIR, "index.html");
      if (existsSync(file)) {
        const html = renderHtml(readFileSync(file));
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-cache" });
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
        });
        return res.end(body);
      }
    }

    return sendJson(res, 404, {
      ok: false,
      error: { code: "not_found", message: "Маршрут не найден." },
    });
  } catch (e) {
    const status = e.status || 500;
    if (status >= 500) console.error("[error]", e);
    return sendJson(res, status, {
      ok: false,
      error: { code: e.code || "internal_error", message: e.message || "Внутренняя ошибка сервиса" },
    });
  } finally {
    if (process.env.LOG_REQUESTS === "1") {
      console.log(`${req.method} ${url.pathname} ${res.statusCode} ${Date.now() - start}ms`);
    }
  }
});

server.listen(config.port, config.host, () => {
  console.log(`tracking-service слушает http://${config.host}:${config.port}`);
  console.log(`Перевозчики: ${listCarriers().map((c) => `${c.id}${c.configured ? "" : " (не настроен)"}`).join(", ")}`);
  console.log(`Цена проверки: ${config.yookassa.checkPriceRub} ₽`);
});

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
