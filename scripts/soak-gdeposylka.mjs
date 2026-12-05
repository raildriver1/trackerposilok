// Нагрузочная проверка ГдеПосылки: два пути.
//  GET  /courier/<slug>/tracking/<n>   — путь, который использует сервис
//  POST /form                          — публичная форма (включает Turnstile)
import { writeFileSync, mkdirSync } from "node:fs";

const N = process.env.N || "80512525079806";
const GET_ITER = Number(process.env.GET_ITER || 20);
const POST_ITER = Number(process.env.POST_ITER || 10);
const DELAY_MS = Number(process.env.DELAY_MS || 1200);

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function classify(html) {
  return {
    events: (html.match(/class="checkpoint-status"/g) || []).length,
    captcha: /cf-turnstile|не робот|recaptcha|hcaptcha/i.test(html),
    notFound: /не найден|не удалось найти|нет данных/i.test(html),
  };
}

async function getOnce() {
  const t0 = Date.now();
  const r = await fetch(`https://gdeposylka.ru/courier/russian-post/tracking/${N}`, {
    redirect: "follow",
    headers: {
      "User-Agent": UA,
      Accept: "text/html,application/xhtml+xml",
      "Accept-Language": "ru-RU,ru;q=0.9",
      Referer: "https://gdeposylka.ru/",
    },
  });
  const html = await r.text();
  const c = classify(html);
  return { ms: Date.now() - t0, status: r.status, len: html.length, ...c };
}

async function postOnce() {
  const t0 = Date.now();
  const body = `tracking_form%5Btracking_number%5D=${encodeURIComponent(N)}&tracking_form%5Btrack%5D=`;
  const r = await fetch("https://gdeposylka.ru/form", {
    method: "POST",
    redirect: "follow",
    headers: {
      "User-Agent": UA,
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "text/html",
      Origin: "https://gdeposylka.ru",
      Referer: "https://gdeposylka.ru/",
      "Accept-Language": "ru-RU,ru;q=0.9",
    },
    body,
  });
  const html = await r.text();
  const c = classify(html);
  return { ms: Date.now() - t0, status: r.status, len: html.length, ...c };
}

const rows = [];

for (let i = 1; i <= GET_ITER; i++) {
  try {
    const r = await getOnce();
    rows.push({ path: "GET", i, ...r });
    console.log(`GET  #${i}  ${r.status}  ${r.ms}ms  events=${r.events}  captcha=${r.captcha}`);
  } catch (e) {
    rows.push({ path: "GET", i, error: e.message });
    console.log(`GET  #${i}  ERR ${e.message}`);
  }
  if (i < GET_ITER) await sleep(DELAY_MS);
}

if (POST_ITER > 0) await sleep(3000);

for (let i = 1; i <= POST_ITER; i++) {
  try {
    const r = await postOnce();
    rows.push({ path: "POST", i, ...r });
    console.log(`POST #${i}  ${r.status}  ${r.ms}ms  events=${r.events}  captcha=${r.captcha}`);
  } catch (e) {
    rows.push({ path: "POST", i, error: e.message });
    console.log(`POST #${i}  ERR ${e.message}`);
  }
  if (i < POST_ITER) await sleep(DELAY_MS);
}

function summarize(path) {
  const s = rows.filter((r) => r.path === path && !r.error);
  const okEvents = s.filter((r) => r.events > 0).length;
  const cap = s.filter((r) => r.captcha).length;
  const nf = s.filter((r) => r.notFound && r.events === 0).length;
  const lat = s.map((r) => r.ms).sort((a, b) => a - b);
  const p50 = lat.length ? lat[Math.floor(lat.length / 2)] : 0;
  const p95 = lat.length ? lat[Math.min(lat.length - 1, Math.floor(lat.length * 0.95))] : 0;
  return {
    total: rows.filter((r) => r.path === path).length,
    answered: s.length,
    withEvents: okEvents,
    captcha: cap,
    notFound: nf,
    errors: rows.filter((r) => r.path === path && r.error).length,
    p50ms: p50,
    p95ms: p95,
  };
}

const report = { number: N, at: new Date().toISOString(), get: summarize("GET"), post: summarize("POST") };
console.log("\n=== SUMMARY ===");
console.log(JSON.stringify(report, null, 2));

if (process.env.OUT) {
  mkdirSync("out", { recursive: true });
  writeFileSync(`out/soak-gdeposylka-${Date.now()}.json`, JSON.stringify({ report, rows }, null, 2));
}
