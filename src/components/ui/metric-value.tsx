import { ArrowDown, ArrowUp } from "lucide-react";
import { cn, formatCompactBitRate, formatCompactBytes } from "@/lib/utils";

type MetricValueSize = "xs" | "sm" | "xl" | "2xl" | "hero";
type MetricValueTone = "ink" | "muted" | "hint";
type MetricValueWeight = "medium" | "semibold";

const VALUE_SIZE_CLASS: Record<MetricValueSize, string> = {
  xs: "text-xs",
  sm: "text-[0.8125rem]",
  xl: "text-xl leading-none tracking-tight",
  "2xl": "font-mono text-2xl leading-none tracking-tight",
  hero: "text-[1.75rem] leading-none tracking-[-0.025em] @min-[82rem]/workspace:text-[2rem]",
};

const UNIT_SIZE_CLASS: Record<MetricValueSize, string> = {
  xs: "ml-0.5 text-[0.6875rem] font-normal",
  sm: "ml-0.5 text-[0.6875rem] font-normal",
  xl: "ml-1 text-xs font-medium",
  "2xl": "ml-1 text-xs font-medium",
  hero: "ml-1 text-[0.8125rem] font-medium",
};

const TONE_CLASS: Record<MetricValueTone, string> = {
  ink: "text-ink",
  muted: "text-muted",
  hint: "text-hint",
};

interface MetricValueProps {
  value: string;
  unit?: string;
  size?: MetricValueSize;
  tone?: MetricValueTone;
  weight?: MetricValueWeight;
  className?: string;
}

export function MetricValue({
  value,
  unit,
  size = "xs",
  tone = "ink",
  weight = "medium",
  className,
}: MetricValueProps) {
  const ValueTag = size === "xl" || size === "2xl" || size === "hero" ? "strong" : "span";
  return (
    <span
      data-slot="metric-value"
      className={cn("inline-flex items-baseline whitespace-nowrap tabular-nums", className)}
    >
      <ValueTag
        className={cn(
          VALUE_SIZE_CLASS[size],
          TONE_CLASS[tone],
          weight === "semibold" ? "font-semibold" : "font-medium",
        )}
      >
        {value}
      </ValueTag>
      {unit ? <span className={cn(UNIT_SIZE_CLASS[size], "text-hint")}>{unit}</span> : null}
    </span>
  );
}

interface TrafficPairProps {
  download: number | null;
  upload: number | null;
  unitMode?: "bps" | "bytes";
  mutedValue?: boolean;
  emphasizedDirection?: "total" | "download" | "upload";
  className?: string;
}

export function TrafficPair({
  download,
  upload,
  unitMode = "bps",
  mutedValue = false,
  emphasizedDirection,
  className,
}: TrafficPairProps) {
  const format = unitMode === "bytes" ? formatCompactBytes : formatCompactBitRate;
  const dl = format(download);
  const ul = format(upload);
  const dlTone: MetricValueTone = mutedValue
    ? "hint"
    : emphasizedDirection === "upload"
      ? "muted"
      : "ink";
  const ulTone: MetricValueTone = mutedValue
    ? "hint"
    : emphasizedDirection === "download"
      ? "muted"
      : "ink";

  return (
    <span
      data-slot="traffic-pair"
      className={cn("inline-flex items-center gap-2 text-xs text-muted tabular-nums", className)}
    >
      <span className="inline-flex items-center gap-0.5">
        <ArrowDown className="size-3 shrink-0 text-download" strokeWidth={2} aria-hidden="true" />
        <MetricValue
          value={dl.value}
          unit={dl.unit}
          tone={dlTone}
          weight={emphasizedDirection && emphasizedDirection !== "upload" ? "semibold" : "medium"}
        />
      </span>
      <span className="inline-flex items-center gap-0.5">
        <ArrowUp className="size-3 shrink-0 text-upload" strokeWidth={2} aria-hidden="true" />
        <MetricValue
          value={ul.value}
          unit={ul.unit}
          tone={ulTone}
          weight={emphasizedDirection === "upload" ? "semibold" : "medium"}
        />
      </span>
    </span>
  );
}
