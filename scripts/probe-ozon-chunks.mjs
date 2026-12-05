import { chromium } from "playwright";

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const browser = await chromium.launch({ headless: true, args: ["--no-sandbox", "--disable-blink-features=AutomationControlled"] });
const ctx = await browser.newContext({ locale: "ru-RU", timezoneId: "Europe/Moscow", viewport: { width: 1280, height: 900 }, userAgent: UA });
const page = await ctx.newPage();

// триггерим загрузку чанков: заходим на страницу с трек-номером
await page.goto("https://tracking.ozon.ru/?track=55075874-0034", { waitUntil: "networkidle", timeout: 45000 }).catch(() => {});
await page.waitForTimeout(4000);

const jsUrls = await page.evaluate(() =>
  performance
    .getEntriesByType("resource")
    .map((e) => e.name)
    .filter((n) => n.includes("/_nuxt/") && n.endsWith(".js"))
);
console.log("js chunks:", jsUrls.length);

const snippets = await page.evaluate(async (urls) => {
  const out = [];
  for (const u of urls) {
    try {
      const t = await (await fetch(u, { credentials: "include" })).text();
      const re = /[^"'`\s]{0,80}(?:ozon-track-bff|tracing|tracking)[^"'`\s]{0,100}/g;
      let m;
      while ((m = re.exec(t))) {
        const s = m[0];
        if (/p-api|bff|api\/|order|posting|tracking\//i.test(s)) out.push(s);
      }
    } catch {}
  }
  return [...new Set(out)];
}, jsUrls);

console.log("\nrelevant strings:");
console.log(snippets.slice(0, 60).join("\n") || "(none)");
await browser.close();
