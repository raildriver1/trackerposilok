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

page.on("response", async (res) => {
  const u = res.url();
  if (/tracking\.trackgo\.app|trackgo\.app\/api|api\/(track|search)/i.test(u)) {
    const body = await res.text().catch(() => "");
    console.log(`\n[API ${res.status()}] ${u}`);
    console.log(body.replace(/\s+/g, " ").slice(0, 1200));
  }
});

await page.goto("https://trackgo.ru/", { waitUntil: "commit", timeout: 60000 }).catch(() => {});
await page.waitForTimeout(7000);
await page.locator("#home-search").fill(N).catch(async () => {
  await page.locator('input[type="text"]').first().fill(N);
});
await page.keyboard.press("Enter");
await page.waitForTimeout(10000);

console.log("\nPAGE URL:", page.url());
const text = await page.locator("body").innerText().catch(() => "");
const clean = text.replace(/\s+/g, " ").trim();
console.log("HAS NUM:", clean.includes(N));
const idx = clean.indexOf(N);
console.log("TEXT:", clean.slice(Math.max(0, idx - 200), idx + 1200));

await browser.close();
