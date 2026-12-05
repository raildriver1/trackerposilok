import { chromium } from "playwright";

const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
const ctx = await browser.newContext({
  locale: "ru-RU",
  userAgent:
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
  viewport: { width: 1280, height: 900 },
});
const page = await ctx.newPage();
const hits = [];
page.on("response", async (res) => {
  const u = res.url();
  if (!/cdek\.(ru|de|by|kz)/.test(u)) return;
  if (/\.(js|css|png|jpg|svg|woff2?|ico)(\?|$)/i.test(u)) return;
  const ct = res.headers()["content-type"] || "";
  if (!/json|text\/plain/.test(ct)) return;
  let body = "";
  try {
    body = await res.text();
  } catch {}
  hits.push({ status: res.status(), url: u, ct, len: body.length, body: body.slice(0, 500) });
});

await page
  .goto("https://www.cdek.ru/ru/tracking?order_id=1234567890", { waitUntil: "domcontentloaded", timeout: 45000 })
  .catch((e) => console.log("goto", e.message));
await page.waitForTimeout(10000);

console.log("=== CDEK JSON ===");
for (const h of hits) {
  console.log(`\n[${h.status}] ${h.url} (${h.len})`);
  console.log(h.body.replace(/\s+/g, " ").slice(0, 400));
}

console.log("\n=== TEXT ===");
console.log((await page.locator("body").innerText().catch(() => "")).replace(/\s+/g, " ").slice(0, 500));

await browser.close();
