import fs from "node:fs";
const files = ["russianpost.svg", "cdek.svg", "ozon.svg", "aliexpress.svg", "cainiao.svg", "fivepost.svg"];
for (const f of files) {
  const s = fs.readFileSync("public/img/logos/" + f, "utf8");
  const head = s.slice(0, 1200).replace(/\s+/g, " ");
  console.log("=== " + f + " len=" + s.length);
  console.log(head.slice(0, 700));
  const whiteRects = [...s.matchAll(/<(rect|path|polygon)[^>]*fill="#(?:fff|ffffff|FFFFFF|FFF)"[^>]*\/?>/g)];
  console.log("white-filled shapes:", whiteRects.length);
  for (const m of whiteRects.slice(0, 4)) console.log("   ", m[0].slice(0, 200));
  const viewBox = s.match(/viewBox="([^"]+)"/);
  console.log("viewBox:", viewBox ? viewBox[1] : "none");
  const hasBgStyle = /style="[^"]*background/i.test(s) || /<rect[^>]*width="100%"/.test(s);
  console.log("explicit bg rect:", hasBgStyle);
  console.log();
}