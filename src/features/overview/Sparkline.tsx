import { Curve } from "recharts";
import { cn } from "@/lib/utils";

interface SparklineProps {
  points: readonly number[];
  className: string;
}

export function Sparkline({ points, className }: SparklineProps) {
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
      viewBox="0 0 204 54"
      preserveAspectRatio="none"
      className={cn("overflow-visible", className)}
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
