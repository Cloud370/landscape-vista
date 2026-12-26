import { useTranslation } from "react-i18next";
import { CalendarRange } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { Skeleton } from "@/components/ui/workbench-skeleton";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { StatusDot } from "@/components/ui/status-dot";
import {
  UPSTREAM_CONFIG_DEFAULTS,
  resolveMetricBackend,
  type MetricStoreBackend,
} from "@/lib/domain/system-config-forms";
import { cn } from "@/lib/utils";
import {
  useCachedConnectMetricConfig,
  useCachedDnsMetricConfig,
} from "./general-cache";
import {
  computeRetentionRulerModel,
  type RetentionLaneInput,
  type RetentionRulerLane,
  type RetentionRulerTick,
} from "./telemetry-models";

function buildLanesFromConfigs({
  connectConfig,
  dnsConfig,
  persistentSupported,
  compact,
}: {
  connectConfig?: {
    enabled?: boolean;
    store?: { backend?: MetricStoreBackend; max_mb?: number };
    retention_1m_days?: number;
    retention_1h_days?: number;
    retention_1d_days?: number;
    summary_retention_days?: number;
  };
  dnsConfig?: {
    enabled?: boolean;
    store?: { backend?: MetricStoreBackend; max_mb?: number };
    retention_days?: number;
    retention_1m_days?: number;
  };
  persistentSupported: boolean | null;
  compact: boolean;
}) {
  const cDef = UPSTREAM_CONFIG_DEFAULTS.connectMetric;
  const dDef = UPSTREAM_CONFIG_DEFAULTS.dnsMetric;

  const connectEnabled = connectConfig ? (connectConfig.enabled ?? cDef.enabled) : null;
  const dnsEnabled = dnsConfig ? (dnsConfig.enabled ?? dDef.enabled) : null;

  const connectBackend = connectConfig
    ? resolveMetricBackend(connectConfig.store?.backend, persistentSupported)
    : null;
  const dnsBackend = dnsConfig
    ? resolveMetricBackend(dnsConfig.store?.backend, persistentSupported)
    : null;

  const inputs: RetentionLaneInput[] = [
    {
      id: "connect1m",
      group: "connect",
      days: connectConfig ? (connectConfig.retention_1m_days ?? cDef.retention1mDays) : 0,
      active: Boolean(connectEnabled),
      memoryOnly: connectBackend === "memory",
    },
    {
      id: "connect1h",
      group: "connect",
      days: connectConfig ? (connectConfig.retention_1h_days ?? cDef.retention1hDays) : 0,
      active: Boolean(connectEnabled),
      memoryOnly: connectBackend === "memory",
    },
    {
      id: "connect1d",
      group: "connect",
      days: connectConfig ? (connectConfig.retention_1d_days ?? cDef.retention1dDays) : 0,
      active: Boolean(connectEnabled),
      memoryOnly: connectBackend === "memory",
    },
    {
      id: "connectSummary",
      group: "connect",
      days: connectConfig ? (connectConfig.summary_retention_days ?? cDef.summaryRetentionDays) : 0,
      active: Boolean(connectEnabled),
      memoryOnly: connectBackend === "memory",
    },
    {
      id: "dnsLogs",
      group: "dns",
      days: dnsConfig ? (dnsConfig.retention_days ?? dDef.retentionDays) : 0,
      active: Boolean(dnsEnabled),
      memoryOnly: dnsBackend === "memory",
    },
    {
      id: "dns1m",
      group: "dns",
      days: dnsConfig ? (dnsConfig.retention_1m_days ?? dDef.retention1mDays) : 0,
      active: Boolean(dnsEnabled),
      memoryOnly: dnsBackend === "memory",
    },
  ];

  return {
    connectEnabled,
    dnsEnabled,
    connectBackend,
    dnsBackend,
    connectMaxMb: connectConfig?.store?.max_mb ?? cDef.maxMb,
    dnsMaxMb: dnsConfig?.store?.max_mb ?? dDef.maxMb,
    hasConnect: Boolean(connectConfig),
    hasDns: Boolean(dnsConfig),
    model: computeRetentionRulerModel(inputs, { minTickGapPct: compact ? 20 : 18 }),
  };
}

