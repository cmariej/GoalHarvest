import { test } from "node:test";
import assert from "node:assert/strict";
globalThis.localStorage = { getItem: () => null };
const modal = { innerHTML: "", querySelector: () => null };
globalThis.document = {
  querySelector: () => modal,
  body: { classList: { add() {}, remove() {} } },
};
const { resultForm } = await import("../src/forms.js");
test("Neue Einheiten stehen vor Start- und Zielwert zur Auswahl", () => {
  resultForm({
    id: "r",
    title: "Wasser",
    unit: "l",
    start: 0.5,
    target: 2,
    from: "2026-01-01",
    to: "2026-12-31",
  });
  for (const unit of ["cm", "l", "ml"])
    assert.match(modal.innerHTML, new RegExp(`<option[^>]*>${unit}</option>`));
  assert.match(modal.innerHTML, /<option selected>l<\/option>/);
  assert.ok(
    modal.innerHTML.indexOf('name="unit"') <
      modal.innerHTML.indexOf('name="start"'),
  );
  assert.ok(
    modal.innerHTML.indexOf('name="unit"') <
      modal.innerHTML.indexOf('name="target"'),
  );
});
