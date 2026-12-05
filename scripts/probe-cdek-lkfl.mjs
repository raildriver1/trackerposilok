const N = process.env.N || "10192604102";
const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const urls = [
  `https://my.cdek.ru/api/lkfl/v3/tracing/trackInfoBeta/${N}`,
  `https://my.cdek.ru/api/lkfl/v3/tracing/trackInfo/${N}`,
  `https://www.cdek.ru/api/lkfl/v3/tracing/trackInfoBeta/${N}`,
  `https://api.cdek.ru/v2/orders?cdek_number=${N}`,
];

for (const u of urls) {
  try {
    const r = await fetch(u, {
      headers: {
        "User-Agent": UA,
        Accept: "application/json",
        "Accept-Language": "ru-RU,ru;q=0.9",
        Origin: "https://my.cdek.ru",
        Referer: "https://my.cdek.ru/",
      },
    });
    const t = await r.text();
    console.log(`\n[${r.status}] ${u} (${t.length})`);
    console.log(t.replace(/\s+/g, " ").slice(0, 700));
  } catch (e) {
    console.log(`\n[ERR] ${u} :: ${e.message}`);
  }
}
