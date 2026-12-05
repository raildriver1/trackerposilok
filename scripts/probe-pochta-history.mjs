import { chromium } from "playwright";

const N = process.env.N || "80512525079806";
const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
const ctx = await browser.newContext({
  locale: "ru-RU",
  timezoneId: "Europe/Moscow",
  userAgent:
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
  viewport: { width: 1280, height: 900 },
});
const page = await ctx.newPage();
const hits = [];

page.on("response", async (res) => {
  const u = res.url();
  if (!u.includes("pochta.ru")) return;
  if (u.match(/.\.(js|css|png|jpg|svg|woff2?)(\?|$)/i)) return;
  const ct = res.headers()["content-type"] || "";
  if (!/json|text\/plain|html/.test(ct)) return;
  let body = "";
  try {
    body = await res.text();
  } catch {}
  hits.push({ status: res.status(), url: u, ct, len: body.length, body: body.slice(0, 400) });
});

await page.goto(`https://www.pochta.ru/tracking?barcode=${N}`, { waitUntil: "domcontentloaded", timeout: 45000 }).catch((e) => console.log("goto", e.message));
await page.waitForTimeout(9000);

const text = await page.locator("body").innerText().catch(() => "");
console.log("=== PAGE TEXT ===");
console.log(text.replace(/\s+/g, " ").slice(0, 900));

console.log("\n=== NON-STATIC RESPONSES ===");
for (const h of hits) {
  if (h.len > 5000) continue;
  console.log(`[${h.status}] ${h.url} (${h.len})`);
  if (h.url.includes("tracking")) console.log("   ", h.body.replace(/\s+/g, " ").slice(0, 350));
}

// ищем ссылки/кнопки "подробнее"
console.log("\n=== LINKS ===");
console.log((await page.locator("a").evaluateAll((as) => as.map((a) => a.href + " | " + a.textContent.trim()).filter((x) => /tracking|podrob|details|операц/i.test(x)))).join("\n").slice(0, 800));

await page.screenshot({ path: "scripts/shot-pochta-tracking.png", fullPage: false });
await browser.close();
