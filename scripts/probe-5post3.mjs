import { chromium } from "playwright";

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const ID = process.env.ID || "12345678901234";

const browser = await chromium.launch({ headless: true, args: ["--no-sandbox", "--disable-blink-features=AutomationControlled"] });
const ctx = await browser.newContext({ locale: "ru-RU", timezoneId: "Europe/Moscow", viewport: { width: 1280, height: 900 }, userAgent: UA });
const page = await ctx.newPage();

const log = [];
page.on("request", (r) => {
  const u = r.url();
  if (/x5\.ru|fivepost\.ru\/api/i.test(u)) {
    log.push(`REQ ${r.method()} ${u}\n   headers: ${JSON.stringify(r.headers())}\n   body: ${(r.postData() || "").slice(0, 500)}`);
  }
});
page.on("response", async (r) => {
  const u = r.url();
  if (/x5\.ru|fivepost\.ru\/api/i.test(u)) {
    let b = "";
    try { b = (await r.text()).slice(0, 500); } catch {}
    log.push(`RES ${r.status()} ${u}\n   cors: ${r.headers()["access-control-allow-origin"] || "-"}\n   body: ${b.replace(/\s+/g, " ")}`);
  }
});

await page.goto("https://fivepost.ru/tracking/", { waitUntil: "domcontentloaded", timeout: 60000 }).catch((e) => console.log("goto", e.message));
await page.waitForTimeout(8000);
await page.waitForFunction(() => window.grecaptcha && typeof window.grecaptcha.execute === "function", { timeout: 15000 }).catch(() => {});
await page.waitForTimeout(1000);

log.length = 0;

const inp = page.locator("input#tracking__find").first();
await inp.fill(ID).catch(() => page.locator("input").first().fill(ID));
await page.waitForTimeout(400);
await page.getByRole("button", { name: "Найти", exact: true }).click().catch(async () => { await page.keyboard.press("Enter"); });
await page.waitForTimeout(10000);

console.log("body:", (await page.locator("body").innerText().catch(() => "")).replace(/\s+/g, " ").slice(0, 320));
console.log("\n--- captured ---");
console.log(log.join("\n") || "(none)");

await browser.close();
