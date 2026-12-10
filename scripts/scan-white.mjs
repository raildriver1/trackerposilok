import { chromium } from "playwright";
const base = "http://127.0.0.1:8099";
const b = await chromium.launch({ headless: true });
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, locale: "ru-RU" });
const p = await ctx.newPage();
for (const path of ["/", "/oferta.html", "/privacy.html", "/requisites.html"]) {
  await p.goto(base + path, { waitUntil: "networkidle" });
  await p.evaluate(() => localStorage.setItem("theme", "dark"));
  await p.reload({ waitUntil: "networkidle" });
  const res = await p.evaluate(() => {
    const out = [];
    const lum = (c) => {
      const m = c.match(/rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?\)/);
      if (!m) return null;
      const [r, g, bl, a] = [+m[1], +m[2], +m[3], m[4] === undefined ? 1 : +m[4]];
      if (a < 0.2) return null;
      return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
    };
    for (const el of document.querySelectorAll("body *")) {
      const cs = getComputedStyle(el);
      const bg = cs.backgroundColor;
      const L = lum(bg);
      if (L === null || L < 200) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 24 || r.height < 12) continue;
      if (cs.backgroundImage !== "none") continue;
      out.push({
        tag: el.tagName.toLowerCase(),
        cls: (el.className || "").toString().slice(0, 40),
        bg,
        w: Math.round(r.width),
        h: Math.round(r.height),
      });
    }
    return out.slice(0, 20);
  });
  console.log(path, JSON.stringify(res));
  await p.screenshot({ path: "scripts/dark-" + path.replace(/\W/g, "_") + ".png", fullPage: true });
}
await b.close();