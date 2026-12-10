import { chromium } from "playwright";
const base = "http://127.0.0.1:8099";
const b = await chromium.launch({ headless: true });
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, locale: "ru-RU" });
const p = await ctx.newPage();
const errs = [];
p.on("pageerror", (e) => errs.push("pageerror: " + e.message));
p.on("console", (m) => { if (m.type() === "error") errs.push("console: " + m.text()); });
p.on("response", (r) => { if (r.status() >= 400) errs.push(`${r.status()} ${r.url()}`); });

const themeOf = () => p.evaluate(() => document.documentElement.getAttribute("data-theme"));
const bgOf = () => p.evaluate(() => getComputedStyle(document.body).backgroundColor);

await p.goto(base + "/", { waitUntil: "networkidle" });
console.log("initial theme:", await themeOf(), "| body bg:", await bgOf());
await p.screenshot({ path: "scripts/v-light-home.png", fullPage: true });

await p.locator("#theme-toggle").click();
console.log("after click:", await themeOf(), "| body bg:", await bgOf(),
  "| localStorage:", await p.evaluate(() => localStorage.getItem("theme")));
await p.screenshot({ path: "scripts/v-dark-home.png", fullPage: true });

await p.reload({ waitUntil: "networkidle" });
console.log("after reload (persist):", await themeOf(), "| body bg:", await bgOf());

// legal page inherits dark from localStorage
for (const path of ["/requisites.html", "/oferta.html"]) {
  const r = await p.goto(base + path, { waitUntil: "networkidle" });
  console.log(path, r.status(), "theme:", await themeOf(), "| body bg:", await bgOf());
  await p.screenshot({ path: `scripts/v-dark${path.replace(/\W/g, "_")}.png`, fullPage: true });
}

// back to light and check legal page
await p.goto(base + "/requisites.html", { waitUntil: "networkidle" });
await p.locator("#theme-toggle").click();
console.log("legal light:", await themeOf(), "| body bg:", await bgOf());
await p.screenshot({ path: "scripts/v-light-req.png", fullPage: true });

// mobile
await p.setViewportSize({ width: 390, height: 844 });
await p.goto(base + "/", { waitUntil: "networkidle" });
await p.evaluate(() => localStorage.setItem("theme", "dark"));
await p.reload({ waitUntil: "networkidle" });
const ov = await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
const heroDisp = await p.evaluate(() => getComputedStyle(document.querySelector(".hero-art")).display);
const btnBox = await p.locator("#theme-toggle").boundingBox();
console.log("mobile dark theme:", await themeOf(), "| overflow:", ov, "| hero:", heroDisp, "| btn:", JSON.stringify(btnBox));
await p.screenshot({ path: "scripts/v-mobile-dark.png", fullPage: false });

console.log("errors:", errs.length ? errs.join(" | ") : "none");
await b.close();