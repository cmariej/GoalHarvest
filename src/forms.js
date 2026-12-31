import { units, latest } from "./model.js";
import { esc, fmt, date, today, button, icon } from "./helpers.js";
const modalRoot = document.querySelector("#modal-root");
function openModal(title, body, wide = false) {
  modalRoot.innerHTML = `<div class="overlay"><section class="modal ${wide ? "wide" : ""}" role="dialog" aria-modal="true" aria-label="${esc(title)}"><div class="modal-head"><h2>${title}</h2><button class="close" data-action="close" aria-label="Schließen">${icon("close")}</button></div>${body}</section></div>`;
  document.body.classList.add("modal-open");
  modalRoot.querySelector("input:not([type=hidden]), textarea")?.focus();
}
export function closeModal() {
  const overlay = modalRoot.firstElementChild;
  const animate = window.matchMedia?.(
    "(max-width: 600px) and (prefers-reduced-motion: no-preference)",
  ).matches;
  const remove = () => {
    if (modalRoot.firstElementChild !== overlay) return;
    modalRoot.innerHTML = "";
    document.body.classList.remove("modal-open");
  };
  if (!overlay || !animate) {
    remove();
    return;
  }
  if (overlay.classList.contains("closing")) return;
  overlay.classList.add("closing");
  const sheet = overlay.querySelector(".modal");
  sheet?.addEventListener("animationend", remove, { once: true });
  setTimeout(remove, 350);
}
function field(label, name, value = "", type = "text", extra = "") {
  return `<label class="field"><span>${label}</span><input name="${name}" type="${type}" value="${esc(value)}" ${extra}></label>`;
}
export function goalForm(g) {
  openModal(
    g ? "Ziel bearbeiten" : "Neues Ziel",
    `<form id="goal-form"><p class="modal-intro">Was möchtest du erreichen?</p>${field("Dein Ziel", "title", g?.title || "", "text", 'required maxlength="120" placeholder="z. B. Gesünder und stärker werden"')}<label class="field"><span>Beschreibung <em>optional</em></span><textarea name="description" maxlength="500" placeholder="Warum ist dir dieses Ziel wichtig?">${esc(g?.description || "")}</textarea></label><div class="modal-actions">${g ? button("Ziel löschen", "delete-goal", "button danger") : ""}<button class="button primary" type="submit">${g ? "Änderungen speichern" : "Ziel anlegen"}</button></div></form>`,
  );
}
export function resultForm(r) {
  openModal(
    r ? "Erfolgskriterium bearbeiten" : "Neues Erfolgskriterium",
    `<form id="result-form"><p class="modal-intro">Woran erkennst du, dass du deinem Ziel näherkommst?</p>${field("Erfolgskriterium", "title", r?.title || "", "text", 'required maxlength="120" placeholder="z. B. 5 km am Stück laufen"')}<label class="field"><span>Einheit</span><select name="unit">${units.map((u) => `<option ${r?.unit === u ? "selected" : ""}>${u}</option>`).join("")}</select></label><div class="form-row">${field("Startwert", "start", r?.start ?? 0, "number", 'required step="any"')}${field("Zielwert", "target", r?.target ?? "", "number", 'required step="any"')}</div><div class="form-row">${field("Zeitraum von", "from", r?.from || today(), "date", "required")}${field("Zeitraum bis", "to", r?.to || "", "date", "required")}</div><p class="form-hint">Der Status wird automatisch berechnet.</p><div class="modal-actions">${r ? button("Löschen", "delete-result:" + r.id, "button danger") : ""}<button class="button primary" type="submit">${r ? "Änderungen speichern" : "Erfolgskriterium anlegen"}</button></div></form>`,
    true,
  );
}
export function valueForm(r, h) {
  openModal(
    h ? "Wert bearbeiten" : "Fortschritt eintragen",
    `<form id="value-form" data-result="${r.id}" data-entry="${h?.id || ""}"><p class="modal-intro">${esc(r.title)} · ${esc(r.unit)}</p>${field("Wert", "value", h?.value ?? latest(r), "number", 'required step="any" inputmode="decimal"')}${field("Datum", "date", h?.date || today(), "date", "required")}<div class="modal-actions"><button class="button primary value-action" type="submit">Wert speichern</button></div></form>`,
  );
}
export function historyModal(r) {
  const h = [...r.history].sort((a, b) => b.date.localeCompare(a.date));
  openModal(
    "Dein Verlauf",
    `<p class="modal-intro">${esc(r.title)} · Der aktuellste Eintrag bestimmt den aktuellen Wert.</p><div class="history-list">${h.length ? h.map((v) => `<div class="history-row"><div><strong>${fmt(v.value, r.unit)}</strong><small>${date(v.date)}</small></div><div class="history-row-actions"><button class="button secondary history-edit-action" data-action="edit-value:${esc(r.id)}:${esc(v.id)}">Bearbeiten</button><button class="history-delete-action" data-action="delete-value:${esc(r.id)}:${esc(v.id)}" aria-label="Eintrag löschen">×</button></div></div>`).join("") : "<p>Noch keine Werte eingetragen.</p>"}</div><div class="modal-actions">${button("Wert hinzufügen", "add-value:" + r.id, "button primary value-action", "plus")}</div>`,
  );
}
