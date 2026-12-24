import { useId } from "react";
import { Curve } from "recharts";
import { cn } from "@/lib/utils";

interface SparklineProps {
  points: readonly number[];
  className: string;
}

export function Sparkline({ points, className }: SparklineProps) {
  const fillId = useId();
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
      <defs>
        <linearGradient id={fillId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="currentColor" stopOpacity="0.17" />
          <stop offset="1" stopColor="currentColor" stopOpacity="0" />
        </linearGradient>
      </defs>
      <Curve type="monotoneX" points={line} baseLine={54} fill={`url(#${fillId})`} stroke="none" />
      <Curve
        type="monotoneX"
        points={line}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
      <path
        d={`M200 ${line.at(-1)?.y}h0.01`}
        stroke="currentColor"
        strokeLinecap="round"
        strokeWidth="5"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}
