import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceDot,
  ResponsiveContainer,
  Tooltip as RechartsTooltip,
  XAxis,
  YAxis,
  type TooltipContentProps,
  type TooltipValueType,
} from "recharts";
import type { TrafficWindowData } from "@/lib/domain/overview";
import {
  niceScaleTicks,
  stepYAxisHysteresis,
  type YAxisHysteresisState,
} from "@/lib/domain/overview-smoothing";
import { cn, formatBitRateInline, formatLatency } from "@/lib/utils";

type Series = TrafficWindowData["all"];
const axisTick = { fill: "var(--vista-text-tertiary)", fontSize: 12, fontFamily: "var(--font-sans)" };
const chartMargin = { top: 8, right: 16, left: 0, bottom: 0 };
const chartCursor = { stroke: "var(--vista-text-secondary)", strokeOpacity: 0.45, strokeDasharray: "3 3" };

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

interface AxisTrack {
  resetKey: string;
  seriesRef: Series | null;
  hysteresis: YAxisHysteresisState | null;
  ticks: number[];
  ceiling: number;
}

function useHysteresisAxis(
  series: Series,
  dataMax: number,
  resetKey: string,
  steps: number,
  minCeiling: number,
) {
  const [track, setTrack] = useState<AxisTrack>(() => {
    const initial = stepYAxisHysteresis(null, dataMax, { steps, minCeiling });
    return { resetKey, seriesRef: series, hysteresis: initial.state, ticks: initial.ticks, ceiling: initial.ceiling };
  });

  if (track.resetKey !== resetKey) {
    const fresh = stepYAxisHysteresis(null, dataMax, { steps, minCeiling });
    const next: AxisTrack = {
      resetKey,
      seriesRef: series,
      hysteresis: fresh.state,
      ticks: fresh.ticks,
      ceiling: fresh.ceiling,
    };
    setTrack(next);
    return next;
  }

  if (track.seriesRef !== series) {
    const stepped = stepYAxisHysteresis(track.hysteresis, dataMax, { steps, minCeiling });
    const next: AxisTrack = {
      resetKey,
      seriesRef: series,
      hysteresis: stepped.state,
      ticks: stepped.ticks,
      ceiling: stepped.ceiling,
    };
    setTrack(next);
    return next;
  }

  return track;
}

function formatAxisLabel(n: number, topVal: number, useKbps: boolean) {
  if (n === 0) return "0";
  const shown = useKbps ? Math.round(n * 1000) : n;
  const num = Number.isInteger(shown) ? `${shown}` : shown.toFixed(1);
  if (Math.abs(n - topVal) < 1e-6) {
    return `${num}\u00A0${useKbps ? "Kbps" : "Mbps"}`;
  }
  return num;
}

