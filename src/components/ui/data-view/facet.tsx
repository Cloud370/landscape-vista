import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, Search } from "lucide-react";
import type { FacetOption } from "@/lib/domain/collection";
import { cn } from "@/lib/utils";

interface FacetPopoverProps {
  label: string;
  options: readonly FacetOption[];
  selected: readonly string[];
  multi?: boolean;
  searchPlaceholder: string;
  clearLabel: string;
  emptyLabel: string;
  onToggle: (value: string) => void;
  onClear: () => void;
  onOpenChange?: (open: boolean) => void;
  className?: string;
}

export function FacetPopover({
  label,
  options,
  selected,
  multi = true,
  searchPlaceholder,
  clearLabel,
  emptyLabel,
  onToggle,
  onClear,
  onOpenChange,
  className,
}: FacetPopoverProps) {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const openRef = useRef(false);
  const onOpenChangeRef = useRef(onOpenChange);
  onOpenChangeRef.current = onOpenChange;

  const id = useId();
  const [open, setOpen] = useState(false);
  const [filterText, setFilterText] = useState("");

  useEffect(() => {
    if (!open) {
      setFilterText("");
      return;
    }
    const panel = panelRef.current;
    function dismiss(event: Event) {
      if (event.target instanceof Node && panel?.contains(event.target)) return;
      panel?.hidePopover();
    }
    window.addEventListener("resize", dismiss);
    window.addEventListener("scroll", dismiss, true);
    return () => {
      window.removeEventListener("resize", dismiss);
      window.removeEventListener("scroll", dismiss, true);
    };
  }, [open]);

  // Release open tracking on unmount only if this popover was actually open.
  useEffect(() => {
    return () => {
      if (openRef.current) {
        openRef.current = false;
        onOpenChangeRef.current?.(false);
      }
    };
  }, []);

  const filteredOptions = useMemo(() => {
    const needle = filterText.trim().toLowerCase();
    if (!needle) return options;
    return options.filter(
      (opt) => opt.label.toLowerCase().includes(needle) || opt.value.toLowerCase().includes(needle),
    );
  }, [options, filterText]);

  // Hide facet completely when <= 1 distinct option exists and nothing is selected.
  if (options.length <= 1 && selected.length === 0) {
    return null;
  }

  const hasSelection = selected.length > 0;
  const firstSelectedLabel = hasSelection
    ? (options.find((o) => o.value === selected[0])?.label ?? selected[0])
    : null;

  function positionPanel() {
    const panel = panelRef.current;
    const anchor = triggerRef.current?.getBoundingClientRect();
    if (!panel || !anchor) return;
    const below = innerHeight - anchor.bottom - 16;
    const above = anchor.top - 16;
    const placeAbove = panel.scrollHeight > below && above > below;
    panel.style.maxHeight = `${Math.min(340, placeAbove ? above : below)}px`;
    panel.style.left = `${Math.max(12, Math.min(innerWidth - panel.offsetWidth - 12, anchor.left))}px`;
    panel.style.top = `${placeAbove ? anchor.top - panel.offsetHeight - 6 : anchor.bottom + 6}px`;
  }

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        data-slot="facet-popover"
        popoverTarget={id}
        aria-haspopup="listbox"
        aria-controls={id}
        aria-expanded={open}
        className={cn(
          "inline-flex h-8 max-w-[13rem] shrink-0 cursor-pointer items-center gap-1.5 rounded-control border px-2.5 text-xs font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-accent",
          hasSelection
            ? "border-accent/25 bg-accent-soft text-accent"
            : "border-hairline bg-surface text-muted hover:bg-surface-subtle hover:text-ink",
          className,
        )}
      >
        <span className="shrink-0">{label}</span>
        {hasSelection ? (
          <span className="truncate font-semibold">
            {selected.length === 1 ? firstSelectedLabel : `${selected.length}`}
          </span>
        ) : null}
        <ChevronDown
          className={cn("size-3.5 shrink-0 transition-transform", open && "rotate-180")}
          strokeWidth={1.75}
          aria-hidden="true"
        />
      </button>

      <div
        ref={panelRef}
        id={id}
        popover="auto"
        role="listbox"
        aria-multiselectable={multi}
        aria-label={label}
        className="glass-surface fixed inset-auto m-0 w-[min(17rem,calc(100vw-1.5rem))] overflow-hidden rounded-card border border-hairline text-xs text-ink shadow-overlay"
        onToggle={(event) => {
          const visible = event.currentTarget.matches(":popover-open");
          setOpen(visible);
          if (visible !== openRef.current) {
            openRef.current = visible;
            onOpenChangeRef.current?.(visible);
          }
          if (visible) positionPanel();
        }}
      >
        {options.length > 6 ? (
          <div className="flex items-center gap-1.5 border-b border-hairline px-2.5 py-2">
            <Search className="size-3.5 shrink-0 text-hint" strokeWidth={1.75} aria-hidden="true" />
            <input
              type="text"
              value={filterText}
              onChange={(event) => setFilterText(event.target.value)}
              placeholder={searchPlaceholder}
              className="w-full min-w-0 bg-transparent text-xs text-ink outline-none placeholder:text-hint"
            />
          </div>
        ) : null}

        <div className="max-h-60 overflow-y-auto overscroll-contain p-1">
          {filteredOptions.length === 0 ? (
            <p className="px-2.5 py-3 text-center text-xs text-hint">{emptyLabel}</p>
          ) : (
            filteredOptions.map((option) => {
              const checked = selected.includes(option.value);
              return (
                <button
                  key={option.value}
                  type="button"
                  role="option"
                  aria-selected={checked}
                  onClick={() => {
                    onToggle(option.value);
                    if (!multi) {
                      panelRef.current?.hidePopover();
                    }
                  }}
                  className={cn(
                    "flex w-full cursor-pointer items-center justify-between gap-2 rounded-control px-2.5 py-1.5 text-left transition-colors hover:bg-surface-subtle focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent",
                    checked && "bg-accent-soft/70 text-accent",
                  )}
                >
                  <span className="flex min-w-0 flex-1 items-center gap-2">
                    <span
                      aria-hidden="true"
                      className={cn(
                        "flex size-3.5 shrink-0 items-center justify-center rounded-[3px] border",
                        checked
                          ? "border-accent bg-accent text-on-accent"
                          : "border-hairline bg-surface",
                      )}
                    >
                      {checked ? <Check className="size-2.5" strokeWidth={2.5} /> : null}
                    </span>
                    {option.color ? (
                      <span
                        aria-hidden="true"
                        className="size-1.5 shrink-0 rounded-full"
                        style={{ backgroundColor: option.color }}
                      />
                    ) : null}
                    <span className="truncate font-medium">{option.label}</span>
                  </span>
                  <span className="shrink-0 text-[0.6875rem] text-hint tabular-nums">
                    {option.count}
                  </span>
                </button>
              );
            })
          )}
        </div>

        {hasSelection ? (
          <div className="flex items-center justify-end border-t border-hairline px-2 py-1.5">
            <button
              type="button"
              onClick={() => {
                onClear();
                panelRef.current?.hidePopover();
              }}
              className="cursor-pointer rounded-control px-2 py-1 text-xs font-medium text-muted transition-colors hover:bg-surface-subtle hover:text-ink"
            >
              {clearLabel}
            </button>
          </div>
        ) : null}
      </div>
    </>
  );
}
