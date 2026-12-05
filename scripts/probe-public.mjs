import { chromium } from "playwright";

const N = process.env.N || "80512525079806";

const targets = [
  { name: "track24", url: `https://track24.ru/?code=${N}`, wait: 9000 },
  { name: "parcelsapp", url: `https://parcelsapp.com/en/tracking/${N}`, wait: 9000 },
  { name: "17track", url: `https://www.17track.net/en/track?nums=${N}`, wait: 12000 },
  { name: "boxberry", url: `https://boxberry.ru/tracking?track=${N}`, wait: 9000 },
  { name: "postal.ninja", url: `https://postal.ninja/en/track?n=${N}`, wait: 9000 },
];

const GOOD = /доставлен|вручен|прибыл|Казань|Рассказово|delivered|in transit|в пути|не найден|not found|no tracking|информация о посылке/i;

const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
const ctx = await browser.newContext({
  locale: "ru-RU",
  timezoneId: "Europe/Moscow",
  userAgent:
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
});

for (const t of targets) {
  const page = await ctx.newPage();
  let text = "";
  try {
    await page.goto(t.url, { waitUntil: "domcontentloaded", timeout: 25000 }).catch(() => {});
    await page.waitForTimeout(t.wait);
    text = await page.locator("body").innerText({ timeout: 5000 }).catch(() => "");
    if (!text) text = await page.content();
  } catch (e) {
    text = `ERROR: ${e.message}`;
  }
  const clean = text.replace(/\s+/g, " ").trim();
  const num = clean.includes(N) ? "num+ " : "num- ";
  const good = GOOD.test(clean) ? "MATCH" : "no-match";
  console.log(`\n===== ${t.name} [${page.url()}] ${num}${good} len=${clean.length}`);
  console.log(clean.slice(0, 700));
  await page.close().catch(() => {});
}

await browser.close();
