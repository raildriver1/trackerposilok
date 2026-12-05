import { test } from "node:test";
import assert from "node:assert/strict";
import { parseCdekPublic } from "../src/carriers/cdek-public.js";

const REAL = {
  orderNumber: "10192604102",
  type: "CDEK",
  data: {
    orderNumber: "10192604102",
    cityFrom: { name: "Бикин" },
    cityTo: { name: "Казань" },
    senderAddress: "Бикин",
    receiverAddress: "ул. Восстания, 115А",
    tariffDateEnd: "2025-12-17",
    status: { id: 3, code: "DELIVERED", name: "Вручён", timestamp: "2025-12-14T15:23:38Z" },
    trackingDetails: [
      {
        code: "CREATED",
        name: "Создан",
        timestamp: "2025-11-30T11:48:22.424Z",
        statuses: null,
      },
      {
        code: "IN_PROGRESS",
        name: "В пути",
        timestamp: "2025-12-05T03:16:17.775Z",
        statuses: [
          {
            city: { name: "Бикин" },
            cityChangelist: [
              { code: "ACCEPTED_FOR_DELIVERY", name: "Принят на доставку", timestamp: "2025-12-05T03:16:17.775Z" },
              { code: "SENT_TO_NEXT_CITY", name: "Отправлено в г. Хабаровск", timestamp: "2025-12-05T05:29:12.450Z" },
            ],
          },
          {
            city: { name: "Хабаровск" },
            cityChangelist: [
              {
                code: "ACCEPTED_AT_SORTING_CENTER",
                name: "Прибыл в сортировочный центр",
                timestamp: "2025-12-05T14:02:25.008Z",
              },
            ],
          },
        ],
      },
      {
        code: "READY_FOR_PICK_UP",
        name: "Готов к выдаче",
        timestamp: "2025-12-14T14:21:18.793Z",
        statuses: [
          {
            city: { name: "Казань" },
            cityChangelist: [
              { code: "READY_FOR_PICK_UP", name: "Поступил. Заберите заказ", timestamp: "2025-12-14T14:21:18.793Z" },
            ],
          },
        ],
      },
      { code: "DELIVERED", name: "Вручён", timestamp: "2025-12-14T15:23:38Z", statuses: null },
    ],
  },
};

test("СДЭК (публичный API): полная история и статус «доставлено»", () => {
  const p = parseCdekPublic(REAL, "10192604102");
  assert.equal(p.found, true);
  assert.equal(p.status, "delivered");
  assert.equal(p.statusText, "Вручён");
  assert.equal(p.from, "Бикин");
  assert.equal(p.to, "Казань");
  assert.equal(p.events.length, 6);
  assert.equal(p.events[0].status, "created");
  assert.equal(p.events[0].location, "Бикин");
  assert.equal(p.events[1].status, "accepted");
  assert.equal(p.events[3].status, "in_transit");
  assert.equal(p.events[4].status, "ready_for_pickup");
  assert.equal(p.events[4].location, "Казань");
  assert.equal(p.events[5].status, "delivered");
  assert.equal(p.events[5].location, "Казань");
});

test("СДЭК (публичный API): пустой ответ", () => {
  const p = parseCdekPublic({}, "10192604102");
  assert.equal(p.found, false);
  assert.equal(p.events.length, 0);
});

test("СДЭК (публичный API): только текущий статус без истории", () => {
  const p = parseCdekPublic(
    { data: { status: { code: "DELIVERED", name: "Вручён", timestamp: "2025-12-14T15:23:38Z" } } },
    "10192604102",
  );
  assert.equal(p.found, true);
  assert.equal(p.events.length, 1);
  assert.equal(p.status, "delivered");
});
