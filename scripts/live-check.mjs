import { fetchGdeposylka } from "../src/carriers/gdeposylka.js";

const N = process.env.N || "80512525079806";

try {
  const d = await fetchGdeposylka(N);
  console.log(
    JSON.stringify(
      {
        carrier: d.carrier,
        carrierName: d.carrierName,
        number: d.number,
        status: d.status,
        statusText: d.statusText,
        events: d.events.map((e) => ({ at: e.at, status: e.status, title: e.title, location: e.location })),
      },
      null,
      2,
    ),
  );
} catch (e) {
  console.error("ERROR", e.code || "", e.message, e.details || "");
  process.exitCode = 1;
}
