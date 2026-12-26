import { useEffect, useId, useRef, useState } from "react";
import { Ellipsis, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "./button";
import { closeControlPopover, followControlPopover, positionControlPopover } from "./control-popover";

interface RowActionItem {
  id: string;
  label: string;
  icon?: LucideIcon;
  tone?: "default" | "danger";
  disabled?: boolean;
  onSelect: () => void;
}

function enabledItems(menu: HTMLElement) {
  return Array.from(menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)'));
}

export function RowActionMenu({ label, items, icon: Icon = Ellipsis, caption, disabled = false, primary = false, toolbar = false, action }: {
  label: string;
  items: readonly RowActionItem[];
  icon?: LucideIcon;
  caption?: string;
  disabled?: boolean;
  primary?: boolean;
  toolbar?: boolean;
  action?: string;
}) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const openAtEnd = useRef(false);
  const [open, setOpen] = useState(false);
  const hasItems = items.length > 0;

  useEffect(() => {
    if (open && hasItems && menu.current && trigger.current) {
      return followControlPopover(menu.current, trigger.current);
    }
  }, [open, hasItems]);

  if (!hasItems) return null;

  return (
    <div data-slot="row-action-menu" className="contents">
      <Button
        ref={trigger}
        type="button"
        variant={primary ? "primary" : caption ? "secondary" : "ghost"}
        size={primary ? "sm" : toolbar ? (caption ? "sm" : "icon") : caption ? "xs" : "icon-sm"}
        data-action={action}
        disabled={disabled}
        aria-label={label}
        aria-haspopup="menu"
        aria-controls={id}
        aria-expanded={open}
        popoverTarget={id}
        onClick={(event) => event.stopPropagation()}
        onKeyDown={(event) => {
          if (event.defaultPrevented) return;
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            event.stopPropagation();
            openAtEnd.current = event.key === "ArrowUp";
            menu.current?.showPopover();
          } else if (event.key === "Escape" && menu.current?.matches(":popover-open")) {
            event.preventDefault();
            closeControlPopover(menu.current);
          } else if (event.key === "Enter" || event.key === " ") {
            event.stopPropagation();
          }
        }}
      >
        <Icon className="size-3.5" aria-hidden="true" />
        {caption}
      </Button>
      <div
        ref={menu}
        id={id}
        popover="auto"
        data-control-popover
        role="menu"
        aria-label={label}
        tabIndex={-1}
        className="glass-surface invisible fixed inset-auto m-0 w-max min-w-36 max-w-[min(18rem,100vw-1.5rem)] overflow-y-auto overscroll-contain rounded-card border border-hairline p-1 text-xs text-ink shadow-overlay data-[positioned]:visible"
        onBeforeToggle={(event) => {
          delete event.currentTarget.dataset.positioned;
          delete event.currentTarget.dataset.side;
        }}
        onToggle={(event) => {
          const popup = event.currentTarget;
          const visible = popup.matches(":popover-open");
          setOpen(visible);
          if (!visible) return;
          if (!trigger.current || !positionControlPopover(popup, trigger.current)) return;
          const options = enabledItems(popup);
          (options.at(openAtEnd.current ? -1 : 0) ?? popup).focus({ preventScroll: true });
          openAtEnd.current = false;
        }}
        onBlur={(event) => {
          const next = event.relatedTarget;
          if (next && next !== trigger.current && !event.currentTarget.contains(next)) event.currentTarget.hidePopover();
        }}
        onKeyDown={(event) => {
          if (event.defaultPrevented) return;
          const { key, currentTarget } = event;
          if (key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            closeControlPopover(currentTarget);
          } else if (key === "ArrowDown" || key === "ArrowUp" || key === "Home" || key === "End") {
            event.preventDefault();
            event.stopPropagation();
            const options = enabledItems(currentTarget);
            const index = options.findIndex((item) => item === event.target);
            const next = key === "Home" ? 0
              : key === "End" ? options.length - 1
              : key === "ArrowDown" ? (index + 1) % options.length
              : index <= 0 ? options.length - 1 : index - 1;
            options[next]?.focus();
          } else if (key === "Enter" || key === " ") {
            // Keep native button activation, without triggering a containing row.
            event.stopPropagation();
          }
        }}
      >
        {items.map(({ id: itemId, label: itemLabel, icon: Icon, tone, disabled, onSelect }) => (
          <button
            key={itemId}
            role="menuitem"
            type="button"
            tabIndex={-1}
            disabled={disabled}
            className={cn(
              "flex min-h-8 w-full cursor-pointer items-center gap-2 rounded-control px-2.5 py-1.5 text-left outline-accent [overflow-wrap:anywhere] hover:bg-surface-subtle focus-visible:-outline-offset-2 focus-visible:outline-2 disabled:cursor-not-allowed disabled:opacity-50",
              tone === "danger" && "text-danger",
            )}
            onClick={(event) => {
              event.stopPropagation();
              if (menu.current) closeControlPopover(menu.current);
              onSelect();
            }}
          >
            {Icon ? <Icon className="size-3.5 shrink-0" strokeWidth={1.7} aria-hidden="true" /> : null}
            {itemLabel}
          </button>
        ))}
      </div>
    </div>
  );
}
