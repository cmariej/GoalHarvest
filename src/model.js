export const KEY = "goalharvest-data-v1";
export const statuses = [
  "Nicht begonnen",
  "On Track",
  "Off Track",
  "Abgebrochen",
  "Erfüllt",
];
export const units = [
  "Anzahl",
  "kg",
  "%",
  "km",
  "m",
  "cm",
  "Minuten",
  "Stunden",
  "€",
  "l",
  "ml",
  "Seiten",
  "Tage",
];
export function load() {
  try {
    const v = JSON.parse(localStorage.getItem(KEY));
    return valid(v) ? normalizeData(v) : { version: 1, goals: [] };
  } catch {
    return { version: 1, goals: [] };
  }
}
function validTasks(tasks) {
  return (
    Array.isArray(tasks) &&
    tasks.every(
      (t) =>
        t &&
        typeof t.id === "string" &&
        typeof t.text === "string" &&
        typeof t.done === "boolean",
    )
  );
}
export function valid(v) {
  return (
    v &&
    v.version === 1 &&
    Array.isArray(v.goals) &&
    v.goals.every(
      (g) =>
        g &&
        typeof g.id === "string" &&
        typeof g.title === "string" &&
        (g.tasks === undefined || validTasks(g.tasks)) &&
        Array.isArray(g.results) &&
        g.results.every(
          (r) =>
            r &&
            typeof r.id === "string" &&
            typeof r.title === "string" &&
            Number.isFinite(r.start) &&
            Number.isFinite(r.target) &&
            typeof r.unit === "string" &&
            (r.status === undefined || statuses.includes(r.status)) &&
            Array.isArray(r.history) &&
            r.history.every(
              (h) =>
                h &&
                typeof h.id === "string" &&
                Number.isFinite(h.value) &&
                typeof h.date === "string" &&
                !Number.isNaN(Date.parse(h.date)),
            ) &&
            (r.tasks === undefined || validTasks(r.tasks)),
        ),
    )
  );
}
// Alte Aufgaben werden verlustfrei und deterministisch dem Ziel zugeordnet.
export function normalizeData(value) {
  return {
    ...value,
    goals: value.goals.map((goal) => {
      const tasks = [];
      const ids = new Set();
      function addTask(task) {
        let taskId = task.id;
        let suffix = 1;
        while (ids.has(taskId)) taskId = `${task.id}~${suffix++}`;
        ids.add(taskId);
        tasks.push({ ...task, id: taskId });
      }
      (goal.tasks || []).forEach(addTask);
      const results = goal.results.map((result) => {
        (result.tasks || []).forEach(addTask);
        return {
          ...result,
          unit: result.unit === "Liter" ? "l" : result.unit,
          tasks: [],
        };
      });
      return { ...goal, tasks, results };
    }),
  };
}
export function id() {
  return crypto.randomUUID
    ? crypto.randomUUID()
    : Date.now().toString(36) + Math.random().toString(36).slice(2);
}
export function latest(r) {
  return (
    [...r.history].sort((a, b) => a.date.localeCompare(b.date)).at(-1)?.value ??
    r.start
  );
}
export function progress(r) {
  if (r.target === r.start) return latest(r) === r.target ? 100 : 0;
  return Math.max(
    0,
    Math.min(
      100,
      Math.round(((latest(r) - r.start) / (r.target - r.start)) * 100),
    ),
  );
}
// Kalenderdaten als UTC-Tage vergleichen, damit Sommerzeitwechsel keine Tage verschieben.
export function calendarDay(value) {
  const [year, month, day] = value.split("-").map(Number);
  return Date.UTC(year, month - 1, day) / 86400000;
}

export function remainingDays(r, now = new Date()) {
  if (!r.to) return null;
  const today =
    Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 86400000;
  return calendarDay(r.to) - today;
}

export function resultStatus(r, now = new Date()) {
  const current = latest(r);
  const distance = r.target - r.start;
  const fraction =
    distance === 0
      ? current === r.target
        ? 1
        : 0
      : (current - r.start) / distance;

  if (fraction >= 1) return "Erfüllt";
  if (!r.history.length) return "Nicht begonnen";

  const remaining = remainingDays(r, now);
  if (remaining === null || !r.from) return "Nicht begonnen";
  if (remaining <= 0) return "Off Track";

  const total = calendarDay(r.to) - calendarDay(r.from);
  const elapsed = total - remaining;
  if (elapsed <= 0) return "On Track";

  // Das Durchschnittstempo bis zur Deadline fortschreiben; 90 % reichen für On Track.
  return (fraction * total) / elapsed >= 0.9 ? "On Track" : "Off Track";
}

export function goalProgress(g) {
  return g.results.length
    ? Math.round(
        g.results.reduce((n, r) => n + progress(r), 0) / g.results.length,
      )
    : 0;
}
export let data = load();
export let view = "home";
export let selected = null;
export function setData(value) {
  data = normalizeData(value);
}
export function setView(value) {
  view = value;
}
export function setSelected(value) {
  selected = value;
}
export function persist() {
  localStorage.setItem(KEY, JSON.stringify(data));
}
