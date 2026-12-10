import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { Store } from "../src/lib/store.js";

function tmpDir() {
  const dir = path.join(os.tmpdir(), `mp-store-${crypto.randomUUID()}`);
  return dir;
}

test("Store: пустая база создаётся с разделами по умолчанию", () => {
  const dir = tmpDir();
  const store = new Store(dir);
  assert.deepEqual(Object.keys(store.data).sort(), ["magic", "mail", "parcels", "payments", "sessions", "users", "version"]);
  assert.equal(store.data.version, 1);
  store.close();
});

test("Store: save + flush пишет db.json и перечитывается новым экземпляром", () => {
  const dir = tmpDir();
  const store = new Store(dir);
  store.data.users["u1"] = { id: "u1", email: "a@b.ru" };
  store.save();
  store.flush(); // форсируем немедленную запись
  assert.ok(existsSync(path.join(dir, "db.json")));

  const again = new Store(dir);
  assert.equal(again.data.users.u1.email, "a@b.ru");
  again.close();
  store.close();
});

test("Store: close() выполняет финальную запись отложенных изменений", () => {
  const dir = tmpDir();
  const store = new Store(dir);
  store.data.parcels["p1"] = { id: "p1", number: "123" };
  store.save(); // отложенная запись, ещё не на диске
  store.close(); // должна сбросить

  const again = new Store(dir);
  assert.equal(again.data.parcels.p1.number, "123");
  again.close();
});

test("Store: битый db.json откладывается в сторону и не роняет сервис", () => {
  const dir = tmpDir();
  const store = new Store(dir);
  store.data.users["u1"] = { id: "u1", email: "a@b.ru" };
  store.save();
  store.flush();
  store.close();

  // портим файл
  writeFileSync(path.join(dir, "db.json"), "{ this is not json", "utf8");

  const recovered = new Store(dir);
  assert.deepEqual(recovered.data.users, {});
  const backups = readdirSync(dir).filter((n) => n.startsWith("db.json.broken-"));
  assert.equal(backups.length, 1, "должен остаться резервный файл повреждённой базы");
  recovered.close();
});
