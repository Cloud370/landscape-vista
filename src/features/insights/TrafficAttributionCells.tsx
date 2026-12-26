import {
  ArrowRight,
  ArrowUpRight,
  Ban,
  Box,
  ChevronRight,
  Compass,
  Filter,
  Globe,
  PanelRight,
} from "lucide-react";
import { Link } from "react-router";
import { useTranslation } from "react-i18next";
import { DeviceArtwork } from "@/components/icons/DeviceArtwork";
import { FlowChip, FlowDotCluster } from "@/components/ui/cells/flow-chip";
import { IdentityCell } from "@/components/ui/cells/identity-cell";
import { TruncateMiddle } from "@/components/ui/cells/truncate-middle";
import { MetricValue } from "@/components/ui/metric-value";
import { Tooltip } from "@/components/ui/tooltip";
import { FLOW_COLOR_CSS } from "@/lib/domain/flow-identity";
import type { TopDeviceSummary, WanLinkSummary } from "@/lib/domain/overview";
import type { TrafficAttributionRow, TrafficExitCandidate } from "@/lib/domain/traffic-flow";
import type { TrafficUnitMode } from "@/lib/domain/watershed";
import { cn, formatCompactBitRate, formatCompactBytes } from "@/lib/utils";
import {
  formatCandidateFull,
  formatCandidateShort,
  type DeviceAttributionGroup,
} from "./traffic-attribution-model";

export function MetricCell({
  value,
  unitMode,
  emphasized = false,
}: {
  value: number;
  unitMode: TrafficUnitMode;
  emphasized?: boolean;
}) {
  const formatted = unitMode === "bytes" ? formatCompactBytes(value) : formatCompactBitRate(value);
  return (
    <MetricValue
      value={formatted.value}
      unit={formatted.unit}
      tone={emphasized ? "ink" : "muted"}
      weight={emphasized ? "semibold" : "medium"}
    />
  );
}

export function ShareCell({
  metricValue,
  totalMetric,
  color,
}: {
  metricValue: number;
  totalMetric: number;
  color: string;
}) {
  const rawPct = totalMetric > 0 ? (metricValue * 100) / totalMetric : 0;
  if (metricValue <= 0 || totalMetric <= 0) {
    return <span className="text-xs text-hint">0%</span>;
  }
  if (rawPct < 1) {
    return <span className="text-xs text-hint">&lt;1%</span>;
  }
  const rounded = Math.min(100, Math.round(rawPct));
  return (
    <div className="flex items-center justify-end gap-2">
      <span aria-hidden="true" className="h-1.5 w-14 overflow-hidden rounded-full bg-surface-subtle">
        <span
          className="vista-smooth-bar block h-full rounded-full"
          style={{ width: `${Math.max(4, rounded)}%`, backgroundColor: color }}
        />
      </span>
      <span className="w-8 text-right text-xs text-muted">{rounded}%</span>
    </div>
  );
}

export function formatShareText(metricValue: number, totalMetric: number): string {
  if (metricValue <= 0 || totalMetric <= 0) return "0%";
  const rawPct = (metricValue * 100) / totalMetric;
  return rawPct < 1 ? "<1%" : `${Math.min(100, Math.round(rawPct))}%`;
}

function describeRowExits(
  row: TrafficAttributionRow,
  labels: { defaultExit: string; unknownExit: string; blockedExit: string; multiExit: (primary: string, count: number) => string },
) {
  if (row.blocked) {
    return { short: labels.blockedExit, full: labels.blockedExit, primary: null as TrafficExitCandidate | null, isMulti: false, blocked: true };
  }
  if (row.isUnattributed || row.exits.length === 0) {
    return { short: labels.unknownExit, full: labels.unknownExit, primary: null as TrafficExitCandidate | null, isMulti: false, blocked: false };
  }
  const primary = row.exits[0]!;
  const primaryShort = formatCandidateShort(primary, labels.defaultExit);
  if (row.exits.length === 1) {
    return { short: primaryShort, full: formatCandidateFull(primary, labels.defaultExit), primary, isMulti: false, blocked: false };
  }
  return {
    short: labels.multiExit(primaryShort, row.exits.length),
    full: row.exits.map((item) => formatCandidateFull(item, labels.defaultExit)).join(" · "),
    primary,
    isMulti: true,
    blocked: false,
  };
}

