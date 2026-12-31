import { test } from "node:test";
import assert from "node:assert/strict";
globalThis.localStorage = { getItem: () => null };
const model = await import("../src/model.js");
const { setData } = model;
const handlers = {};
let cards = [];
const list = {
  classList: { contains: (value) => value === "task-overview-list" },
  querySelectorAll: () => cards,
  insertBefore(card, reference) {
    cards = cards.filter((item) => item !== card);
    const index = reference ? cards.indexOf(reference) : cards.length;
    cards.splice(index, 0, card);
  },
};
function makeCard(goalId, taskId) {
  const classes = new Set();
  const card = {
    dataset: { goalId, taskId },
    parentElement: list,
    classList: {
      add: (...names) => names.forEach((name) => classes.add(name)),
      remove: (...names) => names.forEach((name) => classes.delete(name)),
      contains: (name) => classes.has(name),
    },
    getBoundingClientRect: () => ({
      top: cards.indexOf(card) * 100,
      height: 100,
    }),
    get previousElementSibling() {
      return cards[cards.indexOf(card) - 1] || null;
    },
    get nextElementSibling() {
      return cards[cards.indexOf(card) + 1] || null;
    },
  };
  const handle = {
    closest: () => card,
    setPointerCapture() {},
    hasPointerCapture: () => true,
    releasePointerCapture() {},
    focus() {
      this.focused = true;
    },
  };
  card.handle = handle;
  return card;
}
globalThis.document = {
  addEventListener(type, fn) {
    handlers[type] = fn;
  },
  querySelectorAll: () => cards.map((card) => card.handle),
};
globalThis.window = { innerHeight: 800, scrollBy() {} };
const { initTaskSorting, isSortingTasks } = await import("../src/task-sort.js");
let saves = 0;
initTaskSorting(
  () => {
    saves++;
  },
  () => {},
);
setData({
  version: 1,
  goals: [
    {
      id: "g",
      title: "Ziel",
      results: [],
      tasks: [
        { id: "a", text: "A", done: false },
        { id: "b", text: "B", done: false },
        { id: "c", text: "C", done: false },
      ],
    },
  ],
});
cards = [makeCard("g", "a"), makeCard("g", "b"), makeCard("g", "c")];
test("Ziehen und Tastatur ändern die globale Reihenfolge, Abbruch speichert nichts", () => {
  const handle = cards[0].handle;
  handlers.pointerdown({
    target: { closest: () => handle },
    button: 0,
    isPrimary: true,
    pointerId: 1,
    clientX: 20,
    clientY: 20,
    preventDefault() {},
  });
  assert.equal(isSortingTasks(), true);
  handlers.pointermove({
    pointerId: 1,
    clientX: 20,
    clientY: 290,
    preventDefault() {},
  });
  handlers.pointerup({ pointerId: 1 });
  assert.deepEqual(
    model.data.taskOrder.map((entry) => entry.taskId),
    ["b", "c", "a"],
  );
  assert.equal(saves, 1);
  assert.equal(isSortingTasks(), false);
  const moved = cards[2].handle;
  handlers.keydown({
    key: "ArrowUp",
    target: { closest: () => moved },
    preventDefault() {},
  });
  assert.deepEqual(
    model.data.taskOrder.map((entry) => entry.taskId),
    ["b", "a", "c"],
  );
  assert.equal(moved.focused, true);
  const first = cards[0].handle;
  handlers.pointerdown({
    target: { closest: () => first },
    button: 0,
    isPrimary: true,
    pointerId: 2,
    clientX: 20,
    clientY: 20,
    preventDefault() {},
  });
  handlers.pointermove({
    pointerId: 2,
    clientX: 20,
    clientY: 290,
    preventDefault() {},
  });
  handlers.pointercancel({ pointerId: 2 });
  assert.deepEqual(
    model.data.taskOrder.map((entry) => entry.taskId),
    ["b", "a", "c"],
  );
  assert.equal(saves, 2);
});
test("Offene Aufgaben können nicht in den erledigten Bereich verschoben werden", () => {
  cards[0].dataset.completed = "false";
  cards[1].dataset.completed = "true";
  cards[2].dataset.completed = "true";
  const handle = cards[0].handle;
  handlers.pointerdown({
    target: { closest: () => handle },
    button: 0,
    isPrimary: true,
    pointerId: 3,
    clientX: 20,
    clientY: 20,
    preventDefault() {},
  });
  handlers.pointermove({
    pointerId: 3,
    clientX: 20,
    clientY: 290,
    preventDefault() {},
  });
  handlers.pointerup({ pointerId: 3 });
  handlers.keydown({
    key: "ArrowDown",
    target: { closest: () => handle },
    preventDefault() {},
  });
  assert.deepEqual(
    model.data.taskOrder.map((entry) => entry.taskId),
    ["b", "a", "c"],
  );
  assert.equal(saves, 2);
});
