import { chromium } from "playwright";
const base = "http://127.0.0.1:8099";
const b = await chromium.launch({ headless: true });
const ctx = await b.newContext({ viewport: { width: 1200, height: 900 }, locale: "ru-RU", deviceScaleFactor: 2 });
const p = await ctx.newPage();
await p.route("**/api/track**", (route) =>
  route.fulfill({
    status: 502,
    contentType: "application/json; charset=utf-8",
    body: JSON.stringify({
      ok: false,
      error: {
        code: "upstream_error",
        message: "Ozon не принимает автоматические запросы с этого сервера. Проверьте номер на сайте Ozon — ссылка ниже.",
        details: { status: 307, site: "https://tracking.ozon.ru" },
      },
    }),
  }),
);
await p.goto(base + "/", { waitUntil: "networkidle" });
await p.fill("#num", "123456789012345");
await p.click("#go");
await p.waitForSelector("#toast.show");
const info = await p.evaluate(() => {
  const t = document.getElementById("toast");
  const a = t.querySelector("a.toast-link");
  return { text: t.textContent.trim(), href: a?.href, cls: t.className };
});
console.log(JSON.stringify(info));
await p.locator("#toast").screenshot({ path: "scripts/v-toast-link.png" });
await b.close();