export function TrafficFlowExitCell({
  row,
  flowLabel,
  capture,
  showFilterAction = false,
  alwaysShowFilter = false,
  onSelectWan,
  onTraceRoute,
  onFilterOnlyFlow,
}: {
  row: TrafficAttributionRow;
  flowLabel: string;
  capture: boolean;
  showFilterAction?: boolean;
  alwaysShowFilter?: boolean;
  onSelectWan: (link: WanLinkSummary) => void;
  onTraceRoute: (domain: string, device: TopDeviceSummary | null, flowId?: number) => void;
  onFilterOnlyFlow: (routeId: string) => void;
}) {
  const { t } = useTranslation();
  const exitInfo = describeRowExits(row, {
    defaultExit: t("overview.watershed.defaultExit"),
    unknownExit: t("overview.flows.exitUnknown"),
    blockedExit: t("overview.flows.blockedExit"),
    multiExit: (primary, count) => t("insights.traffic.table.multiExit", { primary, count }),
  });

  const canTrace = !capture && !row.isUnattributed && Boolean(row.sampleDomain);
  const flowColor = FLOW_COLOR_CSS[row.routeColorKey];

  let exitNode: React.ReactNode = null;
  if (exitInfo.blocked) {
    exitNode = (
      <span className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-muted">
        <Ban className="size-3 shrink-0 text-muted" strokeWidth={1.75} aria-hidden="true" />
        <span>{exitInfo.short}</span>
      </span>
    );
  } else if (!exitInfo.primary) {
    exitNode = !row.isUnattributed ? <span className="text-xs text-hint">{exitInfo.short}</span> : null;
  } else {
    const rawTarget = exitInfo.primary.wanLink ? (
      <button
        type="button"
        onClick={(event) => {
          event.stopPropagation();
          onSelectWan(exitInfo.primary!.wanLink!);
        }}
        className="inline-flex max-w-[10.5rem] cursor-pointer items-center gap-1 text-xs font-medium text-muted transition-colors hover:text-accent focus-visible:outline-2 focus-visible:outline-accent"
      >
        <ArrowRight className="size-3 shrink-0 text-hint" strokeWidth={1.7} aria-hidden="true" />
        <span className="truncate">{exitInfo.short}</span>
      </button>
    ) : exitInfo.primary.kind === "container" ? (
      <span className="inline-flex max-w-[10.5rem] items-center gap-1 text-xs text-muted">
        <ArrowRight className="size-3 shrink-0 text-hint" strokeWidth={1.7} aria-hidden="true" />
        <Box className="size-3 shrink-0 text-accent" strokeWidth={1.8} aria-hidden="true" />
        <TruncateMiddle value={exitInfo.short} maxLen={18} mono tone="muted" />
      </span>
    ) : (
      <span className="inline-flex max-w-[10.5rem] items-center gap-1 text-xs text-hint">
        <ArrowRight className="size-3 shrink-0 text-hint" strokeWidth={1.7} aria-hidden="true" />
        <span className="truncate">{exitInfo.short}</span>
      </span>
    );

    exitNode =
      exitInfo.isMulti || exitInfo.primary.kind === "container" ? (
        <Tooltip content={exitInfo.full}>{rawTarget}</Tooltip>
      ) : (
        rawTarget
      );
  }

  return (
    <div className="flex min-w-0 items-center gap-1.5">
      <FlowChip
        label={flowLabel}
        color={flowColor}
        muted={Boolean(row.isUnattributed)}
        tooltip={canTrace ? t("insights.traffic.table.traceFlow") : t("insights.traffic.table.filterOnlyFlow")}
        onClick={
          canTrace
            ? () => onTraceRoute(row.sampleDomain, row.device, row.flowId)
            : () => onFilterOnlyFlow(row.routeId)
        }
      />
      {exitNode}
      {row.flowId !== undefined && !row.isUnattributed && (
        <Tooltip content={t("insights.traffic.table.openFlows")}>
          <Link to="/network/flows" aria-label={t("insights.traffic.table.openFlows")}
            className="inline-flex size-5 shrink-0 items-center justify-center rounded-control text-hint hover:bg-surface-subtle hover:text-accent focus-visible:outline-2 focus-visible:outline-accent"
            onClick={(event) => event.stopPropagation()}>
            <ArrowUpRight className="size-3" aria-hidden="true" />
          </Link>
        </Tooltip>
      )}
      {showFilterAction ? (
        <Tooltip content={t("insights.traffic.table.filterOnlyFlow")}>
          <button
            type="button"
            aria-label={t("insights.traffic.table.filterOnlyFlow")}
            onClick={(event) => {
              event.stopPropagation();
              onFilterOnlyFlow(row.routeId);
            }}
            className={cn(
              "ml-0.5 inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-control text-hint transition-opacity hover:bg-surface-subtle hover:text-accent focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-accent",
              !alwaysShowFilter && "opacity-0 group-hover/subrow:opacity-100",
            )}
          >
            <Filter className="size-3" strokeWidth={1.8} aria-hidden="true" />
          </button>
        </Tooltip>
      ) : null}
    </div>
  );
}

