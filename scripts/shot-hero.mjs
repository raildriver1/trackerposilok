import { chromium } from "playwright";

const base = "https://xn----gtbcnlbesfjqhefv9jm.online";
const b = await chromium.launch({ headless: true });

async function run(label, viewport) {
  const ctx = await b.newContext({ viewport, locale: "ru-RU", ignoreHTTPSErrors: true });
  const p = await ctx.newPage();
  const bad = [];
  p.on("response", (r) => {
    if (/\/img\/hero-girl\.png/.test(r.url()) && r.status() !== 200) bad.push(`${r.status()} ${r.url()}`);
  });
  await p.goto(base + "/", { waitUntil: "networkidle" });
  const info = await p.evaluate(() => {
    const art = document.querySelector(".hero-art");
    const img = document.querySelector(".hero-photo");
    const cs = art ? getComputedStyle(art) : null;
    const ic = img ? getComputedStyle(img) : null;
    return {
      artExists: !!art,
      artDisplay: cs ? cs.display : null,
      imgExists: !!img,
      imgVisible: img ? !!(img.offsetWidth || img.offsetHeight) : false,
      imgComplete: img ? img.complete : null,
      imgNatural: img ? `${img.naturalWidth}x${img.naturalHeight}` : null,
      imgBox: img ? `${img.offsetWidth}x${img.offsetHeight}` : null,
      overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
    };
  });
  console.log(`\n[${label}]`, JSON.stringify(info, null, 1));
  console.log("bad img responses:", bad.length ? bad.join(", ") : "none");
  await p.screenshot({ path: `scripts/shot-hero-${label}.png`, fullPage: false });
  await ctx.close();
}

await run("desktop", { width: 1440, height: 900 });
await run("tablet", { width: 900, height: 900 });
await run("mobile", { width: 390, height: 844 });
await b.close();
