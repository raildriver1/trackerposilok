import { chromium } from "playwright";

const N = process.env.N || "80512525079806";
const browser = await chromium.launch({
  headless: true,
  args: ["--no-sandbox", "--disable-blink-features=AutomationControlled"],
});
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
  if (!/api|tracking|graphql|bff/i.test(u)) return;
  const ct = res.headers()["content-type"] || "";
  if (!/json|text\/plain/.test(ct)) return;
  const body = await res.text().catch(() => "");
  hits.push({ status: res.status(), url: u, ct, body });
});

await page.goto(`https://www.pochta.ru/tracking?barcode=${N}`, {
  waitUntil: "domcontentloaded",
  timeout: 45000,
}).catch((e) => console.log("goto err", e.message));

await page.waitForTimeout(12000);

console.log("\n=== JSON HITS ===");
for (const h of hits) {
  console.log(`\n[${h.status}] ${h.url}`);
  console.log(h.body.replace(/\s+/g, " ").slice(0, 1200));
}

const text = await page.locator("body").innerText().catch(() => "");
console.log("\n=== PAGE TEXT (clean) ===");
console.log(text.replace(/\s+/g, " ").trim().slice(0, 1200));

await browser.close();
