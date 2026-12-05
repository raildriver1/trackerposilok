import { test } from "node:test";
import assert from "node:assert/strict";
import { parseRussianPostPublic } from "../src/carriers/russianpost-public.js";

const REAL = {
  detailedTrackings: [
    {
      trackingItem: {
        barcode: "80512525079806",
        commonStatus: "Вручено 26 сентября",
        globalStatus: "ARCHIVED",
        title: "Отправление из Рассказово",
        mailTypeText: "Доставка плюс",
        weight: 75,
        trackingHistoryItemList: [
          {
            date: "2026-09-26T16:57:15.000+03:00",
            humanStatus: "Адресату по QR коду",
            operationType: 2,
            operationAttr: 25,
            description: "420095, Казань",
            cityName: "Казань",
          },
          {
            date: "2026-09-19T23:14:19.274+03:00",
            humanStatus: "Присвоен трек-номер",
            operationType: 28,
            operationAttr: 0,
            description: "393250, Рассказово",
            cityName: "Рассказово",
          },
        ],
        trackingItemOperationGroupStatuses: [
          {
            title: "Оформлено",
            code: "RECEPTION_EXPECTED",
            date: "2026-09-21T15:48:11.000+03:00",
            direction: "TO_RECIPIENT",
            originTrackingHistoryItems: [
              {
                date: "2026-09-21T15:48:11.000+03:00",
                humanStatus: "Принято в отделении связи",
                description: "393250, Рассказово",
                cityName: "Рассказово",
              },
            ],
          },
          {
            title: "Вручено",
            code: "GIVING",
            date: "2026-09-26T16:57:15.000+03:00",
            direction: "TO_RECIPIENT",
            originTrackingHistoryItems: [
              {
                date: "2026-09-26T16:57:15.000+03:00",
                humanStatus: "Адресату по QR коду",
                description: "420095, Казань",
                cityName: "Казань",
              },
            ],
          },
        ],
      },
    },
  ],
};

const EMPTY = {
  detailedTrackings: [
    {
      trackingItem: {
        barcode: "80000000012344",
        commonStatus: null,
        globalStatus: "IN_PROGRESS",
        trackingHistoryItemList: [],
        trackingItemOperationGroupStatuses: null,
      },
    },
  ],
};

test("Почта России (публичный API): события и статус из group-кодов", () => {
  const p = parseRussianPostPublic(REAL, "80512525079806");
  assert.equal(p.hasData, true);
  assert.equal(p.status, "delivered");
  assert.equal(p.commonStatus, "Вручено 26 сентября");
  assert.equal(p.events.length, 2);
  assert.equal(p.events[0].status, "accepted");
  assert.equal(p.events[0].location, "393250, Рассказово");
  assert.equal(p.events[1].status, "delivered");
  assert.equal(p.events[1].title, "Адресату по QR коду");
});

test("Почта России (публичный API): валидный номер без данных => no data", () => {
  const p = parseRussianPostPublic(EMPTY, "80000000012344");
  assert.equal(p.hasData, false);
  assert.equal(p.events.length, 0);
  assert.equal(p.status, "unknown");
});

test("Почта России (публичный API): пустой ответ", () => {
  const p = parseRussianPostPublic({}, "80512525079806");
  assert.equal(p.hasData, false);
  assert.equal(p.events.length, 0);
});
