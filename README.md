# Трекинг-сервис (СДЭК, Почта России, Boxberry, Ozon, Wildberries, Яндекс Маркет)

Единый HTTP-сервис, который принимает трек-номер и возвращает **нормализованную** историю
отправления: одинаковый формат статусов и событий независимо от перевозчика.

```
POST /api/checkout            {"number":"80512525079806","carrier":"auto"} → ссылка на оплату 10 ₽
GET  /pay/return?k=<ключ>     возврат из ЮKassa → редирект на /?k=<ключ>
GET  /api/result?k=<ключ>     результат оплаченной проверки (+ 90 дней бесплатных повторов)
```

Публичного бесплатного трекинга нет: каждая проверка стоит 10 ₽ и оплачивается через ЮKassa.

## Что реально работает и что нужно для запуска

| Перевозчик | Как получаем данные | Что нужно |
|---|---|---|
| **СДЭК** | официальный API v2, OAuth2 `client_credentials` | `CDEK_CLIENT_ID`, `CDEK_CLIENT_SECRET` (бесплатно в ЛК → Интеграция) |
| **СДЭК (публичный API)** | `my.cdek.ru/api/lkfl/v3/tracing/trackInfoBeta/<номер>` | **ничего не нужно**: JSON без ключа, полная история по городам; ~100–300 мс |
| **Почта России** | Otpravka API, `GET /1.0/rtm/{barcode}` | `RP_TOKEN` (+ `RP_LOGIN`, `RP_PASSWORD`) — регистрация на otpravka.pochta.ru |
| **Почта России (публичный API)** | `www.pochta.ru/api/tracking/api/v1/trackings/by-barcodes` | **ничего не нужно**: ни ключа, ни регистрации, ни браузера; ~100–300 мс |
| **Boxberry** | `json.php?method=ListStatuses` | `BOXBERRY_TOKEN` (account.boxberry.ru) |
| **ГдеПосылка** | публичная страница результата `gdeposylka.ru/courier/<slug>/tracking/<n>` | **ключ не нужен**, но только для известного формата номера; при капче уходит в 15-минутный «предохранитель» |
| **TrackGo** | API `tracking.trackgo.app/api/tracking/?track_code=…&apikey=…` | `TRACKGO_API_KEY` (выдаётся вручную, trackgo.ru/integration); 500 треков/мес бесплатно, далее 2₽ за уникальный трек |
| **Ozon** | публичный BFF `tracking.ozon.ru/p-api/ozon-track-bff/tracking/<posting>` | **ничего не нужно**, кроме Playwright (`npm run install:browser`): антибот проходится настоящим Chromium один раз, сессия переиспользуется. Нужен **номер отправления** (13/15 цифр), а не номер заказа |
| **AliExpress (Cainiao)** | публичный `global.cainiao.com/global/detail.json?mailNos=<номер>` | **ничего не нужно**: ни ключа, ни браузера; локализованные статусы (`lang=ru`), ~200–500 мс. Номера стандартной доставки (LP…, YT…, CNG…) |
| **5Post** | сайт 5Post: `POST api-omni.x5.ru/…/search-orders-by-filters` | **ничего не нужно**, кроме Playwright (`npm run install:browser`): поиск защищён **Google reCAPTCHA**, запрос идёт из реального браузера и возвращает статус самого fivepost.ru («найдено/не найдено»). Ищет по **номеру заказа** (вида `P…`), а не по трек-баркоду |
| **Wildberries** | `wbx-status-tracker.wildberries.ru/api/v5/statuses` | только **по входу в аккаунт WB** (токен + shard). Публичного трекинга по номеру заказа нет |
| **Яндекс Маркет** | Partner API по **номеру заказа** | `YM_API_KEY`, `YM_CAMPAIGN_ID`; гостевого трекинга нет |

Честно о главном: бесплатного «просто по URL» трекинга у этих перевозчиков больше нет.
Официальные API требуют ключей (выдаются бесплатно, но требуют регистрации/договора),
а публичные страницы Ozon/WB/5Post закрыты антибот-защитой — их берёт только настоящий браузер
(Chromium через Playwright), а не `fetch`. У 5Post вдобавок обязательная Google reCAPTCHA.

## Вариант, который работает сразу, без ключей

**Почта России** — без ключа, через публичный JSON-API самого сайта:

```bash
curl "http://localhost:8080/api/result?k=<ключ-заказа>"
```

Как это работает:

- `GET www.pochta.ru/api/tracking/api/v1/trackings/by-barcodes?language=ru&track-numbers=<n>`
- JSON, ~100–300 мс, ни cookie, ни браузера, ни капчи;
- 400 «не соответствует формату» — неверная контрольная сумма номера;
- 200 с пустой историей — номер валидный, но данных ещё нет (`trackingState=no_data_yet`),
  это не «номер не существует»;
