import type { ReactNode } from "react";
import { X } from "lucide-react";
import type { ActiveCondition } from "@/lib/domain/collection";
import { cn } from "@/lib/utils";

interface ActiveFilterBarProps {
  conditions: readonly ActiveCondition[];
  resultSummary: string;
  clearAllLabel: string;
  removeLabel: (conditionLabel: string) => string;
  extraActions?: ReactNode;
  onRemove: (conditionId: string) => void;
  onClearAll: () => void;
  className?: string;
}

export function ActiveFilterBar({
  conditions,
  resultSummary,
  clearAllLabel,
  removeLabel,
  extraActions,
  onRemove,
  onClearAll,
  className,
}: ActiveFilterBarProps) {
  // Occupy zero height when no filter conditions are active.
  if (conditions.length === 0) return null;

  return (
    <div
      data-slot="active-filter-bar"
      className={cn(
        "flex flex-wrap items-center justify-between gap-2 rounded-control bg-surface-subtle/50 px-2.5 py-1.5",
        className,
      )}
    >
      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
        {conditions.map((cond) => {
          const text = cond.valueLabel ? `${cond.label}: ${cond.valueLabel}` : cond.label;
          return (
            <span
              key={cond.id}
              data-slot="active-filter-chip"
              className="inline-flex max-w-[16rem] items-center gap-1 rounded-badge border border-accent/25 bg-accent-soft px-2 py-0.5 text-xs font-medium text-accent"
            >
              <span className="truncate">{text}</span>
              <button
                type="button"
                aria-label={removeLabel(text)}
                onClick={() => onRemove(cond.id)}
                className="inline-flex size-4 shrink-0 cursor-pointer items-center justify-center rounded-full transition-colors hover:bg-accent/15 focus-visible:outline-2 focus-visible:outline-accent"
              >
                <X className="size-3" strokeWidth={2} aria-hidden="true" />
              </button>
            </span>
          );
        })}
        {extraActions}
      </div>

      <div className="flex shrink-0 items-center gap-2 text-xs tabular-nums">
        <button
          type="button"
          onClick={onClearAll}
          className="cursor-pointer font-medium text-muted transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-accent"
        >
          {clearAllLabel}
        </button>
        <span aria-hidden="true" className="text-hairline">·</span>
        <span className="text-hint">{resultSummary}</span>
      </div>
    </div>
  );
}
