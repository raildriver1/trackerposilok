import { chromium } from "playwright";

const URL = process.env.URL || "https://www.wildberries.ru/tracking";
const N = process.env.N || "1234567890";

async function run(label, opts) {
  const browser = await chromium.launch(opts);
  const ctx = await browser.newContext({
    locale: "ru-RU",
    timezoneId: "Europe/Moscow",
    viewport: { width: 1280, height: 900 },
    userAgent:
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  });
  const page = await ctx.newPage();
  const hits = [];
  page.on("response", async (r) => {
    const u = r.url();
    if (!/wildberries|wb\.ru|wbbasket|track/i.test(u)) return;
    if (/\.(js|css|png|jpg|svg|woff2?|ico|webp)(\?|$)/i.test(u)) return;
    const ct = r.headers()["content-type"] || "";
    if (!/json/.test(ct)) return;
    let body = "";
    try { body = await r.text(); } catch {}
    hits.push({ s: r.status(), u, len: body.length, body: body.slice(0, 300) });
  });

  await page.goto(URL, { waitUntil: "domcontentloaded", timeout: 45000 }).catch((e) => console.log(label, "goto", e.message));
  await page.waitForTimeout(9000);

  console.log(`\n[${label}] url=${page.url()}`);
  console.log(`[${label}] title=${await page.title().catch(() => "")}`);
  console.log(`[${label}] text=${(await page.locator("body").innerText().catch(() => "")).replace(/\s+/g, " ").slice(0, 300)}`);
  console.log(`[${label}] json hits:`);
  for (const h of hits.slice(0, 8)) console.log("  ", h.s, h.u, "len", h.len, h.body.slice(0, 120));

  // попробуем ввести номер
  const inputs = await page.locator("input").count();
  console.log(`[${label}] inputs=${inputs}`);
  if (inputs > 0) {
    await page.locator("input").first().fill(N).catch(() => {});
    await page.keyboard.press("Enter").catch(() => {});
    await page.waitForTimeout(5000);
    console.log(`[${label}] after submit text=`, (await page.locator("body").innerText().catch(() => "")).replace(/\s+/g, " ").slice(0, 400));
  }

  await browser.close();
}

await run("headless", { headless: true, args: ["--no-sandbox", "--disable-blink-features=AutomationControlled"] });
if (process.env.HEADED === "1") {
  await run("msedge", { headless: false, channel: "msedge", args: ["--disable-blink-features=AutomationControlled"] });
}
