import { config } from "../config.js";
import { subscriptionActive, subscriptionDaysLeft, parcelLimit, LIMITS } from "./auth.js";
import { paymentsEnabled } from "../payments/yookassa.js";

export function esc(value) {
  return String(value == null ? "" : value).replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])
  );
}

const MONTHS = [
  "января", "февраля", "марта", "апреля", "мая", "июня",
  "июля", "августа", "сентября", "октября", "ноября", "декабря",
];

export function formatDate(ms) {
  if (!ms) return "—";
  const d = new Date(ms);
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

function formatDateTime(ms) {
  if (!ms) return "—";
  const d = new Date(ms);
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getDate()} ${MONTHS[d.getMonth()]}, ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function layout({ title, body, user }) {
  const toggleBtn = `<button class="theme-btn" id="theme-toggle" type="button" aria-label="Переключить тему" title="Светлая / тёмная тема">
         <svg class="i-moon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z"/></svg>
         <svg class="i-sun" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4.2"/><path d="M12 2.6v2.2M12 19.2v2.2M4.4 12H2.2M21.8 12h-2.2M6.1 6.1 4.5 4.5M19.5 19.5l-1.6-1.6M17.9 6.1l1.6-1.6M4.5 19.5l1.6-1.6"/></svg>
       </button>`;

  return `<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="theme-color" content="#f6f8fc" />
<script>
  (function(){
    var dark=false;
    try{ dark = localStorage.getItem("theme")==="dark"; }catch(e){}
    if(dark){
      document.documentElement.setAttribute("data-theme","dark");
      var m=document.querySelector('meta[name="theme-color"]');
      if(m) m.setAttribute("content","#0c1220");
    }
  })();
</script>
<title>${esc(title)} — МояПосылка</title>
<meta name="robots" content="noindex,nofollow" />
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Crect width='24' height='24' rx='6' fill='%232f6bff'/%3E%3Cpath d='M19 9 12 5 5 9v6l7 4 7-4V9Z' fill='none' stroke='white' stroke-width='1.6'/%3E%3C/svg%3E" />
<link rel="stylesheet" href="/fonts/manrope.css" />
<link rel="stylesheet" href="/legal.css?v=4" />
<link rel="stylesheet" href="/app.css?v=4" />
<script src="/theme.js?v=4" defer></script>
</head>
<body>
<header class="legal-head"><div class="container legal-nav">
  <a class="logo" href="/"><span class="logo-mark">📦</span> МояПосылка</a>
  ${user ? `<span class="nav-email">${esc(user.email)}</span><a class="back" href="/">На главную</a>` : `<a class="back" href="/">← На главную</a>`}
  ${toggleBtn}
</div></header>
<main><div class="container">
${body}
</div></main>
<footer class="legal-foot">
  <span>© ${new Date().getFullYear()} МояПосылка · самозанятый</span>
  <span style="display:flex;gap:14px;flex-wrap:wrap">
    <a href="/oferta.html">Оферта</a>
    <a href="/privacy.html">Политика</a>
    <a href="/requisites.html">Реквизиты</a>
  </span>
</footer>
</body>
</html>`;
}

const FLASH = {
  added: "Посылка добавлена — теперь она под наблюдением.",
  refreshed: "Статус обновлён.",
  deleted: "Посылка удалена.",
  notify_on: "Уведомления включены.",
  notify_off: "Уведомления выключены.",
  paid: "Подписка активирована. Спасибо!",
};

const ERRORS = {
  limit: `Достигнут лимит посылок: на бесплатном тарифе — ${LIMITS.freeParcels}, в подписке — ${LIMITS.paidParcels}. Удалите лишние или подключите подписку.`,
  number: "Не удалось распознать номер. Проверьте трек-номер или номер заказа.",
  empty: "Введите номер посылки.",
  exists: "Такая посылка уже добавлена.",
  payments: `Оплата картой пока недоступна. Напишите на ${config.legal.email} — подключим вручную.`,
  pay_failed: "Платёж не подтвердился. Деньги не списаны — попробуйте ещё раз.",
  csrf: "Запрос отклонён. Обновите страницу и попробуйте снова.",
  login_failed: "Ссылка для входа недействительна или уже использована. Запросите новую.",
  internal: "Что-то пошло не так. Попробуйте ещё раз.",
};

export function flashBlock({ ok, err }) {
  const text = ok ? FLASH[ok] : err ? ERRORS[err] : null;
  if (!text) return "";
  return `<div class="flash ${ok ? "flash-ok" : "flash-err"}">${esc(text)}</div>`;
}

export function loginPage({ sent = false, email = "", ok, err } = {}) {
  const body = `
<h1>${sent ? "Проверьте почту" : "Вход в кабинет"}</h1>
${flashBlock({ ok, err })}
${
  sent
    ? `<p class="lead">Мы отправили ссылку для входа на <b>${esc(email)}</b>. Она действует 30 минут и открывает кабинет в один клик — пароль не нужен.</p>
       <p class="muted">Письма нет? Проверьте «Спам» или запросите новую ссылку.</p>
       <form method="post" action="/auth/login" class="stack">
         <input type="hidden" name="email" value="${esc(email)}" />
         <button class="btn-primary" type="submit">Отправить ещё раз</button>
       </form>`
    : `<p class="lead">Введите почту — пришлём ссылку для входа. Пароль не нужен, регистрация занимает один клик.</p>
       <form method="post" action="/auth/login" class="stack">
         <label class="field">
           <span>Электронная почта</span>
           <input type="email" name="email" required autocomplete="email" placeholder="you@example.com" value="${esc(email)}" />
         </label>
         <button class="btn-primary" type="submit">Получить ссылку</button>
       </form>
       <p class="muted">Проверить посылку по номеру можно и без входа — на <a href="/">главной странице</a>.</p>`
}
`;
  return layout({ title: sent ? "Проверьте почту" : "Вход", body, user: null });
}

function statusPill(parcel) {
  const snap = parcel.snapshot;
  if (parcel.lastError) return `<span class="pill pill-err">ошибка источника</span>`;
  if (!snap || !snap.events?.length) return `<span class="pill pill-gray">нет данных</span>`;
  const text = String(snap.statusText || snap.status || "").toLowerCase();
  let cls = "pill-gray";
  if (/доставлен|вручен|получен|выдан/.test(text)) cls = "pill-ok";
  else if (/возврат|отказ|проблем|утрат/.test(text)) cls = "pill-err";
  else if (/в пути|транзит|сортиров|прибыл|передан|ожида/.test(text)) cls = "pill-blue";
  const label = snap.statusText || (snap.events[0]?.title ?? "в обработке");
  return `<span class="pill ${cls}">${esc(label)}</span>`;
}

function parcelCard(parcel) {
  const snap = parcel.snapshot;
  const events = (snap?.events || []).slice(0, 4);
  return `
<article class="parcel">
  <div class="parcel-head">
    <div>
      <div class="parcel-num">${esc(parcel.number)}</div>
      <div class="parcel-meta">${esc(parcel.carrierName || parcel.carrier)}${parcel.label ? " · " + esc(parcel.label) : ""}</div>
    </div>
    ${statusPill(parcel)}
  </div>
  <div class="parcel-times">
    <span>Проверено: ${formatDateTime(parcel.lastCheckAt)}</span>
    ${parcel.lastError ? `<span class="err-note">${esc(parcel.lastError)}</span>` : ""}
  </div>
  ${
    events.length
      ? `<ul class="events">${events
          .map(
            (ev) =>
              `<li><b>${esc(ev.title || "Событие")}</b><span>${esc(ev.date || "")}${ev.location ? " · " + esc(ev.location) : ""}</span></li>`
          )
          .join("")}</ul>`
      : `<p class="muted">Событий пока нет — номер принят, но служба ещё не передала данные.</p>`
  }
  <div class="parcel-actions">
    <form method="post" action="/parcels/${encodeURIComponent(parcel.id)}/refresh"><button class="btn-ghost" type="submit">Обновить</button></form>
    <form method="post" action="/parcels/${encodeURIComponent(parcel.id)}/delete"><button class="btn-ghost danger" type="submit">Удалить</button></form>
  </div>
</article>`;
}

export function cabinetPage(user, parcels, { ok, err } = {}) {
  const active = subscriptionActive(user);
  const limit = parcelLimit(user);
  const left = subscriptionDaysLeft(user);
  const price = Number(config.yookassa.priceRub);

  const subBlock = active
    ? `<div class="sub-box active">
         <div>
           <div class="sub-title">Подписка активна</div>
           <div class="muted">Оплачено до ${formatDate(user.sub.until)} · осталось ${left} ${pluralDays(left)}</div>
         </div>
         <div class="sub-status">Активна</div>
       </div>`
    : `<div class="sub-box">
         <div>
           <div class="sub-title">Подписка не подключена</div>
           <div class="muted">Автоматические уведомления и до ${LIMITS.paidParcels} посылок. Бесплатно — до ${LIMITS.freeParcels}.</div>
         </div>
         ${
           paymentsEnabled()
             ? `<form method="post" action="/billing/checkout"><button class="btn-primary" type="submit">Подключить за ${price} ₽</button></form>`
             : `<a class="btn-primary disabled" href="mailto:${esc(config.legal.email)}">Оплата скоро появится</a>`
         }
       </div>
       <p class="muted small">Оплата картой через ЮKassa. Автопродления нет: оплаченный месяц просто заканчивается, списаний не будет.</p>`;

  const body = `
<h1>Личный кабинет</h1>
${flashBlock({ ok, err })}
${subBlock}

<section class="block">
  <div class="block-head">
    <h2>Мои посылки</h2>
    <span class="muted">${parcels.length} из ${limit}</span>
  </div>
  <form method="post" action="/parcels" class="add-form">
    <label class="field grow">
      <span>Трек-номер или номер заказа</span>
      <input name="number" required autocomplete="off" placeholder="80512525079806" />
    </label>
    <label class="field">
      <span>Подпись (необязательно)</span>
      <input name="label" autocomplete="off" maxlength="40" placeholder="Например, кроссовки" />
    </label>
    <button class="btn-primary" type="submit">Добавить</button>
  </form>
  ${parcels.length ? parcels.map((p) => parcelCard(p)).join("") : `<p class="muted">Пока пусто. Добавьте трек-номер — статус появится в этом списке.</p>`}
</section>

<section class="block">
  <h2>Уведомления</h2>
  <form method="post" action="/settings/notifications" class="inline-form">
    <input type="hidden" name="toggle" value="1" />
    <span class="muted">Письма о смене статуса на ${esc(user.email)}: <b>${user.notif?.email === false ? "выключены" : "включены"}</b></span>
    <button class="btn-ghost" type="submit">${user.notif?.email === false ? "Включить" : "Выключить"}</button>
  </form>
</section>

<section class="block">
  <h2>Аккаунт</h2>
  <form method="post" action="/auth/logout" class="inline-form">
    <span class="muted">Вход по этой почте: ${esc(user.email)}</span>
    <button class="btn-ghost" type="submit">Выйти</button>
  </form>
</section>
`;
  return layout({ title: "Личный кабинет", body, user });
}

function pluralDays(n) {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return "день";
  if (mod10 >= 2 && mod10 <= 4 && !(mod100 >= 12 && mod100 <= 14)) return "дня";
  return "дней";
}

export function messagePage({ title, message, link, user = null, tone = "info" }) {
  const body = `
<h1>${esc(title)}</h1>
<div class="flash ${tone === "err" ? "flash-err" : "flash-ok"}">${esc(message)}</div>
${link ? `<p><a class="btn-primary" href="${esc(link.href)}">${esc(link.label)}</a></p>` : ""}
<p class="muted">Вопросы: <a href="mailto:${esc(config.legal.email)}">${esc(config.legal.email)}</a>.</p>
`;
  return layout({ title, body, user });
}