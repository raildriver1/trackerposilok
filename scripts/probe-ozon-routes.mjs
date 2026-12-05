import { chromium } from "playwright";

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const browser = await chromium.launch({ headless: true, args: ["--no-sandbox", "--disable-blink-features=AutomationControlled"] });
const ctx = await browser.newContext({ locale: "ru-RU", timezoneId: "Europe/Moscow", viewport: { width: 1280, height: 900 }, userAgent: UA });
const page = await ctx.newPage();

await page.goto("https://tracking.ozon.ru/", { waitUntil: "networkidle", timeout: 45000 }).catch(() => {});
await page.waitForTimeout(3000);

const srcs = await page.evaluate(() => [...document.querySelectorAll("script[src]")].map((s) => s.src));
console.log("scripts:", srcs.length);

const found = await page.evaluate(async (srcs) => {
  const out = [];
  for (const src of srcs) {
    if (!src.includes("/_nuxt/")) continue;
    try {
      const r = await fetch(src, { credentials: "include" });
      const t = await r.text();
      const re = /["'`]([^"'`]{0,120}p-api\/ozon-track-bff[^"'`]{0,120})["'`]/g;
      let m;
      while ((m = re.exec(t))) out.push(m[1]);
    } catch {}
  }
  return out;
}, srcs);

console.log("\nBFF routes found:");
console.log([...new Set(found)].join("\n") || "(none)");
await browser.close();
