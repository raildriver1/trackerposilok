import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync, unlinkSync } from "node:fs";
import path from "node:path";

const EMPTY = () => ({
  version: 2,
  orders: {},
});

const WRITE_DELAY_MS = 120;

/**
 * Файловое хранилище: оплаченные проверки (заказы) и их результаты.
 * Один процесс — держим состояние в памяти, на диск сбрасываем атомарно
 * (temp + rename), чтобы падение посреди записи не убило базу.
 */
export class Store {
  constructor(dir) {
    this.dir = dir;
    this.file = path.join(dir, "db.json");
    this.data = EMPTY();
    this.timer = null;
    this.closed = false;
    mkdirSync(dir, { recursive: true });
    this.load();
  }

  load() {
    if (!existsSync(this.file)) return;
    try {
      const parsed = JSON.parse(readFileSync(this.file, "utf8"));
      // Версия 1 хранила аккаунты и подписки — они больше не используются.
      // Заказы (orders) переживают обновление, остальное просто отбрасываем.
      this.data = {
        version: 2,
        orders: parsed && typeof parsed.orders === "object" && parsed.orders ? parsed.orders : {},
      };
    } catch (e) {
      // Битый файл не должен стирать данные: откладываем в сторону и начинаем с чистого.
      const backup = `${this.file}.broken-${Date.now()}`;
      try {
        renameSync(this.file, backup);
      } catch {
        // уже нечего спасать
      }
      console.error(`[store] db.json повреждён, сохранён как ${path.basename(backup)}: ${e.message}`);
      this.data = EMPTY();
    }
  }

  get(key) {
    return this.data[key];
  }

  flush() {
    clearTimeout(this.timer);
    this.timer = null;
    const tmp = `${this.file}.tmp`;
    const body = JSON.stringify(this.data);
    writeFileSync(tmp, body, "utf8");
    try {
      renameSync(tmp, this.file);
    } catch {
      // Windows не любит rename поверх существующего файла в редких случаях.
      writeFileSync(this.file, body, "utf8");
      try {
        unlinkSync(tmp);
      } catch {
        // ignore
      }
    }
  }

  save() {
    if (this.closed) return;
    if (this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      try {
        this.flush();
      } catch (e) {
        console.error("[store] не удалось записать db.json:", e.message);
      }
    }, WRITE_DELAY_MS);
    this.timer.unref?.();
  }

  close() {
    clearTimeout(this.timer);
    this.timer = null;
    this.closed = true;
    try {
      this.flush();
    } catch (e) {
      console.error("[store] финальная запись не удалась:", e.message);
    }
  }
}

let singleton = null;

export function getStore(dir) {
  if (!singleton) singleton = new Store(dir);
  return singleton;
}
