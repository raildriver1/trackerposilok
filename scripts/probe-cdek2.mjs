import { chromium } from "playwright";

const N = process.env.N || "10192604102";
const headed = process.env.HEADED === "1";

async function attempt(label, opts) {
  const browser = await chromium.launch(opts);
  const ctx = await browser.newContext({
    locale: "ru-RU",
    timezoneId: "Europe/Moscow",
    viewport: { width: 1280, height: 900 },
    userAgent:
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    extraHTTPHeaders: {
      "Accept-Language": "ru-RU,ru;q=0.9,en;q=0.8",
      "sec-ch-ua": '"Chromium";v="131", "Not_A Brand";v="24", "Google Chrome";v="131"',
      "sec-ch-ua-mobile": "?0",
      "sec-ch-ua-platform": '"Windows"',
    },
  });
  const page = await ctx.newPage();
  const hits = [];
  page.on("response", async (res) => {
    const u = res.url();
    if (!/cdek\./.test(u)) return;
    if (/\\.(js|css|png|jpg|svg|woff2?|ico)(\\?|$)/i.test(u)) return;
    const ct = res.headers()["content-type"] || "";
    if (!/json/.test(ct)) return;
    let body = "";
    try {
      body = await res.text();
    } catch {}
    hits.push({ status: res.status(), url: u, len: body.length, body: body.slice(0, 300) });
  });
  await page
    .goto(`https://www.cdek.ru/ru/tracking?order_id=${N}`, { waitUntil: "domcontentloaded", timeout: 45000 })
    .catch((e) => console.log(label, "goto", e.message));
  await page.waitForTimeout(12000);
  const text = (await page.locator("body").innerText().catch(() => "")).replace(/\\s+/g, " ").trim();
  console.log(`\\n[${label}] HTTP TEXT:`, text.slice(0, 500));
  console.log(`[${label}] JSON hits:`, hits.length);
  for (const h of hits) console.log("  ", h.status, h.url, "len", h.len, h.body.slice(0, 160));
  await browser.close();
}

await attempt("headless", { headless: true, args: ["--no-sandbox", "--disable-blink-features=AutomationControlled"] });
if (headed) {
  try {
    await attempt("headed-chrome", { headless: false, channel: "chrome", args: ["--disable-blink-features=AutomationControlled"] });
  } catch (e) {
    console.log("headed failed:", e.message);
  }
}
