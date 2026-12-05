import { chromium } from "playwright";

const N = process.env.N || "80512525079806";
const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
const ctx = await browser.newContext({
  locale: "ru-RU",
  timezoneId: "Europe/Moscow",
  userAgent:
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
});
const page = await ctx.newPage();

const apiCalls = [];
page.on("request", (req) => {
  const u = req.url();
  if (/tracking\.trackgo\.app|trackgo\.app\/api|api\/tracking/i.test(u)) apiCalls.push({ url: u, method: req.method() });
});
page.on("response", async (res) => {
  const u = res.url();
  if (/tracking\.trackgo\.app|trackgo\.app\/api/i.test(u)) {
    const body = await res.text().catch(() => "");
    console.log(`\n[API ${res.status()}] ${u}\n${body.replace(/\s+/g, " ").slice(0, 900)}`);
  }
});

await page.goto(`https://trackgo.ru/track/${N}`, { waitUntil: "domcontentloaded", timeout: 30000 }).catch(() => {});
await page.waitForTimeout(9000);

const text = await page.locator("body").innerText().catch(() => "");
const clean = text.replace(/\s+/g, " ").trim();
console.log("\nPAGE URL:", page.url());
console.log("HAS NUM:", clean.includes(N));
console.log("PAGE TEXT:", clean.slice(0, 800));

console.log("\nAPI CALLS SEEN:", apiCalls.length);
for (const c of apiCalls) console.log(c.method, c.url);

await browser.close();
