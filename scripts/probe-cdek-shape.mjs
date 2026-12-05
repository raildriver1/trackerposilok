const N = "10192604102";
const r = await fetch(`https://my.cdek.ru/api/lkfl/v3/tracing/trackInfoBeta/${N}`, {
  headers: {
    "User-Agent":
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    Accept: "application/json",
    "Accept-Language": "ru-RU,ru;q=0.9",
    Referer: "https://my.cdek.ru/",
  },
});
const j = await r.json();

function walk(obj, path = "", depth = 0) {
  if (depth > 3) return;
  if (Array.isArray(obj)) {
    console.log(`${path}[] len=${obj.length}`);
    if (obj[0]) walk(obj[0], path + "[0]", depth + 1);
  } else if (obj && typeof obj === "object") {
    for (const [k, v] of Object.entries(obj)) {
      const t = Array.isArray(v) ? "array" : v === null ? "null" : typeof v;
      const preview = typeof v === "string" ? JSON.stringify(v).slice(0, 80) : "";
      console.log(`${path}.${k}: ${t} ${preview}`);
      walk(v, path + "." + k, depth + 1);
    }
  }
}

walk(j);
console.log("\n=== FULL (trimmed) ===");
console.log(JSON.stringify(j, null, 1).slice(0, 7000));
