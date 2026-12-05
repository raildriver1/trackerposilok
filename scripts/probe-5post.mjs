import { chromium } from "playwright";

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const ID = process.env.ID || "12345678901234";

const browser = await chromium.launch({ headless: true, args: ["--no-sandbox", "--disable-blink-features=AutomationControlled"] });
const ctx = await browser.newContext({ locale: "ru-RU", timezoneId: "Europe/Moscow", viewport: { width: 1280, height: 900 }, userAgent: UA });
const page = await ctx.newPage();

const xhr = [];
page.on("request", (r) => {
  const u = r.url();
  if (/fivepost\.ru\/api|recaptcha|gstatic/i.test(u)) {
    xhr.push(`REQ ${r.method()} ${u} :: ${(r.postData() || "").slice(0, 250)}`);
  }
});
page.on("response", async (r) => {
  const u = r.url();
  if (/fivepost\.ru\/api/i.test(u)) {
    let b = "";
    try { b = (await r.text()).slice(0, 300); } catch {}
    xhr.push(`RES ${r.status()} ${u} :: ${b.replace(/\s+/g, " ")}`);
  }
});

await page.goto(`https://fivepost.ru/tracking/?id=${ID}`, { waitUntil: "domcontentloaded", timeout: 60000 }).catch((e) => console.log("goto", e.message));
await page.waitForTimeout(12000);

console.log("final url:", page.url());
console.log("title:", await page.title().catch(() => ""));
console.log("body:", (await page.locator("body").innerText().catch(() => "")).replace(/\s+/g, " ").slice(0, 400));

console.log("\n--- recaptcha present? ---");
const rc = await page.evaluate(() => ({
  grecaptcha: typeof window.grecaptcha,
  keys: Object.keys(window.grecaptcha || {}).slice(0, 20),
})).catch(() => null);
console.log(JSON.stringify(rc));

console.log("\n--- network /api/ + recaptcha ---");
console.log(xhr.join("\n") || "(none)");

await page.screenshot({ path: "scripts/shot-5post-probe.png", fullPage: false }).catch(() => {});
await browser.close();