- 200 с историей — статус и операции; для полной истории (в публичном ответе обычно
  2 события) сервис добирает их из ГдеПосылки и объединяет.

Адаптер `gdeposylka` — резервный путь без ключа: сервис сам определяет перевозчика по
номеру и читает публичную страницу результата. Универсальная POST-форма не используется:
она почти сразу включает капчу «не робот» и блокирует IP. Если капча всё же пришла,
адаптер запоминает это на 15 минут и не долбит сайт повторно.

**СДЭК** — тоже без ключа, через JSON личного кабинета:

```bash
curl -X POST http://localhost:8080/api/checkout \
  -H "Content-Type: application/json" \
  -d '{"number":"10192604102","carrier":"cdek-public"}'
```

- `GET my.cdek.ru/api/lkfl/v3/tracing/trackInfoBeta/<номер>`
- 200 → статус, города отправки/получения и полная история по городам;
- 404/500 → номер не найден;
- работает для 10- и 11-значных номеров заказов.

## Вариант для продакшена: TrackGo API

Если задан `TRACKGO_API_KEY`, `auto` идёт сначала в TrackGo, а ГдеПосылка остаётся
запасным источником. Ключ выдаётся вручную (чат на trackgo.ru/integration или
support): 500 уникальных треков в месяц бесплатно, дальше 2₽ за трек, обновления
уже запрошенных номеров бесплатны. Покрытие РФ: Почта России, СДЭК, Boxberry,
Ozon, 5Post, DPD, ПЭК.

```bash
curl "http://localhost:8080/api/track/trackgo/80512525079806"
```

В платной схеме этот путь используется внутри оплаченного заказа: адаптер вызывается
из `src/lib/tracking.js`, а прямой `/api/track` отвечает `402 payment_required`.

## Быстрый старт

```bash
cd tracking-service
cp .env.example .env      # заполните ключи тех перевозчиков, которые нужны
npm start                 # http://localhost:8080
```

Лендинг обслуживается тем же сервером: `public/index.html` на `/`, логотипы служб —
`public/img/logos/*` на `/img/…`, шрифт — `public/fonts/*` на `/fonts/…`.
Шрифт **Manrope** (переменный, с кириллицей) раздаётся локально, без внешних
запросов к Google Fonts; пересобрать файлы шрифта можно так:

```bash
node scripts/fetch-fonts.mjs
```

Браузерный режим (Ozon / Wildberries / 5Post):

```bash
npm run install:browser   # ставит playwright + Chromium
```

Проверка:

```bash
curl "http://localhost:8080/api/carriers"
curl -X POST http://localhost:8080/api/checkout \
  -H "Content-Type: application/json" \
  -d '{"number":"80512525079806","carrier":"auto"}'
```

## API

### `GET /api/carriers`

Список перевозчиков, их режимы и признак «настроен».

```json
{ "ok": true, "data": [ { "id": "cdek", "name": "СДЭК", "modes": ["api"], "configured": true, "hint": "..." } ] }
```

### `POST /api/checkout`

Создаёт заказ и платёж ЮKassa на 10 ₽. Тело — JSON или form:

```json
{ "number": "80512525079806", "carrier": "auto" }
```

Ответ: `{ "ok": true, "data": { "key": "...", "url": "https://yoomoney.ru/...", "priceRub": 10, "number": "...", "carrierName": "..." } }`.
`url` — страница оплаты, `key` — ключ результата (он же `k` в ссылке `/pay/return?k=`).

Коды: `invalid_number` (400), `rate_limited` (429), `payments_disabled` (503), `payment_failed` (502).

### `GET /api/result?k=<ключ>`

Результат оплаченной проверки. Пока платёж не подтверждён — `402 payment_pending`;
после оплаты — тот же конверт с историей, что и раньше. `&fresh=1` — принудительно
опросить перевозчика заново; повторные проверки по ссылке бесплатны 90 дней.

`/api/track?k=<ключ>` — алиас. Без `k` любой `/api/track/...` отвечает `402 payment_required`.

### `GET /pay/return?k=<ключ>`

Точка возврата из ЮKassa: `303` на `/?k=<ключ>` (или `/?pay=notfound`, если заказ истёк).

### `POST /pay/webhook`

Уведомления ЮKassa (`payment.succeeded` / `payment.canceled`). Проверка IP из сетей
ЮKassa (`YOOKASSA_CHECK_IP=1`) плюс перепроверка платежа через API.

### Формат результата

```json
{
  "ok": true,
  "data": {
    "carrier": "cdek",
    "carrierName": "СДЭК",
    "number": "1039749256",
    "status": "in_transit",
    "statusText": "В пути",
    "checkpoint": {
      "at": "2026-02-02T07:00:00.000Z",
      "status": "in_transit",
      "code": "IN_TRANSIT",
      "title": "В пути",
      "location": "Тверь"
    },
    "events": [ { "at": "...", "status": "...", "title": "...", "location": "..." } ],
    "eta": null,
    "fetchedAt": "2026-02-05T10:00:00.000Z",
    "cached": false
  }
}
```

