import { ozon } from "../src/carriers/ozon.js";

async function run(n) {
  const t0 = Date.now();
  try {
    const d = await ozon.track(n);
    console.log(`${n} -> OK ${Date.now() - t0}ms`, JSON.stringify({
      status: d.status, statusText: d.statusText, events: d.events.length, eta: d.eta,
      first: d.events[0], last: d.events.at(-1),
    }));
  } catch (e) {
    console.log(`${n} -> ERR ${Date.now() - t0}ms`, e.code, JSON.stringify(e.message));
  }
}

await run(process.env.N1 || "1234567890123");
await run(process.env.N2 || "123456789012345");
await run(process.env.N3 || "1234567890123"); // повтор — сессия должна быть быстрее
