import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { Check, ChevronDown, Search } from "lucide-react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";
import { closeControlPopover, followControlPopover, positionControlPopover, revealControlOption } from "./control-popover";

interface SelectOption<T extends string> {
  value: T;
  label: string;
  icon?: ReactNode;
  meta?: ReactNode;
  description?: ReactNode;
  searchText?: string;
}

interface SelectMenuProps<T extends string> {
  id?: string;
  "aria-invalid"?: boolean;
  "aria-describedby"?: string;
  label: string;
  value: T;
  options: readonly SelectOption<T>[];
  onChange: (value: T) => void;
  triggerLabel?: string;
  disabled?: boolean;
  variant?: "compact" | "field" | "scope";
  searchable?: boolean;
  searchPlaceholder?: string;
}

export function SelectMenu<T extends string>({
  id: triggerId,
  "aria-invalid": invalid,
  "aria-describedby": describedBy,
  label,
  value,
  options,
  onChange,
  triggerLabel,
  disabled = false,
  variant = "compact",
  searchable,
  searchPlaceholder,
}: SelectMenuProps<T>) {
  const { t } = useTranslation();
  const trigger = useRef<HTMLButtonElement>(null);
  const popover = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const id = useId();
  const listboxId = `${id}-listbox`;
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const showSearch = searchable ?? options.length > 8;

  const filteredOptions = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!showSearch || !needle) return options;
    return options.filter((opt) => {
      const hay = [
        opt.label,
        typeof opt.meta === "string" ? opt.meta : "",
        typeof opt.description === "string" ? opt.description : "",
        opt.searchText ?? "",
      ]
        .join(" ")
        .toLowerCase();
      return needle.split(/\s+/).every((part) => hay.includes(part));
    });
  }, [options, query, showSearch]);

  useEffect(() => {
    if (!open || !popover.current || !trigger.current) return;
    return followControlPopover(
      popover.current, trigger.current, variant === "field" ? "start" : "end", variant === "field",
    );
  }, [open, variant]);

  useEffect(() => {
    if (disabled && popover.current?.matches(":popover-open")) popover.current.hidePopover();
  }, [disabled]);

  const selected = options.find((option) => option.value === value);
  const caption = triggerLabel ?? selected?.label ?? label;

  function select(option: SelectOption<T>) {
    if (disabled) return;
    if (popover.current) closeControlPopover(popover.current);
    onChange(option.value);
  }

  return (
    <div data-slot="select-menu" className="contents">
      <button
        ref={trigger}
        id={triggerId}
        type="button"
        disabled={disabled}
        popoverTarget={disabled ? undefined : id}
        aria-haspopup="listbox"
        aria-controls={listboxId}
        aria-expanded={open}
        aria-label={`${label} · ${caption}`}
        aria-invalid={invalid}
        aria-describedby={describedBy}
        className={
          variant === "scope"
            ? "inline-flex h-8 min-w-0 max-w-[16rem] cursor-pointer items-center gap-2 rounded-control bg-surface-subtle px-2 text-xs font-medium text-ink outline-accent transition-colors hover:bg-hairline/55 focus-visible:outline-2 disabled:cursor-not-allowed disabled:opacity-50"
            : variant === "field"
            ? "flex h-9 w-full max-md:h-10 max-md:text-base min-w-0 cursor-pointer items-center justify-between gap-2 rounded-control border border-hairline bg-surface px-3 text-sm font-normal text-ink shadow-card outline-none transition-[border-color,box-shadow,color] hover:border-muted/40 focus-visible:border-accent focus-visible:ring-3 focus-visible:ring-accent/10 disabled:cursor-not-allowed disabled:opacity-60 aria-invalid:border-danger/60"
            : "inline-flex h-8 min-w-0 max-w-36 cursor-pointer items-center gap-2 rounded-control bg-surface-subtle px-2.5 text-xs font-medium text-ink outline-accent transition-colors hover:bg-hairline/55 focus-visible:outline-2 disabled:cursor-not-allowed disabled:opacity-50 sm:max-w-48"
        }
        onKeyDown={(event) => {
          if (event.defaultPrevented || event.nativeEvent.isComposing || event.keyCode === 229) return;
          if (event.key === "Escape" && popover.current?.matches(":popover-open")) {
            event.preventDefault();
            closeControlPopover(popover.current);
            return;
          }
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            popover.current?.showPopover();
          }
        }}
      >
        <span className="flex min-w-0 items-center gap-2">
          {selected?.icon}
          <span className="truncate">{caption}</span>
        </span>
        {variant === "scope" && selected?.meta != null && (
          <span className="shrink-0 font-mono text-[0.6875rem] text-muted tabular-nums">{selected.meta}</span>
        )}
        <ChevronDown className={cn("size-3.5 shrink-0 text-muted", open && "rotate-180")} />
      </button>
      <div
        ref={popover}
        id={id}
        popover="auto"
        data-control-popover
        className="glass-surface invisible fixed inset-auto m-0 w-[min(20rem,100vw-1.5rem)] overflow-y-auto overscroll-contain rounded-card border border-hairline p-1 text-xs text-ink shadow-overlay data-[positioned]:visible"
        onBeforeToggle={(event) => {
          delete event.currentTarget.dataset.positioned;
          delete event.currentTarget.dataset.side;
        }}
        onToggle={(event) => {
          const menu = event.currentTarget;
          const visible = menu.matches(":popover-open");
          setOpen(visible);
          if (!visible) {
            setQuery("");
            return;
          }
          if (!trigger.current || !positionControlPopover(
            menu, trigger.current, variant === "field" ? "start" : "end", variant === "field",
          )) return;
          const initial = searchInput.current
            ?? list.current?.querySelector<HTMLElement>('[aria-selected="true"]')
            ?? list.current?.querySelector<HTMLElement>('[role="option"]')
            ?? list.current;
          initial?.focus({ preventScroll: true });
          if (initial?.getAttribute("role") === "option") revealControlOption(menu, initial);
        }}
        onBlur={(event) => {
          const next = event.relatedTarget;
          if (next && next !== trigger.current && !event.currentTarget.contains(next)) {
            event.currentTarget.hidePopover();
          }
        }}
        onKeyDown={(event) => {
          if (event.defaultPrevented || event.nativeEvent.isComposing || event.keyCode === 229) return;
          if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            closeControlPopover(event.currentTarget);
            return;
          }
          const rows = Array.from(list.current?.querySelectorAll<HTMLButtonElement>('[role="option"]') ?? []);
          if (event.target === searchInput.current) {
            if (event.key === "Enter") {
              event.preventDefault();
              const active = filteredOptions.find((option) => option.value === value) ?? filteredOptions[0];
              if (active) select(active);
            } else if (event.key === "ArrowDown" && rows[0]) {
              event.preventDefault();
              rows[0].focus({ preventScroll: true });
              revealControlOption(event.currentTarget, rows[0]);
            }
            return;
          }
          const index = rows.findIndex((option) => option === document.activeElement);
          const last = rows.length - 1;
          const next = { ArrowDown: Math.min(index + 1, last), ArrowUp: Math.max(index - 1, 0), Home: 0, End: last }[event.key];
          if (next !== undefined) {
            event.preventDefault();
            if (event.key === "ArrowUp" && index === 0 && searchInput.current) {
              searchInput.current.focus({ preventScroll: true });
              event.currentTarget.scrollTop = 0;
            } else if (rows[next]) {
              rows[next].focus({ preventScroll: true });
              revealControlOption(event.currentTarget, rows[next]);
            }
          }
        }}
      >
        {showSearch ? (
          <div data-option-search className="sticky top-0 z-10 mb-1 border-b border-hairline/80 bg-surface/95 px-1 pb-1.5 pt-0.5">
            <div className="flex h-8 items-center gap-2 rounded-control border border-hairline bg-surface-subtle/60 px-2 focus-within:border-accent">
              <Search className="size-3 shrink-0 text-hint" strokeWidth={1.8} aria-hidden="true" />
              <input
                ref={searchInput}
                type="text"
                role="combobox"
                aria-expanded={open}
                aria-controls={listboxId}
                aria-autocomplete="list"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={searchPlaceholder ?? t("forms.searchOptions")}
                aria-label={searchPlaceholder ?? t("forms.searchOptions")}
                className="h-full min-w-0 flex-1 bg-transparent text-xs text-ink outline-none placeholder:text-hint max-md:text-base"
              />
            </div>
          </div>
        ) : null}
        {filteredOptions.length === 0 ? (
          <p role="status" className="px-2.5 py-2 text-center text-xs text-hint">
            {t("forms.noMatchingOptions")}
          </p>
        ) : null}
        <div ref={list} id={listboxId} role="listbox" aria-label={label} tabIndex={-1}>
          {filteredOptions.map((option) => {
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
                onClick={() => select(option)}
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
      </div>
    </div>
  );
}
