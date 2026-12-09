import { config } from "../config.js";
import { browserUnavailable, upstream } from "../lib/errors.js";

let playwrightPromise = null;

// Для сайтов с антиботом UA «TrackingService/1.0» мгновенно палит бота,
// поэтому в браузерных адаптерах всегда притворяемся обычным Chrome.
const BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

async function loadPlaywright() {
  if (!playwrightPromise) {
    playwrightPromise = import("playwright").catch(() => {
      throw browserUnavailable();
    });
  }
  return playwrightPromise;
}

async function newPage(pw) {
  const browser = await pw.chromium.launch({
    headless: true,
    args: ["--no-sandbox", "--disable-blink-features=AutomationControlled"],
    proxy: config.browserProxy ? { server: config.browserProxy } : undefined,
  });
  const context = await browser.newContext({
    locale: "ru-RU",
    timezoneId: "Europe/Moscow",
    userAgent: BROWSER_UA,
    viewport: { width: 1280, height: 900 },
    extraHTTPHeaders: { "Accept-Language": "ru-RU,ru;q=0.9,en;q=0.8" },
  });
  const page = await context.newPage();
  return { browser, page };
}

/**
 * Открывает страницу и перехватывает JSON-ответ, чей URL матчит regexp.
 */
export async function captureJson({ url, match, timeoutMs = config.requestTimeoutMs }) {
  const pw = await loadPlaywright();
  const { browser, page } = await newPage(pw);
  try {
    let resolveResp;
    const responsePromise = new Promise((resolve) => {
      resolveResp = resolve;
    });
    page.on("response", (resp) => {
      if (match.test(resp.url())) resolveResp(resp);
    });

    await page.goto(url, { waitUntil: "domcontentloaded", timeout: timeoutMs }).catch(() => {});

    const resp = await Promise.race([
      responsePromise,
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error("timeout")), timeoutMs),
      ),
    ]).catch(() => null);

    if (!resp) {
      throw upstream("Не удалось получить JSON со страницы (антибот-челлендж или таймаут).", { url });
    }

    const json = await resp.json().catch(() => null);
    if (!json) throw upstream("Ответ страницы не является JSON.", { url });
    return { json, finalUrl: page.url() };
  } finally {
    await browser.close().catch(() => {});
  }
}

/* ------------------------------------------------------------------ */
/*  Постоянная браузерная сессия для сайтов с антибот-челленджем        */
/* ------------------------------------------------------------------ */

/**
 * Челлендж Ozon/WB требует «живого» браузера: первый заход отдаёт 307 на
 * ?__rr=, страница сама решает abt-задачу и ставит cookie, после чего
 * same-origin fetch возвращает обычный JSON. Держим один контекст, чтобы
 * не проходить челлендж на каждый запрос, и обновляем его по TTL.
 */
let sharedSession = null;
let sessionChain = Promise.resolve();

const SESSION_TTL_MS = 15 * 60 * 1000;

async function launchSession(pw, origin) {
  const browser = await pw.chromium.launch({
    headless: true,
    args: ["--no-sandbox", "--disable-blink-features=AutomationControlled"],
    proxy: config.browserProxy ? { server: config.browserProxy } : undefined,
  });
  const context = await browser.newContext({
    locale: "ru-RU",
    timezoneId: "Europe/Moscow",
    viewport: { width: 1280, height: 900 },
    userAgent: BROWSER_UA,
    extraHTTPHeaders: {
      "Accept-Language": "ru-RU,ru;q=0.9,en;q=0.8",
      "sec-ch-ua": '"Chromium";v="131", "Not_A Brand";v="24", "Google Chrome";v="131"',
      "sec-ch-ua-mobile": "?0",
      "sec-ch-ua-platform": '"Windows"',
    },
  });
  const page = await context.newPage();

  // Первый заход: 307 → abt/result → 200. Ждём, пока страница осядет и
  // челлендж проставит cookie (проверено: ~8 секунд для tracking.ozon.ru).
  await page.goto(origin, { waitUntil: "domcontentloaded", timeout: 45000 }).catch(() => {});
  await page
    .waitForFunction(
      () => document.readyState === "complete" && !!document.title && !/проверк|challenge/i.test(document.title),
      { timeout: 12000 },
    )
    .catch(() => {});
  await page.waitForTimeout(1500);

  return { browser, context, page, expiresAt: Date.now() + SESSION_TTL_MS };
}

async function invalidateSharedSession() {
  const s = sharedSession;
  sharedSession = null;
  if (s?.browser) await s.browser.close().catch(() => {});
}

/** Закрыть общий браузер (например, при остановке сервера). */
export async function closeBrowserSession() {
  await invalidateSharedSession();
}

/**
 * Выполняет same-origin fetch внутри уже прошедшей челлендж вкладки.
 * Возвращает { status, text, ct }. Повторяет попытки, пока челлендж не
 * пропустит запрос (307/403/498/0), затем отдаёт реальный ответ (200/404/…).
 */
export function fetchInSession({ origin, apiUrl, timeoutMs = 30000 }) {
  // Запросы к одной вкладке выполняем последовательно.
  const run = async () => {
    const pw = await loadPlaywright();

    if (sharedSession && Date.now() > sharedSession.expiresAt) {
      await invalidateSharedSession();
    }
    if (!sharedSession) {
      sharedSession = await launchSession(pw, origin);
    }

    const deadline = Date.now() + timeoutMs;
    let last = { status: 0, text: "" };

    while (Date.now() < deadline) {
      const page = sharedSession.page;
      let res;
      try {
        res = await page.evaluate(async (url) => {
          try {
            const r = await fetch(url, {
              headers: { Accept: "application/json" },
              credentials: "include",
            });
            const text = await r.text();
            return { status: r.status, ct: r.headers.get("content-type") || "", text };
          } catch (e) {
            return { status: 0, ct: "", text: String(e) };
          }
        }, apiUrl);
      } catch {
        // вкладка/браузер упали — пересоздаём сессию
        await invalidateSharedSession();
        sharedSession = await launchSession(pw, origin);
        continue;
      }

      last = res;
      const challenge = res.status === 0 || res.status === 307 || res.status === 403 || res.status === 498 || res.status === 401;
      if (!challenge) return res;

      // Челлендж ещё не пустил: даём странице дорешать и пробуем снова.
      await sharedSession.page.waitForTimeout(1200).catch(() => {});
    }

    return last;
  };

  const queued = sessionChain.then(run, run);
  sessionChain = queued.then(() => {}, () => {});
  return queued;
}

/**
 * Открывает страницу и возвращает текст первого подходящего селектора.
 */
export async function extractText({ url, selectors = ["main", "body"], timeoutMs = config.requestTimeoutMs }) {
  const pw = await loadPlaywright();
  const { browser, page } = await newPage(pw);
  try {
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: timeoutMs }).catch(() => {});
    await page.waitForTimeout(2500);

    for (const sel of selectors) {
      try {
        const loc = page.locator(sel).first();
        if ((await loc.count()) > 0) {
          const text = await loc.innerText({ timeout: 3000 });
          if (text && text.trim()) return { text: text.trim(), finalUrl: page.url() };
        }
      } catch {
        // пробуем следующий селектор
      }
    }

    const body = await page.content();
    return { text: body.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim(), finalUrl: page.url() };
  } finally {
    await browser.close().catch(() => {});
  }
}
