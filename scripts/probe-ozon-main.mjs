import { chromium } from "playwright";

const N = "55075874-0034";
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const browser = await chromium.launch({ headless: true, args: ["--no-sandbox", "--disable-blink-features=AutomationControlled"] });
const ctx = await browser.newContext({ locale: "ru-RU", timezoneId: "Europe/Moscow", viewport: { width: 1280, height: 900 }, userAgent: UA });
const page = await ctx.newPage();
const hits = [];
page.on("response", async (r) => {
  const u = r.url();
  if (!/ozon\.ru|ozonusercontent/.test(u)) return;
  if (/\\.(js|css|png|jpg|svg|woff2?|ico|webp)(\\?|$)/i.test(u)) return;
  const ct = r.headers()["content-type"] || "";
  if (!/json/i.test(ct)) return;
  let b = "";
  try { b = (await r.text()).slice(0, 300); } catch {}
  hits.push(`${r.status()} ${u} :: ${b.replace(/\\s+/g, " ")}`);
});

for (const url of [
  `https://www.ozon.ru/my/order/${N}`,
  `https://www.ozon.ru/order/${N}`,
  `https://www.ozon.ru/api/composer-api.bx/page/json/v2?url=/my/order/${N}`,
]) {
  hits.length = 0;
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: 45000 }).catch((e) => console.log("goto", e.message));
  await page.waitForTimeout(6000);
  const text = (await page.locator("body").innerText().catch(() => "")).replace(/\\s+/g, " ");
  console.log(`\\n== ${url}\\nfinal=${page.url()}\\ntitle=${await page.title().catch(() => "")}\\ntext=${text.slice(0, 250)}`);
  console.log("json:", hits.slice(0, 6).join("\\n") || "(none)");
  const m = text.match(/\\d{13}|\\d{15}/);
  if (m) console.log(">>> possible posting:", m[0]);
}
await browser.close();