function SingleSampleThroughput({
  point,
  useKbps,
  ticks,
  topVal,
  tall,
}: {
  point: Series[number];
  useKbps: boolean;
  ticks: number[];
  topVal: number;
  tall: boolean;
}) {
  const { t } = useTranslation();
  const dl = point.downloadMbps ?? 0;
  const ul = point.uploadMbps ?? 0;
  const dlY = Math.max(8, Math.min(92, 92 - (dl / Math.max(topVal, 1e-6)) * 84));
  const ulY = Math.max(8, Math.min(92, 92 - (ul / Math.max(topVal, 1e-6)) * 84));
  const reversedTicks = [...ticks].reverse();
  const dlText = formatBitRateInline(point.downloadMbps === null ? null : point.downloadMbps * 1_000_000);
  const ulText = formatBitRateInline(point.uploadMbps === null ? null : point.uploadMbps * 1_000_000);

  return (
    <div className="mt-2 w-full tabular-nums">
      <div className={cn("relative flex w-full", tall ? "h-44 sm:h-[11rem]" : "h-32 sm:h-[7.75rem]")}>
        {/* Y-axis ticks */}
        <div className="flex w-[62px] shrink-0 flex-col justify-between pr-2 pb-5 text-right text-xs text-hint">
          {reversedTicks.map((tick) => (
            <span key={tick} className="leading-none">
              {formatAxisLabel(tick, topVal, useKbps)}
            </span>
          ))}
        </div>

        {/* Fixed 5-minute plot area with grid and far-right anchor point */}
        <div className="relative min-w-0 flex-1 pb-5">
          <svg
            viewBox="0 0 400 100"
            preserveAspectRatio="none"
            className="block size-full overflow-visible"
            aria-hidden="true"
          >
            {reversedTicks.map((tick, idx) => {
              const y = 8 + (idx / Math.max(1, reversedTicks.length - 1)) * 84;
              return (
                <line
                  key={tick}
                  x1="0"
                  y1={y}
                  x2="392"
                  y2={y}
                  stroke="var(--vista-hairline)"
                  strokeOpacity="0.75"
                  strokeDasharray="2 4"
                  vectorEffect="non-scaling-stroke"
                />
              );
            })}
            {point.uploadMbps !== null ? (
              <line
                x1="0"
                y1={ulY}
                x2="392"
                y2={ulY}
                stroke="var(--vista-upload)"
                strokeOpacity="0.25"
                strokeWidth="1.5"
                strokeDasharray="3 4"
                vectorEffect="non-scaling-stroke"
              />
            ) : null}
            {point.downloadMbps !== null ? (
              <line
                x1="0"
                y1={dlY}
                x2="392"
                y2={dlY}
                stroke="var(--vista-download)"
                strokeOpacity="0.25"
                strokeWidth="1.75"
                strokeDasharray="3 4"
                vectorEffect="non-scaling-stroke"
              />
            ) : null}
          </svg>

          {/* Unstretched 6px anchor dots + current value badge at far right */}
          {point.uploadMbps !== null ? (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute right-2 size-1.5 -translate-y-1/2 rounded-full bg-upload ring-2 ring-surface"
              style={{ top: `calc(${ulY}% - 0.625rem)` }}
            />
          ) : null}
          {point.downloadMbps !== null ? (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute right-2 size-1.5 -translate-y-1/2 rounded-full bg-download ring-2 ring-surface"
              style={{ top: `calc(${dlY}% - 0.625rem)` }}
            />
          ) : null}

          <span className="pointer-events-none absolute top-1.5 right-3 rounded-[6px] border border-hairline bg-surface/95 px-2 py-0.5 text-xs font-medium text-ink shadow-control">
            ↓ {dlText} · ↑ {ulText}
          </span>

          {/* Fixed 5-minute X-axis labels */}
          <div className="absolute inset-x-0 bottom-0 flex items-center justify-between text-xs text-hint">
            <span>-5:00</span>
            <span>-3:45</span>
            <span>-2:30</span>
            <span>-1:15</span>
            <span>{point.timeLabel}</span>
          </div>
        </div>
      </div>

      <p className="mt-1 text-right text-xs text-hint">
        {t("overview.collecting", { elapsed: "0:05" })}
      </p>
    </div>
  );
}

