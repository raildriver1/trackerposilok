/**
 * Эвристическое определение перевозчика по формату номера.
 * Возвращает id перевозчика или null.
 */
const RULES = [
  // Почта России: международный формат RA123456789RU и внутренний 14-значный
  { id: "russianpost", re: /^[A-Z]{2}\d{9}[A-Z]{2}$/i },
  { id: "russianpost", re: /^\d{14}$/ },

  // Ozon: OZON..., CX...RU; номер заказа вида 55075874-0034
  { id: "ozon", re: /^OZON[\w-]+$/i },
  { id: "ozon", re: /^CX[\w-]+RU$/i },
  { id: "ozon", re: /^\d{6,10}-\d{4}$/ },

  // Ozon: номер отправления (posting) с разделителями:
  // 13 цифр — 41450876-0307-2, 15 цифр — 1234567890-1234-5
  { id: "ozon", re: /^\d{8}-\d{4}-\d$/ },
  { id: "ozon", re: /^\d{10}-\d{4}-\d$/ },

  // Wildberries
  { id: "wildberries", re: /^WB[\w-]+$/i },

  // Cainiao / AliExpress (стандартная доставка): LP…, YT…, CNG…
  { id: "cainiao", re: /^LP\d{6,}$/i },
  { id: "cainiao", re: /^YT\d{6,}/i },
  { id: "cainiao", re: /^CNG\d{6,}/i },

  // Яндекс Маркет
  { id: "yandexmarket", re: /^YM[\w-]+$/i },

  // СДЭК: IM-номер, 10- или 11-значный номер заказа
  { id: "cdek", re: /^IM\d{6,}$/i },
  { id: "cdek", re: /^\d{10,11}$/ },

  // Ozon: номер отправления (posting) — 13 или 15 цифр
  { id: "ozon", re: /^\d{13}$/ },
  { id: "ozon", re: /^\d{15}$/ },

  // Boxberry
  { id: "boxberry", re: /^BB[\w-]+$/i },

  // 5Post: номер заказа вида P… (например P05723879985)
  { id: "fivepost", re: /^P\d{8,}$/i },
];

export function detectCarrier(number) {
  const n = String(number || "").trim();
  if (!n) return null;
  for (const rule of RULES) {
    if (rule.re.test(n)) return rule.id;
  }
  return null;
}

export function numberLooksValid(number) {
  const n = String(number || "").trim();
  return n.length >= 6 && n.length <= 40 && /^[A-Za-z0-9._-]+$/.test(n);
}
