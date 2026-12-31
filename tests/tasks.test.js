import { test } from "node:test";
import assert from "node:assert/strict";
const handlers = {};
const app = { innerHTML: "" };
const modal = { innerHTML: "", querySelector: () => null };
const toast = { classList: { add() {}, remove() {} } };
const goal = (id, title, resultTitle, taskText) => ({
  id,
  title,
  results: [
    {
      id: `result-${id}`,
      title: resultTitle,
      start: 0,
      target: 10,
      unit: "Anzahl",
      from: "2026-01-01",
      to: "2026-12-31",
      history: [],
      tasks: [{ id: "same-task-id", text: taskText, done: false }],
    },
  ],
});
let stored = JSON.stringify({
  version: 1,
  goals: [
    goal("g1", "Gesundheit", "Laufen", "Schuhe kaufen"),
    goal("g2", "Lernen", "Lesen", "Buch bestellen"),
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
    selector === "#app"
      ? app
      : selector === "#modal-root"
        ? modal
        : selector === "#toast"
          ? toast
          : null,
  addEventListener: (type, fn) => {
    handlers[type] = fn;
  },
  body: { classList: { add() {}, remove() {} } },
};
globalThis.window = { scrollTo() {}, addEventListener() {} };
globalThis.location = { protocol: "file:" };
globalThis.setInterval = () => 0;
await import("../src/app.js");
test("Aufgabenliste zeigt Zuordnungen und speichert Häkchen beim richtigen Ziel", async () => {
  handlers.click({
    target: { closest: () => ({ dataset: { action: "nav", view: "goals" } }) },
  });
  assert.match(app.innerHTML, /goal-card-progress/);
  assert.doesNotMatch(app.innerHTML, /overview-goal-ring/);
  assert.match(app.innerHTML, /1 Erfolgskriterium/);
  assert.match(app.innerHTML, /1 offen/);
  handlers.click({
    target: { closest: () => ({ dataset: { action: "nav", view: "tasks" } }) },
  });
  for (const text of [
    "Gesundheit",
    "Schuhe kaufen",
    "Lernen",
    "Buch bestellen",
    "Einstellungen",
    "icon.svg",
  ])
    assert.ok(app.innerHTML.includes(text), text);
  await handlers.change({
    target: {
      matches: () => true,
      dataset: { goal: "g2", task: "same-task-id" },
      checked: true,
    },
  });
  const data = JSON.parse(stored);
  assert.equal(data.goals[0].tasks[0].done, false);
  assert.equal(data.goals[1].tasks[0].done, true);
  assert.deepEqual(data.goals[1].results[0].tasks, []);
  assert.match(app.innerHTML, /checked/);
  handlers.click({
    target: { closest: () => ({ dataset: { action: "open-goal", id: "g2" } }) },
  });
  assert.match(app.innerHTML, /Buch bestellen/);
  assert.ok(
    app.innerHTML.indexOf('<div class="results">') <
      app.innerHTML.indexOf('class="goal-tasks panel"'),
  );
  globalThis.confirm = () => true;
  handlers.click({
    target: {
      closest: () => ({ dataset: { action: "delete-result:result-g2" } }),
    },
  });
  const afterDelete = JSON.parse(stored);
  assert.equal(afterDelete.goals[1].results.length, 0);
  assert.equal(afterDelete.goals[1].tasks[0].text, "Buch bestellen");
  assert.doesNotMatch(app.innerHTML, /class="goal-summary"/);
  globalThis.FormData = class {
    get(key) {
      return key === "task" ? "Neue Aufgabe" : null;
    }
  };
  await handlers.submit({
    preventDefault() {},
    target: {
      id: "",
      dataset: { goal: "g2" },
      classList: { contains: (name) => name === "task-form" },
    },
  });
  assert.equal(JSON.parse(stored).goals[1].tasks[1].text, "Neue Aufgabe");
});
test("Erledigte Aufgaben stehen unten und können zielübergreifend gelöscht werden", async () => {
  handlers.click({
    target: { closest: () => ({ dataset: { action: "nav", view: "tasks" } }) },
  });
  const openIndex = app.innerHTML.indexOf("Schuhe kaufen");
  const buttonIndex = app.innerHTML.indexOf("Alle erledigten Aufgaben löschen");
  const doneIndex = app.innerHTML.indexOf("Buch bestellen");
  assert.ok(openIndex < buttonIndex && buttonIndex < doneIndex);
  const model = await import("../src/model.js");
  model.data.taskOrder = [
    { goalId: "g1", taskId: "same-task-id" },
    { goalId: "g2", taskId: "same-task-id" },
  ];
  globalThis.confirm = () => {
    throw new Error("Bestätigung unerwartet");
  };
  handlers.click({
    target: { closest: () => ({ dataset: { action: "delete-completed" } }) },
  });
  const saved = JSON.parse(stored);
  assert.equal(saved.goals[0].tasks[0].text, "Schuhe kaufen");
  assert.deepEqual(
    saved.goals[1].tasks.map((task) => task.text),
    ["Neue Aufgabe"],
  );
  assert.deepEqual(saved.taskOrder, [{ goalId: "g1", taskId: "same-task-id" }]);
  assert.doesNotMatch(app.innerHTML, /Alle erledigten Aufgaben löschen/);
});
