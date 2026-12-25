import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Check, ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

interface SelectOption<T extends string> {
  value: T;
  label: string;
  icon?: ReactNode;
  meta?: ReactNode;
  description?: ReactNode;
}

interface SelectMenuProps<T extends string> {
  label: string;
  value: T;
  options: readonly SelectOption<T>[];
  onChange: (value: T) => void;
  triggerLabel?: string;
  disabled?: boolean;
}

export function SelectMenu<T extends string>({
  label,
  value,
  options,
  onChange,
  triggerLabel,
  disabled = false,
}: SelectMenuProps<T>) {
  const trigger = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const id = useId();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const menu = list.current;
    function dismiss(event: Event) {
      if (event.target instanceof Node && menu?.contains(event.target)) return;
      menu?.hidePopover();
    }
    window.addEventListener("resize", dismiss);
    window.addEventListener("scroll", dismiss, true);
    return () => {
      window.removeEventListener("resize", dismiss);
      window.removeEventListener("scroll", dismiss, true);
    };
  }, [open]);

  const selected = options.find((option) => option.value === value);
  const caption = triggerLabel ?? selected?.label ?? label;

  function reveal() {
    const menu = list.current;
    const anchor = trigger.current?.getBoundingClientRect();
    if (!menu || !anchor) return;
    const below = innerHeight - anchor.bottom - 18;
    const above = anchor.top - 18;
    const up = menu.scrollHeight > below && above > below;
    menu.style.maxHeight = `${up ? above : below}px`;
    menu.style.left = `${Math.max(12, Math.min(innerWidth - menu.offsetWidth - 12, anchor.right - menu.offsetWidth))}px`;
    menu.style.top = `${up ? anchor.top - menu.offsetHeight - 6 : anchor.bottom + 6}px`;
    const active = menu.querySelector<HTMLElement>('[aria-selected="true"]');
    active?.focus({ preventScroll: true });
    active?.scrollIntoView({ block: "nearest" });
  }

  return (
    <>
      <button
        ref={trigger}
        type="button"
        disabled={disabled}
        popoverTarget={disabled ? undefined : id}
        aria-haspopup="listbox"
        aria-controls={id}
        aria-expanded={open}
        aria-label={`${label} · ${caption}`}
        className="inline-flex h-8 min-w-0 max-w-36 cursor-pointer items-center gap-2 rounded-control bg-surface-subtle px-2.5 text-xs font-medium text-ink outline-accent transition-colors hover:bg-hairline/55 focus-visible:outline-2 disabled:cursor-not-allowed disabled:opacity-50 sm:max-w-48"
        onKeyDown={(event) => {
          if (disabled) return;
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            list.current?.showPopover();
          }
        }}
      >
        {selected?.icon}
        <span className="truncate">{caption}</span>
        <ChevronDown className={cn("size-3.5 shrink-0 text-muted", open && "rotate-180")} />
      </button>
      <div
        ref={list}
        id={id}
        popover="auto"
        role="listbox"
        aria-label={label}
        className="glass-surface fixed inset-auto m-0 w-[min(20rem,100vw-1.5rem)] overflow-y-auto overscroll-contain rounded-card border border-hairline p-1 text-xs text-ink shadow-overlay"
        onToggle={(event) => {
          const visible = event.currentTarget.matches(":popover-open");
          setOpen(visible);
          if (visible) reveal();
        }}
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.hidePopover();
        }}
        onKeyDown={(event) => {
          const rows = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="option"]'));
          const index = rows.findIndex((option) => option === document.activeElement);
          const last = rows.length - 1;
          const next = { ArrowDown: Math.min(index + 1, last), ArrowUp: Math.max(index - 1, 0), Home: 0, End: last }[event.key];
          if (next !== undefined) {
            event.preventDefault();
            rows[next]?.focus();
          }
        }}
      >
        {options.map((option) => {
          const active = option.value === value;
          return (
            <button
              type="button"
              role="option"
              aria-selected={active}
              tabIndex={-1}
              key={option.value}
              className={cn(
                "flex w-full cursor-pointer items-center justify-between gap-2 rounded-control px-2.5 py-2 text-left outline-accent hover:bg-surface-subtle focus-visible:-outline-offset-2 focus-visible:outline-2",
                active && "bg-accent-soft/75",
              )}
              onClick={() => {
                onChange(option.value);
                list.current?.hidePopover();
                trigger.current?.focus({ preventScroll: true });
              }}
            >
              <span className="grid min-w-0 flex-1 gap-1">
                <span className="flex items-center gap-2">
                  {option.icon}
                  <span className="min-w-0 font-medium [overflow-wrap:anywhere]">{option.label}</span>
                  {option.meta ? <span className="shrink-0 text-[0.6875rem] text-muted">{option.meta}</span> : null}
                </span>
                {option.description ? (
                  <span className={cn("flex flex-wrap gap-x-4 gap-y-1 text-[0.6875rem] text-muted tabular-nums", option.icon && "pl-3.5")}>
                    {option.description}
                  </span>
                ) : null}
              </span>
              {active ? <Check className="size-4 shrink-0 text-accent" /> : null}
            </button>
          );
        })}
      </div>
    </>
  );
}
