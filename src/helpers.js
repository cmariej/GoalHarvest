export function esc(v) {
  return String(v ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
}
export function fmt(v, unit) {
  return (
    new Intl.NumberFormat("de-DE", {
      maximumFractionDigits: unit === "kg" ? 1 : 2,
    }).format(v) +
    " " +
    (unit === "Anzahl" ? "" : unit)
  );
}
export function date(v) {
  return v
    ? new Intl.DateTimeFormat("de-DE", {
        day: "2-digit",
        month: "short",
        year: "numeric",
      }).format(new Date(v + "T12:00:00"))
    : "–";
}
export function today() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
export function icon(name) {
  const p = {
    home: '<path d="m3 10 9-7 9 7v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M9 21v-7h6v7"/>',
    target:
      '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
    flag: '<path d="M5 21V4m0 1c5-3 9 3 14 0v9c-5 3-9-3-14 0"/>',
    database:
      '<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v7c0 1.7 3.6 3 8 3s8-1.3 8-3V5M4 12v7c0 1.7 3.6 3 8 3s8-1.3 8-3v-7"/>',
    tasks:
      '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="m8 12 2.5 2.5L16 9"/>',
    grip: '<circle cx="9" cy="5" r="1"/><circle cx="15" cy="5" r="1"/><circle cx="9" cy="12" r="1"/><circle cx="15" cy="12" r="1"/><circle cx="9" cy="19" r="1"/><circle cx="15" cy="19" r="1"/>',
    settings:
      '<circle cx="12" cy="12" r="3"/><path d="M19 12a7 7 0 0 0-.1-1.1l1.4-1.1-1.4-2.5-1.7.7a7 7 0 0 0-1.9-1.1L15 5h-3l-.3 1.9a7 7 0 0 0-1.9 1.1l-1.7-.7L6.7 9.8l1.4 1.1a7 7 0 0 0 0 2.2l-1.4 1.1 1.4 2.5 1.7-.7a7 7 0 0 0 1.9 1.1L12 19h3l.3-1.9a7 7 0 0 0 1.9-1.1l1.7.7 1.4-2.5-1.4-1.1A7 7 0 0 0 19 12Z" transform="translate(-1.5)"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    close: '<path d="M6 6l12 12M18 6 6 18"/>',
    calendar:
      '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4M17 3v4M3 10h18"/>',
    arrow: '<path d="m9 18 6-6-6-6"/>',
    back: '<path d="m15 18-6-6 6-6"/>',
    leaf: '<path d="M12 21v-9M12 16C6 16 4 12 4 7c5 0 8 3 8 9ZM12 12c0-6 3-9 8-9 0 5-2 9-8 9Z"/>',
    edit: '<path d="m4 20 4-.8L20 7a2.1 2.1 0 0 0-3-3L5 16z"/>',
    more: '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
  };
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p[name] || ""}</svg>`;
}
export function button(label, action, cls = "button", ico = "") {
  return `<button class="${cls}" data-action="${action}">${ico ? icon(ico) : ""}<span>${label}</span></button>`;
}
