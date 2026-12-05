import { readFileSync } from "node:fs";
import path from "node:path";
import { chromium } from "playwright";

const dir = path.resolve("public/img/logos");
const files = { russianpost: "russianpost.svg", cdek: "cdek.svg", ozon: "ozon.svg", aliexpress: "aliexpress.svg", cainiao: "cainiao.svg", fivepost: "fivepost.svg" };
const data = {};
for (const [k, f] of Object.entries(files)) {
  const b = readFileSync(path.join(dir, f));
  const head = b.toString("utf8").match(/viewBox="([^"]+)"/i)?.[1];
  console.log(k, "viewBox:", head || "(none)", "bytes:", b.length);
  data[k] = `data:image/svg+xml;base64,${b.toString("base64")}`;
}

const html = `<!doctype html><html><head><meta charset="utf-8"><style>
body{font-family:system-ui,Arial;background:#fff;margin:0;padding:20px}
.row{display:flex;align-items:center;gap:22px;margin:14px 0;padding-bottom:14px;border-bottom:1px solid #eee}
.h{width:52px;color:#889;font-size:12px}
.chip{display:inline-flex;align-items:center;gap:9px;background:#f3f6fb;border:1px solid #e3e9f3;border-radius:999px;padding:10px 18px}
</style></head><body>
<div class="row"><div class="h">h=22</div>
  ${["russianpost","cdek","ozon","aliexpress","cainiao","fivepost"].map(k => `<span class="chip"><img src="${data[k]}" style="height:22px;width:auto;display:block"></span>`).join("")}
</div>
</body></html>`;

const b = await chromium.launch({ headless: true });
const p = await b.newPage({ viewport: { width: 900, height: 140 } });
await p.setContent(html, { waitUntil: "load" });
await p.waitForTimeout(300);
await p.screenshot({ path: "scripts/logo-preview2.png" });
await b.close();
console.log("ok");
