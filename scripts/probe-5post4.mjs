import { chromium } from "playwright";

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const ID = process.env.ID || "P05723879985";
const ENDPOINT = "https://api-omni.x5.ru/site/api/v1/internal-frontend-api/search-orders-by-filters";
const SITE_KEY = "6Lf7XN8ZAAAAANuPZ9QKHDiuXUQvsvf6nRoNE-gj";
const ACTION = "TRACKING/LOAD_ORDERS_BY_NUMBER";

const browser = await chromium.launch({ headless: true, args: ["--no-sandbox", "--disable-blink-features=AutomationControlled"] });
const ctx = await browser.newContext({ locale: "ru-RU", timezoneId: "Europe/Moscow", viewport: { width: 1280, height: 900 }, userAgent: UA });
const page = await ctx.newPage();
await page.goto("https://fivepost.ru/tracking/", { waitUntil: "domcontentloaded", timeout: 60000 }).catch(() => {});
await page.waitForFunction(() => window.grecaptcha && typeof window.grecaptcha.execute === "function", { timeout: 20000 }).catch(() => {});
await page.waitForTimeout(1000);

function startOfDayMinus180() {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - 180);
  return d.toISOString();
}

// ТОЧНО как сайт: без credentials, без sessionId.
const res = await page.evaluate(
  async ({ endpoint, siteKey, action, id }) => {
    const token = await new Promise((resolve, reject) => {
      const g = window.grecaptcha;
      if (!g?.execute) return reject(new Error("no grecaptcha"));
      const p = g.execute(siteKey, { action });
      if (p?.then) p.then(resolve, reject); else resolve(p);
    });
    const body = {
      createDateFrom: (() => { const d = new Date(); d.setHours(0,0,0,0); d.setDate(d.getDate()-180); return d.toISOString(); })(),
      clientOrderId: id,
      isEqualClientOrderId: true,
      "g-recaptcha-response": token,
    };
    try {
      const r = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "*/*" },
        body: JSON.stringify(body),
      });
      return { status: r.status, gotToken: Boolean(token), text: await r.text() };
    } catch (e) {
      return { status: 0, gotToken: Boolean(token), text: String(e), error: true };
    }
  },
  { endpoint: ENDPOINT, siteKey: SITE_KEY, action: ACTION, id: ID },
);

console.log(`status=${res.status} token=${res.gotToken}`);
if (res.error) {
  console.log("ERROR:", res.text);
} else {
  try {
    const j = JSON.parse(res.text);
    console.log("keys:", Object.keys(j));
    console.log("totalElements:", j.totalElements);
    console.log("content length:", Array.isArray(j.content) ? j.content.length : "-");
    if (Array.isArray(j.content) && j.content[0]) {
      console.log("\nfirst order:");
      console.log(JSON.stringify(j.content[0], null, 1));
    }
  } catch {
    console.log("raw:", res.text.slice(0, 1500));
  }
}

await browser.close();
