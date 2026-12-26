export function positionControlPopover(
  popover: HTMLElement,
  trigger: HTMLElement,
  align: "start" | "end" = "end",
  matchTriggerWidth = false,
) {
  const anchor = trigger.getBoundingClientRect();
  const gutter = 12;
  const gap = 6;
  const below = innerHeight - anchor.bottom - gutter - gap;
  const above = anchor.top - gutter - gap;
  popover.style.maxHeight = "";
  if (matchTriggerWidth) {
    popover.style.minWidth = `${Math.min(anchor.width, innerWidth - 2 * gutter)}px`;
  }
  const up = popover.scrollHeight > below && above > below;
  popover.style.maxHeight = `${Math.max(0, up ? above : below)}px`;
  const width = popover.offsetWidth;
  const left = align === "start" ? anchor.left : anchor.right - width;
  popover.style.left = `${Math.max(gutter, Math.min(innerWidth - width - gutter, left))}px`;
  popover.style.top = `${up ? anchor.top - popover.offsetHeight - gap : anchor.bottom + gap}px`;
  popover.dataset.positioned = "";
}

export function closeControlPopover(popover: HTMLElement) {
  const trigger = popover.ownerDocument.querySelector<HTMLElement>(`[popovertarget="${CSS.escape(popover.id)}"]`);
  popover.hidePopover();
  trigger?.focus({ preventScroll: true });
}
