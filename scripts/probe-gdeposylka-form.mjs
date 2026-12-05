import { chromium } from "playwright";

const nums = process.env.NUMS
  ? process.env.NUMS.split(",")
  : ["80512525079806", "80000000012345", "80000000012346", "80000000012347", "80000000012348"];

const browser = await chromium.launch({
  headless: process.env.HEADED ? false : true,
  args: ["--disable-blink-features=AutomationControlled", "--no-sandbox"],
});
const ctx = await browser.newContext({
  locale: "ru-RU",
  timezoneId: "Europe/Moscow",
  viewport: { width: 1280, height: 900 },
  userAgent:
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
});

const page = await ctx.newPage();
await page.goto("https://gdeposylka.ru/", { waitUntil: "domcontentloaded", timeout: 30000 });
await page.waitForTimeout(2500);

for (const n of nums) {
  let out = { number: n };
  try {
    await page.goto("https://gdeposylka.ru/", { waitUntil: "domcontentloaded", timeout: 30000 });
    await page.waitForTimeout(1200);

    const input = page.locator('input[name="tracking_form[tracking_number]"]').first();
    await input.fill(n);
    await page.locator('button[name="tracking_form[track]"]').first().click();

    await page.waitForLoadState("domcontentloaded", { timeout: 30000 }).catch(() => {});
    await page.waitForTimeout(7000);

    const html = await page.content();
    const bodyText = await page.locator("body").innerText().catch(() => "");
    const frames = page.frames().map((f) => f.url()).filter((u) => /challenge|captcha|turnstile/.test(u));

    out.url = page.url();
    out.events = (html.match(/class="checkpoint-status"/g) || []).length;
    out.captchaDiv = /cf-turnstile/.test(html);
    out.captchaFrames = frames;
    out.notFound = /не смогли отследить|не найден|не удалось найти/.test(bodyText);
    out.trackStarted = /Отслеживание начато|Начнём отслеживать|начнем отслеживать|Поставили в очередь|добавлен/i.test(
      bodyText,
    );
    out.snippet = bodyText.replace(/\s+/g, " ").slice(0, 260);
  } catch (e) {
    out.error = e.message;
  }
  console.log(JSON.stringify(out));
}

const cookies = await ctx.cookies();
console.log(
  "COOKIES:",
  cookies.map((c) => `${c.name}=${String(c.value).slice(0, 18)}… (${c.domain})`).join(" | "),
);

await browser.close();
