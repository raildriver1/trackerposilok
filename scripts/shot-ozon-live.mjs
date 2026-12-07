import { chromium } from "playwright";

const BASE = process.env.BASE || "http://127.0.0.1:8080";
const N = process.env.N || "41450876-0307-2";

const b = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
const ctx = await b.newContext({ viewport: { width: 1280, height: 1200 }, locale: "ru-RU", timezoneId: "Europe/Moscow" });
const p = await ctx.newPage();
const errs = [];
p.on("pageerror", (e) => errs.push(e.message));

await p.goto(BASE + "/", { waitUntil: "networkidle", timeout: 30000 });
await p.fill("#num", N);
await p.click("#go");
await p.waitForFunction(() => document.getElementById("out")?.classList.contains("show"), { timeout: 30000 }).catch(() => {});
await p.waitForTimeout(400);

const info = await p.evaluate(() => ({
  shown: document.getElementById("out")?.classList.contains("show"),
  number: document.querySelector("#out .r-num")?.textContent?.trim(),
  carrier: document.querySelector("#out .r-carrier")?.textContent?.trim(),
  pill: document.querySelector("#out .pill")?.textContent?.trim(),
  events: document.querySelectorAll("#out .ev").length,
  locked: document.querySelectorAll("#out .locked .ev").length,
  overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
}));
console.log("UI:", JSON.stringify(info, null, 1));
console.log("pageerrors:", errs.length ? errs.join(" | ") : "none");
await p.locator("#out").screenshot({ path: "scripts/shot-ozon-live.png" });
await ctx.close();
await b.close();
