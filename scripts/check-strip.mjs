const BASE = "http://127.0.0.1:8080";

const cases = [
  ["russianpost-public", "80512525079806", "Почта России (публичный API)"],
  ["cdek-public", "10192604102", "СДЭК (публичный API)"],
  ["cainiao", "LP00833672290479", "Cainiao / AliExpress"],
  ["aliexpress", "RN0043904936Y", "AliExpress (через Cainiao)"],
  ["fivepost", "P05723879985", "5Post"],
  ["ozon", "1234567890123", "Ozon (формат posting, реального номера нет)"],
];

async function call(carrier, number) {
  const t0 = Date.now();
  try {
    const r = await fetch(`${BASE}/api/track/${carrier}/${number}`);
    const j = await r.json().catch(() => null);
    const d = j?.data;
    return {
      http: r.status,
      ms: Date.now() - t0,
      status: d?.status ?? j?.error?.code,
      statusText: d?.statusText ?? j?.error?.message,
      events: d?.events?.length ?? 0,
      source: d?.source ?? "—",
    };
  } catch (e) {
    return { http: 0, ms: Date.now() - t0, status: "ERR", statusText: e.message };
  }
}

for (const [carrier, number, label] of cases) {
  const res = await call(carrier, number);
  console.log(
    `${label.padEnd(38)} [${carrier}/${number}] -> ${res.http} (${res.ms}ms)  ` +
      `status=${res.status}  events=${res.events}  source=${res.source}\n    ${res.statusText}`,
  );
}