Ошибки — единый конверт:

```json
{ "ok": false, "error": { "code": "not_configured", "message": "..." } }
```

Коды: `invalid_number` (400), `not_found` (404), `unsupported` (422), `not_configured` (503),
`browser_unavailable` (503), `rate_limited` (429), `upstream_error` (502), `network_error` (504).
Оплата: `payment_required` (402), `payment_pending` (402), `payment_canceled` (402),
`refunded` (402), `order_not_found` (404), `payment_failed` (502), `refund_failed` (502),
`payments_disabled` (503).

## Нормализованные статусы

`created` → `accepted` → `in_transit` → `out_for_delivery` → `delivered`,
плюс `returned`, `failed`, `unknown`. Логика маппинга — `src/lib/normalize.js`,
она покрыта тестами на фикстурах реальных ответов.

## Как это устроено

```
src/
  server.js              HTTP, роутинг, rate limit, кэш
  config.js              конфигурация из ENV
  carriers/
    index.js             реестр + автоопределение перевозчика
    cdek.js              OAuth2 + /v2/orders
    cdek-public.js       my.cdek.ru trackInfoBeta (без ключа)
    russianpost.js       Otpravka /1.0/rtm
    boxberry.js          ListStatuses
    ozon.js              перехват JSON BFF через Playwright
    wildberries.js       извлечение статуса со страницы через Playwright
    yandexmarket.js      Partner API по номеру заказа
    generic.js           конфигурируемые адаптеры из GENERIC_CARRIERS
    browser.js           общий помощник Playwright
  lib/
    http.js              таймауты, ретраи, разбор JSON
    normalize.js         единая модель событий и статусов
    detect.js            определение перевозчика по формату номера
    tracking.js          прогон адаптера + фолбэк на Cainiao
    orders.js            заказы: ключи, TTL 1 день / 90 дней, публичная проекция
    store.js             файловое хранилище заказов (db.json, атомарный сброс)
    cache.js             TTL-кэш
    errors.js            коды ошибок
  pay/
    routes.js            checkout, result, /pay/return, вебхук, автовозврат
  payments/
    yookassa.js          создание платежа и возврата, проверка статуса
```

Кэш — в памяти процесса (TTL `CACHE_TTL_SEC`, по умолчанию 5 минут). На диске —
только `var/db.json` с заказами (неоплаченные живут сутки, оплаченные 90 дней;
просроченные удаляются при старте и раз в сутки).

## Оплата (ЮKassa)

- Цена проверки — `CHECK_PRICE_RUB` (10 ₽), платёж создаётся с `capture: true` и `return_url`
  `${PUBLIC_BASE_URL}/pay/return?k=<ключ>`.
- Чек не передаётся: магазин без фискализации (`fiscalization_enabled: false`), email не собираем.
- Вебхук `payment.succeeded` / `payment.canceled` настраивается в кабинете ЮKassa:
  `https://<домен>/pay/webhook`. Без него статус всё равно подтверждается опросом
  `GET /v3/payments/{id}` при открытии `/api/result`.
- Если после оплаты перевозчик технически не отдал данные, создаётся автовозврат
  (`POST /v3/refunds`, идемпотентность `refund-<ключ>`).
- `POST /payments/{id}/cancel` не используется: для наших платежей он не нужен.

## Подключить любого другого перевозчика без кода

`GENERIC_CARRIERS` — JSON-массив описаний. Пример:

```json
[
  {
    "id": "dpd",
    "name": "DPD",
    "url": "https://api.example.ru/track?number={number}",
    "headers": { "Authorization": "Bearer <token>" },
    "eventsPath": "data.events",
    "map": { "at": "date", "title": "name", "location": "place", "status": "status" }
  }
]
```

`eventsPath` — путь к массиву событий, `map` — соответствие полей. Статусы можно отдавать
как enum (`in_transit`), так и по-русски (`в пути`, `доставлено`, `возврат`).

## Docker

```bash
docker compose up --build
```

В базовом образе браузерного режима нет. Для Ozon/WB соберите образ на
`mcr.microsoft.com/playwright:v1.44.0-jammy` (см. комментарий в `Dockerfile`).

## Тесты

```bash
npm test
```

## Эксплуатация

- Секреты — только в ENV, не в коде и не в репозитории.
- Rate limit по IP: `RATE_LIMIT_PER_MIN`.
- Ретраи с backoff на 429/5xx и сетевые ошибки.
- За прокси передавайте реальный IP в `X-Forwarded-For`.
- Публичные страницы Ozon/WB: соблюдайте их условия использования, не превращайте
  сервис в высокочастотный скрапер — кэш и лимиты для этого уже есть.
