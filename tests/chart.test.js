import { test } from "node:test";
import assert from "node:assert/strict";
globalThis.localStorage = { getItem: () => null };
globalThis.document = { querySelector: () => ({}) };
const { chart } = await import("../src/view.js");
const result = {
  title: "Test",
  start: 0,
  target: 10,
  unit: "km",
  from: "2026-01-01",
  to: "2026-01-11",
  history: [],
};
test("Achse zeigt Start und Ende auch ohne Messwerte", () => {
  const html = chart(result);
  assert.match(html, /01\. Jan\. 2026/);
  assert.match(html, /11\. Jan\. 2026/);
  assert.match(html, /Keine Werte im Zeitraum/);
});
test("Messwerte werden nach tatsächlichem Datum und nicht gleichmäßig verteilt", () => {
  const html = chart({
    ...result,
    history: [
      { date: "2026-01-02", value: 2 },
      { date: "2026-01-06", value: 5 },
      { date: "2026-01-11", value: 9 },
    ],
  });
  assert.match(html, /cx="71"/);
  assert.match(html, /cx="175"/);
  assert.match(html, /cx="305"/);
});
test("Einträge außerhalb des Zeitraums bleiben im Verlauf und erscheinen nicht als Randpunkte", () => {
  const html = chart({
    ...result,
    history: [
      { date: "2025-12-31", value: 2 },
      { date: "2026-01-12", value: 8 },
    ],
  });
  assert.match(html, /2 Einträge liegen außerhalb/);
  assert.doesNotMatch(html, /class="chart-dot"/);
});
test("Eintägiger und fehlender Zeitraum", () => {
  const html = chart({
    ...result,
    to: result.from,
    history: [{ date: result.from, value: 5 }],
  });
  assert.match(html, /cx="175"/);
  assert.match(chart({ ...result, to: "" }), /gültigen Zeitraum/);
});
