const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

async function call(n) {
  const r = await fetch(`https://my.cdek.ru/api/lkfl/v3/tracing/trackInfoBeta/${encodeURIComponent(n)}`, {
    headers: {
      "User-Agent": UA,
      Accept: "application/json",
      "Accept-Language": "ru-RU,ru;q=0.9",
      Referer: "https://my.cdek.ru/",
    },
  });
  const t = await r.text();
  let j = null;
  try {
    j = JSON.parse(t);
  } catch {}
  return { status: r.status, j, raw: t };
}

const a = await call("10192604102");
console.log("=== trackingDetails ===");
console.log(JSON.stringify(a.j.data.trackingDetails, null, 1));

for (const n of ["1234567890", "IM1234567890", "99999999999", "1019260410"]) {
  const r = await call(n);
  console.log(`\n[${n}] http=${r.status} len=${r.raw.length}`);
  console.log(r.raw.replace(/\s+/g, " ").slice(0, 220));
}

const t0 = Date.now();
const r2 = await call("10192604102");
console.log(`\nrepeat latency ${Date.now() - t0}ms status ${r2.status}`);
