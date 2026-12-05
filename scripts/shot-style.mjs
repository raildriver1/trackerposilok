import { chromium } from "playwright";

const BASE = process.env.BASE || "http://127.0.0.1:8080";
const b = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
const ctx = await b.newContext({ viewport: { width: 1360, height: 900 }, locale: "ru-RU", timezoneId: "Europe/Moscow" });
const p = await ctx.newPage();
const errs = [];
p.on("pageerror", (e) => errs.push(e.message));
const bad = [];
p.on("response", (r) => { if (r.status() >= 400) bad.push(`${r.status()} ${r.url()}`); });

await p.goto(BASE + "/", { waitUntil: "networkidle", timeout: 30000 });
await p.evaluate(() => document.fonts.ready);
await p.waitForTimeout(400);

const info = await p.evaluate(() => {
  const body = getComputedStyle(document.body).fontFamily;
  const h1 = getComputedStyle(document.querySelector("h1")).fontFamily;
  const chipImgs = [...document.querySelectorAll(".chip img")].map((i) => Math.round(i.getBoundingClientRect().height));
  const fIco = document.querySelector(".f-ico")?.getBoundingClientRect().height || 0;
  const fIcoSvg = document.querySelector(".f-ico svg")?.getBoundingClientRect().height || 0;
  const logoMark = document.querySelector(".logo-mark")?.getBoundingClientRect().height || 0;
  return {
    bodyFont: body,
    h1Font: h1,
    manropeLoaded: document.fonts.check('16px "Manrope"'),
    chipImgHeights: chipImgs,
    featureIconBox: fIco,
    featureIconSvg: fIcoSvg,
    logoMarkH: logoMark,
    overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
  };
});
console.log("INFO:", JSON.stringify(info, null, 1));
console.log("bad responses:", bad.length ? bad.join(" | ") : "none");
console.log("pageerrors:", errs.length ? errs.join(" | ") : "none");

await p.screenshot({ path: "scripts/shot-style-hero.png" });
await p.locator("#services").screenshot({ path: "scripts/shot-style-services.png" });
await p.locator("#features").screenshot({ path: "scripts/shot-style-features.png" });
await ctx.close();
await b.close();
