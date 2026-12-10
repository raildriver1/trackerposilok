import { chromium } from "playwright";
const base = "http://127.0.0.1:8099";
const b = await chromium.launch({ headless: true });
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, locale: "ru-RU", deviceScaleFactor: 2 });
const p = await ctx.newPage();
await p.goto(base + "/", { waitUntil: "networkidle" });
await p.locator("#services").screenshot({ path: "scripts/vchips-light.png" });
await p.evaluate(() => localStorage.setItem("theme", "dark"));
await p.reload({ waitUntil: "networkidle" });
await p.locator("#services").screenshot({ path: "scripts/vchips-dark.png" });
const info = await p.evaluate(() => {
  const chip = document.querySelector(".chip");
  const img = document.querySelector(".chip img");
  return {
    chipBg: getComputedStyle(chip).backgroundColor,
    imgBg: getComputedStyle(img).backgroundColor,
    imgRect: img.getBoundingClientRect().height,
    overflow: document.documentElement.scrollWidth - window.innerWidth,
  };
});
console.log(JSON.stringify(info));
await b.close();