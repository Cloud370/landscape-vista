import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronRight } from "lucide-react";
import type { SortSpec } from "@/lib/domain/collection";
import { cn } from "@/lib/utils";

type ColumnPriority = 0 | 1 | 2 | 3;

const PRIORITY_CLASS: Record<ColumnPriority, string> = {
  0: "",
  1: "hidden @min-[48rem]/dataview:table-cell",
  2: "hidden @min-[60rem]/dataview:table-cell",
  3: "hidden @min-[72rem]/dataview:table-cell",
};

export interface DataTableColumn<T> {
  id: string;
  label: string;
  align?: "left" | "right";
  priority?: ColumnPriority;
  sortKey?: string;
  widthClass?: string;
  renderCell: (row: T, ctx: { isFocused: boolean }) => ReactNode;
}

export interface DataTableGroup<T> {
  id: string;
  title: string;
  summary?: string;
  rows: readonly T[];
  expanded: boolean;
  onToggle: () => void;
}

interface SortHeaderProps {
  label: string;
  align?: "left" | "right";
  sortKey?: string;
  activeSort?: SortSpec;
  onToggleSort?: (key: string) => void;
  priority?: ColumnPriority;
  widthClass?: string;
  isFirst?: boolean;
  isLast?: boolean;
}

function SortHeader({
  label,
  align = "left",
  sortKey,
  activeSort,
  onToggleSort,
  priority = 0,
  widthClass,
  isFirst = false,
  isLast = false,
}: SortHeaderProps) {
  const isSortable = Boolean(sortKey && onToggleSort);
  const isActive = Boolean(sortKey && activeSort?.key === sortKey);
  const ariaSort = !isSortable
    ? undefined
    : isActive
      ? activeSort!.dir === "asc"
        ? "ascending"
        : "descending"
      : "none";

  const DirIcon = activeSort?.dir === "asc" ? ArrowUp : ArrowDown;

  return (
    <th
      data-slot="sort-header"
      aria-sort={ariaSort}
      className={cn(
        "py-2 text-[0.6875rem] font-semibold tracking-wide whitespace-nowrap text-muted",
        isFirst
          ? "pr-3 pl-4 sm:pl-5 lg:pl-6"
          : isLast
            ? "pr-4 pl-3 sm:pr-5 lg:pr-6"
            : "px-3",
        align === "right" ? "text-right" : "text-left",
        PRIORITY_CLASS[priority],
        widthClass,
      )}
    >
      {isSortable ? (
        <button
          type="button"
          onClick={() => onToggleSort!(sortKey!)}
          className={cn(
            "group/sort inline-flex cursor-pointer items-center gap-1 rounded-badge py-0.5 text-[0.6875rem] font-semibold tracking-wide whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-accent",
            align === "right" && "flex-row-reverse",
            isActive ? "text-accent" : "text-muted hover:text-ink",
          )}
        >
          <span>{label}</span>
          {isActive ? (
            <DirIcon className="size-3 shrink-0 text-accent" strokeWidth={2.2} aria-hidden="true" />
          ) : (
            <ArrowUpDown
              className="size-3 shrink-0 text-hint opacity-0 transition-opacity group-hover/sort:opacity-70 group-focus-visible/sort:opacity-70"
              strokeWidth={1.9}
              aria-hidden="true"
            />
          )}
        </button>
      ) : (
        <span>{label}</span>
      )}
    </th>
  );
}

interface RowGroupProps {
  colSpan: number;
  title: string;
  summary?: string;
  expanded: boolean;
  onToggle: () => void;
}

function RowGroup({ colSpan, title, summary, expanded, onToggle }: RowGroupProps) {
  return (
    <tr data-slot="row-group" className="bg-surface-subtle/50">
      <td colSpan={colSpan} className="p-0">
        <button
          type="button"
          aria-expanded={expanded}
          onClick={onToggle}
          className="flex w-full cursor-pointer items-center justify-between gap-2 px-4 py-2 text-left text-xs transition-colors hover:bg-surface-subtle focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent sm:px-5 lg:px-6"
        >
          <span className="flex min-w-0 items-center gap-1.5 font-medium text-muted">
            <ChevronRight
              className={cn("size-3.5 shrink-0 text-hint transition-transform", expanded && "rotate-90")}
              strokeWidth={1.8}
              aria-hidden="true"
            />
            <span className="truncate">{title}</span>
          </span>
          {summary ? <span className="shrink-0 text-hint tabular-nums">{summary}</span> : null}
        </button>
      </td>
    </tr>
  );
}

