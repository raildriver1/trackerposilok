import { test } from "node:test";
import assert from "node:assert/strict";
import { parseOzon, ozonPosting } from "../src/carriers/ozon.js";

const PVZ_READY = {
  deliveryType: "PVZ",
  deliveryDateBegin: "2025-12-04T00:00:00Z",
  deliveryDateEnd: "2025-12-06T00:00:00Z",
  items: [
    { event: "Created", moment: "2025-12-01T09:12:00Z" },
    { event: "TransferringToDelivery", moment: "2025-12-01T15:00:00Z" },
    { event: "WayToCity", moment: "2025-12-02T08:30:00Z" },
    { event: "SentToSortingCenter", moment: "2025-12-02T19:40:00Z" },
    { event: "InTransitRecipientCity", moment: "2025-12-03T06:10:00Z" },
    { event: "AvailableForPickup", moment: "2025-12-04T07:20:00Z" },
    // служебные плейсхолдеры должны выбрасываться
    { event: "FantomDelivery", moment: "2025-12-04T07:25:00Z" },
    { event: "InCustomsClearancePhantomStatus", moment: "2025-12-04T07:26:00Z" },
  ],
};

test("Ozon: нормализация 13-значного posting", () => {
  assert.equal(ozonPosting("1234567890123"), "12345678-9012-3");
});

test("Ozon: нормализация 15-значного posting", () => {
  assert.equal(ozonPosting("123456789012345"), "1234567890-1234-5");
});

test("Ozon: неверный формат → null", () => {
  assert.equal(ozonPosting("12345678"), null);
  assert.equal(ozonPosting("1234567890"), null);
  assert.equal(ozonPosting("OZON123"), null);
});

test("Ozon: ПВЗ, готов к выдаче, история и ETA", () => {
  const p = parseOzon(PVZ_READY, "12345678-9012-3");
  assert.equal(p.found, true);
  assert.equal(p.status, "ready_for_pickup");
  assert.equal(p.statusText, "Заказ в пункте выдачи");
  assert.equal(p.pickup, true);
  assert.equal(p.eta, "2025-12-06T00:00:00Z");
  // 8 элементов, 2 плейсхолдера отброшены
  assert.equal(p.events.length, 6);
  const codes = p.events.map((e) => e.code);
  assert.ok(!codes.includes("FantomDelivery"));
  assert.ok(!codes.includes("InCustomsClearancePhantomStatus"));
  assert.equal(p.events[0].status, "created");
  assert.equal(p.events.at(-1).status, "ready_for_pickup");
});

test("Ozon: получено в ПВЗ → доставлено", () => {
  const p = parseOzon(
    {
      deliveryType: "PVZ",
      items: [
        { event: "AvailableForPickup", moment: "2025-12-04T07:20:00Z" },
        { event: "Received", moment: "2025-12-04T14:00:00Z" },
      ],
    },
    "n",
  );
  assert.equal(p.status, "delivered");
  assert.equal(p.statusText, "Заказ получен");
});

test("Ozon: курьерская доставка, Received → доставлено", () => {
  const p = parseOzon(
    {
      deliveryType: "Courier",
      items: [
        { event: "SubmittedForCourierDelivery", moment: "2025-12-04T07:00:00Z" },
        { event: "Received", moment: "2025-12-04T18:00:00Z" },
      ],
    },
    "n",
  );
  assert.equal(p.status, "delivered");
});

test("Ozon: отмена → проблема", () => {
  const p = parseOzon(
    { deliveryType: "PVZ", items: [{ event: "Cancelled", moment: "2025-12-02T10:00:00Z" }] },
    "n",
  );
  assert.equal(p.status, "failed");
});

test("Ozon: пустой ответ → не найдено", () => {
  const p = parseOzon({ items: [] }, "n");
  assert.equal(p.found, false);
  assert.equal(p.events.length, 0);
});
