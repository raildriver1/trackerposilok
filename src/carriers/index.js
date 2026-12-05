import { cdek } from "./cdek.js";
import { cdekPublic } from "./cdek-public.js";
import { russianpost } from "./russianpost.js";
import { russianpostPublic } from "./russianpost-public.js";
import { boxberry } from "./boxberry.js";
import { ozon } from "./ozon.js";
import { cainiao, aliexpress } from "./cainiao.js";
import { fivepost } from "./fivepost.js";
import { wildberries } from "./wildberries.js";
import { yandexmarket } from "./yandexmarket.js";
import { gdeposylka } from "./gdeposylka.js";
import { trackgo } from "./trackgo.js";
import { genericAdapters } from "./generic.js";
import { detectCarrier, numberLooksValid } from "../lib/detect.js";
import { invalidNumber, unsupported } from "../lib/errors.js";

const builtin = [
  cdek,
  cdekPublic,
  russianpost,
  russianpostPublic,
  boxberry,
  ozon,
  cainiao,
  aliexpress,
  fivepost,
  wildberries,
  yandexmarket,
  trackgo,
  gdeposylka,
];
const registry = new Map();

for (const a of [...builtin, ...genericAdapters]) {
  registry.set(a.id, a);
}

export function getCarrier(id) {
  if (!id) return null;
  return registry.get(String(id).toLowerCase()) || null;
}

export function listCarriers() {
  return [...registry.values()].map((a) => ({
    id: a.id,
    name: a.name,
    site: a.site || null,
    modes: a.modes,
    configured: a.configured(),
    hint: a.hint || null,
    generic: Boolean(a.isGeneric),
  }));
}

export function resolveTarget(carrier, number) {
  const cleaned = String(number || "").trim().replace(/\s+/g, "");
  if (!numberLooksValid(cleaned)) {
    throw invalidNumber("Номер должен состоять из латиницы/цифр и быть длиной 6–40 символов.");
  }

  // Приоритет платных агрегаторов с API: сначала TrackGo, затем публичная ГдеПосылка.
  const pickAggregator = () => {
    const tg = getCarrier("trackgo");
    if (tg?.configured()) return tg;
    const gp = getCarrier("gdeposylka");
    return gp?.configured() ? gp : null;
  };

  const requested = String(carrier || "auto").toLowerCase();
  let id = requested;

  if (id === "auto") {
    const detected = detectCarrier(cleaned);
    if (!detected) {
      // Без определённого перевозчика остаётся только агрегатор с API
      // (TrackGo). Публичная ГдеПосылка без slug больше не дёргается:
      // её универсальная форма почти сразу выдаёт капчу.
      const tg = getCarrier("trackgo");
      if (tg?.configured()) return { adapter: tg, number: cleaned };
      throw unsupported(
        "Не удалось определить службу доставки по номеру. Проверьте номер или выберите службу вручную.",
      );
    }
    id = detected;
  }

  const adapter = getCarrier(id);
  if (!adapter) {
    throw unsupported(`Неизвестный перевозчик «${id}». Доступны: ${[...registry.keys()].join(", ")}.`);
  }

  // Почта России: официальный API по токену, иначе публичный JSON-API без ключа
  if (id === "russianpost" && !adapter.configured()) {
    return { adapter: getCarrier("russianpost-public"), number: cleaned };
  }

  // СДЭК: официальный API по ключам, иначе публичный JSON-API my.cdek.ru
  if (id === "cdek" && !adapter.configured()) {
    return { adapter: getCarrier("cdek-public"), number: cleaned };
  }

  // auto: если прямой API перевозчика не настроен, идём в агрегатор
  if (requested === "auto" && !adapter.configured()) {
    const aggregator = pickAggregator();
    if (aggregator) return { adapter: aggregator, number: cleaned };
  }

  return { adapter, number: cleaned };
}
