import { chromium } from "playwright";
const base = "https://xn----gtbcnlbesfjqhefv9jm.online";
const b = await chromium.launch({ headless: true });
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, locale: "ru-RU", deviceScaleFactor: 2 });
const p = await ctx.newPage();
const errs = [];
p.on("console", (m) => { if (m.type() === "error") errs.push(m.text()); });
await p.goto(base + "/", { waitUntil: "networkidle" });

// light
await p.locator(".chips").screenshot({ path: "scripts/live-chips-light.png" });
const light = await p.evaluate(() => {
  const c = document.querySelector(".chip");
  const i = c.querySelector("img");
  return { theme: document.documentElement.dataset.theme || "light", chipBg: getComputedStyle(c).backgroundColor, imgBg: getComputedStyle(i).backgroundColor, imgH: i.getBoundingClientRect().height };
});

// dark
await p.evaluate(() => localStorage.setItem("theme", "dark"));
await p.reload({ waitUntil: "networkidle" });
await p.locator(".chips").screenshot({ path: "scripts/live-chips-dark.png" });
const dark = await p.evaluate(() => {
  const c = document.querySelector(".chip");
  const i = c.querySelector("img");
  return { theme: document.documentElement.dataset.theme, chipBg: getComputedStyle(c).backgroundColor, imgBg: getComputedStyle(i).backgroundColor, imgH: i.getBoundingClientRect().height, filter: getComputedStyle(i).filter };
});

// mobile overflow in dark
await p.setViewportSize({ width: 390, height: 844 });
await p.waitForTimeout(300);
const overflow = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

// reset theme for sanity
await p.evaluate(() => localStorage.removeItem("theme"));

console.log(JSON.stringify({ light, dark, overflow, errs }, null, 2));
await b.close();