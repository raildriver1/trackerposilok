const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

async function wbx(ids, shard) {
  const q = shard ? `?shard=${encodeURIComponent(shard)}&lang=ru` : "?lang=ru";
  const r = await fetch(`https://wbx-status-tracker.wildberries.ru/api/v5/statuses${q}`, {
    method: "POST",
    headers: { "User-Agent": UA, Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify({ ids }),
  });
  const t = await r.text();
  console.log(`ids=${JSON.stringify(ids)} shard=${shard || "-"} -> ${r.status} ${t.replace(/\s+/g, " ").slice(0, 300)}`);
}

for (const ids of [["12345678"], ["1234567890"], ["M12345678"], ["WB12345678"]]) {
  await wbx(ids);
}
await wbx(["12345678"], "0");
await wbx(["12345678"], "static");

// GET variant
try {
  const r = await fetch("https://wbx-status-tracker.wildberries.ru/api/v5/statuses?ids=12345678&lang=ru", {
    headers: { "User-Agent": UA, Accept: "application/json" },
  });
  console.log("GET ->", r.status, (await r.text()).slice(0, 200));
} catch (e) {
  console.log("GET ERR", e.message);
}

// Yandex Market page HTML
const r = await fetch("https://market.yandex.ru/my/order/12345678", {
  headers: { "User-Agent": UA, Accept: "text/html", "Accept-Language": "ru-RU,ru;q=0.9" },
  redirect: "manual",
});
const t = await r.text();
console.log("\n[YM /my/order] status", r.status, "len", t.length, "loc", r.headers.get("location"));
const title = t.match(/<title[^>]*>([^<]*)</i);
console.log("title:", title ? title[1].trim() : null);
console.log("login?", /войти|вход|авториз|паспорт|passport/i.test(t));
console.log("snippet:", t.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").slice(0, 500));
