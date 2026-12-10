import { chromium } from "playwright";
const base = "http://127.0.0.1:8099";
const b = await chromium.launch({ headless: true });
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, locale: "ru-RU" });
const p = await ctx.newPage();
await p.goto(base + "/", { waitUntil: "networkidle" });
await p.evaluate(() => localStorage.setItem("theme", "dark"));
await p.reload({ waitUntil: "networkidle" });
const probe = await p.evaluate(() => {
  const g = (sel, prop = "backgroundColor") => {
    const el = document.querySelector(sel);
    return el ? getComputedStyle(el)[prop] : "none";
  };
  return {
    feature: g(".feature"),
    band: g("section.band"),
    page: g("body"),
    card: g(".plan"),
    step: g(".step"),
    review: g(".review"),
    faq: g(".faq details"),
    hero: g(".hero", "backgroundImage").slice(0, 90),
    planHotBorder: g(".plan.hot", "borderColor"),
    faqOpen: getComputedStyle(document.querySelector(".faq details")).borderColor,
    chip: g(".chip"),
    chipShadow: g(".chip", "boxShadow"),
    navLink: g(".nav-links", "color"),
    muted: g(".feature p", "color"),
    heroPhotoFilter: g(".hero-photo", "filter"),
  };
});
console.log(JSON.stringify(probe, null, 2));
await b.close();