import { chromium } from "playwright";
const base = "https://xn----gtbcnlbesfjqhefv9jm.online";
const b = await chromium.launch({ headless: true, ignoreHTTPSErrors: true });
const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, locale: "ru-RU" });
const p = await ctx.newPage();
await p.goto(base + "/", { waitUntil: "networkidle" });
const info = await p.evaluate(() => {
  const vw = window.innerWidth;
  const out = [];
  const all = document.querySelectorAll("*");
  for (const el of all) {
    const r = el.getBoundingClientRect();
    if (r.right > vw + 0.5 || r.left < -0.5) {
      out.push({
        tag: el.tagName.toLowerCase(),
        cls: el.className && el.className.toString().slice(0, 40),
        left: Math.round(r.left),
        right: Math.round(r.right),
        width: Math.round(r.width),
        text: (el.textContent || "").trim().slice(0, 30),
      });
    }
  }
  return { vw, scrollWidth: document.documentElement.scrollWidth, offenders: out.slice(0, 25) };
});
console.log(JSON.stringify(info, null, 2));
await b.close();
