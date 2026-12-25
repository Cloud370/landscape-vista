import { ArrowUpDown, Lock } from "lucide-react";
import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

interface LiveLockProps {
  isFrozen: boolean;
  manualPaused: boolean;
  pendingReorderCount: number;
  liveLabel: string;
  frozenLabel: string;
  pendingLabel: string;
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
        {hasPending ? (
          <>
            <ArrowUpDown className="size-3 shrink-0" strokeWidth={1.9} aria-hidden="true" />
            <span>{pendingLabel}</span>
          </>
        ) : isFrozen ? (
          <>
            <Lock className="size-3 shrink-0 text-muted" strokeWidth={1.8} aria-hidden="true" />
            <span>{frozenLabel}</span>
          </>
        ) : (
          <>
            <span
              aria-hidden="true"
              className="vista-status-pulse size-1.5 shrink-0 rounded-full bg-healthy"
            />
            <span>{liveLabel}</span>
          </>
        )}
      </button>
    </Tooltip>
  );
}
