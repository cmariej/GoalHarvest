import { test } from "node:test";
import assert from "node:assert/strict";
const handlers = {};
const app = { innerHTML: "" };
const modal = { innerHTML: "", querySelector: () => null };
const toast = { classList: { add() {}, remove() {} } };
const result = (title) => ({
  id: "same-result",
  title,
  start: 0,
  target: 10,
  unit: "km",
  from: "2026-01-01",
  to: "2026-12-31",
  history: [],
  tasks: [],
});
let stored = JSON.stringify({
  version: 1,
  goals: [
    {
      id: "one",
      title: "Erstes Ziel",
      tasks: [],
      results: [result("Erstes Kriterium")],
    },
    {
      id: "two",
      title: "Zweites Ziel",
      description: "Eine ausführliche Zielbeschreibung",
      tasks: [],
      results: [result("Zweites Kriterium")],
    },
  ],
});
globalThis.localStorage = {
  getItem: (key) => (key === "goalharvest-data-v1" ? stored : null),
  setItem: (key, value) => {
    if (key === "goalharvest-data-v1") stored = value;
  },
  removeItem() {},
};
globalThis.document = {
  querySelector: (selector) =>
    ({ "#app": app, "#modal-root": modal, "#toast": toast })[selector] || null,
  addEventListener: (type, fn) => {
    handlers[type] = fn;
  },
  body: { classList: { add() {}, remove() {} } },
};
globalThis.window = { scrollTo() {}, addEventListener() {} };
globalThis.location = { protocol: "file:" };
globalThis.setInterval = () => 0;
globalThis.setTimeout = () => 0;
globalThis.FormData = class {
  constructor(form) {
    this.values = form.values;
  }
  get(key) {
    return this.values[key];
  }
};
await import("../src/app.js");
const { data } = await import("../src/model.js");
const { today } = await import("../src/helpers.js");
test("Aktueller Wert öffnet das Modal für das richtige Ziel", async () => {
  assert.doesNotMatch(app.innerHTML, /Eine ausführliche Zielbeschreibung/);
  assert.match(app.innerHTML, /overview-goal-ring/);
  assert.match(
    app.innerHTML,
    /Aktuellen Wert für Zweites Kriterium bearbeiten/,
  );
  assert.doesNotMatch(app.innerHTML, /overview-value-form/);
  handlers.click({
    target: {
      closest: () => ({
        dataset: { action: "add-value:same-result", goal: "two" },
      }),
    },
  });
  assert.match(modal.innerHTML, /Zweites Kriterium/);
  assert.match(modal.innerHTML, /Wert speichern/);
  await handlers.submit({
    preventDefault() {},
    target: {
      id: "value-form",
      dataset: { result: "same-result", entry: "" },
      values: { value: "4", date: today() },
    },
  });
  const data = JSON.parse(stored);
  assert.equal(data.goals[0].results[0].history.length, 0);
  assert.equal(data.goals[1].results[0].history[0].value, 4);
  assert.equal(data.goals[1].results[0].history[0].date, today());
  assert.ok(Number.isFinite(Date.parse(data.goals[1].lastValueUpdatedAt)));
  assert.ok(
    app.innerHTML.indexOf("Zweites Ziel") <
      app.innerHTML.indexOf("Erstes Ziel"),
  );
  assert.match(app.innerHTML, /4 km/);
});
test("Ungültige Nachkommastellen werden im Modal nicht gespeichert", async () => {
  const result = data.goals[1].results[0];
  result.unit = "kg";
  let message = "";
  globalThis.alert = (text) => {
    message = text;
  };
  await handlers.submit({
    preventDefault() {},
    target: {
      id: "value-form",
      dataset: { result: "same-result", entry: "" },
      values: { value: "4.25", date: today() },
    },
  });
  assert.match(message, /eine Nachkommastelle/);
  assert.equal(result.history.length, 1);
});
test("Die Zielbeschreibung bleibt in der Zielansicht sichtbar", () => {
  handlers.click({
    target: {
      closest: () => ({ dataset: { action: "open-goal", id: "two" } }),
    },
  });
  assert.match(app.innerHTML, /Eine ausführliche Zielbeschreibung/);
  assert.match(
    app.innerHTML,
    /Durchschnittlicher Fortschritt aller Erfolgskriterien/,
  );
  assert.match(app.innerHTML, /class="result-current-action"/);
  assert.match(
    app.innerHTML,
    /<details class="result-chart"><summary>Verlauf<\/summary>/,
  );
  assert.match(app.innerHTML, /Verlauf bearbeiten/);
  assert.match(app.innerHTML, /aria-label="Neue Aufgabe"/);
  handlers.click({
    target: {
      closest: () => ({ dataset: { action: "add-value:same-result" } }),
    },
  });
  assert.match(modal.innerHTML, /Zweites Kriterium/);
  assert.match(modal.innerHTML, /Wert speichern/);
});
test("Verlaufseintrag wird ohne Browser-Bestätigung gelöscht", () => {
  const entry = data.goals[1].results[0].history[0];
  globalThis.confirm = () => {
    throw new Error("Bestätigung unerwartet");
  };
  handlers.click({
    target: {
      closest: () => ({
        dataset: { action: `delete-value:same-result:${entry.id}` },
      }),
    },
  });
  assert.equal(data.goals[1].results[0].history.length, 0);
  assert.equal(JSON.parse(stored).goals[1].results[0].history.length, 0);
  assert.match(modal.innerHTML, /Noch keine Werte eingetragen/);
});
