import { chromium } from "playwright";

const N = process.env.N || "1234567890";
const browser = await chromium.launch({ headless: true, args: ["--no-sandbox", "--disable-blink-features=AutomationControlled"] });
const ctx = await browser.newContext({
  locale: "ru-RU",
  timezoneId: "Europe/Moscow",
  viewport: { width: 1280, height: 900 },
  userAgent:
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
});
const page = await ctx.newPage();
const seen = [];
page.on("response", (r) => {
  if (/ozon-track-bff|tracking/i.test(r.url())) seen.push(`${r.status()} ${r.url()}`);
});

await page.goto("https://tracking.ozon.ru/", { waitUntil: "domcontentloaded", timeout: 45000 }).catch((e) => console.log("goto", e.message));
await page.waitForTimeout(8000);
console.log("URL:", page.url());
console.log("TITLE:", await page.title().catch(() => ""));
console.log("TEXT:", (await page.locator("body").innerText().catch(() => "")).replace(/\s+/g, " ").slice(0, 400));
console.log("cookies:", (await ctx.cookies()).map((c) => c.name).join(", "));

const res = await page.evaluate(async (num) => {
  const r = await fetch(`/p-api/ozon-track-bff/tracking/${num}`, { headers: { Accept: "application/json" } });
  const t = await r.text();
  return { status: r.status, ct: r.headers.get("content-type"), body: t.slice(0, 600) };
}, N);
console.log("API:", JSON.stringify(res));

console.log("seen:", seen.slice(0, 10).join("\n"));
await page.screenshot({ path: "scripts/shot-ozon.png" });
await browser.close();
