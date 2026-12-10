import { chromium } from "playwright";
const base = "http://127.0.0.1:8099";
const b = await chromium.launch({ headless: true });
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, locale: "ru-RU", deviceScaleFactor: 2 });
const p = await ctx.newPage();

const measure = async () =>
  p.evaluate(() =>
    [...document.querySelectorAll(".chip")].map((c) => {
      const i = c.querySelector("img");
      const cr = c.getBoundingClientRect();
      const ir = i.getBoundingClientRect();
      return {
        brand: c.getAttribute("title"),
        chip: [Math.round(cr.width), Math.round(cr.height)],
        img: [Math.round(ir.width), Math.round(ir.height)],
        chipBg: getComputedStyle(c).backgroundColor,
        imgBg: getComputedStyle(i).backgroundColor,
      };
    })
  );

await p.goto(base + "/", { waitUntil: "networkidle" });
const light = await measure();
const lightH = await p.evaluate(() => document.documentElement.scrollHeight);

await p.evaluate(() => localStorage.setItem("theme", "dark"));
await p.reload({ waitUntil: "networkidle" });
const dark = await measure();
const darkH = await p.evaluate(() => document.documentElement.scrollHeight);

const diffs = light.map((l, n) => ({
  brand: l.brand,
  lightImg: l.img.join("x"),
  darkImg: dark[n].img.join("x"),
  lightChip: l.chip.join("x"),
  darkChip: dark[n].chip.join("x"),
  sameSize: l.img[0] === dark[n].img[0] && l.img[1] === dark[n].img[1],
  sameChip: l.chip[0] === dark[n].chip[0] && l.chip[1] === dark[n].chip[1],
}));

console.log(JSON.stringify({ diffs, pageHeight: { light: lightH, dark: darkH }, darkBg: dark[0].chipBg, darkImgBg: dark[0].imgBg }, null, 2));
await p.evaluate(() => localStorage.removeItem("theme"));
await b.close();