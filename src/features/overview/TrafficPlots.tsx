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
import { cn, formatBitRateInline, formatLatency } from "@/lib/utils";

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

function niceScaleTicks(maxVal: number, steps = 4): number[] {
  const safeMax = Math.max(maxVal, 1e-3);
  const rawStep = safeMax / steps;
  const mag = 10 ** Math.floor(Math.log10(rawStep));
  const norm = rawStep / mag;
  const nice = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10;
  const step = nice * mag;
  return Array.from({ length: steps + 1 }, (_, i) => Number((i * step).toPrecision(6)));
}

export function ThroughputPlot({
  series,
  capture,
  hideXAxis = false,
  tall = false,
}: {
  series: Series;
  capture: boolean;
  hideXAxis?: boolean;
  tall?: boolean;
}) {
  const { t } = useTranslation();
  const maxMbps = series.reduce(
    (max, point) => Math.max(max, point.downloadMbps ?? 0, point.uploadMbps ?? 0),
    0,
  );
  const useKbps = capture && maxMbps < 1;
  const scaleMax = useKbps ? Math.max(maxMbps * 1000, 10) : Math.max(maxMbps, 1);
  const displayTicks = niceScaleTicks(scaleMax, 4);
  const dataTicks = useKbps ? displayTicks.map((v) => v / 1000) : displayTicks;
  const topVal = dataTicks[dataTicks.length - 1] ?? 1;

  return (
    <div className={cn("mt-2 w-full tabular-nums", tall ? "h-44 sm:h-[11rem]" : "h-32 sm:h-[7.75rem]")}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart
          data={series}
          syncId="overview-traffic"
          margin={capture ? { ...chartMargin, right: 20 } : chartMargin}
        >
          <defs>
            <linearGradient id="vista-dl-fill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--vista-download)" stopOpacity={0.22} />
              <stop offset="100%" stopColor="var(--vista-download)" stopOpacity={0.01} />
            </linearGradient>
            <linearGradient id="vista-ul-fill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--vista-upload)" stopOpacity={0.18} />
              <stop offset="100%" stopColor="var(--vista-upload)" stopOpacity={0.01} />
            </linearGradient>
          </defs>
          <CartesianGrid
            strokeDasharray="2 4"
            stroke="var(--vista-hairline)"
            strokeOpacity={0.75}
            vertical={false}
          />
          <XAxis
            dataKey="timeLabel"
            hide={hideXAxis}
            interval="preserveStartEnd"
            minTickGap={24}
            tickMargin={6}
            height={hideXAxis ? 0 : 22}
            tick={axisTick}
            axisLine={false}
            tickLine={false}
          />
          <YAxis
            domain={[0, topVal]}
            ticks={dataTicks}
            tickFormatter={(n: number) => {
              if (n === 0) return "0";
              const shown = useKbps ? Math.round(n * 1000) : n;
              const num = Number.isInteger(shown) ? `${shown}` : shown.toFixed(1);
              if (Math.abs(n - topVal) < 1e-6) {
                return `${num}\u00A0${useKbps ? "Kbps" : "Mbps"}`;
              }
              return num;
            }}
            width={62}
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
            connectNulls={false}
            isAnimationActive={false}
          />
          <Area
            type="monotone"
            dataKey="uploadMbps"
            name={t("overview.upload")}
            stroke="var(--vista-upload)"
            strokeWidth={1.85}
            dot={latestPoint}
            fill="url(#vista-ul-fill)"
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
  const gradientId = elevated ? "vista-lat-warn-fill" : "vista-lat-fill";
  const maxMs = series.reduce((max, point) => Math.max(max, point.latencyMs ?? 0), 0);
  const latTicks = niceScaleTicks(Math.max(maxMs, 10), 2);
  const topMs = latTicks[latTicks.length - 1] ?? 10;

  return (
    <div className="mt-1 h-16 w-full tabular-nums">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart
          data={series}
          syncId="overview-traffic"
          margin={chartMargin}
        >
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={stroke} stopOpacity={0.2} />
              <stop offset="100%" stopColor={stroke} stopOpacity={0.01} />
            </linearGradient>
          </defs>
          <CartesianGrid
            strokeDasharray="2 4"
            stroke="var(--vista-hairline)"
            strokeOpacity={0.75}
            vertical={false}
          />
          <XAxis
            dataKey="timeLabel"
            interval="preserveStartEnd"
            minTickGap={24}
            tickMargin={5}
            height={20}
            tick={axisTick}
            axisLine={false}
            tickLine={false}
          />
          <YAxis
            domain={[0, topMs]}
            ticks={latTicks}
            tickFormatter={(n: number) => {
              if (n === 0) return "0";
              const num = `${Math.round(n)}`;
              return Math.abs(n - topMs) < 1e-6 ? `${num}\u00A0ms` : num;
            }}
            width={62}
            tick={axisTick}
            axisLine={false}
            tickLine={false}
          />
          <RechartsTooltip content={MetricTooltip} cursor={chartCursor} isAnimationActive={false} />
          <Area
            type="monotone"
            dataKey="latencyMs"
            name={latencyLabel}
            stroke={stroke}
            strokeWidth={1.75}
            dot={latestPoint}
            fill={`url(#${gradientId})`}
            connectNulls={false}
            isAnimationActive={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
