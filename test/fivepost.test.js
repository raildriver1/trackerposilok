import { test } from "node:test";
import assert from "node:assert/strict";
import { parseFivepost } from "../src/carriers/fivepost.js";

// Форма ответа search-orders-by-filters с реального номера (P05723879985, Avito,
// постамат; заказ отменён). Поля/значения — как их отдаёт api-omni.x5.ru.
const REAL = {
  content: [
    {
      orderId: "b31b6796-d4e4-49f4-a512-71dfab099108",
      clientOrderId: "P05723879985",
      orderClientStatus: "CANCELLED_READY_TO_BE_SHIPPED_FROM_WAREHOUSE_LAST_MILE",
      executionStatus: "Отменён. Покинул склад. Ожидайте поступления в пункт выдачи",
      status: "CANCELLED",
      createDate: "2026-11-01T03:49:56.738761Z",
      statusAssignmentDate: "2026-12-04T13:54:37.713+03:00",
      receiverLocationInnerType: "POSTAMAT",
      receiverLocationAddress: "Междуреченский пгт, Толстого ул, 15",
      receiverLocationName: "OM123351",
      senderName: "Avito",
      partner: "Avito",
      orderType: "C2C",
      expectedReceiptDate: "2026-11-16",
      statusChanges: [
        {
          changeDate: "2026-11-01T06:49:56.74+03:00",
          executionStatus: "Ожидается передача заказа в 5post",
          orderClientStatus: "APPROVED",
          executionStatusOriginal: "CREATED",
          status: "NEW",
        },
        {
          changeDate: "2026-11-02T11:36:06.275+03:00",
          executionStatus: "Передан службе доставки",
          orderClientStatus: "TRANSFERRED_TO_DELIVERY_SERVICE",
          executionStatusOriginal: "READY_FOR_WITHDRAW_FROM_PICKUP_POINT",
          status: "IN_PROCESS",
        },
        {
          changeDate: "2026-11-08T04:38:52.766+03:00",
          executionStatus: "Обрабатывается на складе РЦ Екатеринбург",
          orderClientStatus: "RECEIVED_IN_WAREHOUSE",
          executionStatusOriginal: "RECEIVED_IN_WAREHOUSE_IN_DETAILS",
          status: "IN_PROCESS",
        },
        {
          changeDate: "2026-12-04T13:54:37.713+03:00",
          executionStatus: "Отменён. Покинул склад. Ожидайте поступления в пункт выдачи",
          orderClientStatus: "CANCELLED_READY_TO_BE_SHIPPED_FROM_WAREHOUSE_LAST_MILE",
          executionStatusOriginal: "SHIPPED",
          status: "CANCELLED",
        },
      ],
    },
  ],
  totalElements: 1,
};

test("5Post: история из statusChanges, отмена → failed", () => {
  const p = parseFivepost(REAL, "P05723879985");
  assert.equal(p.found, true);
  assert.equal(p.orders.length, 1);
  assert.equal(p.events.length, 4);
  // история приведена к возрастанию дат
  assert.ok(new Date(p.events[0].at) < new Date(p.events[3].at));
  // русские тексты статусов прокинуты как есть
  assert.equal(p.events[0].title, "Ожидается передача заказа в 5post");
  assert.equal(p.events[0].status, "created");
  assert.equal(p.events[1].status, "in_transit");
  assert.equal(p.events[3].status, "failed");
  assert.equal(p.status, "failed");
  assert.equal(p.currentText, "Отменён. Покинул склад. Ожидайте поступления в пункт выдачи");
  assert.equal(p.orders[0].place, "Междуреченский пгт, Толстого ул, 15");
  assert.equal(p.orders[0].deliveryType, "POSTAMAT");
  assert.equal(p.orders[0].partner, "Avito");
});

test("5Post: готов к выдаче → ready_for_pickup", () => {
  const p = parseFivepost(
    {
      content: [
        {
          clientOrderId: "X1",
          executionStatus: "Готов к выдаче",
          statusAssignmentDate: "2026-11-20T10:00:00+03:00",
          receiverLocationAddress: "Казань, ул. Серова, 2",
          statusChanges: [
            { changeDate: "2026-11-18T10:00:00+03:00", executionStatus: "Покинул склад. Ожидайте поступления в пункт выдачи", orderClientStatus: "READY_TO_BE_SHIPPED_FROM_WAREHOUSE_LAST_MILE", status: "IN_PROCESS" },
            { changeDate: "2026-11-20T10:00:00+03:00", executionStatus: "Посылка поступила в пункт выдачи", orderClientStatus: "RECEIVED_IN_STORE", status: "IN_PROCESS" },
          ],
        },
      ],
    },
    "X1",
  );
  assert.equal(p.found, true);
  assert.equal(p.status, "ready_for_pickup");
  assert.ok(p.events.some((e) => /поступила в пункт выдачи/.test(e.title) && e.status === "ready_for_pickup"));
});

test("5Post: получатель забрал заказ → delivered", () => {
  const p = parseFivepost(
    {
      content: [
        {
          clientOrderId: "X2",
          executionStatus: "Получен",
          statusChanges: [
            { changeDate: "2026-11-22T12:00:00+03:00", executionStatus: "Получен", orderClientStatus: "WITHDRAWN_FROM_PICKUP_POINT", status: "DONE" },
          ],
        },
      ],
    },
    "X2",
  );
  assert.equal(p.status, "delivered");
});

test("5Post: нет statusChanges — фолбэк на верхнеуровневые поля", () => {
  const p = parseFivepost(
    {
      content: [
        {
          clientOrderId: "Y1",
          executionStatus: "В пути",
          orderClientStatus: "SHIPPED",
          createDate: "2026-11-01T09:00:00.000Z",
          statusAssignmentDate: "2026-11-03T10:00:00.000Z",
          receiverLocationAddress: "Москва, ПВЗ №1",
        },
      ],
    },
    "Y1",
  );
  assert.equal(p.found, true);
  assert.equal(p.status, "in_transit");
  assert.ok(p.events.some((e) => e.title === "В пути"));
  assert.ok(p.events.some((e) => e.title === "Заказ создан"));
});

test("5Post: несколько заказов — тег заказа в событиях", () => {
  const p = parseFivepost(
    {
      content: [
        { clientOrderId: "A1", executionStatus: "В пути", statusChanges: [{ changeDate: "2026-11-02T10:00:00+03:00", executionStatus: "Передан службе доставки", orderClientStatus: "SHIPPED", status: "IN_PROCESS" }] },
        { clientOrderId: "A2", executionStatus: "Готов к выдаче", statusChanges: [{ changeDate: "2026-11-04T10:00:00+03:00", executionStatus: "Готов к выдаче", orderClientStatus: "RECEIVED_IN_STORE", status: "IN_PROCESS" }] },
      ],
      totalElements: 2,
    },
    "A1",
  );
  assert.equal(p.orders.length, 2);
  assert.equal(p.status, "ready_for_pickup");
  assert.ok(p.events.some((e) => /· A2/.test(e.title)));
});

test("5Post: пустой content → не найдено", () => {
  const p = parseFivepost({ content: [], totalElements: 0 }, "00000000000");
  assert.equal(p.found, false);
  assert.equal(p.events.length, 0);
  assert.equal(p.status, "unknown");
});