export function TrafficExpandButton({
  group,
  expanded,
  reserveSpacer,
  onToggle,
}: {
  group: DeviceAttributionGroup;
  expanded: boolean;
  reserveSpacer: boolean;
  onToggle: (deviceId: string) => void;
}) {
  const { t } = useTranslation();
  if (group.rows.length <= 1) {
    return reserveSpacer ? <span className="size-5 shrink-0" aria-hidden="true" /> : null;
  }
  return (
    <button
      type="button"
      aria-expanded={expanded}
      aria-label={t(expanded ? "insights.traffic.table.collapseFlows" : "insights.traffic.table.expandFlows")}
      onClick={(event) => {
        event.stopPropagation();
        onToggle(group.deviceId);
      }}
      className="inline-flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-badge text-hint transition-colors hover:bg-surface-subtle hover:text-ink focus-visible:outline-2 focus-visible:outline-accent"
    >
      <ChevronRight
        className={cn("size-3.5 transition-transform", expanded && "rotate-90")}
        strokeWidth={1.8}
        aria-hidden="true"
      />
    </button>
  );
}

export function TrafficGroupFlowSummary({
  group,
  expanded,
  primaryFlowLabel,
  capture,
  onToggle,
  onSelectWan,
  onTraceRoute,
  onFilterOnlyFlow,
}: {
  group: DeviceAttributionGroup;
  expanded: boolean;
  primaryFlowLabel: string;
  capture: boolean;
  onToggle: (deviceId: string) => void;
  onSelectWan: (link: WanLinkSummary) => void;
  onTraceRoute: (domain: string, device: TopDeviceSummary | null, flowId?: number) => void;
  onFilterOnlyFlow: (routeId: string) => void;
}) {
  const { t } = useTranslation();
  if (group.rows.length <= 1) {
    return (
      <TrafficFlowExitCell
        row={group.primary}
        flowLabel={primaryFlowLabel}
        capture={capture}
        onSelectWan={onSelectWan}
        onTraceRoute={onTraceRoute}
        onFilterOnlyFlow={onFilterOnlyFlow}
      />
    );
  }
  const distinctColors = Array.from(new Set(group.rows.map((r) => FLOW_COLOR_CSS[r.routeColorKey])));
  return (
    <FlowDotCluster
      colors={distinctColors}
      primaryLabel={primaryFlowLabel}
      extraCount={group.rows.length - 1}
      moreLabel={t("insights.traffic.table.moreFlows", { count: group.rows.length - 1 })}
      expanded={expanded}
      tooltip={t(expanded ? "insights.traffic.table.collapseFlows" : "insights.traffic.table.expandFlows")}
      onClick={() => onToggle(group.deviceId)}
    />
  );
}

