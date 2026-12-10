import fs from "node:fs";
for (const f of ["ozon.svg", "cdek.svg", "fivepost.svg", "cainiao.svg", "aliexpress.svg", "russianpost.svg"]) {
  const s = fs.readFileSync("public/img/logos/" + f, "utf8");
  const fills = [...s.matchAll(/(?:fill|stop-color)="([^"]+)"/g)].map((m) => m[1]);
  const uniq = [...new Set(fills)];
  console.log(f, "len=" + s.length, JSON.stringify(uniq.slice(0, 16)));
}