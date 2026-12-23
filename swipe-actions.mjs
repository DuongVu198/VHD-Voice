// Swipe a row to the left to reveal the buttons behind it, as in iPhone lists.
// Pointer events cover both a finger and a mouse. Swiping never triggers a button by itself.
const dragStart = 8;
const flickSpeed = 0.3;

export function createSwipeList(list, { row: rowSelector, front: frontSelector, actions: actionsSelector }) {
  let openRow = null;
  let drag = null;
  let swiped = false;

  function settle(row, open) {
    row.classList.remove("is-dragging");
    row.style.removeProperty("--offset");
    row.style.removeProperty("--shown");
    row.classList.toggle("is-open", open);
  }

  function close() {
    if (openRow) settle(openRow, false);
    openRow = null;
  }

  function open(row) {
    if (openRow !== row) close();
    openRow = row;
    settle(row, true);
  }

  function endDrag(speed) {
    const { row, active, offset, width } = drag;
    drag = null;
    if (!active) return;
    const shouldOpen = Math.abs(speed) > flickSpeed ? speed < 0 : -offset > width / 2;
    if (shouldOpen) open(row);
    else {
      settle(row, false);
      if (openRow === row) openRow = null;
    }
  }

  document.addEventListener("pointerdown", event => {
    swiped = false;
    if (openRow && !openRow.contains(event.target)) close();
  }, true);

  list.addEventListener("pointerdown", event => {
    const row = event.target.closest(rowSelector);
    if (!row || !event.isPrimary || event.button !== 0) return;
    const width = row.querySelector(actionsSelector).offsetWidth;
    drag = {
      row, width, id: event.pointerId, x: event.clientX, y: event.clientY,
      start: openRow === row ? -width : 0, offset: 0, active: false,
      lastX: event.clientX, lastTime: event.timeStamp, speed: 0,
    };
  });

  list.addEventListener("pointermove", event => {
    if (!drag || event.pointerId !== drag.id) return;
    if (!event.buttons) {
      endDrag(0);
      return;
    }
    const { row, width } = drag;
    if (!drag.active) {
      const x = Math.abs(event.clientX - drag.x);
      const y = Math.abs(event.clientY - drag.y);
      if (Math.max(x, y) < dragStart) return;
      if (y >= x) {
        drag = null;
        close();
        return;
      }
      if (openRow !== row) close();
      drag.active = swiped = true;
      drag.x = event.clientX;
      row.classList.add("is-dragging");
      row.setPointerCapture(event.pointerId);
    }
    const moved = Math.min(0, drag.start + event.clientX - drag.x);
    const extra = Math.max(0, -moved - width);
    drag.offset = moved + extra / 2;
    row.style.setProperty("--offset", drag.offset + "px");
    row.style.setProperty("--shown", Math.min(1, -drag.offset / width));
    const elapsed = event.timeStamp - drag.lastTime;
    if (elapsed > 0) drag.speed = (event.clientX - drag.lastX) / elapsed;
    drag.lastX = event.clientX;
    drag.lastTime = event.timeStamp;
  });

  list.addEventListener("pointerup", event => {
    if (!drag || event.pointerId !== drag.id) return;
    // A finger that rested before lifting is not a flick.
    endDrag(event.timeStamp - drag.lastTime < 80 ? drag.speed : 0);
  });

  // The browser cancels the pointer when it starts scrolling the list.
  list.addEventListener("pointercancel", event => {
    if (!drag || event.pointerId !== drag.id) return;
    if (drag.active) endDrag(0);
    else {
      drag = null;
      close();
    }
  });

  list.addEventListener("click", event => {
    const afterSwipe = swiped && event.detail > 0;
    swiped = false;
    const onOpenRow = openRow?.contains(event.target) && event.target.closest(frontSelector);
    if (!afterSwipe && !onOpenRow) return;
    event.preventDefault();
    event.stopPropagation();
    if (!afterSwipe) close();
  }, true);

  // Reaching a hidden button with the Tab key reveals it.
  list.addEventListener("focusin", event => {
    if (event.target.closest(actionsSelector) && event.target.matches(":focus-visible")) {
      open(event.target.closest(rowSelector));
    }
  });
  list.addEventListener("focusout", event => {
    if (event.relatedTarget && !openRow?.contains(event.relatedTarget)) close();
  });

  return { close };
}