export function ThroughputPlot({
  series,
  capture,
  resetKey = "default",
  hideXAxis = false,
  tall = false,
}: {
  series: Series;
  capture: boolean;
  resetKey?: string;
  hideXAxis?: boolean;
  tall?: boolean;
}) {
  const { t } = useTranslation();
  const maxMbps = series.reduce(
    (max, point) => Math.max(max, point.downloadMbps ?? 0, point.uploadMbps ?? 0),
    0,
  );
  const useKbps = maxMbps < 1;
  const displayMax = useKbps ? maxMbps * 1000 : maxMbps;
  const minCeiling = useKbps ? 10 : 1;

  const axis = useHysteresisAxis(
    series,
    displayMax,
    `${resetKey}:${useKbps ? "kbps" : "mbps"}`,
    4,
    minCeiling,
  );
  const dataTicks = useKbps ? axis.ticks.map((v) => v / 1000) : axis.ticks;
  const topVal = dataTicks[dataTicks.length - 1] ?? (useKbps ? 0.01 : 1);

  if (series.length === 1 && series[0]) {
    return (
      <SingleSampleThroughput
        point={series[0]}
        useKbps={useKbps}
        ticks={dataTicks}
        topVal={topVal}
        tall={tall}
      />
    );
  }

  const lastPoint = series.at(-1);
  const validPointCount = series.reduce(
    (count, point) => count + (point.downloadMbps !== null || point.uploadMbps !== null ? 1 : 0),
    0,
  );
  const curveType = validPointCount < 6 ? "linear" : "monotoneX";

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
            tickFormatter={(n: number) => formatAxisLabel(n, topVal, useKbps)}
            width={62}
            tick={axisTick}
            axisLine={false}
            tickLine={false}
          />
          <RechartsTooltip content={MetricTooltip} cursor={chartCursor} isAnimationActive={false} />
          <Area
            type={curveType}
            dataKey="downloadMbps"
            name={t("overview.download")}
            stroke="var(--vista-download)"
            strokeWidth={2}
            dot={false}
            fill="url(#vista-dl-fill)"
            connectNulls={false}
            isAnimationActive={false}
          />
          <Area
            type={curveType}
            dataKey="uploadMbps"
            name={t("overview.upload")}
            stroke="var(--vista-upload)"
            strokeWidth={1.75}
            dot={false}
            fill="none"
            connectNulls={false}
            isAnimationActive={false}
          />
          {lastPoint && lastPoint.downloadMbps !== null ? (
            <ReferenceDot
              x={lastPoint.timeLabel}
              y={lastPoint.downloadMbps}
              r={3}
              fill="var(--vista-download)"
              stroke="var(--vista-surface)"
              strokeWidth={1.5}
            />
          ) : null}
          {lastPoint && lastPoint.uploadMbps !== null ? (
            <ReferenceDot
              x={lastPoint.timeLabel}
              y={lastPoint.uploadMbps}
              r={3}
              fill="var(--vista-upload)"
              stroke="var(--vista-surface)"
              strokeWidth={1.5}
            />
          ) : null}
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

export function LatencyPlot({ series, latencyLabel, elevated, resetKey = "default" }: {
  series: Series;
  latencyLabel: string;
  elevated?: boolean;
  resetKey?: string;
}) {
  const stroke = elevated ? "var(--vista-warn)" : "var(--vista-latency)";
  const gradientId = elevated ? "vista-lat-warn-fill" : "vista-lat-fill";
  const maxMs = series.reduce((max, point) => Math.max(max, point.latencyMs ?? 0), 0);
  const axis = useHysteresisAxis(series, maxMs, resetKey, 2, 10);
  const latTicks = axis.ticks.length ? axis.ticks : niceScaleTicks(Math.max(maxMs, 10), 2, 10);
  const topMs = latTicks[latTicks.length - 1] ?? 10;
  const lastPoint = series.at(-1);
  const validLatencyCount = series.reduce((count, point) => count + (point.latencyMs !== null ? 1 : 0), 0);
  const curveType = validLatencyCount < 6 ? "linear" : "monotoneX";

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
            type={curveType}
            dataKey="latencyMs"
            name={latencyLabel}
            stroke={stroke}
            strokeWidth={1.75}
            dot={false}
            fill={`url(#${gradientId})`}
            connectNulls={false}
            isAnimationActive={false}
          />
          {lastPoint && lastPoint.latencyMs !== null ? (
            <ReferenceDot
              x={lastPoint.timeLabel}
              y={lastPoint.latencyMs}
              r={3}
              fill={stroke}
              stroke="var(--vista-surface)"
              strokeWidth={1.5}
            />
          ) : null}
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
