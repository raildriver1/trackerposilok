import { test } from "node:test";
import assert from "node:assert/strict";
import { parseTrackgo, mapTrackgoCarrier } from "../src/carriers/trackgo.js";

const PAYLOAD = {
  track: {
    track_code: "80512525079806",
    status: "delivered",
    events_count: 17,
    route: { address_from: "Рассказово", from_country: "РОССИЯ", address_to: "Казань", to_country: "РОССИЯ" },
    last_event: {
      name: { original: "Получено адресатом" },
      date: "2026-09-26T13:57:00.000+03:00",
      service: "russian-post",
      location: { city: "Казань", region: "респ. Татарстан", full_address: "респ. Татарстан, г. Казань" },
    },
    events: [
      {
        name: { original: "Получено адресатом" },
        date: "2026-09-26T13:57:00.000+03:00",
        service: "russian-post",
        location: { city: "Казань", full_address: "респ. Татарстан, г. Казань" },
      },
      {
        name: { original: "Прибыло в место вручения" },
        date: "2026-09-26T11:06:00.000+03:00",
        service: "russian-post",
        location: { city: "Казань", full_address: "респ. Татарстан, г. Казань" },
      },
      {
        name: { original: "Покинуло сортировочный центр" },
        date: "2026-09-26T09:25:00.000+03:00",
        service: "russian-post",
        location: { city: "Москва", full_address: "г. Москва, р-н Якиманка" },
      },
      {
        name: { original: "Принято" },
        date: "2026-09-21T12:48:00.000+03:00",
        service: "russian-post",
        location: { city: "Рассказово", full_address: "обл. Тамбовская, г. Рассказово" },
      },
    ],
  },
};

test("TrackGo: разбирает события, локации и статусы", () => {
  const p = parseTrackgo(PAYLOAD, "80512525079806");
  assert.equal(p.found, true);
  assert.equal(p.service, "russian-post");
  assert.equal(p.status, "delivered");
  assert.equal(p.events.length, 4);
  assert.equal(p.events[0].status, "delivered");
  assert.equal(p.events[3].status, "accepted");
  assert.equal(p.events[0].location, "респ. Татарстан, г. Казань");
  assert.equal(p.trackCode, "80512525079806");
});

test("TrackGo: ответ с ошибкой => found=false", () => {
  const p = parseTrackgo({ error: "Track not found" }, "00000000000000");
  assert.equal(p.found, false);
  assert.equal(p.events.length, 0);
});

test("TrackGo: слаг службы маппится в id сервиса", () => {
  assert.deepEqual(mapTrackgoCarrier("russian-post"), { id: "russianpost", name: "Почта России" });
  assert.deepEqual(mapTrackgoCarrier("cdek"), { id: "cdek", name: "СДЭК" });
  assert.deepEqual(mapTrackgoCarrier("boxberry"), { id: "boxberry", name: "Boxberry" });
  assert.equal(mapTrackgoCarrier("unknown-x", "X").id, "trackgo");
});
