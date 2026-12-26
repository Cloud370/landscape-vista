import type { ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { ledgerGridRow } from "../ledger-frame";
import type { DataTableGroup } from "./table";

interface DataListProps<T> {
  rows: readonly T[];
  groups?: readonly DataTableGroup<T>[];
  getRowId: (row: T) => string;
  renderItem: (row: T) => ReactNode;
  className?: string;
}

export function DataList<T>({
  rows,
  groups = [],
  getRowId,
  renderItem,
  className,
}: DataListProps<T>) {
  return (
    <div data-slot="data-list" className={cn("border-t border-hairline tabular-nums", className)}>
      {rows.length > 0 ? (
        <ul >
          {rows.map((row) => (
            <li key={getRowId(row)} data-ledger-row="" className={cn(ledgerGridRow, "py-2.5")}>
              {renderItem(row)}
            </li>
          ))}
        </ul>
      ) : null}

      {groups.map((group) => (
        <div
          key={group.id}
          data-slot="row-group"
          className={cn(rows.length > 0 && "border-t border-hairline")}
        >
          <button
            type="button"
            aria-expanded={group.expanded}
            onClick={group.onToggle}
            className="flex w-full cursor-pointer items-center justify-between gap-2 bg-surface-subtle/50 px-4 py-2 text-left text-xs transition-colors hover:bg-surface-subtle focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent sm:px-5"
          >
            <span className="flex min-w-0 items-center gap-1.5 font-medium text-muted">
              <ChevronRight
                className={cn("size-3.5 shrink-0 text-hint transition-transform", group.expanded && "rotate-90")}
                strokeWidth={1.8}
                aria-hidden="true"
              />
              <span className="truncate">{group.title}</span>
            </span>
            {group.summary ? <span className="shrink-0 text-hint tabular-nums">{group.summary}</span> : null}
          </button>

          {group.expanded ? (
            <ul className="border-t border-hairline">
              {group.rows.map((row) => (
                <li key={getRowId(row)} data-ledger-row="" className={cn(ledgerGridRow, "py-2.5")}>
                  {renderItem(row)}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ))}
    </div>
  );
}
