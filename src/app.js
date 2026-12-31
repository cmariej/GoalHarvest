import {
  data,
  view,
  selected,
  setData,
  setView,
  setSelected,
  valid,
  id,
  persist,
  currentEntry,
  touchData,
} from "./model.js";
import { today } from "./helpers.js";
import { render, updateSyncUI } from "./view.js";
import { initTaskSorting, isSortingTasks } from "./task-sort.js";
import {
  setupSyncCallbacks,
  connectSync,
  disconnectSync,
  markDirty,
  retrySync,
  resolveSync,
  startSync,
} from "./sync.js";
import {
  closeModal,
  goalForm,
  resultForm,
  valueForm,
  historyModal,
} from "./forms.js";
const modalRoot = document.querySelector("#modal-root");
function save() {
  touchData();
  persist();
  markDirty();
  render();
}
function getGoal() {
  return data.goals.find((g) => g.id === selected);
}
function getResult(rid) {
  return getGoal()?.results.find((r) => r.id === rid);
}
function toast(msg) {
  const t = document.querySelector("#toast");
  t.textContent = msg;
  t.classList.add("show");
  setTimeout(() => t.classList.remove("show"), 3000);
}
document.addEventListener("click", (e) => {
  const el = e.target.closest("[data-action]");
  if (!el) return;
  const [action, a, b] = el.dataset.action.split(":");
  const g = getGoal();
  if (action === "nav") {
    setView(el.dataset.view);
    render();
    window.scrollTo(0, 0);
  } else if (action === "nav-goals") {
    setView("goals");
    render();
    window.scrollTo(0, 0);
  } else if (action === "open-goal") {
    setSelected(el.dataset.id);
    setView("goal");
    render();
    window.scrollTo(0, 0);
  } else if (action === "new-goal") goalForm();
  else if (action === "edit-goal") goalForm(g);
  else if (action === "close") closeModal();
  else if (action === "delete-goal") {
    if (confirm("Dieses Ziel und alle zugehörigen Daten wirklich löschen?")) {
      data.goals = data.goals.filter((x) => x.id !== selected);
      setView("goals");
      closeModal();
      save();
    }
  } else if (action === "new-result") resultForm();
  else if (action === "edit-result") resultForm(getResult(el.dataset.id));
  else if (action === "delete-result") {
    if (
      confirm("Dieses Erfolgskriterium und seinen Verlauf wirklich löschen?")
    ) {
      g.results = g.results.filter((r) => r.id !== a);
      closeModal();
      save();
    }
  } else if (action === "add-value") {
    if (el.dataset.goal) setSelected(el.dataset.goal);
    const result = getResult(a);
    if (result) valueForm(result);
  } else if (action === "history") historyModal(getResult(a));
  else if (action === "edit-value")
    valueForm(
      getResult(a),
      getResult(a).history.find((h) => h.id === b),
    );
  else if (action === "delete-value") {
    const r = getResult(a);
    const affectsCurrent = currentEntry(r)?.id === b;
    r.history = r.history.filter((h) => h.id !== b);
    if (affectsCurrent) g.lastValueUpdatedAt = new Date().toISOString();
    save();
    historyModal(r);
  } else if (action === "delete-completed") {
    const deleted = new Set();
    for (const goal of data.goals) {
      for (const task of goal.tasks) {
        if (task.done) deleted.add(JSON.stringify([goal.id, task.id]));
      }
      goal.tasks = goal.tasks.filter((task) => !task.done);
    }
    if (!deleted.size) return;
    if (Array.isArray(data.taskOrder)) {
      data.taskOrder = data.taskOrder.filter(
        (entry) => !deleted.has(JSON.stringify([entry?.goalId, entry?.taskId])),
      );
    }
    save();
    toast("Erledigte Aufgaben gelöscht.");
  } else if (action === "delete-task") {
    const goal = data.goals.find((item) => item.id === a);
    if (!goal) return;
    goal.tasks = goal.tasks.filter((t) => t.id !== b);
    save();
  } else if (action === "sync-now") {
    retrySync();
  } else if (action === "sync-disconnect") {
    if (confirm("Verbindung zu Nextcloud auf diesem Gerät trennen?"))
      disconnectSync();
  } else if (action === "sync-use-cloud") {
    if (confirm("Den lokalen Stand durch den Cloud-Stand ersetzen?"))
      resolveSync("cloud");
  } else if (action === "sync-use-local") {
    if (confirm("Den Cloud-Stand durch den lokalen Stand ersetzen?"))
      resolveSync("local");
  } else if (action === "export") {
    const blob = new Blob([JSON.stringify(data, null, 2)], {
        type: "application/json",
      }),
      url = URL.createObjectURL(blob),
      link = document.createElement("a");
    link.href = url;
    link.download = `goalharvest-${today()}.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast("Deine Sicherung wurde erstellt.");
  }
});
document.addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = e.target,
    fd = new FormData(f),
    g = getGoal();
  if (f.id === "sync-form") {
    try {
      await connectSync(fd.get("url"), fd.get("username"), fd.get("password"));
    } catch (error) {
      alert(error.message);
    }
  } else if (f.id === "goal-form") {
    if (view === "goal") {
      g.title = fd.get("title").trim();
      g.description = fd.get("description").trim();
    } else
      data.goals.unshift({
        id: id(),
        title: fd.get("title").trim(),
        description: fd.get("description").trim(),
        tasks: [],
        results: [],
      });
    closeModal();
    save();
    toast("Ziel gespeichert.");
  } else if (f.id === "result-form") {
    let from = fd.get("from"),
      to = fd.get("to"),
      start = Number(fd.get("start")),
      target = Number(fd.get("target")),
      unit = fd.get("unit");
    if (to < from) {
      alert("Das Enddatum muss nach dem Startdatum liegen.");
      return;
    }
    if (
      unit === "Anzahl" &&
      (!Number.isInteger(start) || !Number.isInteger(target))
    ) {
      alert("Für Anzahl bitte ganze Zahlen verwenden.");
      return;
    }
    if (
      unit === "kg" &&
      (!Number.isInteger(start * 10) || !Number.isInteger(target * 10))
    ) {
      alert("Für kg bitte höchstens eine Nachkommastelle verwenden.");
      return;
    }
    let r = modalRoot.querySelector('[data-action^="delete-result:"]');
    r = r ? getResult(r.dataset.action.split(":")[1]) : null;
    let fields = {
      title: fd.get("title").trim(),
      start,
      target,
      unit,
      from,
      to,
    };
    if (r) Object.assign(r, fields);
    else g.results.push({ id: id(), ...fields, history: [], tasks: [] });
    closeModal();
    save();
    toast("Erfolgskriterium gespeichert.");
  } else if (f.id === "value-form") {
    const r = getResult(f.dataset.result),
      value = Number(fd.get("value")),
      d = fd.get("date");
    if (r.unit === "Anzahl" && !Number.isInteger(value)) {
      alert("Für Anzahl bitte eine ganze Zahl verwenden.");
      return;
    }
    if (r.unit === "kg" && !Number.isInteger(value * 10)) {
      alert("Für kg bitte höchstens eine Nachkommastelle verwenden.");
      return;
    }
    let h = r.history.find((x) => x.id === f.dataset.entry);
    const wasCurrent = h && currentEntry(r)?.id === h.id;
    if (h) Object.assign(h, { value, date: d });
    else {
      h = { id: id(), value, date: d };
      r.history.push(h);
    }
    if (wasCurrent || currentEntry(r)?.id === h.id)
      g.lastValueUpdatedAt = new Date().toISOString();
    closeModal();
    save();
    toast("Wert gespeichert.");
  } else if (f.classList.contains("task-form")) {
    const text = fd.get("task").trim();
    if (text) {
      const goal = data.goals.find((item) => item.id === f.dataset.goal);
      if (!goal) return;
      goal.tasks.push({ id: id(), text, done: false });
      save();
    }
  }
});
document.addEventListener("change", async (e) => {
  if (e.target.matches("[data-task]")) {
    const goal = e.target.dataset.goal
      ? data.goals.find((g) => g.id === e.target.dataset.goal)
      : getGoal();
    const t = goal?.tasks.find((task) => task.id === e.target.dataset.task);
    if (!t) return;
    t.done = e.target.checked;
    save();
  } else if (e.target.id === "import-file") {
    const file = e.target.files[0];
    if (!file) return;
    try {
      const incoming = JSON.parse(await file.text());
      if (!valid(incoming)) throw Error();
      if (
        confirm(
          "Die lokalen Daten auf diesem Gerät werden durch die Sicherung ersetzt. Fortfahren?",
        )
      ) {
        setData(incoming);
        setView("home");
        setSelected(null);
        save();
        toast("Sicherung importiert.");
      }
    } catch {
      alert("Diese Datei ist keine gültige GoalHarvest-Sicherung.");
    }
    e.target.value = "";
  }
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") closeModal();
});
setupSyncCallbacks(
  (dataChanged) => {
    if (dataChanged) render();
    else updateSyncUI();
  },
  () =>
    Boolean(modalRoot.innerHTML) ||
    isSortingTasks() ||
    ["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement?.tagName),
);
initTaskSorting(save, toast);
render();
startSync();
if ("serviceWorker" in navigator && location.protocol.startsWith("http"))
  navigator.serviceWorker.register("./sw.js").catch(() => {});
