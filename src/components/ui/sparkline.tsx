import { Curve } from "recharts";
import { cn } from "@/lib/utils";

type SparklineVariant = "mini" | "area" | "bars";
type SparklineTone = "accent" | "latency";
type SparklineSize = "sm" | "md";

const TONE_CLASS: Record<SparklineTone, string> = {
  accent: "text-accent",
  latency: "text-[color:var(--vista-latency)]",
};

const SIZE_CLASS: Record<SparklineSize, string> = {
  sm: "h-[22px] w-[62px] shrink-0",
  md: "h-6 w-24 shrink-0",
};

const BAR_SLOTS = 12;

interface SparklineProps {
  points: readonly number[];
  variant?: SparklineVariant;
  tone?: SparklineTone;
  size?: SparklineSize;
  className?: string;
}

export function Sparkline({
  points,
  variant = "mini",
  tone = "accent",
  size = variant === "area" ? "md" : "sm",
  className,
}: SparklineProps) {
  if (variant === "bars") {
    const width = 62;
    const height = 22;
    const barW = 3.2;
    const gap = 2;
    const step = barW + gap;
    const baselineY = 20;
    const maxBarH = 17;
    const recent = points.slice(-BAR_SLOTS);
    const padCount = BAR_SLOTS - recent.length;
    const max = Math.max(...recent, 1);

    return (
      <svg
        data-slot="sparkline"
        viewBox={`0 0 ${width} ${height}`}
        className={cn(SIZE_CLASS[size], TONE_CLASS[tone], className)}
        aria-hidden="true"
      >
        <line
          x1="0"
          y1={baselineY + 1}
          x2={width}
          y2={baselineY + 1}
          stroke="var(--vista-hairline)"
          strokeWidth="1"
        />
        {Array.from({ length: BAR_SLOTS }, (_, slotIdx) => {
          const x = slotIdx * step + 0.8;
          if (slotIdx < padCount) {
            return (
              <rect
                key={slotIdx}
                x={x}
                y={baselineY - 2}
                width={barW}
                height={2}
                rx={1}
                fill="currentColor"
                fillOpacity={0.14}
              />
            );
          }
          const sampleIdx = slotIdx - padCount;
          const val = recent[sampleIdx] ?? 0;
          const isLatest = sampleIdx === recent.length - 1;
          const ratio = val > 0 ? Math.max(0.18, Math.sqrt(val / max)) : 0;
          const barH = val > 0 ? Math.max(3, Math.round(ratio * maxBarH * 10) / 10) : 2;
          const opacity = val <= 0
            ? 0.2
            : isLatest
              ? 0.95
              : 0.36 + (sampleIdx / Math.max(1, recent.length - 1)) * 0.44;
          return (
            <rect
              key={slotIdx}
              x={x}
              y={baselineY - barH}
              width={barW}
              height={barH}
              rx={1.4}
              fill="currentColor"
              fillOpacity={Number(opacity.toFixed(2))}
            />
          );
        })}
      </svg>
    );
  }

  if (variant === "area") {
    if (points.length < 2) return null;
    const min = Math.min(...points);
    const max = Math.max(...points);
    const span = Math.max(12, max - min);
    const baseline = Math.max(0, min - (span - (max - min)) / 2);
    const line = points.map((point, i) => {
      const x = (i / (points.length - 1)) * 200;
      const y = 48 - ((point - baseline) / span) * 42;
      return { x, y };
    });

    return (
      <svg
        data-slot="sparkline"
        viewBox="0 0 204 54"
        preserveAspectRatio="none"
        className={cn("overflow-visible", SIZE_CLASS[size], TONE_CLASS[tone], className)}
        aria-hidden="true"
      >
        <Curve type="linear" points={line} baseLine={54} fill="currentColor" fillOpacity={0.08} stroke="none" />
        <Curve
          type="linear"
          points={line}
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
        />
        <path
          d={`M200 ${line.at(-1)?.y}h0.01`}
          stroke="currentColor"
          strokeLinecap="round"
          strokeWidth="4.5"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
    );
  }

  const width = 60;
  const height = 20;
  if (points.length === 0) {
    return <span data-slot="sparkline" aria-hidden="true" className={cn("block", SIZE_CLASS[size], className)} />;
  }
  if (points.length === 1) {
    return (
      <svg
        data-slot="sparkline"
        viewBox={`0 0 ${width} ${height}`}
        className={cn(SIZE_CLASS[size], TONE_CLASS[tone], className)}
        aria-hidden="true"
      >
        <line
          x1="2"
          y1="10"
          x2="54"
          y2="10"
          stroke="currentColor"
          strokeOpacity="0.28"
          strokeWidth="1.25"
          strokeDasharray="2 3"
        />
        <circle cx="56" cy="10" r="2.25" fill="currentColor" />
      </svg>
    );
  }

  const min = Math.min(...points);
  const max = Math.max(...points);
  const span = Math.max(max - min, max * 0.25, 1);
  const padX = 2;
  const padY = 3;
  const innerW = width - padX * 2;
  const innerH = height - padY * 2;

  const coords = points.map((val, idx) => {
    const x = padX + (idx / (points.length - 1)) * innerW;
    const y = padY + innerH - ((val - min) / span) * innerH;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  const lastCoord = coords[coords.length - 1]!.split(",");

  return (
    <svg
      data-slot="sparkline"
      viewBox={`0 0 ${width} ${height}`}
      className={cn("overflow-visible", SIZE_CLASS[size], TONE_CLASS[tone], className)}
      aria-hidden="true"
    >
      <polyline
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={coords.join(" ")}
      />
      <circle cx={lastCoord[0]} cy={lastCoord[1]} r="2" fill="currentColor" />
    </svg>
  );
}
