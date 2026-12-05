import { test } from "node:test";
import assert from "node:assert/strict";
import { parseCainiao } from "../src/carriers/cainiao.js";

const T = (iso) => new Date(iso).getTime();

// Реальная форма ответа global.cainiao.com/global/detail.json (сокращена).
const REAL = {
  success: true,
  module: [
    {
      mailNo: "BR005982919MG",
      status: "DELIVERED",
      statusDesc: "Доставлено",
      realMailNo: "Latest Tracking Number:\tCNG00839031564679",
      originCountry: "Mainland China",
      destCountry: "Brazil",
      destCpInfo: { cpName: "J&T Express" },
      detailList: [
        {
          time: T("2026-08-28T13:22:31Z"),
          desc: "Package delivered",
          standerdDesc: "Посылка доставлена",
          actionCode: "GTMS_SIGNED",
          group: { nodeCode: "AE_GROUP_DELIVERED", nodeDesc: "Доставлено" },
        },
        {
          time: T("2026-08-27T21:03:08Z"),
          desc: "Out for delivery",
          standerdDesc: "Курьер в пути",
          actionCode: "GTMS_DO_DEPART",
          group: { nodeCode: "AE_GROUP_DELIVERING", nodeDesc: "Доставка" },
        },
        {
          time: T("2026-08-22T07:34:09Z"),
          desc: "Accepted by carrier",
          standerdDesc: "Получено логистической компанией",
          actionCode: "PU_PICKUP_SUCCESS",
        },
      ],
    },
  ],
};

test("Cainiao: история, вручение и переупакованный номер", () => {
  const p = parseCainiao(REAL, "BR005982919MG");
  assert.equal(p.found, true);
  assert.equal(p.events.length, 3);
  // события приведены к возрастанию
  assert.ok(new Date(p.events[0].at) < new Date(p.events[2].at));
  assert.equal(p.events[0].status, "accepted");
  assert.equal(p.events[1].status, "out_for_delivery");
  assert.equal(p.status, "delivered");
  assert.equal(p.statusDesc, "Доставлено");
  assert.equal(p.carrierName, "J&T Express");
  assert.equal(p.realMailNo, "CNG00839031564679");
});

test("Cainiao: пустой detailList → не найдено, но номер переупакован", () => {
  const p = parseCainiao(
    { success: true, module: [{ mailNo: "LP001", realMailNo: "Latest Tracking Number:\tJT00035157822BR", detailList: [] }] },
    "LP001",
  );
  assert.equal(p.found, false);
  assert.equal(p.events.length, 0);
  assert.equal(p.realMailNo, "JT00035157822BR");
});

test("Cainiao: готовность к выдаче маппится отдельно", () => {
  const p = parseCainiao(
    {
      success: true,
      module: [
        {
          mailNo: "RN0043904936Y",
          status: "DELIVERING",
          detailList: [
            {
              time: T("2026-10-25T10:28:43Z"),
              desc: "Awaiting for you to pick-up",
              standerdDesc: "Прибыл в пункт выдачи. Доступно для получения.",
              actionCode: "GTMS_STA_SIGNED",
              group: { nodeCode: "AE_GROUP_DELIVERING", nodeDesc: "Доставка" },
            },
          ],
        },
      ],
    },
    "RN0043904936Y",
  );
  assert.equal(p.found, true);
  assert.equal(p.events[0].status, "ready_for_pickup");
  assert.equal(p.status, "ready_for_pickup");
});

test("Cainiao: нет module → не найдено", () => {
  const p = parseCainiao({ success: true, module: [] }, "LP001");
  assert.equal(p.found, false);
});
