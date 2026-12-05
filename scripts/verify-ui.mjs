import { chromium } from "playwright";

const BASE = process.env.BASE || "http://127.0.0.1:8080";
const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
const ctx = await browser.newContext({
  locale: "ru-RU",
  timezoneId: "Europe/Moscow",
  viewport: { width: 1360, height: 900 },
});
const page = await ctx.newPage();
const errs = [];
page.on("console", (m) => { if (m.type() === "error") errs.push(m.text()); });
page.on("pageerror", (e) => errs.push("PAGEERROR: " + e.message));

await page.goto(BASE + "/", { waitUntil: "networkidle", timeout: 30000 });
await page.screenshot({ path: "scripts/shot-hero.png" });
await page.screenshot({ path: "scripts/shot-full.png", fullPage: true });

// форма: реальный номер
await page.fill("#num", "80512525079806");
await page.click("#go");
await page.waitForFunction(() => document.getElementById("out")?.classList.contains("show"), { timeout: 20000 }).catch(() => {});
await page.waitForTimeout(300);
await page.screenshot({ path: "scripts/shot-result.png" });

const info = await page.evaluate(() => ({
  shown: document.getElementById("out")?.classList.contains("show"),
  head: document.querySelector("#out .r-num")?.textContent,
  pill: document.querySelector("#out .pill")?.textContent,
  events: document.querySelectorAll("#out .ev").length,
  locked: document.querySelectorAll("#out .locked .ev").length,
  gate: !!document.querySelector("#out .gate"),
  toast: document.getElementById("toast")?.textContent,
  toastShown: document.getElementById("toast")?.classList.contains("show"),
}));
console.log("RESULT-FORM:", JSON.stringify(info));

// форма: валидный без данных
await page.fill("#num", "80000000012344");
await page.click("#go");
await page.waitForTimeout(1500);
const info2 = await page.evaluate(() => ({
  pill: document.querySelector("#out .pill")?.textContent,
  toast: document.getElementById("toast")?.textContent,
  toastShown: document.getElementById("toast")?.classList.contains("show"),
}));
console.log("NO-DATA:", JSON.stringify(info2));

// форма: мусор
await page.fill("#num", "ZZZ999ZZZ");
await page.click("#go");
await page.waitForTimeout(1800);
const info3 = await page.evaluate(() => ({
  shown: document.getElementById("toast")?.classList.contains("show"),
  toast: document.getElementById("toast")?.textContent,
}));
console.log("GARBAGE:", JSON.stringify(info3));
await page.screenshot({ path: "scripts/shot-error.png" });

console.log("CONSOLE-ERRORS:", JSON.stringify(errs));
await browser.close();
