import { chromium } from "playwright";

const base = "https://xn----gtbcnlbesfjqhefv9jm.online";
const b = await chromium.launch({ headless: true });
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, locale: "ru-RU", ignoreHTTPSErrors: true });
const p = await ctx.newPage();
await p.goto(base + "/", { waitUntil: "networkidle" });
await p.screenshot({ path: "scripts/full-desktop.png", fullPage: true });
await ctx.close();
await b.close();
console.log("done");
