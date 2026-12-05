import { chromium } from "playwright";

const N = "55075874-0034";
const browser = await chromium.launch({ headless: true, args: ["--no-sandbox", "--disable-blink-features=AutomationControlled"] });
const ctx = await browser.newContext({
  locale: "ru-RU", timezoneId: "Europe/Moscow", viewport: { width: 1280, height: 900 },
  userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
});
const page = await ctx.newPage();
const api = [];
page.on("response", async (r) => {
  const u = r.url();
  if (!/ozon-track-bff|tracking\.ozon|api/i.test(u)) return;
  if (/\.(js|css|png|jpg|svg|woff2?|ico|webp)(\?|$)/i.test(u)) return;
  const ct = r.headers()["content-type"] || "";
  if (!/json/i.test(ct)) return;
  let b = "";
  try { b = (await r.text()).slice(0, 400); } catch {}
  api.push(`${r.status()} ${u} :: ${b.replace(/\s+/g, " ")}`);
});

for (const url of [
  `https://tracking.ozon.ru/?track=${N}`,
  `https://tracking.ozon.ru/?trackingNumber=${N}`,
  `https://tracking.ozon.ru/${N}`,
]) {
  api.length = 0;
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: 45000 }).catch((e) => console.log("goto", e.message));
  await page.waitForTimeout(7000);
  console.log(`\n== ${url}\nfinal=${page.url()}\ntitle=${await page.title().catch(() => "")}`);
  console.log("text=", (await page.locator("body").innerText().catch(() => "")).replace(/\s+/g, " ").slice(0, 300));
  console.log("api:"); console.log(api.slice(0, 8).join("\n") || "  (none)");
}
await browser.close();
