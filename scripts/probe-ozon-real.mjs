import { chromium } from "playwright";

const N = process.env.N || "55075874-0034";
const ORIGIN = "https://tracking.ozon.ru";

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
  if (/ozon-track-bff|abt|__rr/.test(r.url())) seen.push(`${r.status()} ${r.url()}`);
});

await page.goto(ORIGIN, { waitUntil: "domcontentloaded", timeout: 45000 }).catch((e) => console.log("goto", e.message));
await page.waitForTimeout(8000);
console.log("URL:", page.url());
console.log("TITLE:", await page.title().catch(() => ""));
console.log("cookies:", (await ctx.cookies()).map((c) => c.name).join(", "));

const variants = [
  N,
  N.replace(/[^0-9]/g, ""),          // 550758740034
  N.replace(/[^0-9]/g, "").slice(0, 13),
];

for (const v of variants) {
  const res = await page.evaluate(async (num) => {
    const r = await fetch(`/p-api/ozon-track-bff/tracking/${encodeURIComponent(num)}`, {
      headers: { Accept: "application/json" },
      credentials: "include",
    });
    const t = await r.text();
    return { status: r.status, body: t.slice(0, 1200) };
  }, v);
  console.log(`\n[${v}] http=${res.status}`);
  console.log(res.body);
}

console.log("\nnetwork:", seen.slice(0, 12).join("\n"));
await browser.close();
