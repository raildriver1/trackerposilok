import { chromium } from "playwright";

const N = process.env.N || "80512525079806";
const targets = [
  { name: "pochta", url: "https://www.pochta.ru/tracking", wait: 12000 },
  { name: "track24", url: "https://track24.ru/", wait: 12000 },
  { name: "17track", url: "https://www.17track.net/ru", wait: 14000 },
  { name: "parcelsapp-reload", url: `https://parcelsapp.com/en/tracking/${N}`, wait: 8000, reload: true },
  { name: "cdek", url: "https://www.cdek.ru/ru/tracking", wait: 12000 },
];

const GOOD = /Казань|Рассказово|доставлен|вручен|прибыл|delivered|in transit|в пути|не найден|not found/i;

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
    await page.goto(t.url, { waitUntil: "domcontentloaded", timeout: 30000 }).catch(() => {});
    await page.waitForTimeout(3000);

    if (t.reload) {
      await page.reload({ waitUntil: "domcontentloaded" }).catch(() => {});
      await page.waitForTimeout(t.wait);
    } else {
      const inputs = page.locator('input[type="text"], input:not([type]), input[type="search"]');
      const count = await inputs.count().catch(() => 0);
      let filled = false;
      for (let i = 0; i < Math.min(count, 6); i++) {
        const el = inputs.nth(i);
        const visible = await el.isVisible().catch(() => false);
        if (!visible) continue;
        await el.fill(N).catch(() => {});
        filled = true;
        break;
      }
      if (filled) {
        await page.keyboard.press("Enter").catch(() => {});
        await page.waitForTimeout(t.wait);
        const btns = page.getByRole("button");
        const bc = await btns.count().catch(() => 0);
        for (let i = 0; i < Math.min(bc, 8); i++) {
          const label = (await btns.nth(i).innerText().catch(() => "")) || "";
          if (/отслед|провер|найти|track/i.test(label)) {
            await btns.nth(i).click({ timeout: 3000 }).catch(() => {});
            await page.waitForTimeout(6000);
            break;
          }
        }
      }
    }

    text = await page.locator("body").innerText({ timeout: 8000 }).catch(() => "");
  } catch (e) {
    text = `ERROR: ${e.message}`;
  }

  const clean = text.replace(/\s+/g, " ").trim();
  const has = clean.includes(N) ? "num+" : "num-";
  const good = GOOD.test(clean) ? "MATCH" : "no-match";
  console.log(`\n===== ${t.name} [${page.url()}] ${has} ${good} len=${clean.length}`);
  console.log(clean.slice(0, 900));
  await page.close().catch(() => {});
}

await browser.close();
