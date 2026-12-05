import { chromium } from "playwright";

const urls = [
  "https://www.wildberries.ru/services/tracking",
  "https://www.wildberries.ru/services/track",
  "https://www.wildberries.ru/tracking",
  "https://track.wildberries.ru/",
  "https://www.wildberries.ru/lk/orders",
];

const browser = await chromium.launch({ headless: false, channel: "msedge", args: ["--disable-blink-features=AutomationControlled"] });
const ctx = await browser.newContext({
  locale: "ru-RU",
  timezoneId: "Europe/Moscow",
  viewport: { width: 1280, height: 900 },
  userAgent:
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
});

const page = await ctx.newPage();
const api = [];
page.on("response", async (r) => {
  const u = r.url();
  if (!/wildberries|wb\.ru|wbbasket/i.test(u)) return;
  if (/\.(js|css|png|jpg|svg|woff2?|ico|webp|json)(\?|$)/i.test(u)) return;
  if (!/json|text\/plain/.test(r.headers()["content-type"] || "")) return;
  let b = "";
  try { b = (await r.text()).slice(0, 200); } catch {}
  api.push(`${r.status()} ${u} :: ${b.replace(/\s+/g, " ")}`);
});

for (const u of urls) {
  await page.goto(u, { waitUntil: "domcontentloaded", timeout: 45000 }).catch((e) => console.log("goto", u, e.message));
  await page.waitForTimeout(3000);
  const text = (await page.locator("body").innerText().catch(() => "")).replace(/\s+/g, " ").trim();
  console.log(`\n== ${u}\nfinal: ${page.url()}\ntitle: ${await page.title().catch(() => "")}\ntext: ${text.slice(0, 180)}`);
  const inputs = await page.locator("input").evaluateAll((els) => els.map((e) => `${e.type}:${e.placeholder || e.name || e.id}`).slice(0, 12)).catch(() => []);
  console.log("inputs:", inputs.join(" | "));
}

console.log("\nAPI hits:");
console.log(api.slice(-25).join("\n"));
await browser.close();