function RetentionSvgLane({
  lane,
  ticks,
  compact,
  hasData,
}: {
  lane: RetentionRulerLane;
  ticks: readonly RetentionRulerTick[];
  compact: boolean;
  hasData: boolean;
}) {
  const fillColor = !lane.active
    ? "var(--vista-text-tertiary)"
    : lane.group === "connect"
      ? "var(--vista-download)"
      : "var(--vista-upload)";
  const showBar = hasData && lane.days > 0 && lane.widthPct > 0;
  const barHeight = compact ? 5 : 6;
  const barY = compact ? 4.5 : 5;
  const svgHeight = compact ? 14 : 16;

  return (
    <svg
      aria-hidden="true"
      className={cn("block w-full overflow-visible", compact ? "h-3.5" : "h-4")}
    >
      {/* Subtle ruler track well */}
      <rect
        x="0"
        y={barY}
        width="100%"
        height={barHeight}
        rx={barHeight / 2}
        fill="var(--vista-surface-subtle)"
      />

      {/* Vertical graduated tick hairlines aligned with axis */}
      {ticks.map((tick) => (
        <line
          key={tick.days}
          x1={`${tick.positionPct}%`}
          x2={`${tick.positionPct}%`}
          y1={0}
          y2={svgHeight}
          stroke="var(--vista-hairline)"
          strokeWidth={tick.days === 0 ? 1 : 0.85}
          strokeDasharray={tick.days === 0 ? undefined : "2 2"}
        />
      ))}

      {/* Configured retention bar */}
      {showBar ? (
        <>
          <rect
            x="0"
            y={barY}
            width={`${lane.widthPct}%`}
            height={barHeight}
            rx={barHeight / 2}
            fill={fillColor}
            fillOpacity={!lane.active ? 0.28 : lane.memoryOnly ? 0.36 : 0.86}
            stroke={lane.memoryOnly && lane.active ? fillColor : undefined}
            strokeWidth={lane.memoryOnly && lane.active ? 1 : undefined}
            strokeDasharray={lane.memoryOnly && lane.active ? "3 2" : undefined}
          />
          <line
            x1={`${lane.widthPct}%`}
            x2={`${lane.widthPct}%`}
            y1={barY - 2}
            y2={barY + barHeight + 2}
            stroke={fillColor}
            strokeOpacity={!lane.active ? 0.45 : 1}
            strokeWidth={1.5}
            strokeLinecap="round"
          />
        </>
      ) : null}
    </svg>
  );
}

function RetentionTickAxis({
  ticks,
  formatDayTick,
  compact,
}: {
  ticks: readonly RetentionRulerTick[];
  formatDayTick: (days: number) => string;
  compact: boolean;
}) {
  return (
    <svg
      aria-hidden="true"
      className={cn("block w-full select-none overflow-visible", compact ? "h-4" : "h-[18px]")}
    >
      {ticks.map((tick, index) => {
        const isFirst = index === 0;
        const isLast = index === ticks.length - 1;
        const anchor = isFirst ? "start" : isLast ? "end" : "middle";
        return (
          <text
            key={tick.days}
            x={`${tick.positionPct}%`}
            y={compact ? 11 : 12}
            textAnchor={anchor}
            fontFamily="var(--font-mono)"
            fontSize={compact ? 9.5 : 10}
            fill="var(--vista-text-tertiary)"
          >
            {formatDayTick(tick.days)}
          </text>
        );
      })}
    </svg>
  );
}

