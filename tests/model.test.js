import { test } from "node:test";
import assert from "node:assert/strict";
globalThis.localStorage = { getItem: () => null };
const { resultStatus, remainingDays, valid, normalizeData } =
  await import("../src/model.js");
const base = {
  start: 0,
  target: 100,
  from: "2026-01-01",
  to: "2026-01-11",
  history: [],
};
const now = new Date(2026, 0, 6);
const withValue = (value) => ({
  ...base,
  history: [{ id: "h", date: "2026-01-06", value }],
});
test("Status und zehn Prozentpunkte Puffer bei steigendem Ziel", () => {
  assert.equal(resultStatus(base, now), "Nicht begonnen");
  assert.equal(resultStatus(withValue(45), now), "On Track");
  assert.equal(resultStatus(withValue(44), now), "Off Track");
  assert.equal(resultStatus(withValue(100), now), "Erfüllt");
  assert.equal(resultStatus(withValue(45), new Date(2026, 0, 11)), "Off Track");
});
test("Sinkende Ziele und ein veralteter Messwert", () => {
  const r = { ...withValue(55), start: 100, target: 0 };
  assert.equal(resultStatus(r, now), "On Track");
  assert.equal(resultStatus(r, new Date(2026, 0, 8)), "Off Track");
  assert.equal(
    resultStatus(
      { ...r, history: [{ id: "h", date: "2026-01-06", value: -1 }] },
      now,
    ),
    "Erfüllt",
  );
});
test("Deadline und Sicherungen mit und ohne alten Status", () => {
  assert.equal(remainingDays(base, now), 5);
  assert.equal(remainingDays(base, new Date(2026, 0, 12)), -1);
  const r = { ...withValue(45), id: "r", title: "Test", unit: "%", tasks: [] };
  const backup = {
    version: 1,
    goals: [{ id: "g", title: "Ziel", results: [r] }],
  };
  assert.ok(valid(backup));
  r.status = "Abgebrochen";
  assert.ok(valid(backup));
  assert.equal(resultStatus(r, now), "On Track");
});

test("Alte Aufgaben werden ohne Verlust und ohne ID-Kollision zum Ziel verschoben", () => {
  const task = { id: "gleich", text: "Aufgabe", done: true };
  const result = {
    ...withValue(45),
    id: "r",
    title: "Test",
    unit: "%",
    tasks: [task],
  };
  const original = {
    version: 1,
    goals: [
      {
        id: "g",
        title: "Ziel",
        tasks: [{ ...task, text: "Bereits am Ziel" }],
        results: [result, { ...result, id: "r2" }],
      },
    ],
  };
  assert.ok(valid(original));
  const migrated = normalizeData(original);
  assert.deepEqual(
    migrated.goals[0].tasks.map((t) => t.id),
    ["gleich", "gleich~1", "gleich~2"],
  );
  assert.equal(migrated.goals[0].tasks[1].done, true);
  assert.deepEqual(
    migrated.goals[0].results.map((r) => r.tasks),
    [[], []],
  );
  assert.equal(original.goals[0].results[0].tasks.length, 1);
  assert.deepEqual(normalizeData(migrated), migrated);
  assert.ok(valid(migrated));
});

test("Gespeicherte Liter-Werte bleiben bei Umstellung auf l erhalten", () => {
  const result = {
    ...withValue(1.5),
    id: "r",
    title: "Wasser",
    unit: "Liter",
    start: 0.5,
    target: 2,
    tasks: [],
  };
  const backup = {
    version: 1,
    goals: [{ id: "g", title: "Trinken", results: [result] }],
  };
  assert.ok(valid(backup));
  const migrated = normalizeData(backup).goals[0].results[0];
  assert.equal(migrated.unit, "l");
  assert.equal(migrated.start, 0.5);
  assert.equal(migrated.target, 2);
  assert.equal(migrated.history[0].value, 1.5);
  assert.equal(result.unit, "Liter");
});
