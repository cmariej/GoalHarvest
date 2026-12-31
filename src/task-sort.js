import { data } from "./model.js";

let drag = null;
export function isSortingTasks() {
  return drag !== null;
}
function entries(list) {
  return [...list.querySelectorAll("[data-sort-card]")].map((card) => ({
    goalId: card.dataset.goalId,
    taskId: card.dataset.taskId,
  }));
}
function clearMarker() {
  if (drag?.target) drag.target.classList.remove("drop-before", "drop-after");
}
function remember(list, save, announce, focusKey) {
  data.taskOrder = entries(list);
  save();
  if (focusKey) {
    const handles = document.querySelectorAll("[data-sort-handle]");
    [...handles]
      .find((handle) => {
        const card = handle.closest("[data-sort-card]");
        return (
          card?.dataset.goalId === focusKey.goalId &&
          card?.dataset.taskId === focusKey.taskId
        );
      })
      ?.focus();
  }
  announce("Reihenfolge gespeichert.");
}
export function initTaskSorting(save, announce) {
  document.addEventListener("pointerdown", (event) => {
    const handle = event.target.closest?.("[data-sort-handle]");
    if (!handle || event.button !== 0 || !event.isPrimary || drag) return;
    const card = handle.closest("[data-sort-card]");
    const list = card?.parentElement;
    if (!card || !list?.classList.contains("task-overview-list")) return;
    drag = {
      card,
      list,
      handle,
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      before: null,
      target: null,
      moved: false,
    };
    try {
      handle.setPointerCapture(event.pointerId);
    } catch {
      /* Document listeners still receive pointer events. */
    }
    event.preventDefault();
  });
  document.addEventListener("pointermove", (event) => {
    if (!drag || drag.pointerId !== event.pointerId) return;
    if (
      !drag.moved &&
      Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 6
    )
      return;
    drag.moved = true;
    drag.card.classList.add("is-dragging");
    const cards = [...drag.list.querySelectorAll("[data-sort-card]")].filter(
      (card) =>
        card !== drag.card &&
        card.dataset.completed === drag.card.dataset.completed,
    );
    clearMarker();
    if (!cards.length) return;
    let target = cards.find(
      (card) =>
        event.clientY <
        card.getBoundingClientRect().top +
          card.getBoundingClientRect().height / 2,
    );
    drag.before = Boolean(target);
    drag.target = target || cards.at(-1);
    drag.target.classList.add(drag.before ? "drop-before" : "drop-after");
    if (event.clientY < 60) window.scrollBy(0, -16);
    else if (event.clientY > window.innerHeight - 80) window.scrollBy(0, 16);
    event.preventDefault();
  });
  function finish(event, cancel) {
    if (!drag || drag.pointerId !== event.pointerId) return;
    const { card, list, handle, target, before, moved, pointerId } = drag;
    const oldOrder = JSON.stringify(entries(list));
    clearMarker();
    card.classList.remove("is-dragging");
    drag = null;
    try {
      if (handle.hasPointerCapture(pointerId))
        handle.releasePointerCapture(pointerId);
    } catch {
      /* Capture may already be released. */
    }
    if (!cancel && moved && target && target.parentElement === list) {
      list.insertBefore(card, before ? target : target.nextElementSibling);
      if (JSON.stringify(entries(list)) !== oldOrder)
        remember(list, save, announce);
    }
  }
  document.addEventListener("pointerup", (event) => finish(event, false));
  document.addEventListener("pointercancel", (event) => finish(event, true));
  document.addEventListener("keydown", (event) => {
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    const handle = event.target.closest?.("[data-sort-handle]");
    const card = handle?.closest("[data-sort-card]");
    const list = card?.parentElement;
    if (!card || !list?.classList.contains("task-overview-list")) return;
    const neighbor =
      event.key === "ArrowUp"
        ? card.previousElementSibling
        : card.nextElementSibling;
    if (!neighbor || neighbor.dataset.completed !== card.dataset.completed)
      return;
    event.preventDefault();
    const key = { goalId: card.dataset.goalId, taskId: card.dataset.taskId };
    list.insertBefore(
      card,
      event.key === "ArrowUp" ? neighbor : neighbor.nextElementSibling,
    );
    remember(list, save, announce, key);
  });
}
