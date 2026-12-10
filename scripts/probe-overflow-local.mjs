import { chromium } from "playwright";
import path from "node:path";
const url = "file:///" + path.resolve("public/index.html").replace(/\\/g, "/");
const b = await chromium.launch({ headless: true, ignoreHTTPSErrors: true });
for (const vw of [390, 360, 414]) {
  const ctx = await b.newContext({ viewport: { width: vw, height: 800 } });
  const p = await ctx.newPage();
  await p.goto(url, { waitUntil: "domcontentloaded" });
  const info = await p.evaluate(() => {
    const vw = window.innerWidth;
    const out = [];
    for (const el of document.querySelectorAll("*")) {
      const r = el.getBoundingClientRect();
      if (r.right > vw + 0.5 || r.left < -0.5) out.push({ tag: el.tagName.toLowerCase(), cls: String(el.className).slice(0, 40), right: Math.round(r.right) });
    }
    return { scrollWidth: document.documentElement.scrollWidth, offenders: out.slice(0, 10) };
  });
  console.log(`vw=${vw} scrollWidth=${info.scrollWidth} offenders=${JSON.stringify(info.offenders)}`);
  await ctx.close();
}
await b.close();
