import { chromium } from "playwright";
const base = "http://127.0.0.1:8099";
const b = await chromium.launch({ headless: true });
const ctx = await b.newContext({ viewport: { width: 1200, height: 1100 }, locale: "ru-RU", deviceScaleFactor: 2 });
const p = await ctx.newPage();
await p.goto(base + "/", { waitUntil: "networkidle" });
await p.evaluate(() => localStorage.setItem("theme", "dark"));
await p.reload({ waitUntil: "networkidle" });

const ev = (cls, title, where, date) => `<div class="ev ${cls}"><span class="ev-dot"></span><div class="ev-title">${title}</div>${where ? `<div class="ev-where">${where}</div>` : ""}<div class="ev-date">${date}</div></div>`;

await p.evaluate(({ a, b2, c, d, e, f }) => {
  const out = document.getElementById("out");
  out.innerHTML = `
    <div class="result-head">
      <div>
        <div class="r-num">RU123456789CN</div>
        <div class="r-sub">Почта России · обновлено 10 декабря, 10:24</div>
      </div>
      <span class="pill in_transit">В пути</span>
    </div>
    <div class="result-body">
      <div>
        <div class="timeline">
          ${a}${b2}${c}
          <div class="locked">${d}${e}${f}</div>
        </div>
        <div class="gate">
          <p>Ещё <b>4</b> события в истории и уведомления о каждом изменении статуса.</p>
          <button class="btn btn-primary" type="button">Открыть в подписке</button>
        </div>
      </div>
      <div class="side">
        <h4>О посылке</h4>
        <dl>
          <dt>Служба</dt><dd>Почта России</dd>
          <dt>Событий</dt><dd>7</dd>
          <dt>Последнее</dt><dd>Прибыло в сортировочный центр</dd>
          <dt>Проверено</dt><dd>10 декабря, 10:24</dd>
        </dl>
        <button class="btn btn-primary" type="button">Следить за посылкой</button>
      </div>
    </div>`;
  out.classList.add("show");
},
  {
    a: ev("in_transit", "Прибыло в сортировочный центр", "Москва", "10 декабря, 09:12"),
    b2: ev("in_transit", "Покинуло сортировочный центр", "Санкт-Петербург", "9 декабря, 22:40"),
    c: ev("accepted", "Принято в отделении связи", "Санкт-Петербург", "9 декабря, 15:05"),
    d: ev("accepted", "Электронное уведомление", "—", "8 декабря, 20:00"),
    e: ev("created", "Отправление создано", "—", "8 декабря, 19:44"),
    f: ev("accepted", "Принято в отделении", "Санкт-Петербург", "8 декабря, 17:10"),
  });

await p.locator("#out").screenshot({ path: "scripts/v-dark-result.png" });

// toast check
await p.evaluate(() => {
  const t = document.getElementById("toast");
  t.className = "toast show err";
  t.textContent = "Не удалось получить статус. Попробуйте ещё раз через минуту.";
});
await p.locator("#toast").screenshot({ path: "scripts/v-dark-toast.png" });
console.log("ok");
await b.close();