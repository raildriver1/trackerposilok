import { test } from "node:test";
import assert from "node:assert/strict";
import {
  normalizeCdek,
  normalizeRussianPost,
  normalizeBoxberry,
  normalizeGeneric,
} from "../src/lib/normalize.js";
import { detectCarrier, numberLooksValid } from "../src/lib/detect.js";

test("CDEK: сортировка событий и финальный статус", () => {
  const entity = {
    cdek_number: "1039749256",
    statuses: [
      { date_time: "2026-02-03T12:00:00+0300", code: "DELIVERED", name: "Вручено", city: "Москва" },
      { date_time: "2026-02-01T09:00:00+0300", code: "CREATED", name: "Создан", city: "Москва" },
      { date_time: "2026-02-02T10:00:00+0300", code: "IN_TRANSIT", name: "В пути", city: "Тверь" },
      { date_time: "2026-02-02T10:00:00+0300", code: "IN_TRANSIT", name: "В пути", city: "Тверь" },
    ],
  };
  const d = normalizeCdek(entity);
  assert.equal(d.carrier, "cdek");
  assert.equal(d.number, "1039749256");
  assert.equal(d.events.length, 3, "дубликаты должны схлопываться");
  assert.equal(d.status, "delivered");
  assert.equal(d.events[0].status, "created");
  assert.equal(d.checkpoint.location, "Москва");
});

test("Почта России: русские статусы маппятся в enum", () => {
  const input = {
    barcode: "RA123456789RU",
    operations: [
      { operationType: "Принят в отделении", operationDate: "2026-02-01 10:00:00", operationPlaceName: "Казань" },
      { operationType: "Вручение адресату", operationDate: "2026-02-04 15:20:00", operationPlaceName: "Москва" },
      { operationType: "Возврат отправителю", operationDate: "2026-02-05 09:00:00", operationPlaceName: "Москва" },
    ],
  };
  const d = normalizeRussianPost(input);
  assert.equal(d.status, "returned");
  assert.equal(d.events[0].status, "accepted");
  assert.equal(d.events.length, 3);
});

test("Boxberry: вручение -> delivered", () => {
  const d = normalizeBoxberry(
    [
      { Date: "2026-02-02", Time: "11:00", Name: "Принят в пункте приёма", Comment: "Москва" },
      { Date: "2026-02-04", Time: "16:45", Name: "Выдан получателю", Comment: "Москва" },
    ],
    "BB123456789",
  );
  assert.equal(d.status, "delivered");
  assert.equal(d.number, "BB123456789");
});

test("GENERIC: маппинг по путям", () => {
  const payload = {
    data: {
      events: [
        { date: "2026-02-01T10:00:00Z", name: "В пути", place: "Сортировочный центр", status: "in_transit" },
      ],
    },
  };
  const d = normalizeGeneric("dpd", "DPD", "123", payload, "data.events", {
    at: "date",
    title: "name",
    location: "place",
    status: "status",
  });
  assert.equal(d.status, "in_transit");
  assert.equal(d.checkpoint.location, "Сортировочный центр");
});

test("Определение перевозчика по формату", () => {
  assert.equal(detectCarrier("RA123456789RU"), "russianpost");
  assert.equal(detectCarrier("12345678901234"), "russianpost");
  assert.equal(detectCarrier("OZON1234567890"), "ozon");
  assert.equal(detectCarrier("WB123456789"), "wildberries");
  assert.equal(detectCarrier("1039749256"), "cdek");
  assert.equal(detectCarrier("IM1234567890"), "cdek");
  assert.equal(detectCarrier("garbage!!!"), null);
});

test("Валидация номера", () => {
  assert.equal(numberLooksValid("RA123456789RU"), true);
  assert.equal(numberLooksValid("abc"), false);
  assert.equal(numberLooksValid("123 456"), false);
});
