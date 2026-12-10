import fs from "node:fs";
const files = ["public/oferta.html", "public/privacy.html", "public/requisites.html", "public/index.html"];
for (const p of files) {
  let s = fs.readFileSync(p, "utf8");
  s = s.split('href="/legal.css"').join('href="/legal.css?v=3"');
  s = s.split('src="/theme.js"').join('src="/theme.js?v=3"');
  fs.writeFileSync(p, s, "utf8");
}
for (const p of files) {
  const s = fs.readFileSync(p, "utf8");
  console.log(p, "css:", (s.match(/legal\.css\?v=3/g) || []).length, "js:", (s.match(/theme\.js\?v=3/g) || []).length);
}