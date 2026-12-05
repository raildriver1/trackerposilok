const base = "http://127.0.0.1:8080";

async function get(path) {
  const t0 = Date.now();
  const r = await fetch(base + path);
  const j = await r.json().catch(() => null);
  const d = j?.data;
  console.log(`\n${path} -> ${r.status} (${Date.now() - t0}ms)`);
  console.log(
    JSON.stringify(
      j?.error || {
        carrier: d?.carrierName,
        number: d?.number,
        status: d?.status,
        statusText: d?.statusText,
        events: d?.events?.length,
        delivery: d?.delivery,
        realMailNo: d?.realMailNo,
        newest: d?.events?.[d.events.length - 1]?.title,
        oldest: d?.events?.[0]?.title,
      },
    ),
  );
  return j;
}

const carriers = await (await fetch(base + "/api/carriers")).json();
console.log(
  "carriers:",
  carriers.data
    .filter((c) => ["cainiao", "aliexpress", "russianpost-public", "cdek-public", "ozon"].includes(c.id))
    .map((c) => `${c.id}:${c.configured ? "on" : "off"}`)
    .join(" "),
);

await get("/api/track/auto/BR005982919MG"); // Cainiao → AliExpress (12 событий, доставлено)
await get("/api/track/aliexpress/LP00833672290479"); // переупакован в J&T
await get("/api/track/cainiao/RN0043904936Y"); // Israel Post
await get("/api/track/auto/LP00256955250842"); // нет событий → not_found
