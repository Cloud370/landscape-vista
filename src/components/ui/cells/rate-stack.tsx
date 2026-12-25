import { ArrowDown, ArrowUp } from "lucide-react";
import { MetricValue } from "@/components/ui/metric-value";
import type { TrafficDirection, TrafficUnitMode } from "@/lib/domain/watershed";
import { cn, formatCompactBitRate, formatCompactBytes } from "@/lib/utils";

interface RateStackProps {
  download: number | null;
  upload: number | null;
  unitMode: TrafficUnitMode;
  direction?: TrafficDirection;
  layout?: "inline" | "stacked";
  /** Live row with 0 bps right now but >= 1 active connection renders a quiet "Silent" state instead of "--". */
  silent?: boolean;
  silentLabel?: string;
  className?: string;
}

export function RateStack({
  download,
  upload,
  unitMode,
  direction = "total",
  layout = "inline",
  silent = false,
  silentLabel,
  className,
}: RateStackProps) {
  if (silent && silentLabel) {
    return (
      <span
        data-slot="rate-stack"
        data-state="silent"
        className={cn("inline-flex items-center text-xs whitespace-nowrap text-hint", className)}
      >
        {silentLabel}
      </span>
    );
  }

  const format = unitMode === "bytes" ? formatCompactBytes : formatCompactBitRate;
  const dl = format(download);
  const ul = format(upload);
  const dlEmphasized = direction === "download" || direction === "total";
  const ulEmphasized = direction === "upload";

  if (layout === "stacked") {
    return (
      <div
        data-slot="rate-stack"
        className={cn("inline-flex flex-col items-end gap-0.5 tabular-nums", className)}
      >
        <span className="inline-flex items-center gap-0.5">
          <ArrowDown className="size-3 shrink-0 text-download" strokeWidth={2} aria-hidden="true" />
          <MetricValue
            value={dl.value}
            unit={dl.unit}
            tone={dlEmphasized ? "ink" : "muted"}
            weight={dlEmphasized ? "semibold" : "medium"}
          />
        </span>
        <span className="inline-flex items-center gap-0.5">
          <ArrowUp className="size-3 shrink-0 text-upload" strokeWidth={2} aria-hidden="true" />
          <MetricValue
            value={ul.value}
            unit={ul.unit}
            tone={ulEmphasized ? "ink" : "muted"}
            weight={ulEmphasized ? "semibold" : "medium"}
          />
        </span>
      </div>
    );
  }

  return (
    <span
      data-slot="rate-stack"
      className={cn("inline-flex items-center gap-2 text-xs whitespace-nowrap text-muted tabular-nums", className)}
    >
      <span className="inline-flex items-center gap-0.5">
        <ArrowDown className="size-3 shrink-0 text-download" strokeWidth={2} aria-hidden="true" />
        <MetricValue
          value={dl.value}
          unit={dl.unit}
          tone={dlEmphasized ? "ink" : "muted"}
          weight={dlEmphasized ? "semibold" : "medium"}
        />
      </span>
      <span className="inline-flex items-center gap-0.5">
        <ArrowUp className="size-3 shrink-0 text-upload" strokeWidth={2} aria-hidden="true" />
        <MetricValue
          value={ul.value}
          unit={ul.unit}
          tone={ulEmphasized ? "ink" : "muted"}
          weight={ulEmphasized ? "semibold" : "medium"}
        />
      </span>
    </span>
  );
}
