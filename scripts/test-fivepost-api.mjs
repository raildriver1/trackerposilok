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
        orders: d?.orders?.length,
        source: d?.source,
      },
    ),
  );
  return j;
}

const carriers = await (await fetch(base + "/api/carriers")).json();
console.log(
  "carriers:",
  carriers.data
    .filter((c) => ["fivepost", "cainiao", "aliexpress", "ozon"].includes(c.id))
    .map((c) => `${c.id}:${c.configured ? "on" : "off"}`)
    .join(" "),
);

await get(`/api/track/fivepost/${process.env.N || "00000000000"}`);
await get(`/api/track/fivepost/${process.env.N2 || "99999999999"}`);