export function RetentionTimeRuler({
  persistentSupported,
  variant = "card",
}: {
  persistentSupported: boolean | null;
  variant?: "card" | "compact";
}) {
  const { t } = useTranslation();
  const connectQuery = useCachedConnectMetricConfig();
  const dnsQuery = useCachedDnsMetricConfig();

  const compact = variant === "compact";
  const bothErrorWithoutData =
    connectQuery.isError && dnsQuery.isError && !connectQuery.data && !dnsQuery.data;
  const anyStale =
    (connectQuery.isError && Boolean(connectQuery.data))
    || (dnsQuery.isError && Boolean(dnsQuery.data));
  const summary = buildLanesFromConfigs({
    connectConfig: connectQuery.data?.config,
    dnsConfig: dnsQuery.data?.config,
    persistentSupported,
    compact,
  });

  const formatDayTick = (days: number) =>
    days === 0 ? "0" : t("general.ruler.dayTick", { count: days });

  const connectLanes = summary.model.lanes.filter((lane) => lane.group === "connect");
  const dnsLanes = summary.model.lanes.filter((lane) => lane.group === "dns");

  const anyMemoryOnly =
    (summary.hasConnect && summary.connectEnabled && summary.connectBackend === "memory") ||
    (summary.hasDns && summary.dnsEnabled && summary.dnsBackend === "memory");

  const labelKeyMap: Record<string, string> = compact
    ? {
        connect1m: "general.ruler.compactConnect1m",
        connect1h: "general.ruler.compactConnect1h",
        connect1d: "general.ruler.compactConnect1d",
        connectSummary: "general.ruler.compactConnectSummary",
        dnsLogs: "general.ruler.compactDnsLogs",
        dns1m: "general.ruler.compactDns1m",
      }
    : {
        connect1m: "general.ruler.connect1m",
        connect1h: "general.ruler.connect1h",
        connect1d: "general.ruler.connect1d",
        connectSummary: "general.ruler.connectSummary",
        dnsLogs: "general.ruler.dnsLogs",
        dns1m: "general.ruler.dns1m",
      };

  const renderLaneRow = (lane: RetentionRulerLane, hasData: boolean) => (
    <div
      key={lane.id}
      className={cn(
        "grid min-w-0 items-center gap-2.5",
        compact
          ? "grid-cols-[4.75rem_minmax(0,1fr)_2.5rem]"
          : "grid-cols-[7.25rem_minmax(0,1fr)_3.25rem] sm:grid-cols-[8.75rem_minmax(0,1fr)_3.5rem]",
        !lane.active && hasData && "opacity-55",
      )}
    >
      <span className="truncate text-xs text-muted">
        {t(labelKeyMap[lane.id] ?? lane.id)}
      </span>
      <RetentionSvgLane
        lane={lane}
        ticks={summary.model.ticks}
        compact={compact}
        hasData={hasData}
      />
      <span className="text-right font-mono text-xs font-medium text-ink tabular-nums">
        {hasData ? t("general.ruler.daysShort", { count: lane.days }) : t("general.ruler.noValue")}
      </span>
    </div>
  );

  if (compact) {
    if (bothErrorWithoutData) {
      return <p className="text-xs text-warn">{t("general.posture.unavailableTag")}</p>;
    }
    if (!summary.hasConnect && !summary.hasDns) {
      return (
        <div role="status" aria-label={t("about.loading")}><Skeleton size="title" className="w-36" /></div>
      );
    }

    return (
      <div
        data-slot="retention-time-ruler-compact"
        className="space-y-2"
        role="region"
        aria-label={t("general.ruler.title")}
      >
        <div className="grid min-w-0 grid-cols-[4.75rem_minmax(0,1fr)_2.5rem] items-end gap-2.5">
          <span className={cn("text-[11px] font-medium", anyStale ? "text-warn" : "text-hint")}>
            {t(anyStale ? "general.posture.staleTag" : "general.ruler.policyTag")}
          </span>
          <RetentionTickAxis ticks={summary.model.ticks} formatDayTick={formatDayTick} compact />
          <span />
        </div>

        <div className="space-y-1">
          {connectLanes.map((lane) => renderLaneRow(lane, summary.hasConnect))}
        </div>

        <div className="border-t border-hairline/70 pt-1.5">
          <div className="space-y-1">
            {dnsLanes.map((lane) => renderLaneRow(lane, summary.hasDns))}
          </div>
        </div>

        {anyMemoryOnly ? (
          <p className="text-[11px] leading-4 text-hint">
            {t("general.ruler.memoryNote")}
          </p>
        ) : null}
      </div>
    );
  }

  const connectSummaryText = connectQuery.isError && !summary.hasConnect
    ? t("general.posture.unavailableTag")
    : !summary.hasConnect
      ? t("about.loading")
      : !summary.connectEnabled
        ? t("status.disabled")
        : summary.connectBackend === "memory"
          ? t("general.metrics.backendMemory")
          : summary.connectMaxMb === 0
            ? t("general.ruler.backendPersistentUnlimited")
            : t("general.ruler.backendPersistentCap", { mb: summary.connectMaxMb });

  const dnsSummaryText = dnsQuery.isError && !summary.hasDns
    ? t("general.posture.unavailableTag")
    : !summary.hasDns
      ? t("about.loading")
      : !summary.dnsEnabled
        ? t("status.disabled")
        : summary.dnsBackend === "memory"
          ? t("general.metrics.backendMemory")
          : summary.dnsMaxMb === 0
            ? t("general.ruler.backendPersistentUnlimited")
            : t("general.ruler.backendPersistentCap", { mb: summary.dnsMaxMb });

  return (
    <Card padding="none" data-slot="retention-time-ruler" className="min-w-0 overflow-hidden">
      <CardHeader
        actions={
          <Badge variant={anyStale || bothErrorWithoutData ? "warn" : "neutral"}>
            {t(
              anyStale
                ? "general.posture.staleTag"
                : bothErrorWithoutData
                  ? "general.posture.unavailableTag"
                  : "general.ruler.policyTag",
            )}
          </Badge>
        }
      >
        <CardTitle icon={CalendarRange}>
          <GuideHoverCard
            topic="metricStorage"
            facts={[
              { label: t("general.metrics.connectTitle"), value: connectSummaryText },
              { label: t("general.metrics.dnsTitle"), value: dnsSummaryText },
            ]}
          >
            <span className="truncate">{t("general.ruler.title")}</span>
          </GuideHoverCard>
        </CardTitle>
      </CardHeader>

      <div className="space-y-3 p-4 sm:px-5 sm:py-4">
        {bothErrorWithoutData ? (
          <p className="text-xs text-warn">{t("general.loadFailed")}</p>
        ) : !summary.hasConnect && !summary.hasDns ? (
          <div role="status" aria-label={t("about.loading")}><Skeleton size="title" className="w-36" /></div>
        ) : (
          <>
            {/* Legend & active backend summary */}
            <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1.5 border-b border-hairline/70 pb-2.5 text-xs text-muted">
              <span className="inline-flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5">
                <StatusDot
                  tone={summary.connectEnabled === false ? "hint" : "download"}
                  size="sm"
                />
                <span className="font-medium text-ink">{t("general.metrics.connectTitle")}</span>
                <span className="font-mono text-[11px] text-hint tabular-nums">
                  {connectSummaryText}
                </span>
              </span>
              <span className="inline-flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5">
                <StatusDot
                  tone={summary.dnsEnabled === false ? "hint" : "upload"}
                  size="sm"
                />
                <span className="font-medium text-ink">{t("general.metrics.dnsTitle")}</span>
                <span className="font-mono text-[11px] text-hint tabular-nums">
                  {dnsSummaryText}
                </span>
              </span>
            </div>

            {/* Ruler scale header */}
            <div className="grid min-w-0 grid-cols-[7.25rem_minmax(0,1fr)_3.25rem] items-end gap-2.5 sm:grid-cols-[8.75rem_minmax(0,1fr)_3.5rem]">
              <span className="text-[11px] font-medium text-hint">
                {t("general.ruler.granularity")}
              </span>
              <RetentionTickAxis
                ticks={summary.model.ticks}
                formatDayTick={formatDayTick}
                compact={false}
              />
              <span className="text-right text-[11px] font-medium text-hint">
                {t("general.ruler.horizon")}
              </span>
            </div>

            {/* Connection metrics 4 lanes */}
            <div className="space-y-1.5">
              {connectLanes.map((lane) => renderLaneRow(lane, summary.hasConnect))}
            </div>

            {/* DNS metrics 2 lanes */}
            <div className="border-t border-hairline pt-2.5">
              <div className="space-y-1.5">
                {dnsLanes.map((lane) => renderLaneRow(lane, summary.hasDns))}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-hairline/70 pt-2.5 text-[11px] text-hint">
              <span>{t("general.ruler.policyFootNote")}</span>
              {anyMemoryOnly ? <span>{t("general.ruler.memoryNote")}</span> : null}
            </div>
          </>
        )}
      </div>
    </Card>
  );
}