export function TrafficDeviceIdentity({
  group,
  capture,
  showQuickActions = false,
  onSelectDevice,
  onTraceRoute,
}: {
  group: DeviceAttributionGroup;
  capture: boolean;
  showQuickActions?: boolean;
  onSelectDevice: (device: TopDeviceSummary) => void;
  onTraceRoute: (domain: string, device: TopDeviceSummary | null, flowId?: number) => void;
}) {
  const { t } = useTranslation();
  const row = group.primary;
  const isRouter = group.sourceKind === "router";
  const isExternal = group.sourceKind === "external";
  const isUnidentified = group.sourceKind === "unidentified";
  const primaryLabel = isRouter ? t("insights.traffic.routerSelf") : row.deviceDisplayName;
  const canInspect = Boolean(row.device && group.sourceKind === "lan");
  const canTrace = !capture && !row.isUnattributed && Boolean(row.sampleDomain);

  const tag = isRouter
    ? t("insights.traffic.sourceRouterTag")
    : isExternal
      ? t("insights.traffic.sourceExternalTag")
      : isUnidentified
        ? t("insights.traffic.sourceUnidentifiedTag")
        : row.deviceUnnamed
          ? t("overview.unnamedDevice")
          : undefined;

  const icon = isRouter ? (
    <DeviceArtwork kind="router" className="size-3.5" />
  ) : isExternal ? (
    <Globe className="size-3.5 text-muted" strokeWidth={1.7} aria-hidden="true" />
  ) : (
    <DeviceArtwork kind={row.deviceKind} className="size-3.5" />
  );

  return (
    <div className="flex min-w-0 flex-1 items-center justify-between gap-2">
      <IdentityCell
        icon={icon}
        title={primaryLabel}
        unnamed={row.deviceUnnamed || isExternal || isUnidentified}
        copyValue={row.deviceIp}
        copyLabel={row.deviceIp ? t("collection.copyValue", { value: row.deviceIp }) : undefined}
        copiedLabel={t("collection.copied")}
        tag={tag}
        tagTone={isRouter ? "muted" : "hint"}
        onTitleClick={canInspect ? () => onSelectDevice(row.device!) : undefined}
        className="min-w-0 flex-1"
      />

      {showQuickActions && (canTrace || canInspect) ? (
        <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity focus-within:opacity-100 group-hover/row:opacity-100">
          {canTrace ? (
            <Tooltip content={t("insights.traffic.table.traceFlow")}>
              <button
                type="button"
                aria-label={t("insights.traffic.table.traceFlow")}
                onClick={(event) => {
                  event.stopPropagation();
                  onTraceRoute(row.sampleDomain, row.device, row.flowId);
                }}
                className="inline-flex size-6 cursor-pointer items-center justify-center rounded-control text-hint transition-colors hover:bg-surface-subtle hover:text-accent focus-visible:outline-2 focus-visible:outline-accent"
              >
                <Compass className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
              </button>
            </Tooltip>
          ) : null}
          {canInspect ? (
            <Tooltip content={t("insights.traffic.table.inspectDevice")}>
              <button
                type="button"
                aria-label={t("insights.traffic.table.inspectDevice")}
                onClick={(event) => {
                  event.stopPropagation();
                  onSelectDevice(row.device!);
                }}
                className="inline-flex size-6 cursor-pointer items-center justify-center rounded-control text-hint transition-colors hover:bg-surface-subtle hover:text-accent focus-visible:outline-2 focus-visible:outline-accent"
              >
                <PanelRight className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
              </button>
            </Tooltip>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
