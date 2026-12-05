import { chromium } from "playwright";

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const ID = process.env.ID || "12345678901234";

const browser = await chromium.launch({ headless: true, args: ["--no-sandbox", "--disable-blink-features=AutomationControlled"] });
const ctx = await browser.newContext({ locale: "ru-RU", timezoneId: "Europe/Moscow", viewport: { width: 1280, height: 900 }, userAgent: UA });
const page = await ctx.newPage();

const net = [];
page.on("request", (r) => {
  const rt = r.resourceType();
  if (rt === "xhr" || rt === "fetch") net.push(`>>> ${r.method()} ${r.url()}\n    body: ${(r.postData() || "").slice(0, 400)}`);
});
page.on("response", async (r) => {
  const rt = r.request().resourceType();
  if (rt === "xhr" || rt === "fetch") {
    let b = "";
    try { b = (await r.text()).slice(0, 400); } catch {}
    net.push(`<<< ${r.status()} ${r.url()}\n    ${b.replace(/\s+/g, " ")}`);
  }
});

await page.goto("https://fivepost.ru/tracking/", { waitUntil: "domcontentloaded", timeout: 60000 }).catch((e) => console.log("goto", e.message));
await page.waitForTimeout(9000);

// найти поле ввода и кнопку
const fields = await page.evaluate(() => ({
  inputs: [...document.querySelectorAll("input")].map((i) => ({ type: i.type, ph: i.placeholder, name: i.name, id: i.id })),
  buttons: [...document.querySelectorAll("button")].map((b) => ({ text: b.textContent.trim().slice(0, 40), type: b.type })).filter((b) => b.text),
}));
console.log("fields:", JSON.stringify(fields));

net.length = 0;

// ввести номер и нажать «Найти»
const inp = page.locator("input").first();
await inp.fill(ID).catch(() => {});
await page.waitForTimeout(500);
await page.keyboard.press("Enter").catch(() => {});
await page.waitForTimeout(9000);

console.log("\nbody after search:", (await page.locator("body").innerText().catch(() => "")).replace(/\s+/g, " ").slice(0, 300));
console.log("\n--- xhr/fetch ---");
console.log(net.join("\n") || "(none)");

await browser.close();
