const KEY = "cb56eaef8b8f0e730c11469f4f864895";
const BASE = "https://api.track24.ru/tracking.json.php";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function q(params) {
  const u = BASE + "?" + new URLSearchParams(params).toString();
  const r = await fetch(u, { headers: { "User-Agent": "Mozilla/5.0", Accept: "application/json" } });
  const t = await r.text();
  let j = null;
  try { j = JSON.parse(t); } catch {}
  return { http: r.status, json: j, raw: t.slice(0, 500) };
}

const domain = process.env.DOMAIN || "example.com";

const shippers = await q({ apiKey: KEY, domain, getShippers: true });
console.log("SHIPPERS:", JSON.stringify({
  status: shippers.json?.status,
  message: shippers.json?.message,
  count: shippers.json?.data?.count,
  active: Object.keys(shippers.json?.data?.shippers?.active || {}).map(k => `${k}=${shippers.json.data.shippers.active[k]}`).slice(0, 60),
}, null, 1) || shippers.raw);

await sleep(1500);
const track = await q({ apiKey: KEY, domain, pretty: true, lng: "ru", code: "80512525079806" });
console.log("\nTRACK:", JSON.stringify({
  status: track.json?.status,
  message: track.json?.message,
  rpm: track.json?.rpm,
  services: track.json?.services,
  delivered: track.json?.data?.deliveredStatus,
  awaiting: track.json?.data?.awaitingStatus,
  events: track.json?.data?.events?.length,
}, null, 1));
if (track.json?.data?.events) {
  const ev = track.json.data.events;
  console.log("FIRST:", JSON.stringify(ev[0], null, 1));
  console.log("LAST:", JSON.stringify(ev[ev.length - 1], null, 1));
}
if (track.raw && !track.json) console.log("TRACK RAW:", track.raw);

await sleep(1500);
const lp = await q({ apiKey: KEY, domain, pretty: true, lastPoint: true, code: "80512525079806" });
console.log("\nLASTPOINT:", JSON.stringify(lp.json ?? lp.raw, null, 1).slice(0, 600));

await sleep(1500);
const noDom = await q({ apiKey: KEY, code: "80512525079806" });
console.log("\nNO DOMAIN:", JSON.stringify(noDom.json ?? noDom.raw, null, 1).slice(0, 300));
