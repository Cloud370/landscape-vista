import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Search, X } from "lucide-react";
import { extractActiveTokenDraft } from "@/lib/domain/collection";
import { cn } from "@/lib/utils";

export interface QuerySuggestionOption {
  value: string;
  label: string;
  count?: number;
  color?: string;
}

export interface QuerySuggestionGroup {
  key: string;
  label: string;
  hint?: string;
  options: readonly QuerySuggestionOption[];
}

interface QuerySearchProps {
  value: string;
  onChange: (next: string) => void;
  placeholder: string;
  clearLabel: string;
  suggestionsLabel: string;
  suggestions?: readonly QuerySuggestionGroup[];
  onSelectToken?: (key: string, value: string) => void;
  onFocusChange?: (focused: boolean) => void;
  enableSlashShortcut?: boolean;
  className?: string;
}

interface SuggestionRow {
  kind: "prefix" | "value";
  key: string;
  label: string;
  value?: string;
  count?: number;
  color?: string;
  hint?: string;
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  return target.isContentEditable;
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

export function QuerySearch({
  value,
  onChange,
  placeholder,
  clearLabel,
  suggestionsLabel,
  suggestions = [],
  onSelectToken,
  onFocusChange,
  enableSlashShortcut = true,
  className,
}: QuerySearchProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const onFocusChangeRef = useRef(onFocusChange);
  onFocusChangeRef.current = onFocusChange;
  const prevActiveRef = useRef(false);

  const listboxId = useId();
  const [focused, setFocused] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [highlightIdx, setHighlightIdx] = useState(-1);

  const allowedKeys = useMemo(
    () => new Set(suggestions.map((group) => group.key.toLowerCase())),
    [suggestions],
  );

  const activeDraft = useMemo(
    () => extractActiveTokenDraft(value, allowedKeys),
    [value, allowedKeys],
  );

  const rows = useMemo<SuggestionRow[]>(() => {
    if (suggestions.length === 0) return [];
    if (activeDraft) {
      const group = suggestions.find((g) => g.key.toLowerCase() === activeDraft.key);
      if (!group) return [];
      const needle = activeDraft.partial.toLowerCase();
      const matched = group.options
        .filter((opt) => !needle || opt.label.toLowerCase().includes(needle) || opt.value.toLowerCase().includes(needle))
        .slice(0, 8);
      // Dismiss the suggestion popover once the user has already typed the sole exact value.
      if (needle && matched.length === 1 && matched[0]!.value.toLowerCase() === needle) {
        return [];
      }
      return matched.map((opt) => ({
        kind: "value",
        key: group.key,
        value: opt.value,
        label: opt.label,
        count: opt.count,
        color: opt.color,
      }));
    }

    const trimmed = value.trim().toLowerCase();
    return suggestions
      .filter((group) => group.options.length > 0)
      .filter((group) => !trimmed || group.key.toLowerCase().startsWith(trimmed) || group.label.toLowerCase().includes(trimmed))
      .map((group) => ({
        kind: "prefix",
        key: group.key,
        label: `${group.key}:`,
        hint: group.label,
        count: group.options.length,
      }));
  }, [suggestions, activeDraft, value]);

  // Global `/` shortcut focuses the search input unless another input or dialog is open.
  useEffect(() => {
    if (!enableSlashShortcut) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey) return;
      if (isEditableTarget(event.target) || isEditableTarget(document.activeElement)) return;
      if (hasVisibleDialog()) return;
      const input = inputRef.current;
      if (!input || input.offsetParent === null) return;
      event.preventDefault();
      input.focus();
      setMenuOpen(true);
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [enableSlashShortcut]);

  const isActive = focused || menuOpen;
  useEffect(() => {
    if (prevActiveRef.current !== isActive) {
      prevActiveRef.current = isActive;
      onFocusChangeRef.current?.(isActive);
    }
  }, [isActive]);

  useEffect(() => {
    return () => {
      if (prevActiveRef.current) {
        prevActiveRef.current = false;
        onFocusChangeRef.current?.(false);
      }
    };
  }, []);

  const showMenu = menuOpen && rows.length > 0;

  const commitRow = (row: SuggestionRow) => {
    if (row.kind === "prefix") {
      const prefix = value.trim().length > 0 && !value.endsWith(" ") ? `${value} ${row.key}:` : `${value}${row.key}:`;
      onChange(prefix);
      setMenuOpen(true);
      setHighlightIdx(0);
      inputRef.current?.focus();
      return;
    }
    if (row.value) {
      if (onSelectToken) {
        onSelectToken(row.key, row.value);
      } else {
        const quoted = /\s/.test(row.value) ? `"${row.value}"` : row.value;
        onChange(`${row.key}:${quoted}`);
      }
      setMenuOpen(false);
      setHighlightIdx(-1);
      inputRef.current?.focus();
    }
  };

  return (
    <div
      ref={containerRef}
      data-slot="query-search"
      className={cn("relative min-w-0 flex-1 sm:w-72 sm:flex-none lg:w-80", className)}
      onBlur={(event) => {
        if (!containerRef.current?.contains(event.relatedTarget as Node | null)) {
          setFocused(false);
          setMenuOpen(false);
          setHighlightIdx(-1);
        }
      }}
    >
      <div
        className={cn(
          "flex h-8 min-w-0 items-center gap-1.5 rounded-control border border-hairline bg-surface-subtle/60 px-2.5 text-muted transition-[border-color,background-color,box-shadow]",
          "hover:border-muted/35 focus-within:border-accent focus-within:bg-surface focus-within:ring-2 focus-within:ring-accent/15",
        )}
      >
        <Search className="size-3.5 shrink-0 text-hint" strokeWidth={1.75} aria-hidden="true" />
        <input
          ref={inputRef}
          type="text"
          role="combobox"
          aria-expanded={showMenu}
          aria-controls={showMenu ? listboxId : undefined}
          aria-autocomplete="list"
          value={value}
          placeholder={placeholder}
          onFocus={() => {
            setFocused(true);
            setMenuOpen(true);
          }}
          onChange={(event) => {
            onChange(event.target.value);
            setMenuOpen(true);
            setHighlightIdx(-1);
          }}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown" && showMenu) {
              event.preventDefault();
              setHighlightIdx((idx) => (idx + 1) % rows.length);
              return;
            }
            if (event.key === "ArrowUp" && showMenu) {
              event.preventDefault();
              setHighlightIdx((idx) => (idx <= 0 ? rows.length - 1 : idx - 1));
              return;
            }
            if (event.key === "Enter" && showMenu && highlightIdx >= 0 && rows[highlightIdx]) {
              event.preventDefault();
              commitRow(rows[highlightIdx]!);
              return;
            }
            if (event.key === "Escape") {
              event.preventDefault();
              if (showMenu) {
                setMenuOpen(false);
                setHighlightIdx(-1);
              } else if (value.length > 0) {
                onChange("");
              } else {
                inputRef.current?.blur();
              }
            }
          }}
          className="h-full w-full min-w-0 flex-1 bg-transparent text-xs text-ink outline-none placeholder:text-hint"
        />
        {value.length > 0 ? (
          <button
            type="button"
            aria-label={clearLabel}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              onChange("");
              inputRef.current?.focus();
            }}
            className="inline-flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-badge text-hint transition-colors hover:bg-surface-subtle hover:text-ink"
          >
            <X className="size-3" strokeWidth={2} aria-hidden="true" />
          </button>
        ) : enableSlashShortcut ? (
          <kbd
            aria-hidden="true"
            className="hidden h-4.5 min-w-4.5 shrink-0 items-center justify-center rounded-badge border border-hairline bg-surface px-1 font-mono text-[0.625rem] leading-none text-hint sm:inline-flex"
          >
            /
          </kbd>
        ) : null}
      </div>

      {showMenu ? (
        <div
          id={listboxId}
          role="listbox"
          aria-label={suggestionsLabel}
          className="glass-surface absolute top-full left-0 z-30 mt-1.5 max-h-60 w-full min-w-[14rem] overflow-y-auto overscroll-contain rounded-card border border-hairline p-1 shadow-overlay"
        >
          {rows.map((row, idx) => {
            const active = idx === highlightIdx;
            return (
              <button
                key={`${row.kind}:${row.key}:${row.value ?? ""}`}
                type="button"
                role="option"
                aria-selected={active}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => commitRow(row)}
                className={cn(
                  "flex w-full cursor-pointer items-center justify-between gap-2 rounded-control px-2.5 py-1.5 text-left text-xs transition-colors",
                  active ? "bg-accent-soft text-accent" : "text-ink hover:bg-surface-subtle",
                )}
              >
                <span className="flex min-w-0 items-center gap-1.5">
                  {row.color ? (
                    <span
                      aria-hidden="true"
                      className="size-1.5 shrink-0 rounded-full"
                      style={{ backgroundColor: row.color }}
                    />
                  ) : null}
                  <span className={cn("truncate font-medium", row.kind === "prefix" && "font-mono")}>
                    {row.label}
                  </span>
                  {row.hint ? <span className="truncate text-hint">{row.hint}</span> : null}
                </span>
                {row.count !== undefined ? (
                  <span className="shrink-0 text-[0.6875rem] text-hint tabular-nums">{row.count}</span>
                ) : null}
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
