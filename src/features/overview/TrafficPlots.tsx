import { useTranslation } from "react-i18next";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip as RechartsTooltip,
  XAxis,
  YAxis,
  type DotItemDotProps,
  type TooltipContentProps,
  type TooltipValueType,
} from "recharts";
import type { TrafficWindowData } from "@/lib/domain/overview";
import { formatBitRateInline, formatLatency } from "@/lib/utils";

type Series = TrafficWindowData["all"];
const axisTick = { fill: "var(--vista-text-tertiary)", fontSize: 12, fontFamily: "var(--font-sans)" };
const chartMargin = { top: 8, right: 16, left: 0, bottom: 0 };
const chartCursor = { stroke: "var(--vista-text-secondary)", strokeOpacity: 0.45, strokeDasharray: "3 3" };

function latestPoint({ cx, cy, index, points, stroke }: DotItemDotProps) {
  if (index !== points.length - 1 || cx == null || cy == null) return null;
  return <circle cx={cx} cy={cy} r={3} fill={stroke} stroke="var(--vista-surface)" strokeWidth={1.5} />;
}

function MetricTooltip({ active, label, payload }: TooltipContentProps<TooltipValueType, string | number>) {
  if (!active || !payload.length) return null;

  return (
    <div className="space-y-1.5 rounded-control border border-hairline glass-surface px-3 py-2 text-xs shadow-float tabular-nums">
      <p className="font-medium text-muted">{label}</p>
      {payload.map(({ dataKey, value, name, color }) =>
        typeof value === "number" ? (
          <div key={String(dataKey)} className="flex items-center gap-1.5">
            <svg width="8" height="8" aria-hidden="true">
              <circle cx="4" cy="4" r="3" fill={color} />
            </svg>
            <span className="text-muted">{name}</span>
            <span className="ml-auto pl-3 font-medium text-ink">
              {dataKey === "latencyMs" ? formatLatency(value) : formatBitRateInline(value * 1_000_000)}
            </span>
          </div>
        ) : null,
      )}
    </div>
  );
}

export function ThroughputPlot({ series, capture }: { series: Series; capture: boolean }) {
  const { t } = useTranslation();
  return (
    <div className="mt-2.5 h-36 w-full tabular-nums sm:h-40">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart
          data={series}
          syncId="overview-traffic"
          margin={capture ? { ...chartMargin, right: 28 } : chartMargin}
        >
          <CartesianGrid
            strokeDasharray="2 4"
            stroke="var(--vista-hairline)"
            strokeOpacity={0.7}
            vertical={false}
          />
          <XAxis
            dataKey="timeLabel"
            interval="preserveStartEnd"
            minTickGap={24}
            tickMargin={8}
            height={28}
            tick={axisTick}
            axisLine={false}
            tickLine={false}
          />
          <YAxis
            tickFormatter={capture ? (n: number) => (n === 0 ? "0" : formatBitRateInline(n * 1_000_000)) : undefined}
            width={capture ? 88 : 42}
            tick={axisTick}
            axisLine={false}
            tickLine={false}
          />
          <RechartsTooltip content={MetricTooltip} cursor={chartCursor} isAnimationActive={false} />
          <Area
            type="linear"
            dataKey="downloadMbps"
            name={t("overview.download")}
            stroke="var(--vista-download)"
            strokeWidth={2}
            dot={latestPoint}
            fill="var(--vista-download)"
            fillOpacity={0.08}
            connectNulls={false}
            isAnimationActive={false}
          />
          <Area
            type="linear"
            dataKey="uploadMbps"
            name={t("overview.upload")}
            stroke="var(--vista-upload)"
            strokeWidth={1.75}
            dot={latestPoint}
            fill="var(--vista-upload)"
            fillOpacity={0.07}
            connectNulls={false}
            isAnimationActive={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

export function LatencyPlot({ series, latencyLabel, elevated }: {
  series: Series;
  latencyLabel: string;
  elevated?: boolean;
}) {
  const stroke = elevated ? "var(--vista-warn)" : "var(--vista-latency)";
  return (
    <div className="mt-1.5 h-[4.5rem] w-full tabular-nums sm:h-20">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart
          data={series}
          syncId="overview-traffic"
          margin={chartMargin}
        >
          <CartesianGrid
            strokeDasharray="2 4"
            stroke="var(--vista-hairline)"
            strokeOpacity={0.7}
            vertical={false}
          />
          <XAxis
            dataKey="timeLabel"
            interval="preserveStartEnd"
            minTickGap={24}
            tickMargin={8}
            height={26}
            tick={axisTick}
            axisLine={false}
            tickLine={false}
          />
          <YAxis
            width={42}
            tickCount={3}
            allowDecimals={false}
            tick={axisTick}
            axisLine={false}
            tickLine={false}
          />
          <RechartsTooltip content={MetricTooltip} cursor={chartCursor} isAnimationActive={false} />
          <Area
            type="linear"
            dataKey="latencyMs"
            name={latencyLabel}
            stroke={stroke}
            strokeWidth={1.5}
            dot={latestPoint}
            fill={stroke}
            fillOpacity={0.07}
            connectNulls={false}
            isAnimationActive={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
