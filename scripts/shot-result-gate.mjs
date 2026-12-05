import { chromium } from "playwright";

const NOW = "2025-12-06T09:00:00.000Z";
const events = [
  { at: "2025-12-06T07:00:00.000Z", status: "ready_for_pickup", title: "Готов к выдаче", location: "Казань, ПВЗ Серова 2" },
  { at: "2025-12-05T21:00:00.000Z", status: "in_transit", title: "Прибыл в пункт выдачи", location: "Казань" },
  { at: "2025-12-05T11:00:00.000Z", status: "in_transit", title: "В пути", location: "Нижний Новгород" },
  { at: "2025-12-04T18:00:00.000Z", status: "accepted", title: "Принят в сортировочном центре", location: "Москва" },
  { at: "2025-12-04T09:00:00.000Z", status: "accepted", title: "Принят в отделении", location: "Москва" },
  { at: "2025-12-03T15:00:00.000Z", status: "accepted", title: "Электронное уведомление", location: null },
  { at: "2025-12-03T11:00:00.000Z", status: "created", title: "Заказ создан", location: null },
];

const payload = {
  ok: true,
  data: {
    carrier: "russianpost-public",
    carrierName: "Почта России",
    number: "12345678901234",
    status: "ready_for_pickup",
    statusText: "Готов к выдаче",
    trackingState: "active",
    fetchedAt: NOW,
    events,
  },
};

const b = await chromium.launch({ headless: true });
const ctx = await b.newContext({ viewport: { width: 1360, height: 1000 }, locale: "ru-RU" });
const p = await ctx.newPage();
const errs = [];
p.on("pageerror", (e) => errs.push(e.message));
await p.route("**/api/track?**", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(payload) }));

await p.goto("http://127.0.0.1:8080/", { waitUntil: "networkidle" });
await p.fill("#num", "12345678901234");
await p.click("#go");
await p.waitForSelector("#out.show", { timeout: 10000 });

const info = await p.evaluate(() => {
  const gate = document.querySelector("#out .gate p");
  const locked = document.querySelector("#out .locked");
  const visible = [...document.querySelectorAll("#out .timeline > .ev")].length;
  const lockedRows = locked ? locked.querySelectorAll(".ev").length : 0;
  return {
    gateText: gate?.textContent.replace(/\s+/g, " ").trim() || "",
    visibleRows: visible,
    lockedRows,
    lockedBlurred: locked ? getComputedStyle(locked).filter : "",
    scrollX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
  };
});
console.log(JSON.stringify(info, null, 1));
console.log("pageerrors:", errs.length ? errs.join(" | ") : "none");

await p.locator("#out").screenshot({ path: "scripts/shot-result-gate.png" });
await ctx.close();
await b.close();
