const gutter = 12;
const gap = 6;

export function positionControlPopover(
  popover: HTMLElement,
  trigger: HTMLElement,
  align: "start" | "end" = "end",
  matchTriggerWidth = false,
) {
  const view = trigger.ownerDocument.defaultView!;
  const viewport = view.visualViewport;
  const leftEdge = viewport?.offsetLeft ?? 0;
  const topEdge = viewport?.offsetTop ?? 0;
  const rightEdge = leftEdge + (viewport?.width ?? view.innerWidth);
  const bottomEdge = topEdge + (viewport?.height ?? view.innerHeight);
  const anchor = trigger.getBoundingClientRect();
  let clipTop = topEdge;
  let clipBottom = bottomEdge;
  let clipLeft = leftEdge;
  let clipRight = rightEdge;
  for (let parent = trigger.parentElement; parent; parent = parent.parentElement) {
    if (parent === trigger.ownerDocument.body || parent === trigger.ownerDocument.documentElement) break;
    const { overflowX, overflowY } = view.getComputedStyle(parent);
    if (overflowX === "visible" && overflowY === "visible") continue;
    const bounds = parent.getBoundingClientRect();
    if (overflowX !== "visible") {
      clipLeft = Math.max(clipLeft, bounds.left);
      clipRight = Math.min(clipRight, bounds.right);
    }
    if (overflowY !== "visible") {
      clipTop = Math.max(clipTop, bounds.top);
      clipBottom = Math.min(clipBottom, bounds.bottom);
    }
  }
  if (anchor.bottom <= clipTop || anchor.top >= clipBottom || anchor.right <= clipLeft || anchor.left >= clipRight) {
    popover.hidePopover();
    return false;
  }

  const below = Math.max(0, bottomEdge - anchor.bottom - gutter - gap);
  const above = Math.max(0, anchor.top - topEdge - gutter - gap);
  const availableWidth = Math.max(0, rightEdge - leftEdge - 2 * gutter);
  popover.style.maxWidth = `${availableWidth}px`;
  if (matchTriggerWidth) popover.style.minWidth = `${Math.min(anchor.width, availableWidth)}px`;
  popover.style.maxHeight = "";
  const height = popover.offsetHeight;
  const up = (popover.dataset.side === "top" && height <= above) || (height > below && above > below);
  popover.style.maxHeight = `${up ? above : below}px`;
  const width = popover.offsetWidth;
  const left = align === "start" ? anchor.left : anchor.right - width;
  popover.style.left = `${Math.max(leftEdge + gutter, Math.min(rightEdge - width - gutter, left))}px`;
  popover.style.top = `${up ? anchor.top - popover.offsetHeight - gap : anchor.bottom + gap}px`;
  popover.dataset.side = up ? "top" : "bottom";
  popover.dataset.positioned = "";
  return true;
}

export function followControlPopover(
  popover: HTMLElement,
  trigger: HTMLElement,
  align: "start" | "end",
  matchTriggerWidth: boolean,
) {
  const viewport = window.visualViewport;
  const dialog = trigger.closest('[data-slot="dialog"]');
  let frame = 0;

  function update() {
    if (!popover.matches(":popover-open")) return;
    positionControlPopover(popover, trigger, align, matchTriggerWidth);
  }

  function followEntry() {
    update();
    if (popover.matches(":popover-open") && dialog?.getAnimations().some((animation) => animation.playState === "running")) {
      frame = requestAnimationFrame(followEntry);
    }
  }

  const observer = new ResizeObserver(update);
  observer.observe(popover);
  observer.observe(trigger);
  window.addEventListener("scroll", update, true);
  window.addEventListener("resize", update);
  viewport?.addEventListener("resize", update);
  viewport?.addEventListener("scroll", update);
  frame = requestAnimationFrame(followEntry);
  return () => {
    cancelAnimationFrame(frame);
    observer.disconnect();
    window.removeEventListener("scroll", update, true);
    window.removeEventListener("resize", update);
    viewport?.removeEventListener("resize", update);
    viewport?.removeEventListener("scroll", update);
  };
}

export function revealControlOption(popover: HTMLElement, option: HTMLElement) {
  const bounds = popover.getBoundingClientRect();
  const row = option.getBoundingClientRect();
  const sticky = popover.querySelector("[data-option-search]")?.getBoundingClientRect();
  const top = sticky ? Math.max(bounds.top, sticky.bottom) : bounds.top;
  if (row.top < top) popover.scrollTop += row.top - top;
  else if (row.bottom > bounds.bottom) popover.scrollTop += row.bottom - bounds.bottom;
}

export function closeControlPopover(popover: HTMLElement) {
  const trigger = popover.ownerDocument.querySelector<HTMLElement>(`[popovertarget="${CSS.escape(popover.id)}"]`);
  popover.hidePopover();
  trigger?.focus({ preventScroll: true });
}
