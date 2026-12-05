import { chromium } from "playwright";

const base = "http://127.0.0.1:8080";
const b = await chromium.launch({ headless: true });

async function run(label, viewport) {
  const ctx = await b.newContext({ viewport, locale: "ru-RU" });
  const p = await ctx.newPage();
  const bad = [];
  p.on("response", (r) => {
    if (/\/img\/logos\//.test(r.url()) && r.status() !== 200) bad.push(`${r.status()} ${r.url()}`);
  });
  const errs = [];
  p.on("pageerror", (e) => errs.push(e.message));

  await p.goto(base + "/", { waitUntil: "networkidle" });
  const info = await p.evaluate(() => {
    const chips = [...document.querySelectorAll("#services .chip")];
    return {
      chips: chips.length,
      chipAlts: chips.map((c) => c.querySelector("img")?.getAttribute("alt")),
      imgLoaded: chips.map((c) => {
        const i = c.querySelector("img");
        return i ? i.complete && i.naturalWidth > 0 : false;
      }),
      options: [...document.querySelectorAll("#carrier option")].map((o) => o.textContent.trim()),
      overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
      scrollW: document.documentElement.scrollWidth,
      clientW: document.documentElement.clientWidth,
    };
  });
  console.log(`\n[${label}]`, JSON.stringify(info, null, 1));
  console.log("bad logo responses:", bad.length ? bad.join(", ") : "none");
  console.log("pageerrors:", errs.length ? errs.join(" | ") : "none");

  await p.locator("#services .chips").screenshot({ path: `scripts/shot-services-${label}.png` });
  await p.screenshot({ path: `scripts/shot-landing-${label}.png`, fullPage: false });
  await ctx.close();
}

await run("desktop", { width: 1360, height: 900 });
await run("mobile", { width: 390, height: 844 });
await b.close();
