import { chromium } from "playwright";
const base = "https://xn----gtbcnlbesfjqhefv9jm.online";
const b = await chromium.launch({ headless: true, ignoreHTTPSErrors: true });
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, locale: "ru-RU" });
const p = await ctx.newPage();
const errs = [];
p.on("pageerror", (e) => errs.push("pageerror: " + e.message));
p.on("console", (m) => { if (m.type() === "error") errs.push("console: " + m.text()); });

const themeOf = () => p.evaluate(() => document.documentElement.getAttribute("data-theme"));
const bgOf = () => p.evaluate(() => getComputedStyle(document.body).backgroundColor);

const r = await p.goto(base + "/", { waitUntil: "networkidle" });
console.log("GET / ->", r.status(), "| theme:", await themeOf(), "| bg:", await bgOf());
const themeJs = await ctx.request.get(base + "/theme.js");
console.log("/theme.js ->", themeJs.status(), themeJs.headers()["content-type"]);

await p.locator("#theme-toggle").click();
console.log("after toggle:", await themeOf(), "| bg:", await bgOf(), "| ls:", await p.evaluate(() => localStorage.getItem("theme")));
await p.reload({ waitUntil: "networkidle" });
console.log("after reload:", await themeOf(), "| bg:", await bgOf());

for (const path of ["/requisites.html", "/oferta.html", "/privacy.html"]) {
  const res = await p.goto(base + path, { waitUntil: "networkidle" });
  const info = await p.evaluate(() => ({
    h1: document.querySelector("h1")?.textContent?.trim(),
    theme: document.documentElement.getAttribute("data-theme"),
    bg: getComputedStyle(document.body).backgroundColor,
    tokens: (document.body.innerText.match(/\{\{/g) || []).length,
    phone: /Телефон|\+7|8\s?\(|тел\./i.test(document.body.innerText),
    inn: document.body.innerText.includes("121523565620"),
    fio: document.body.innerText.includes("ХАБИБРАХМАНОВ"),
  }));
  console.log(path, res.status(), JSON.stringify(info));
}

await p.goto(base + "/", { waitUntil: "networkidle" });
const homeText = await p.evaluate(() => document.body.innerText);
console.log("home tokens:", (homeText.match(/\{\{/g) || []).length, "| home phone:", /Телефон|\+7\s?\(|8\s?\(9\d{2}\)/i.test(homeText));
console.log("errors:", errs.length ? errs.join(" | ") : "none");
await b.close();