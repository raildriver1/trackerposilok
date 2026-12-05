const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

async function timed(fn) {
  const t0 = Date.now();
  try {
    const r = await fn();
    return { ok: r, ms: Date.now() - t0 };
  } catch (e) {
    return { ok: false, err: e.message, ms: Date.now() - t0 };
  }
}

async function pochta(n) {
  const r = await fetch(
    `https://www.pochta.ru/api/tracking/api/v1/trackings/by-barcodes?language=ru&track-numbers=${n}`,
    { headers: { "User-Agent": UA, Accept: "application/json" } },
  );
  const t = await r.text();
  let j = null;
  try {
    j = JSON.parse(t);
  } catch {}
  return r.status === 200 && Boolean(j?.detailedTrackings?.[0]?.trackingItem);
}

async function cdek(n) {
  const r = await fetch(`https://my.cdek.ru/api/lkfl/v3/tracing/trackInfoBeta/${n}`, {
    headers: { "User-Agent": UA, Accept: "application/json", Referer: "https://my.cdek.ru/" },
  });
  if (r.status !== 200) return false;
  const j = await r.json().catch(() => null);
  return Boolean(j?.data?.trackingDetails?.length);
}

function report(name, arr) {
  const ok = arr.filter((x) => x.ok).length;
  const times = arr.map((x) => x.ms).sort((a, b) => a - b);
  const p50 = times[Math.floor(times.length / 2)];
  const p95 = times[Math.floor(times.length * 0.95)] || times.at(-1);
  console.log(
    `${name}: ${ok}/${arr.length} OK, p50 ${p50} ms, p95 ${p95} ms, max ${Math.max(...times)} ms`,
  );
  const fails = arr.filter((x) => !x.ok);
  if (fails.length) console.log("  fails:", fails.slice(0, 3).map((f) => f.err || "non-200").join(" | "));
}

const seqP = [];
for (let i = 0; i < 10; i++) seqP.push(await timed(() => pochta("80512525079806")));

const seqC = [];
for (let i = 0; i < 10; i++) seqC.push(await timed(() => cdek("10192604102")));

const parP = await Promise.all(Array.from({ length: 5 }, () => timed(() => pochta("80512525079806"))));
const parC = await Promise.all(Array.from({ length: 5 }, () => timed(() => cdek("10192604102"))));

report("Почта России, 10 подряд", seqP);
report("Почта России, 5 параллельно", parP);
report("СДЭК, 10 подряд", seqC);
report("СДЭК, 5 параллельно", parC);
