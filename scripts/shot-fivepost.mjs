import { chromium } from "playwright";

const BASE = process.env.BASE || "http://127.0.0.1:8080";
const GOOD = process.env.N || "P05723879985";
const BAD = process.env.BAD || "12345678901234";

const b = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
const ctx = await b.newContext({ viewport: { width: 1280, height: 1200 }, locale: "ru-RU", timezoneId: "Europe/Moscow" });
const p = await ctx.newPage();
const errs = [];
p.on("pageerror", (e) => errs.push(e.message));

await p.goto(BASE + "/", { waitUntil: "networkidle", timeout: 30000 });

// найдено
await p.fill("#num", GOOD);
await p.click("#go");
await p.waitForFunction(() => document.getElementById("out")?.classList.contains("show"), { timeout: 30000 }).catch(() => {});
await p.waitForTimeout(400);
const found = await p.evaluate(() => ({
  shown: document.getElementById("out")?.classList.contains("show"),
  number: document.querySelector("#out .r-num")?.textContent?.trim(),
  pill: document.querySelector("#out .pill")?.textContent?.trim(),
  events: document.querySelectorAll("#out .ev").length,
  locked: document.querySelectorAll("#out .locked .ev").length,
}));
console.log("FOUND:", JSON.stringify(found));
await p.locator("#out").screenshot({ path: "scripts/shot-fivepost-found.png" });

// не найдено
await p.fill("#num", BAD);
await p.click("#go");
await p.waitForTimeout(4000);
const miss = await p.evaluate(() => ({
  toast: document.getElementById("toast")?.textContent?.trim(),
  toastShown: document.getElementById("toast")?.classList.contains("show"),
  shown: document.getElementById("out")?.classList.contains("show"),
}));
console.log("NOT-FOUND:", JSON.stringify(miss));
await p.screenshot({ path: "scripts/shot-fivepost-notfound.png" });

console.log("pageerrors:", errs.length ? errs.join(" | ") : "none");
await ctx.close();
await b.close();
