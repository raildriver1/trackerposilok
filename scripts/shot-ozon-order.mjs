import { chromium } from "playwright";

const b = await chromium.launch({ headless: true });
const ctx = await b.newContext({ viewport: { width: 1360, height: 900 }, locale: "ru-RU" });
const p = await ctx.newPage();
const errs = [];
p.on("pageerror", (e) => errs.push(e.message));

await p.goto("http://127.0.0.1:8080/", { waitUntil: "networkidle" });
await p.fill("#num", "55075874-0034");
await p.click("#go");
await p.waitForTimeout(2500);

const info = await p.evaluate(() => {
  const t = document.querySelector(".toast, #toast, .error, .form-track__error, [class*='error']");
  return {
    visibleToasts: [...document.querySelectorAll(".toast, [class*='toast']")]
      .filter((e) => e.offsetParent !== null)
      .map((e) => e.textContent.replace(/\\s+/g, " ").trim())
      .join(" | "),
    outShown: document.getElementById("out")?.classList.contains("show") || false,
    outErr: document.querySelector("#out .r-error, #out [class*='error']")?.textContent?.trim() || "",
    bodyText: document.body.innerText.replace(/\\s+/g, " ").slice(0, 200),
  };
});
console.log(JSON.stringify(info, null, 1));
console.log("pageerrors:", JSON.stringify(errs));
await p.screenshot({ path: "scripts/shot-ozon-order-error.png" });
await b.close();
