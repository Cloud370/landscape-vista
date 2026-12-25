import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

interface FlowChipProps {
  label: string;
  color: string;
  tooltip?: string;
  muted?: boolean;
  onClick?: () => void;
  className?: string;
}

export function FlowChip({
  label,
  color,
  tooltip,
  muted = false,
  onClick,
  className,
}: FlowChipProps) {
  const baseClass = cn(
    "inline-flex max-w-[11rem] shrink-0 items-center gap-1.5 rounded-badge bg-surface-subtle px-2 py-0.5 text-xs font-medium whitespace-nowrap",
    muted ? "text-muted" : "text-ink",
    onClick
      && "cursor-pointer transition-colors hover:bg-accent-soft hover:text-accent focus-visible:outline-2 focus-visible:outline-accent",
    className,
  );

  const inner = (
    <>
      <span
        aria-hidden="true"
        className="size-1.5 shrink-0 rounded-full"
        style={{ backgroundColor: color }}
      />
      <span className="truncate">{label}</span>
    </>
  );

  const node = onClick ? (
    <button
      type="button"
      data-slot="flow-chip"
      onClick={(event) => {
        event.stopPropagation();
        onClick();
      }}
      className={baseClass}
    >
      {inner}
    </button>
  ) : (
    <span data-slot="flow-chip" className={baseClass}>
      {inner}
    </span>
  );

  return tooltip ? <Tooltip content={tooltip}>{node}</Tooltip> : node;
}

interface FlowDotClusterProps {
  colors: readonly string[];
  primaryLabel: string;
  extraCount: number;
  moreLabel: string;
  expanded?: boolean;
  tooltip?: string;
  onClick?: () => void;
  className?: string;
}

export function FlowDotCluster({
  colors,
  primaryLabel,
  extraCount,
  moreLabel,
  expanded,
  tooltip,
  onClick,
  className,
}: FlowDotClusterProps) {
  const visibleDots = colors.slice(0, 4);
  const inner = (
    <>
      <span aria-hidden="true" className="inline-flex shrink-0 items-center -space-x-0.5">
        {visibleDots.map((color, idx) => (
          <span
            key={`${color}-${idx}`}
            className="size-2 rounded-full ring-1 ring-surface"
            style={{ backgroundColor: color }}
          />
        ))}
      </span>
      <span className="max-w-[9rem] truncate">{primaryLabel}</span>
      {extraCount > 0 ? (
        <span className="shrink-0 text-hint">{moreLabel}</span>
      ) : null}
    </>
  );

  const baseClass = cn(
    "inline-flex max-w-full shrink-0 items-center gap-1.5 rounded-badge bg-surface-subtle px-2 py-0.5 text-xs font-medium whitespace-nowrap text-ink",
    onClick
      && "cursor-pointer transition-colors hover:bg-accent-soft hover:text-accent focus-visible:outline-2 focus-visible:outline-accent",
    className,
  );

  const node = onClick ? (
    <button
      type="button"
      data-slot="flow-dot-cluster"
      aria-expanded={expanded}
      onClick={(event) => {
        event.stopPropagation();
        onClick();
      }}
      className={baseClass}
    >
      {inner}
    </button>
  ) : (
    <span data-slot="flow-dot-cluster" className={baseClass}>
      {inner}
    </span>
  );

  return tooltip ? <Tooltip content={tooltip}>{node}</Tooltip> : node;
}
