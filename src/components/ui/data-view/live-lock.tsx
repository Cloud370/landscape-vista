import { ArrowUpDown, Lock } from "lucide-react";
import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

interface LiveLockProps {
  isFrozen: boolean;
  manualPaused: boolean;
  pendingReorderCount: number;
  liveLabel: string;
  frozenLabel: string;
  pendingLabel: (displayCount: string) => string;
  tooltip: string;
  onToggleManual: () => void;
  onApplyOrder: () => void;
  className?: string;
}

export function LiveLock({
  isFrozen,
  manualPaused,
  pendingReorderCount,
  liveLabel,
  frozenLabel,
  pendingLabel,
  tooltip,
  onToggleManual,
  onApplyOrder,
  className,
}: LiveLockProps) {
  const hasPending = isFrozen && pendingReorderCount > 0;
  const state = hasPending ? "pending" : isFrozen ? "frozen" : "live";
  const count = pendingReorderCount > 99 ? "99+" : String(pendingReorderCount);
  const labels = {
    live: liveLabel,
    frozen: frozenLabel,
    pending: pendingLabel(count),
  };
  const icons = {
    live: <span className="vista-status-pulse size-1.5 rounded-full bg-healthy" />,
    frozen: <Lock className="size-3 text-muted" strokeWidth={1.8} />,
    pending: <ArrowUpDown className="size-3" strokeWidth={1.9} />,
  };

  const handleClick = () => {
    if (hasPending) {
      onApplyOrder();
    } else {
      onToggleManual();
    }
  };

  return (
    <Tooltip content={tooltip}>
      <button
        type="button"
        data-slot="live-lock"
        data-state={state}
        aria-pressed={manualPaused}
        aria-label={labels[state]}
        onClick={handleClick}
        className={cn(
          "inline-flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-control border px-2 text-xs font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-accent tabular-nums",
          hasPending
            ? "border-accent/30 bg-accent-soft text-accent hover:bg-accent/15"
            : isFrozen
              ? "border-hairline bg-surface-subtle text-ink hover:bg-hairline/60"
              : "border-hairline bg-surface text-muted hover:bg-surface-subtle hover:text-ink",
          className,
        )}
      >
        <span aria-hidden="true" className="inline-grid items-center">
          {(["live", "frozen", "pending"] as const).map((item) => (
            <span
              key={item}
              className={cn(
                "col-start-1 row-start-1 inline-flex items-center justify-center gap-1.5",
                state !== item && "invisible pointer-events-none",
              )}
            >
              <span className="inline-flex size-3 shrink-0 items-center justify-center">{icons[item]}</span>
              <span className="inline-grid items-center">
                <span className="col-start-1 row-start-1">{labels[item]}</span>
                {item === "pending" && (
                  <span className="invisible col-start-1 row-start-1">{pendingLabel("99+")}</span>
                )}
              </span>
            </span>
          ))}
        </span>
      </button>
    </Tooltip>
  );
}
