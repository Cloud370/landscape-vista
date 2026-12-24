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
const axisTick = { fill: "var(--vista-text-tertiary)", fontSize: 11, fontFamily: "var(--font-mono)" };
const chartMargin = { top: 8, right: 18, left: 0, bottom: 0 };
const chartCursor = { stroke: "var(--vista-text-secondary)", strokeOpacity: 0.5, strokeDasharray: "3 3" };

function latestPoint({ cx, cy, index, points, stroke }: DotItemDotProps) {
  if (index !== points.length - 1 || cx == null || cy == null) return null;
  return <circle cx={cx} cy={cy} r={3.5} fill={stroke} stroke="var(--vista-surface)" strokeWidth={1.5} />;
}

function MetricTooltip({ active, label, payload }: TooltipContentProps<TooltipValueType, string | number>) {
  if (!active || !payload.length) return null;

  return (
    <div className="space-y-1.5 rounded-control border border-hairline glass-surface px-3 py-2 text-xs shadow-float">
      <p className="font-mono text-muted">{label}</p>
      {payload.map(({ dataKey, value, name, color }) =>
        typeof value === "number" ? (
          <div key={String(dataKey)} className="flex items-center gap-1.5">
            <svg width="8" height="8" aria-hidden="true">
              <circle cx="4" cy="4" r="3" fill={color} />
            </svg>
            <span className="text-muted">{name}</span>
            <span className="ml-auto pl-3 font-mono font-medium text-ink tabular-nums">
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
    <div className="mt-3 h-[clamp(8rem,17.5dvh,12rem)] w-full tabular-nums sm:h-[clamp(8rem,calc(33dvh-8rem),20rem)] md:short:mt-2 md:short:h-[clamp(7rem,calc(40dvh-9rem),10rem)] @min-[65rem]/workspace:h-32 @min-[65rem]/workspace:grow">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart
          data={series}
          syncId="overview-traffic"
          margin={capture ? { ...chartMargin, right: 32 } : chartMargin}
        >
          <defs>
            <linearGradient id="vista-dl-fill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--vista-download)" stopOpacity={0.14} />
              <stop offset="100%" stopColor="var(--vista-download)" stopOpacity={0} />
            </linearGradient>
            <linearGradient id="vista-ul-fill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--vista-upload)" stopOpacity={0.14} />
              <stop offset="100%" stopColor="var(--vista-upload)" stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid
            strokeDasharray="3 4"
            stroke="var(--vista-hairline)"
            vertical={false}
          />
          <XAxis
            dataKey="timeLabel"
            interval="preserveStartEnd"
            minTickGap={20}
            tickMargin={8}
            height={28}
            tick={axisTick}
            axisLine={false}
            tickLine={false}
          />
          <YAxis
            tickFormatter={capture ? (n: number) => n === 0 ? "0" : formatBitRateInline(n * 1_000_000) : undefined}
            width={capture ? 88 : 40}
            tick={axisTick}
            axisLine={false}
            tickLine={false}
          />
          <RechartsTooltip content={MetricTooltip} cursor={chartCursor} isAnimationActive={false} />
          <Area
            type="monotone"
            dataKey="downloadMbps"
            name={t("overview.download")}
            stroke="var(--vista-download)"
            strokeWidth={2}
            dot={latestPoint}
            fill="url(#vista-dl-fill)"
            isAnimationActive={false}
          />
          <Area
            type="monotone"
            dataKey="uploadMbps"
            name={t("overview.upload")}
            stroke="var(--vista-upload)"
            strokeWidth={1.75}
            dot={latestPoint}
            fill="url(#vista-ul-fill)"
            isAnimationActive={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

export function LatencyPlot({ series, latencyLabel }: { series: Series; latencyLabel: string }) {
  const latencyStroke = "var(--vista-latency)";
  return (
    <div className="mt-2 h-[clamp(5rem,8.5dvh,8rem)] @min-[65rem]/workspace:h-[clamp(5rem,calc(14dvh-3rem),10rem)] w-full tabular-nums md:short:mt-1">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart
          data={series}
          syncId="overview-traffic"
          margin={chartMargin}
        >
          <defs>
            <linearGradient id="vista-lat-fill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={latencyStroke} stopOpacity={0.11} />
              <stop offset="100%" stopColor={latencyStroke} stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid
            strokeDasharray="3 4"
            stroke="var(--vista-hairline)"
            vertical={false}
          />
          <XAxis
            dataKey="timeLabel"
            interval="preserveStartEnd"
            minTickGap={20}
            tickMargin={8}
            height={28}
            tick={axisTick}
            axisLine={false}
            tickLine={false}
          />
          <YAxis
            width={36}
            tickCount={3}
            allowDecimals={false}
            tick={axisTick}
            axisLine={false}
            tickLine={false}
          />
          <RechartsTooltip content={MetricTooltip} cursor={chartCursor} isAnimationActive={false} />
          <Area
            type="monotone"
            dataKey="latencyMs"
            name={latencyLabel}
            stroke={latencyStroke}
            strokeWidth={1.6}
            dot={latestPoint}
            fill="url(#vista-lat-fill)"
            connectNulls={false}
            isAnimationActive={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
