import { test } from "node:test";
import assert from "node:assert/strict";
import { parseGdeposylka, mapGdeposylkaCarrier } from "../src/carriers/gdeposylka.js";

const HTML = `
<ol class="breadcrumb">
  <li><a href="/courier/russian-post"><span itemprop="name">Почта России</span></a></li>
  <li><a href="/courier/russian-post/tracking/80512525079806"><span itemprop="name">80512525079806</span></a></li>
</ol>
<div class="status"><div class="alert alert-success"><p class="title">Посылка доставлена 26 сентября</p></div></div>
<ul>
  <li><span class="td info status-iconed">
    <time class="datetime2" datetime="2026-09-26T13:57:00+03:00"><span>26 сентября</span> 13:57</time>
    <strong class="checkpoint-status">Посылка доставлена</strong><em class="text-muted">респ. Татарстан, г. Казань</em>
  </span></li>
  <li><span class="td info status-iconed">
    <time class="datetime2" datetime="2026-09-26T11:06:00+03:00"><span>26 сентября</span> 11:06</time>
    <strong class="checkpoint-status">Прибыла в пункт назначения</strong><em class="text-muted">респ. Татарстан, г. Казань</em>
  </span></li>
  <li><span class="td info status-iconed">
    <time class="datetime2" datetime="2026-09-21T12:48:00+03:00"><span>21 сентября</span> 12:48</time>
    <strong class="checkpoint-status">Посылка принята</strong><em class="text-muted">обл. Тамбовская, г. Рассказово</em>
  </span></li>
</ul>`;

test("GdePosylka: парсит перевозчика, события и статусы", () => {
  const p = parseGdeposylka(HTML, "80512525079806");
  assert.equal(p.courierSlug, "russian-post");
  assert.equal(p.courierName, "Почта России");
  assert.equal(p.events.length, 3);
  assert.equal(p.events[0].status, "delivered");
  assert.equal(p.events[1].status, "in_transit");
  assert.equal(p.events[2].status, "accepted");
  assert.equal(p.events[0].location, "респ. Татарстан, г. Казань");
  assert.equal(p.found, true);
});

test("GdePosylka: 'не найден' без событий => found=false", () => {
  const p = parseGdeposylka(`<div>Отправление не найдено</div>`, "00000000000000");
  assert.equal(p.found, false);
  assert.equal(p.events.length, 0);
});

test("GdePosylka: маппинг слага в id перевозчика", () => {
  assert.deepEqual(mapGdeposylkaCarrier("russian-post"), { id: "russianpost", name: "Почта России" });
  assert.deepEqual(mapGdeposylkaCarrier("cdek"), { id: "cdek", name: "СДЭК" });
  assert.equal(mapGdeposylkaCarrier("unknown-x", "X").id, "gdeposylka");
});
