const base = "http://127.0.0.1:8080";

async function get(path) {
  const t0 = Date.now();
  const r = await fetch(base + path);
  const j = await r.json().catch(() => null);
  console.log(`\n${path} -> ${r.status} (${Date.now() - t0}ms)`);
  console.log(JSON.stringify(j?.error || {
    ok: j?.ok,
    carrier: j?.data?.carrier,
    number: j?.data?.number,
    status: j?.data?.status,
    statusText: j?.data?.statusText,
    events: j?.data?.events?.length,
  }));
  return j;
}

const carriers = await (await fetch(base + "/api/carriers")).json();
console.log("carriers:", carriers.data.map((c) => `${c.id}:${c.configured ? "on" : "off"}`).join(" "));

await get("/api/track/auto/55075874-0034");
await get("/api/track/ozon/55075874-0034");
await get("/api/track/auto/1234567890123");
await get("/api/track/ozon/123456789012345");
