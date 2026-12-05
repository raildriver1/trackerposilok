export class AppError extends Error {
  constructor(code, message, status = 502, details) {
    super(message);
    this.name = "AppError";
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

export const notConfigured = (carrier) =>
  new AppError(
    "not_configured",
    `Перевозчик «${carrier}» не настроен: нет учётных данных. Заполните переменные окружения (см. .env.example).`,
    503,
  );

export const browserUnavailable = () =>
  new AppError(
    "browser_unavailable",
    "Браузерный режим недоступен. Установите Playwright: npm run install:browser",
    503,
  );

export const invalidNumber = (msg = "Некорректный номер отправления") =>
  new AppError("invalid_number", msg, 400);

export const notFound = (msg = "Отправление не найдено") =>
  new AppError("not_found", msg, 404);

export const upstream = (msg, details) =>
  new AppError("upstream_error", msg, 502, details);

/** Источник временно требует капчу/подтверждение «не робот». */
export const captchaRequired = (msg = "Источник временно ограничил автоматические запросы. Попробуйте позже.") =>
  new AppError("captcha_required", msg, 503);

export const unsupported = (msg) => new AppError("unsupported", msg, 422);
