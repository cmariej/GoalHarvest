import {
  data,
  view,
  selected,
  setView,
  resultStatus,
  remainingDays,
  calendarDay,
  progress,
  goalProgress,
  latest,
  sortGoalsByRecentValue,
  sortGoalsAlphabetically,
  sortGoalTasks,
  sortAllTasks,
} from "./model.js";
import { esc, fmt, date, icon, button } from "./helpers.js";
import { syncState, syncConfigured, syncSettings } from "./sync.js";
const app = document.querySelector("#app");
function shell(content) {
  return `<div class="layout"><aside class="sidebar">${brand()}<nav class="side-nav" aria-label="Hauptnavigation">${nav("home", "Übersicht", "home")}${nav("goals", "Ziele", "target")}${nav("tasks", "Aufgaben", "tasks")}${nav("data", "Einstellungen", "settings")}</nav><div id="sync-indicator" class="sync-indicator">${syncIndicator()}</div></aside><main><div class="mobile-header">${brand()}<div id="mobile-sync-indicator" class="mobile-sync-indicator">${syncIndicator()}</div></div>${content}</main><nav class="bottom-nav" aria-label="Hauptnavigation">${nav("home", "Übersicht", "home")}${nav("goals", "Ziele", "target")}${nav("tasks", "Aufgaben", "tasks")}${nav("data", "Einstellungen", "settings")}</nav></div>`;
}
function brand() {
  return `<div class="brand"><img src="icon.svg" alt=""><strong><span class="brand-goal">Goal</span><span class="brand-harvest">Harvest</span></strong></div>`;
}
function nav(v, label, ico) {
  const active = view === v || (v === "goals" && view === "goal");
  return `<button class="nav-item ${active ? "active" : ""}" ${active ? 'aria-current="page"' : ""} data-action="nav" data-view="${v}">${icon(ico)}<span>${label}</span></button>`;
}
function header(kicker, title, desc, action) {
  return `<header class="page-header"><div><h1>${title}</h1>${desc ? `<p>${desc}</p>` : ""}</div>${action || ""}</header>`;
}
function typeIcon(type) {
  const isGoal = type === "goal";
  return `<span class="type-icon ${isGoal ? "goal-type-icon" : "result-type-icon"}" role="img" aria-label="${isGoal ? "Ziel" : "Erfolgskriterium"}">${icon(isGoal ? "target" : "flag")}</span>`;
}
function goalCard(g) {
  const p = goalProgress(g);
  const openTasks = g.tasks.filter((task) => !task.done).length;
  const criteriaLabel = `${g.results.length} ${g.results.length === 1 ? "Erfolgskriterium" : "Erfolgskriterien"}`;
  return `<button class="goal-card" data-action="open-goal" data-id="${esc(g.id)}" aria-label="Ziel ${esc(g.title)} öffnen, ${p} Prozent Fortschritt, ${criteriaLabel}${g.tasks.length ? `, ${openTasks} Aufgaben offen` : ""}"><div class="goal-card-top"><span class="type-icon goal-type-icon" aria-hidden="true">${icon("target")}</span><h3>${esc(g.title)}</h3><span class="goal-card-arrow">${icon("arrow")}</span></div><div class="goal-card-progress"><div class="progress-label"><span>Fortschritt</span><strong>${p} %</strong></div><div class="bar"><i style="width:${p}%"></i></div></div><div class="goal-card-meta"><span>${icon("flag")}${criteriaLabel}</span>${g.tasks.length ? `<span>${icon("tasks")}${openTasks} offen</span>` : ""}</div></button>`;
}
export function syncIndicator() {
  const state = syncState();
  const labels = {
    disconnected: "Lokal",
    waiting: "Wartet",
    syncing: "Speichert …",
    synced: "Aktuell",
    error: "Sync prüfen",
    conflict: "Konflikt",
  };
  return `<button data-action="nav" data-view="data" class="sync-indicator-button" title="${esc(state.message)}" aria-label="${esc(state.message)}"><span class="sync-light ${esc(state.kind)}"></span>${esc(labels[state.kind] || state.message)}</button>`;
}
function conflictSide(label, info) {
  if (!info) return "";
  const timestamp = Date.parse(info.updatedAt);
  const updated = Number.isFinite(timestamp)
    ? new Intl.DateTimeFormat("de-DE", {
        dateStyle: "medium",
        timeStyle: "short",
      }).format(new Date(timestamp))
    : "Zeitpunkt unbekannt";
  const preview = info.items.length
    ? info.items
        .map(
          (goal) =>
            `<div class="conflict-goal"><strong>${esc(goal.title)}</strong>${goal.results.map((result) => `<span>${esc(result.title)}: ${esc(fmt(result.value, result.unit))}</span>`).join("")}${goal.remaining ? `<span>+ ${goal.remaining} weitere</span>` : ""}</div>`,
        )
        .join("") +
      (info.goals > info.items.length ? "<p>Weitere Ziele vorhanden</p>" : "")
    : "<p>Keine Ziele</p>";
  return `<div class="conflict-side"><strong>${label}</strong><p>${info.goals} ${info.goals === 1 ? "Ziel" : "Ziele"} · ${info.criteria} ${info.criteria === 1 ? "Erfolgskriterium" : "Erfolgskriterien"}</p>${preview}<p>${esc(updated)}</p></div>`;
}
export function syncPanel() {
  const state = syncState();
  if (!syncConfigured())
    return `<article class="panel sync-panel"><div class="panel-icon">☁</div><h2>Automatisch synchronisieren</h2><p>Verbinde GoalHarvest einmalig auf jedem Gerät mit deiner Nextcloud. Änderungen werden automatisch abgeglichen.</p><form id="sync-form"><label class="field"><span>Nextcloud-Adresse</span><input name="url" type="url" placeholder="https://cloud.example.com" required></label><label class="field"><span>Benutzername</span><input name="username" autocomplete="username" required></label><label class="field"><span>Nextcloud-App-Passwort</span><input name="password" type="password" autocomplete="current-password" required></label><p class="sync-help">Erstelle dafür in Nextcloud unter Einstellungen → Sicherheit ein App-Passwort. Es wird auf diesem Gerät im Browser gespeichert.</p><button class="button primary" type="submit">Nextcloud verbinden</button></form></article>`;
  const settings = syncSettings();
  return `<article class="panel sync-panel"><div class="panel-icon">☁</div><h2>Nextcloud verbunden</h2><p>${esc(settings.url)} · ${esc(settings.username)}</p><p class="sync-message"><span class="sync-light ${esc(state.kind)}"></span>${esc(state.message)}</p>${state.kind === "conflict" ? `<p>Wähle den Stand, den du behalten möchtest. Der andere wird ersetzt.</p><div class="conflict-compare">${conflictSide("Auf diesem Gerät", state.local)}${conflictSide("In Nextcloud", state.cloud)}</div><div class="sync-actions">${button("Erneut prüfen", "sync-now", "button secondary")}${state.cloud ? button("Cloud-Stand übernehmen", "sync-use-cloud", "button secondary") : ""}${state.local ? button("Diesen Stand hochladen", "sync-use-local", "button secondary") : ""}</div>` : `<div class="sync-actions">${button("Jetzt synchronisieren", "sync-now", "button secondary")}${button("Verbindung trennen", "sync-disconnect", "button secondary")}</div>`}</article>`;
}
export function updateSyncUI() {
  const indicator = document.querySelector("#sync-indicator");
  if (indicator) indicator.innerHTML = syncIndicator();
  const mobile = document.querySelector("#mobile-sync-indicator");
  if (mobile) mobile.innerHTML = syncIndicator();
  const panel = document.querySelector("#sync-panel");
  if (panel) panel.innerHTML = syncPanel();
}
function deadline(r) {
  const days = remainingDays(r);
  if (days === null || !Number.isFinite(days)) return "Keine Deadline";
  if (days === 0) return "Heute fällig";
  if (days < 0)
    return `Seit ${Math.abs(days)} ${days === -1 ? "Tag" : "Tagen"} überfällig`;
  return `Noch ${days} ${days === 1 ? "Tag" : "Tage"}`;
}
function overviewGoal(g) {
  const progress = goalProgress(g);
  return `<article class="overview-goal"><button class="overview-goal-link" data-action="open-goal" data-id="${esc(g.id)}" aria-label="Ziel ${esc(g.title)} öffnen, ${progress} Prozent Fortschritt">${typeIcon("goal")}<span class="overview-goal-title">${esc(g.title)}</span><span class="overview-goal-ring" style="--goal-progress:${progress}%" aria-hidden="true"><span>${progress}%</span></span><span class="overview-goal-arrow">${icon("arrow")}</span></button><div class="overview-results">${g.results.length ? g.results.map((result) => overviewResult(result, g)).join("") : '<p class="overview-empty">Noch keine Erfolgskriterien.</p>'}</div></article>`;
}
function overviewResult(r, goal) {
  const p = progress(r),
    status = resultStatus(r),
    days = remainingDays(r);
  return `<div class="overview-result"><div class="overview-result-heading"><div class="result-type-heading">${typeIcon("result")}<strong>${esc(r.title)}</strong></div><span class="status ${status === "Erfüllt" ? "done" : status === "Off Track" ? "off" : ""}">${status}</span></div><button class="overview-current-action" data-action="add-value:${esc(r.id)}" data-goal="${esc(goal.id)}" aria-label="Aktuellen Wert für ${esc(r.title)} bearbeiten"><span class="overview-current"><span>Aktueller Wert</span><strong>${esc(fmt(latest(r), r.unit))}</strong></span><span class="overview-edit-icon">${icon("edit")}</span></button><div class="overview-track"><div class="bar" role="progressbar" aria-label="Fortschritt für ${esc(r.title)}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${p}"><i style="width:${p}%"></i></div><div class="overview-track-details"><span><strong>${p} %</strong><span class="overview-goal-value"> · Ziel ${esc(fmt(r.target, r.unit))}</span></span><span class="overview-deadline ${days !== null && days < 0 && status !== "Erfüllt" ? "overdue" : ""}">${icon("calendar")}${deadline(r)}</span></div></div></div>`;
}
function empty(title, desc, action) {
  return `<div class="empty"><div class="empty-icon">${icon("leaf")}</div><h3>${title}</h3>${desc ? `<p>${desc}</p>` : ""}${action || ""}</div>`;
}
function tasksOverview() {
  const tasks = sortAllTasks(data.goals, data.taskOrder);
  if (!tasks.length)
    return empty(
      "Noch keine Aufgaben",
      "Füge Aufgaben zu deinen Zielen hinzu.",
      button("Zu den Zielen", "nav-goals", "button primary"),
    );
  const open = tasks.filter(({ task }) => !task.done);
  const completed = tasks.filter(({ task }) => task.done);
  return `<div class="task-overview-list">${open.map(taskOverviewCard).join("")}${completed.length ? `<button class="clear-completed" type="button" data-action="delete-completed">Alle erledigten Aufgaben löschen</button>${completed.map(taskOverviewCard).join("")}` : ""}</div>`;
}
function taskOverviewCard({ goal, task }) {
  return `<article class="task-overview-card" data-sort-card data-goal-id="${esc(goal.id)}" data-task-id="${esc(task.id)}" data-completed="${task.done}"><button type="button" class="task-drag-handle" data-sort-handle aria-label="${esc(task.text)} verschieben. Mit den Pfeiltasten nach oben oder unten sortieren." title="Ziehen zum Sortieren">${icon("grip")}</button><div class="task-overview-content"><label class="task-overview-check"><input type="checkbox" data-goal="${esc(goal.id)}" data-task="${esc(task.id)}" ${task.done ? "checked" : ""}><span class="${task.done ? "checked" : ""}">${esc(task.text)}</span></label><div class="task-context"><button class="task-context-goal" data-action="open-goal" data-id="${esc(goal.id)}">${esc(goal.title)}</button></div></div></article>`;
}
function goalTasks(goal) {
  return `<section class="goal-tasks panel" aria-label="Aufgaben"><div class="task-title"><h2>Aufgaben</h2><span>${goal.tasks.filter((task) => task.done).length} / ${goal.tasks.length} erledigt</span></div>${sortGoalTasks(
    goal.tasks,
  )
    .map(
      (task) =>
        `<div class="task"><label><input type="checkbox" data-goal="${esc(goal.id)}" data-task="${esc(task.id)}" ${task.done ? "checked" : ""}><span class="${task.done ? "checked" : ""}">${esc(task.text)}</span></label><button class="delete-task" data-action="delete-task:${esc(goal.id)}:${esc(task.id)}" aria-label="Aufgabe ${esc(task.text)} löschen">×</button></div>`,
    )
    .join(
      "",
    )}<form class="task-form" data-goal="${esc(goal.id)}"><input name="task" aria-label="Neue Aufgabe" placeholder="Neue Aufgabe" maxlength="160" required><button aria-label="Aufgabe hinzufügen" type="submit">${icon("plus")}</button></form></section>`;
}
function goalSummary(goal) {
  if (!goal.results.length) return "";
  const p = goalProgress(goal);
  return `<div class="goal-summary"><div><span>Fortschritt <span class="summary-context">· Durchschnitt</span></span><strong>${p} %</strong></div><div class="bar" role="progressbar" aria-label="Durchschnittlicher Fortschritt aller Erfolgskriterien" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${p}"><i style="width:${p}%"></i></div></div>`;
}
export function render() {
  let content = "";
  if (view === "home") {
    content =
      `<p class="overview-claim">Plant your goals. <span>Harvest your growth.</span></p>` +
      (data.goals.length
        ? `<div class="overview-list">${sortGoalsByRecentValue(data.goals).map(overviewGoal).join("")}</div>`
        : empty(
            "Noch keine Ziele",
            "Starte mit deinem ersten Ziel.",
            button("Zu den Zielen", "nav-goals", "button secondary"),
          ));
  } else if (view === "goals") {
    content =
      header(
        "",
        "Ziele",
        "",
        button("Neues Ziel", "new-goal", "button primary", "plus"),
      ) +
      (data.goals.length
        ? `<div class="goal-grid">${sortGoalsAlphabetically(data.goals).map(goalCard).join("")}</div>`
        : empty(
            "Noch keine Ziele",
            "Starte mit deinem ersten Ziel.",
            button("Ziel anlegen", "new-goal", "button primary", "plus"),
          ));
  } else if (view === "tasks") {
    content = header("", "Aufgaben", "", "") + tasksOverview();
  } else if (view === "data") {
    content =
      header("", "Einstellungen", "", "") +
      `<div id="sync-panel">${syncPanel()}</div><details class="backup-details"><summary>Datensicherung</summary><div class="data-grid backup-grid"><article class="panel"><h2>Exportieren</h2>${button("Sicherung speichern", "export", "button secondary")}</article><article class="panel"><h2>Importieren</h2><label class="button secondary file-button">Sicherung auswählen<input type="file" id="import-file" accept="application/json,.json" hidden></label></article></div></details>`;
  } else if (view === "goal") {
    const g = data.goals.find((x) => x.id === selected);
    if (!g) {
      setView("goals");
      return render();
    }
    content =
      `<button class="back" data-action="nav-goals">${icon("back")} Alle Ziele</button>` +
      header(
        "",
        `<span class="goal-detail-title">${typeIcon("goal")}<span>${esc(g.title)}</span></span>`,
        esc(g.description || ""),
        `<div class="header-actions">${button("Ziel bearbeiten", "edit-goal", "button secondary", "edit")}</div>`,
      ) +
      `${goalSummary(g)}<div class="section-heading criteria-heading"><div class="section-title"><h2>Erfolgskriterien</h2><span class="section-count">${g.results.length}</span></div>${g.results.length ? button("Hinzufügen", "new-result", "button secondary add-result-action", "plus") : ""}</div>${g.results.length ? `<div class="results">${g.results.map(resultCard).join("")}</div>` : empty("Noch keine Erfolgskriterien", "", button("Erfolgskriterium hinzufügen", "new-result", "button primary", "plus"))}${goalTasks(g)}`;
  }
  app.innerHTML = shell(content);
}
function resultCard(r) {
  let p = progress(r),
    current = latest(r),
    status = resultStatus(r);
  return `<article class="result-card"><div class="result-head"><div class="result-heading"><h3 class="result-type-heading">${typeIcon("result")}<span>${esc(r.title)}</span></h3><div class="result-subline"><span class="status ${status === "Erfüllt" ? "done" : status === "Off Track" ? "off" : ""}">${esc(status)}</span><span class="result-deadline">${icon("calendar")}${deadline(r)} <span class="result-deadline-date">&middot; ${date(r.to)}</span></span></div></div><button class="button secondary edit-result-action" data-action="edit-result" data-id="${esc(r.id)}" aria-label="Erfolgskriterium ${esc(r.title)} bearbeiten">${icon("edit")}<span>Bearbeiten</span></button></div><button class="result-current-action" data-action="add-value:${esc(r.id)}" aria-label="Aktueller Wert für ${esc(r.title)}: ${esc(fmt(current, r.unit))}. Bearbeiten"><span><span class="current-label">Aktueller Wert</span><strong>${esc(fmt(current, r.unit))}</strong></span><span class="overview-edit-icon">${icon("edit")}</span></button><div class="result-progress"><div class="result-progress-label"><span>Fortschritt</span><strong>${p} %</strong></div><div class="bar" role="progressbar" aria-label="Fortschritt für ${esc(r.title)}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${p}"><i style="width:${p}%"></i></div><div class="result-range"><span>Start: <strong>${esc(fmt(r.start, r.unit))}</strong></span><span>Ziel: <strong>${esc(fmt(r.target, r.unit))}</strong></span></div></div><details class="result-chart"><summary>Verlauf</summary><div class="result-chart-content">${chart(r)}${button("Verlauf bearbeiten", "history:" + r.id, "button secondary history-action")}</div></details></article>`;
}
export function chart(r) {
  if (
    !r.from ||
    !r.to ||
    !Number.isFinite(calendarDay(r.from)) ||
    !Number.isFinite(calendarDay(r.to)) ||
    calendarDay(r.from) > calendarDay(r.to)
  ) {
    return '<div class="chart-wrap"><p class="chart-empty">Bitte einen gültigen Zeitraum für das Diagramm festlegen.</p></div>';
  }
  const startDay = calendarDay(r.from);
  const endDay = calendarDay(r.to);
  const history = [...r.history].sort((a, b) => a.date.localeCompare(b.date));
  const visible = history.filter((entry) => {
    const day = calendarDay(entry.date);
    return day >= startDay && day <= endDay;
  });
  let values = [r.start, r.target, ...visible.map((x) => x.value)],
    min = Math.min(...values),
    max = Math.max(...values),
    pad = (max - min) * 0.15 || 1;
  min -= pad;
  max += pad;
  const y = (v) => 145 - ((v - min) / (max - min)) * 115;
  const x = (entry) =>
    startDay === endDay
      ? 175
      : 45 + ((calendarDay(entry.date) - startDay) / (endDay - startDay)) * 260;
  const line = visible
    .map((entry) => `${x(entry)},${y(entry.value)}`)
    .join(" ");
  const labels =
    startDay === endDay
      ? `<div class="chart-dates single"><span>${date(r.from)}</span></div>`
      : `<div class="chart-dates"><span>${date(r.from)}</span><span>${date(r.to)}</span></div>`;
  const outside = history.length - visible.length;
  return `<div class="chart-wrap"><div class="chart-plot"><svg class="chart" viewBox="0 0 330 155" role="img" aria-label="Verlauf von ${esc(r.title)}"><line x1="45" x2="305" y1="${y(r.target)}" y2="${y(r.target)}" class="target-line"/><line x1="45" x2="305" y1="${y(r.start)}" y2="${y(r.start)}" class="start-line"/>${visible.length ? `<polyline points="${line}" class="chart-line"/>${visible.map((entry) => `<circle cx="${x(entry)}" cy="${y(entry.value)}" r="4" class="chart-dot"><title>${date(entry.date)}: ${esc(fmt(entry.value, r.unit))}</title></circle>`).join("")}` : ""}</svg>${labels}</div><div class="legend"><span><i class="current-dot"></i> Aktueller Wert</span><span><i class="target-dot"></i> Ziel: ${esc(fmt(r.target, r.unit))}</span><span><i class="start-dot"></i> Start: ${esc(fmt(r.start, r.unit))}</span></div>${visible.length ? "" : '<p class="chart-empty">Keine Werte im Zeitraum eingetragen</p>'}${outside ? `<p class="chart-empty">${outside} ${outside === 1 ? "Eintrag liegt" : "Einträge liegen"} außerhalb des Zeitraums und ${outside === 1 ? "ist" : "sind"} unter „Verlauf bearbeiten“ verfügbar.</p>` : ""}</div>`;
}
