const n = "10192604102";
const u = "https://gdeposylka.ru/courier/cdek/tracking/" + n;
const r = await fetch(u, {
  headers: {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124 Safari/537.36",
    Accept: "text/html",
    "Accept-Language": "ru-RU,ru;q=0.9",
    Referer: "https://gdeposylka.ru/",
  },
});
const t = await r.text();
console.log("http", r.status, "len", t.length);
console.log("captcha?", /не робот|recaptcha|hcaptcha|капч/i.test(t));
console.log("notfound?", /не найден|не удалось найти|нет данных/i.test(t));
const ev = [...t.matchAll(/<time class="datetime2" datetime="([^"]+)">[\s\S]*?<strong class="checkpoint-status">([\s\S]*?)<\/strong>\s*<em class="text-muted">([\s\S]*?)<\/em>/g)];
console.log("events", ev.length);
for (const e of ev.slice(0, 6)) {
  console.log(" -", e[1], e[2].replace(/<[^>]+>/g, " ").trim(), "|", e[3].replace(/<[^>]+>/g, " ").trim());
}
const title = t.match(/<div class="status">[\s\S]*?<p class="title">([\s\S]*?)<\/p>/);
console.log("header", title ? title[1].replace(/<[^>]+>/g, " ").trim() : null);
const h1 = t.match(/<title>([^<]+)</);
console.log("page title", h1 ? h1[1] : null);