interface DataTableProps<T> {
  columns: readonly DataTableColumn<T>[];
  rows: readonly T[];
  groups?: readonly DataTableGroup<T>[];
  getRowId: (row: T) => string;
  sort?: SortSpec;
  onToggleSort?: (key: string) => void;
  renderSubRows?: (
    row: T,
    ctx: {
      columns: readonly DataTableColumn<T>[];
      colSpan: number;
      getCellClass: (colIndex: number) => string;
    },
  ) => ReactNode;
  onRowActivate?: (row: T) => void;
  onRowClick?: (row: T) => void;
  onRowHoverChange?: (row: T | null) => void;
  onTableHoverChange?: (hovered: boolean) => void;
  onFocusLockChange?: (focused: boolean) => void;
  highlightedRowId?: string | null;
  enableKeyboardNav?: boolean;
  className?: string;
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

function isInteractiveOrDialogActive(target: EventTarget | null): boolean {
  if (hasVisibleDialog()) return true;
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || tag === "BUTTON" || tag === "A") return true;
  return target.isContentEditable;
}

export function DataTable<T>({
  columns,
  rows,
  groups = [],
  getRowId,
  sort,
  onToggleSort,
  renderSubRows,
  onRowActivate,
  onRowClick,
  onRowHoverChange,
  onTableHoverChange,
  onFocusLockChange,
  highlightedRowId = null,
  enableKeyboardNav = true,
  className,
}: DataTableProps<T>) {
  const containerRef = useRef<HTMLDivElement>(null);
  const lastPointerDownAtRef = useRef(0);
  const [focusedRowId, setFocusedRowId] = useState<string | null>(null);
  const [focusMode, setFocusMode] = useState<"pointer" | "keyboard">("pointer");
  const [hoveredRowId, setHoveredRowId] = useState<string | null>(null);
  const [tableHasFocus, setTableHasFocus] = useState(false);

  const onRowHoverChangeRef = useRef(onRowHoverChange);
  onRowHoverChangeRef.current = onRowHoverChange;
  const onFocusLockChangeRef = useRef(onFocusLockChange);
  onFocusLockChangeRef.current = onFocusLockChange;
  const prevHighlightIdRef = useRef<string | null>(null);
  const prevFocusLockRef = useRef(false);

  const flatRows = useMemo(() => {
    const out: T[] = [...rows];
    for (const group of groups) {
      if (group.expanded) {
        for (const r of group.rows) out.push(r);
      }
    }
    return out;
  }, [rows, groups]);

  const focusedRow = useMemo(
    () => (focusedRowId ? flatRows.find((r) => getRowId(r) === focusedRowId) ?? null : null),
    [flatRows, focusedRowId, getRowId],
  );
  const hoveredRow = useMemo(
    () => (hoveredRowId ? flatRows.find((r) => getRowId(r) === hoveredRowId) ?? null : null),
    [flatRows, hoveredRowId, getRowId],
  );

  useEffect(() => {
    if (focusedRowId && !focusedRow) {
      setFocusedRowId(null);
    }
  }, [focusedRowId, focusedRow]);

  const keyboardFocusedRow = focusMode === "keyboard" ? focusedRow : null;
  const hasFocusLock = focusMode === "keyboard" && (tableHasFocus || focusedRow !== null);
  useEffect(() => {
    if (prevFocusLockRef.current !== hasFocusLock) {
      prevFocusLockRef.current = hasFocusLock;
      onFocusLockChangeRef.current?.(hasFocusLock);
    }
  }, [hasFocusLock]);

  const activeHighlightRow = hoveredRow ?? keyboardFocusedRow;
  const activeHighlightId = activeHighlightRow ? getRowId(activeHighlightRow) : null;
  useEffect(() => {
    if (prevHighlightIdRef.current !== activeHighlightId) {
      prevHighlightIdRef.current = activeHighlightId;
      onRowHoverChangeRef.current?.(activeHighlightRow);
    }
  }, [activeHighlightId, activeHighlightRow]);

  useEffect(() => {
    return () => {
      if (prevFocusLockRef.current) {
        prevFocusLockRef.current = false;
        onFocusLockChangeRef.current?.(false);
      }
      if (prevHighlightIdRef.current !== null) {
        prevHighlightIdRef.current = null;
        onRowHoverChangeRef.current?.(null);
      }
    };
  }, []);

  const focusRowByIndex = useCallback(
    (nextIdx: number) => {
      const el = containerRef.current;
      const target = flatRows[nextIdx];
      if (!el || !target) return;
      const nextId = getRowId(target);
      lastPointerDownAtRef.current = 0;
      setFocusMode("keyboard");
      setFocusedRowId(nextId);
      const rowEl = el.querySelector<HTMLElement>(`tr[data-row-id="${CSS.escape(nextId)}"]`);
      rowEl?.focus({ preventScroll: false });
      rowEl?.scrollIntoView({ block: "nearest" });
    },
    [flatRows, getRowId],
  );

  // Convenience `j`/`k` entry into the table ONLY when focus is not inside any interactive control or dialog.
  // Never listens for `Enter` globally, so controls outside the table are never hijacked.
  useEffect(() => {
    if (!enableKeyboardNav || flatRows.length === 0) return;

    function handleGlobalJK(event: KeyboardEvent) {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.key !== "j" && event.key !== "k") return;
      if (isInteractiveOrDialogActive(event.target)) return;
      const el = containerRef.current;
      if (!el || el.offsetParent === null || el.contains(document.activeElement)) return;
      event.preventDefault();
      focusRowByIndex(event.key === "j" ? 0 : flatRows.length - 1);
    }

    window.addEventListener("keydown", handleGlobalJK);
    return () => window.removeEventListener("keydown", handleGlobalJK);
  }, [enableKeyboardNav, flatRows.length, focusRowByIndex]);

  const handleContainerKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (!enableKeyboardNav || flatRows.length === 0) return;
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const targetEl = event.target as HTMLElement | null;
    if (targetEl && (targetEl.tagName === "INPUT" || targetEl.tagName === "TEXTAREA")) return;

    if (event.key === "Escape") {
      event.preventDefault();
      setFocusedRowId(null);
      if (document.activeElement instanceof HTMLElement && containerRef.current?.contains(document.activeElement)) {
        document.activeElement.blur();
      }
      return;
    }

    if (event.key === "j" || event.key === "k" || event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const delta = event.key === "j" || event.key === "ArrowDown" ? 1 : -1;
      const currentIdx = focusedRowId ? flatRows.findIndex((r) => getRowId(r) === focusedRowId) : -1;
      const nextIdx =
        currentIdx < 0
          ? delta > 0
            ? 0
            : flatRows.length - 1
          : Math.max(0, Math.min(flatRows.length - 1, currentIdx + delta));
      focusRowByIndex(nextIdx);
    }
  };

  const getCellClass = (colIndex: number) => {
    const col = columns[colIndex];
    if (!col) return "";
    return cn(
      colIndex === 0
        ? "pr-3 pl-4 sm:pl-5 lg:pl-6"
        : colIndex === columns.length - 1
          ? "pr-4 pl-3 sm:pr-5 lg:pr-6"
          : "px-3",
      col.align === "right" && "text-right",
      PRIORITY_CLASS[col.priority ?? 0],
      col.widthClass,
    );
  };

  const rovingId = focusedRowId ?? (flatRows[0] ? getRowId(flatRows[0]) : null);

  const renderDataRow = (row: T) => {
    const id = getRowId(row);
    const isKeyboardFocused = id === focusedRowId && focusMode === "keyboard";
    const isExternalHighlighted = highlightedRowId !== null && id === highlightedRowId;
    const isRowEmphasized = isKeyboardFocused || isExternalHighlighted;
    const isRovingTarget = id === rovingId;
    return (
      <Fragment key={id}>
        <tr
          data-row-id={id}
          data-focused={isKeyboardFocused ? "true" : undefined}
          data-highlighted={isExternalHighlighted ? "true" : undefined}
          tabIndex={enableKeyboardNav ? (isRovingTarget ? 0 : -1) : undefined}
          onMouseEnter={() => setHoveredRowId(id)}
          onMouseLeave={() => setHoveredRowId((prev) => (prev === id ? null : prev))}
          onFocus={(event) => {
            setFocusedRowId(id);
            const recentPointer = performance.now() - lastPointerDownAtRef.current < 250;
            if (recentPointer) {
              setFocusMode("pointer");
            } else if (
              event.target === event.currentTarget
              && event.currentTarget.matches(":focus-visible")
            ) {
              setFocusMode("keyboard");
            }
          }}
          onClick={
            onRowClick
              ? (event) => {
                  const target = event.target as HTMLElement | null;
                  if (target?.closest('button, a, input, select, textarea, [role="button"], [role="option"]')) {
                    return;
                  }
                  if (window.getSelection()?.toString().trim()) return;
                  onRowClick(row);
                }
              : undefined
          }
          onKeyDown={(event) => {
            // Only activate the row when real DOM focus is directly on the <tr> itself,
            // never hijacking Enter pressed on nested buttons/links or controls outside the table.
            if (event.key === "Enter" && event.target === event.currentTarget && onRowActivate) {
              event.preventDefault();
              onRowActivate(row);
            }
          }}
          className={cn(
            "group/row outline-none transition-colors hover:bg-surface-subtle/60",
            onRowClick && "cursor-pointer",
            isRowEmphasized && "bg-accent-soft/45",
          )}
        >
          {columns.map((col, idx) => (
            <td key={col.id} className={cn("py-2.5 align-middle", idx === 0 && "relative", getCellClass(idx))}>
              {idx === 0 && isRowEmphasized ? (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-y-1.5 left-0 w-0.5 rounded-full bg-accent"
                />
              ) : null}
              {col.renderCell(row, { isFocused: isKeyboardFocused })}
            </td>
          ))}
        </tr>
        {renderSubRows ? renderSubRows(row, { columns, colSpan: columns.length, getCellClass }) : null}
      </Fragment>
    );
  };

  return (
    <div
      ref={containerRef}
      data-slot="data-table"
      className={cn("overflow-x-auto", className)}
      onPointerDownCapture={() => {
        lastPointerDownAtRef.current = performance.now();
        setFocusMode("pointer");
      }}
      onKeyDownCapture={() => {
        lastPointerDownAtRef.current = 0;
      }}
      onKeyDown={handleContainerKeyDown}
      onFocus={() => setTableHasFocus(true)}
      onBlur={(event) => {
        if (!containerRef.current?.contains(event.relatedTarget as Node | null)) {
          setTableHasFocus(false);
          setFocusedRowId(null);
          setFocusMode("pointer");
        }
      }}
      onMouseEnter={() => onTableHoverChange?.(true)}
      onMouseLeave={() => {
        onTableHoverChange?.(false);
        setHoveredRowId(null);
      }}
    >
      <table className="w-full border-collapse text-left tabular-nums">
        <thead className="border-y border-hairline bg-surface-subtle/75">
          <tr className="text-[0.6875rem] font-semibold tracking-wide text-muted">
            {columns.map((col, idx) => (
              <SortHeader
                key={col.id}
                label={col.label}
                align={col.align}
                sortKey={col.sortKey}
                activeSort={sort}
                onToggleSort={onToggleSort}
                priority={col.priority}
                widthClass={col.widthClass}
                isFirst={idx === 0}
                isLast={idx === columns.length - 1}
              />
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-hairline">
          {rows.map((row) => renderDataRow(row))}
          {groups.map((group) => (
            <Fragment key={group.id}>
              <RowGroup
                colSpan={columns.length}
                title={group.title}
                summary={group.summary}
                expanded={group.expanded}
                onToggle={group.onToggle}
              />
              {group.expanded ? group.rows.map((row) => renderDataRow(row)) : null}
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  );
}
