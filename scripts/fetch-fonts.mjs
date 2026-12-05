import { writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";

// Chrome UA — иначе Google Fonts отдаёт старый формат (ttf вместо woff2).
const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const FAMILY = "Manrope";
const CSS_URL = `https://fonts.googleapis.com/css2?family=${FAMILY}:wght@200..800&display=swap`;
const OUT_DIR = path.resolve("public/fonts");
const KEEP = new Set(["cyrillic-ext", "cyrillic", "latin-ext", "latin"]);

const css = await (await fetch(CSS_URL, { headers: { "User-Agent": UA } })).text();
if (!css.includes("@font-face")) {
  console.error("НЕ получили @font-face. Ответ:", css.slice(0, 300));
  process.exit(1);
}

mkdirSync(OUT_DIR, { recursive: true });

// Блоки идут как:  /* cyrillic */\n@font-face{...}
const blocks = [...css.matchAll(/\/\*\s*(\S+)\s*\*\/\s*@font-face\s*\{([^}]+)\}/g)];
if (!blocks.length) {
  console.error("Не разобрали блоки. Первые 500 байт:", css.slice(0, 500));
  process.exit(1);
}

const out = [
  `/* ${FAMILY} (variable) — self-hosted, без внешних запросов к Google Fonts.`,
  `   Сгенерировано scripts/fetch-fonts.mjs. */`,
];
let saved = 0;

for (const [, subset, body] of blocks) {
  if (!KEEP.has(subset)) continue;
  const url = body.match(/url\((https:\/\/[^)]+\.woff2)\)/)?.[1];
  const range = body.match(/unicode-range:\s*([^;]+);/)?.[1]?.trim();
  if (!url || !range) continue;

  const file = `${FAMILY.toLowerCase()}-${subset}.woff2`;
  const buf = Buffer.from(await (await fetch(url, { headers: { "User-Agent": UA } })).arrayBuffer());
  writeFileSync(path.join(OUT_DIR, file), buf);
  saved++;

  out.push(
    [
      "@font-face{",
      `font-family:"${FAMILY}";`,
      "font-style:normal;",
      "font-weight:200 800;",
      "font-display:swap;",
      `src:url("/fonts/${file}") format("woff2");`,
      `unicode-range:${range};`,
      "}",
    ].join(""),
  );
  console.log(`${subset.padEnd(14)} ${file}  ${(buf.length / 1024).toFixed(1)} КБ`);
}

writeFileSync(path.join(OUT_DIR, "manrope.css"), out.join("\n") + "\n");
console.log(`\nГотово: ${saved} файлов, public/fonts/manrope.css`);
