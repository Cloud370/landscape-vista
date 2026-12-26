import { useEffect, type RefObject } from "react";

function ownsKeyboardInput(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  return target.isContentEditable || Boolean(target.closest(
    '[role="listbox"], [role="menu"], [role="combobox"], [data-terminal-input="true"]',
  ));
}

function hasVisibleDialog(): boolean {
  for (const el of document.querySelectorAll<HTMLElement>('[role="dialog"]')) {
    if (el.hasAttribute("popover")) {
      if (el.matches(":popover-open")) return true;
      continue;
    }
    if (el.getClientRects().length > 0 && window.getComputedStyle(el).visibility !== "hidden") {
      return true;
    }
  }
  return false;
}

export function useSearchShortcut(
  inputRef: RefObject<HTMLInputElement | null>,
  enabled = true,
  onFocus?: () => void,
) {
  useEffect(() => {
    if (!enabled) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented || event.isComposing || event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey) return;
      if (ownsKeyboardInput(event.target) || ownsKeyboardInput(document.activeElement)) return;
      if (hasVisibleDialog()) return;
      const input = inputRef.current;
      if (!input || input.offsetParent === null) return;
      event.preventDefault();
      input.focus();
      onFocus?.();
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [enabled, inputRef, onFocus]);
}
