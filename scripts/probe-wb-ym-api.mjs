const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

async function tryReq(label, url, opts) {
  try {
    const r = await fetch(url, { ...opts, headers: { "User-Agent": UA, Accept: "application/json", ...(opts?.headers || {}) } });
    const t = await r.text();
    console.log(`\n[${label}] ${r.status} ${url}`);
    console.log(t.replace(/\s+/g, " ").slice(0, 400));
  } catch (e) {
    console.log(`\n[${label}] ERR ${e.message}`);
  }
}

// 1) WB status tracker without auth/shard
await tryReq("wbx no-shard", "https://wbx-status-tracker.wildberries.ru/api/v5/statuses?lang=ru", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ ids: ["12345678"] }),
});

// 2) WB status tracker with a bogus shard
await tryReq("wbx shard=1", "https://wbx-status-tracker.wildberries.ru/api/v5/statuses?shard=1&lang=ru", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ ids: ["12345678"] }),
});

// 3) WB public order/track pages
for (const u of [
  "https://www.wildberries.ru/webapi/check-redirect/tracking",
  "https://www.wildberries.ru/webapi/v2/orders/tracking?orderId=12345678",
  "https://track.wildberries.ru/api/v1/tracking?number=12345678",
]) {
  await tryReq("wb-page", u, { method: "GET" });
}

// 4) Yandex Market guest order pages
for (const u of [
  "https://market.yandex.ru/orders/12345678",
  "https://market.yandex.ru/my/order/12345678",
  "https://market.yandex.ru/order-status?orderId=12345678",
]) {
  try {
    const r = await fetch(u, { headers: { "User-Agent": UA, Accept: "text/html", "Accept-Language": "ru-RU" }, redirect: "manual" });
    const loc = r.headers.get("location");
    console.log(`\n[ym] ${r.status} ${u} -> ${loc || ""}`);
  } catch (e) {
    console.log(`\n[ym] ERR ${u} ${e.message}`);
  }
}
