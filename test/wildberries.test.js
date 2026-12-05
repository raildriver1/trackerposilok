import { test } from "node:test";
import assert from "node:assert/strict";
import { parseWildberries } from "../src/carriers/wildberries.js";

const NS = (iso) => String(new Date(iso).getTime()) + "000000";

// Ответ wbx-status-tracker: массив групп, в каждой — статусы одной позиции.
const REAL = [
  [
    { rid: "12345678", date: NS("2025-12-01T09:00:00Z"), status_name: "Собран на складе", place_name: "Коледино", is_final: false },
    { rid: "12345678", date: NS("2025-12-02T10:00:00Z"), status_name: "В пути", place_name: null, is_final: false },
    { rid: "12345678", date: NS("2025-12-05T08:00:00Z"), status_name: "Прибыл в пункт выдачи", place_name: "Москва, ПВЗ 123", is_final: false },
    { rid: "12345678", date: NS("2025-12-05T12:00:00Z"), status_name: "Готов к получению", place_name: "Москва, ПВЗ 123", is_final: true },
    { rid: "12345678", date: NS("2025-12-06T18:00:00Z"), status_name: "Товар получен", place_name: "Москва, ПВЗ 123", is_final: true },
  ],
];

test("Wildberries: история статусов и «получен»", () => {
  const p = parseWildberries(REAL, "12345678");
  assert.equal(p.found, true);
  assert.equal(p.events.length, 5);
  assert.equal(p.events[0].status, "accepted");
  assert.equal(p.events[2].status, "ready_for_pickup");
  assert.equal(p.events[2].location, "Москва, ПВЗ 123");
  assert.equal(p.status, "delivered");
  assert.equal(p.statusText, "Товар получен");
});

test("Wildberries: пустой ответ → не найдено", () => {
  const p = parseWildberries([], "12345678");
  assert.equal(p.found, false);
  assert.equal(p.events.length, 0);
});

test("Wildberries: объект-ошибка трактуется как пусто", () => {
  const p = parseWildberries({ result: 41, error: "request_id" }, "12345678");
  assert.equal(p.found, false);
});
