import { chromium } from "playwright";
const base = "http://127.0.0.1:8099";
const b = await chromium.launch({ headless: true });
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, locale: "ru-RU" });
const p = await ctx.newPage();
const errs = [];
p.on("pageerror", (e) => errs.push(e.message));
p.on("response", (r) => { if (r.status() >= 400) errs.push(`${r.status()} ${r.url()}`); });
await p.goto(base + "/", { waitUntil: "networkidle" });
await p.screenshot({ path: "scripts/local-full.png", fullPage: true });
console.log("hero hidden mobile?");
await p.setViewportSize({ width: 390, height: 844 });
const disp = await p.evaluate(() => getComputedStyle(document.querySelector(".hero-art")).display);
console.log("mobile hero display:", disp);
for (const path of ["/oferta.html", "/privacy.html", "/requisites.html"]) {
  const r = await p.goto(base + path, { waitUntil: "domcontentloaded" });
  console.log(path, "->", r.status(), "| h1:", await p.locator("h1").first().innerText().catch(() => "?"));
}
console.log("errors:", errs.length ? errs.join(" | ") : "none");
await b.close();
