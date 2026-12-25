import { Fragment, useEffect, useMemo, useState } from "react";
import { ArrowRight, Ban, Box, ChevronRight, Compass, Globe, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { DeviceArtwork } from "@/components/icons/DeviceArtwork";
import { Button } from "@/components/ui/button";
import { IconTile } from "@/components/ui/icon-tile";
import { MetricValue, TrafficPair } from "@/components/ui/metric-value";
import { Tooltip } from "@/components/ui/tooltip";
import { formatFlowLabel } from "@/features/overview/useOverviewMotion";
import type { WatershedFilter } from "@/features/overview/WatershedFlow";
import { FLOW_COLOR_CSS } from "@/lib/domain/flow-identity";
import type { TopDeviceSummary, WanLinkSummary } from "@/lib/domain/overview";
import type { TrafficAttributionRow, TrafficExitCandidate } from "@/lib/domain/traffic-flow";
import type { TrafficDirection, TrafficUnitMode } from "@/lib/domain/watershed";
import { useMediaQuery } from "@/lib/hooks/useMediaQuery";
import { cn, formatCompactBitRate, formatCompactBytes, formatNumber } from "@/lib/utils";

const INITIAL_PAGE_SIZE = 10;
const MORE_BATCH_SIZE = 15;

interface DeviceAttributionGroup {
  deviceId: string;
  primary: TrafficAttributionRow;
  rows: TrafficAttributionRow[];
  download: number;
  upload: number;
  metricValue: number;
  connectCount: number | null;
}

function MetricCell({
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

function ShareCell({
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
          style={{
            width: `${Math.max(4, rounded)}%`,
            backgroundColor: color,
          }}
        />
      </span>
      <span className="w-8 text-right text-xs text-muted">{rounded}%</span>
    </div>
  );
}

function formatShareText(metricValue: number, totalMetric: number): string {
  if (metricValue <= 0 || totalMetric <= 0) return "0%";
  const rawPct = (metricValue * 100) / totalMetric;
  return rawPct < 1 ? "<1%" : `${Math.min(100, Math.round(rawPct))}%`;
}

function formatCandidateShort(
  exit: TrafficExitCandidate,
  defaultExitLabel: string,
): string {
  return exit.kind === "default" || !exit.displayName ? defaultExitLabel : exit.displayName;
}

function formatCandidateFull(
  exit: TrafficExitCandidate,
  defaultExitLabel: string,
): string {
  return exit.kind === "default" || !exit.name ? defaultExitLabel : exit.name;
}

interface TrafficAttributionTableProps {
  rows: readonly TrafficAttributionRow[];
  unitMode: TrafficUnitMode;
  direction: TrafficDirection;
  capture: boolean;
  selectedFilter: WatershedFilter | null;
  collapsedDeviceIds: ReadonlySet<string>;
  collapsedRouteIds: ReadonlySet<string>;
  onClearFilter: () => void;
  onSelectDevice: (device: TopDeviceSummary) => void;
  onSelectWan: (link: WanLinkSummary) => void;
  onTraceRoute: (domain: string, device: TopDeviceSummary | null, flowId?: number) => void;
}

export function TrafficAttributionTable({
  rows,
  unitMode,
  direction,
  capture,
  selectedFilter,
  collapsedDeviceIds,
  collapsedRouteIds,
  onClearFilter,
  onSelectDevice,
  onSelectWan,
  onTraceRoute,
}: TrafficAttributionTableProps) {
  const { t } = useTranslation();
  const isDesktop = useMediaQuery("(min-width: 768px)");
  const [visibleCount, setVisibleCount] = useState(INITIAL_PAGE_SIZE);
  const [expandedDevices, setExpandedDevices] = useState<Set<string>>(() => new Set());

  const filterKey = selectedFilter ? `${selectedFilter.kind}:${selectedFilter.id}` : "";
  useEffect(() => {
    setVisibleCount(INITIAL_PAGE_SIZE);
    setExpandedDevices(new Set());
  }, [filterKey]);

  const totalAllMetric = useMemo(
    () => rows.reduce((sum, row) => sum + row.metricValue, 0),
    [rows],
  );

  const filteredRows = useMemo(() => {
    if (!selectedFilter) return rows;
    if (selectedFilter.kind === "device") {
      if (selectedFilter.id === "dev:other") {
        return rows.filter((row) => collapsedDeviceIds.has(row.deviceId));
      }
      return rows.filter((row) => row.deviceId === selectedFilter.id);
    }
    if (selectedFilter.id === "route:other") {
      return rows.filter((row) => collapsedRouteIds.has(row.routeId));
    }
    return rows.filter((row) => row.routeId === selectedFilter.id);
  }, [rows, selectedFilter, collapsedDeviceIds, collapsedRouteIds]);

  // Default group by device so multi-flow devices collapse cleanly into one expandable parent row.
  const groups = useMemo(() => {
    const byDevice = new Map<string, DeviceAttributionGroup>();
    for (const row of filteredRows) {
      const existing = byDevice.get(row.deviceId);
      if (!existing) {
        byDevice.set(row.deviceId, {
          deviceId: row.deviceId,
          primary: row,
          rows: [row],
          download: row.download,
          upload: row.upload,
          metricValue: row.metricValue,
          connectCount: row.connectCount,
        });
      } else {
        existing.rows.push(row);
        existing.download += row.download;
        existing.upload += row.upload;
        existing.metricValue += row.metricValue;
        if (row.connectCount !== null) {
          existing.connectCount = (existing.connectCount ?? 0) + row.connectCount;
        }
        if (row.metricValue > existing.primary.metricValue) {
          existing.primary = row;
        }
      }
    }
    const list = Array.from(byDevice.values());
    for (const group of list) {
      group.rows.sort((a, b) => b.metricValue - a.metricValue || a.id.localeCompare(b.id));
    }
    list.sort((a, b) => b.metricValue - a.metricValue || a.deviceId.localeCompare(b.deviceId));
    return list;
  }, [filteredRows]);

  const visibleGroups = groups.slice(0, visibleCount);
  const remaining = Math.max(0, groups.length - visibleGroups.length);
  const nextBatch = Math.min(MORE_BATCH_SIZE, remaining);
  const defaultExitLabel = t("overview.watershed.defaultExit");
  const unknownExitLabel = t("overview.flows.exitUnknown");
  const blockedExitLabel = t("overview.flows.blockedExit");

  const toggleExpanded = (deviceId: string) => {
    setExpandedDevices((prev) => {
      const next = new Set(prev);
      if (next.has(deviceId)) next.delete(deviceId);
      else next.add(deviceId);
      return next;
    });
  };

  const describeRowExits = (row: TrafficAttributionRow) => {
    if (row.blocked) {
      return {
        short: blockedExitLabel,
        full: blockedExitLabel,
        primary: null as TrafficExitCandidate | null,
        isMulti: false,
        blocked: true,
      };
    }
    if (row.isUnattributed || row.exits.length === 0) {
      return {
        short: unknownExitLabel,
        full: unknownExitLabel,
        primary: null as TrafficExitCandidate | null,
        isMulti: false,
        blocked: false,
      };
    }
    const primary = row.exits[0]!;
    const primaryShort = formatCandidateShort(primary, defaultExitLabel);
    if (row.exits.length === 1) {
      return {
        short: primaryShort,
        full: formatCandidateFull(primary, defaultExitLabel),
        primary,
        isMulti: false,
        blocked: false,
      };
    }
    return {
      short: t("insights.traffic.table.multiExit", {
        primary: primaryShort,
        count: row.exits.length,
      }),
      full: row.exits.map((item) => formatCandidateFull(item, defaultExitLabel)).join(" · "),
      primary,
      isMulti: true,
      blocked: false,
    };
  };

  const renderFlowExitCell = (row: TrafficAttributionRow) => {
    const flowColor = FLOW_COLOR_CSS[row.routeColorKey];
    const flowLabel = formatFlowLabel(t, {
      flowId: row.flowId,
      isDefault: row.isDefault,
      isUnattributed: row.isUnattributed,
      routeLabel: row.routeLabel,
    });
    const exitInfo = describeRowExits(row);
    const canTrace = !capture && !row.isUnattributed && Boolean(row.sampleDomain);

    const flowChip = canTrace ? (
      <Tooltip content={t("insights.traffic.table.traceFlow")}>
        <button
          type="button"
          onClick={() => onTraceRoute(row.sampleDomain, row.device, row.flowId)}
          className="inline-flex max-w-[11rem] cursor-pointer items-center gap-1.5 rounded-badge bg-surface-subtle px-2 py-0.5 text-xs font-medium text-ink transition-colors hover:bg-accent-soft hover:text-accent focus-visible:outline-2 focus-visible:outline-accent"
        >
          <span
            aria-hidden="true"
            className="size-1.5 shrink-0 rounded-full"
            style={{ backgroundColor: flowColor }}
          />
          <span className="truncate">{flowLabel}</span>
        </button>
      </Tooltip>
    ) : (
      <span className="inline-flex max-w-[11rem] items-center gap-1.5 rounded-badge bg-surface-subtle px-2 py-0.5 text-xs font-medium text-ink">
        <span
          aria-hidden="true"
          className="size-1.5 shrink-0 rounded-full"
          style={{ backgroundColor: flowColor }}
        />
        <span className="truncate">{flowLabel}</span>
      </span>
    );

    if (exitInfo.blocked) {
      return (
        <div className="flex min-w-0 items-center gap-1.5">
          {flowChip}
          <span className="text-hint" aria-hidden="true">·</span>
          <span className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-muted">
            <Ban className="size-3 shrink-0 text-muted" strokeWidth={1.75} aria-hidden="true" />
            <span>{exitInfo.short}</span>
          </span>
        </div>
      );
    }

    if (!exitInfo.primary) {
      return (
        <div className="flex min-w-0 items-center gap-1.5">
          {flowChip}
          {!row.isUnattributed ? (
            <span className="text-xs text-hint">{exitInfo.short}</span>
          ) : null}
        </div>
      );
    }

    const exitNode = exitInfo.primary.wanLink ? (
      <button
        type="button"
        onClick={() => onSelectWan(exitInfo.primary!.wanLink!)}
        className="inline-flex max-w-[11rem] cursor-pointer items-center gap-1 text-xs font-medium text-muted transition-colors hover:text-accent focus-visible:outline-2 focus-visible:outline-accent"
      >
        <ArrowRight className="size-3 shrink-0 text-hint" strokeWidth={1.7} aria-hidden="true" />
        <span className="truncate">{exitInfo.short}</span>
      </button>
    ) : exitInfo.primary.kind === "container" ? (
      <span className="inline-flex max-w-[11rem] items-center gap-1 font-mono text-xs text-muted">
        <ArrowRight className="size-3 shrink-0 text-hint" strokeWidth={1.7} aria-hidden="true" />
        <Box className="size-3 shrink-0 text-accent" strokeWidth={1.8} aria-hidden="true" />
        <span className="truncate">{exitInfo.short}</span>
      </span>
    ) : (
      <span className="inline-flex max-w-[11rem] items-center gap-1 text-xs text-hint">
        <ArrowRight className="size-3 shrink-0 text-hint" strokeWidth={1.7} aria-hidden="true" />
        <span className="truncate">{exitInfo.short}</span>
      </span>
    );

    const needsExitTooltip = exitInfo.isMulti || exitInfo.primary.kind === "container";
    return (
      <div className="flex min-w-0 items-center gap-1.5">
        {flowChip}
        {needsExitTooltip ? <Tooltip content={exitInfo.full}>{exitNode}</Tooltip> : exitNode}
      </div>
    );
  };

  const renderSourceIdentity = (row: TrafficAttributionRow) => {
    const isRouter = row.sourceKind === "router";
    const isExternal = row.sourceKind === "external";
    const isUnidentified = row.sourceKind === "unidentified";
    const primaryLabel = isRouter ? t("insights.traffic.routerSelf") : row.deviceDisplayName;

    return (
      <div className="flex min-w-0 items-center gap-2">
        <IconTile size="sm" tone="subtle">
          {isRouter ? (
            <DeviceArtwork kind="router" className="size-3.5" />
          ) : isExternal ? (
            <Globe className="size-3.5 text-muted" strokeWidth={1.7} aria-hidden="true" />
          ) : (
            <DeviceArtwork kind={row.deviceKind} className="size-3.5" />
          )}
        </IconTile>
        {row.device && !isRouter && !isExternal && !isUnidentified ? (
          <button
            type="button"
            onClick={() => onSelectDevice(row.device!)}
            className="flex min-w-0 cursor-pointer items-baseline gap-2 text-left hover:text-accent focus-visible:outline-2 focus-visible:outline-accent"
          >
            <span
              className={cn(
                "truncate text-[0.8125rem] font-medium text-ink transition-colors hover:text-accent",
                row.deviceUnnamed && "font-mono text-xs",
              )}
            >
              {primaryLabel}
            </span>
            {!row.deviceUnnamed && row.deviceIp ? (
              <span className="hidden shrink-0 font-mono text-[0.6875rem] text-hint xl:inline">
                {row.deviceIp}
              </span>
            ) : null}
          </button>
        ) : (
          <div className="flex min-w-0 items-center gap-1.5">
            <span
              className={cn(
                "truncate text-[0.8125rem] font-medium text-ink",
                (isExternal || isUnidentified) && "font-mono text-xs",
              )}
            >
              {primaryLabel}
            </span>
            {isRouter ? (
              <span className="shrink-0 rounded-badge bg-surface-subtle px-1.5 py-0.5 text-[0.6875rem] leading-none font-medium text-muted">
                {t("insights.traffic.sourceRouterTag")}
              </span>
            ) : isExternal ? (
              <span className="shrink-0 rounded-badge bg-surface-subtle px-1.5 py-0.5 text-[0.6875rem] leading-none text-hint">
                {t("insights.traffic.sourceExternalTag")}
              </span>
            ) : isUnidentified ? (
              <span className="shrink-0 rounded-badge bg-surface-subtle px-1.5 py-0.5 text-[0.6875rem] leading-none text-hint">
                {t("insights.traffic.sourceUnidentifiedTag")}
              </span>
            ) : null}
            {isRouter && row.deviceIp ? (
              <span className="hidden shrink-0 font-mono text-[0.6875rem] text-hint xl:inline">
                {row.deviceIp}
              </span>
            ) : null}
          </div>
        )}
      </div>
    );
  };

  return (
    <section
      data-slot="traffic-attribution-table"
      className="rounded-card border border-hairline bg-surface px-4 py-3.5 shadow-card sm:px-5 lg:px-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-sm font-semibold text-ink">{t("insights.traffic.table.title")}</h3>
          <span className="rounded-badge bg-surface-subtle px-1.5 py-0.5 text-xs text-hint tabular-nums">
            {t("insights.traffic.table.entriesCount", { count: groups.length })}
          </span>
        </div>

        {selectedFilter ? (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1.5 rounded-badge border border-accent/25 bg-accent-soft px-2 py-1 text-xs font-medium text-accent">
              <span className="max-w-[14rem] truncate">
                {t("insights.traffic.table.filteredBy", { label: selectedFilter.label })}
              </span>
              <button
                type="button"
                aria-label={t("insights.traffic.table.clearFilter")}
                onClick={onClearFilter}
                className="inline-flex size-4 cursor-pointer items-center justify-center rounded-full hover:bg-accent/15 focus-visible:outline-2 focus-visible:outline-accent"
              >
                <X className="size-3" strokeWidth={2} aria-hidden="true" />
              </button>
            </span>

            {selectedFilter.kind === "device" && selectedFilter.device ? (
              <Button
                variant="secondary"
                size="xs"
                onClick={() => onSelectDevice(selectedFilter.device!)}
              >
                {t("insights.traffic.table.inspectDevice")}
              </Button>
            ) : null}

            {selectedFilter.kind === "route" && !selectedFilter.isOtherRoutes && !capture && selectedFilter.sampleDomain ? (
              <Button
                variant="secondary"
                size="xs"
                onClick={() => onTraceRoute(selectedFilter.sampleDomain, null, selectedFilter.flowId)}
              >
                <Compass className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                {t("insights.traffic.table.traceFlow")}
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>

      {groups.length === 0 ? (
        <p className="border-t border-hairline py-6 text-center text-xs text-muted">
          {t(selectedFilter ? "insights.traffic.table.emptyFiltered" : "insights.traffic.table.empty")}
        </p>
      ) : (
        <>
          {isDesktop ? (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left tabular-nums">
                <thead>
                  <tr className="border-y border-hairline text-xs font-medium text-hint">
                    <th className="py-2 pr-3 font-medium">{t("insights.traffic.table.colDevice")}</th>
                    <th className="px-3 py-2 font-medium">{t("insights.traffic.table.colFlowExit")}</th>
                    <th className="px-3 py-2 text-right font-medium">{t("insights.traffic.table.colDownload")}</th>
                    <th className="px-3 py-2 text-right font-medium">{t("insights.traffic.table.colUpload")}</th>
                    <th className="w-[8.5rem] px-3 py-2 text-right font-medium">{t("insights.traffic.table.colShare")}</th>
                    <th className="py-2 pl-3 text-right font-medium">
                      {t(unitMode === "bytes" ? "insights.traffic.table.colConnections" : "insights.traffic.table.colTotal")}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-hairline">
                  {visibleGroups.map((group) => {
                    const isMulti = group.rows.length > 1;
                    const expanded = isMulti && expandedDevices.has(group.deviceId);
                    const primaryColor = FLOW_COLOR_CSS[group.primary.routeColorKey];
                    const primaryFlowLabel = formatFlowLabel(t, {
                      flowId: group.primary.flowId,
                      isDefault: group.primary.isDefault,
                      isUnattributed: group.primary.isUnattributed,
                      routeLabel: group.primary.routeLabel,
                    });

                    return (
                      <Fragment key={group.deviceId}>
                        <tr className="transition-colors hover:bg-surface-subtle/60">
                          <td className="py-2.5 pr-3">
                            <div className="flex min-w-0 items-center gap-1.5">
                              {isMulti ? (
                                <button
                                  type="button"
                                  aria-expanded={expanded}
                                  aria-label={t(expanded ? "insights.traffic.table.collapseFlows" : "insights.traffic.table.expandFlows")}
                                  onClick={() => toggleExpanded(group.deviceId)}
                                  className="inline-flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-badge text-hint transition-colors hover:bg-surface-subtle hover:text-ink focus-visible:outline-2 focus-visible:outline-accent"
                                >
                                  <ChevronRight
                                    className={cn("size-3.5 transition-transform", expanded && "rotate-90")}
                                    strokeWidth={1.8}
                                    aria-hidden="true"
                                  />
                                </button>
                              ) : (
                                <span className="size-5 shrink-0" aria-hidden="true" />
                              )}
                              {renderSourceIdentity(group.primary)}
                            </div>
                          </td>

                          <td className="px-3 py-2.5">
                            {isMulti ? (
                              <button
                                type="button"
                                aria-expanded={expanded}
                                onClick={() => toggleExpanded(group.deviceId)}
                                className="inline-flex cursor-pointer items-center gap-1.5 rounded-badge bg-surface-subtle px-2 py-0.5 text-xs font-medium text-ink transition-colors hover:bg-accent-soft hover:text-accent focus-visible:outline-2 focus-visible:outline-accent"
                              >
                                <span
                                  aria-hidden="true"
                                  className="size-1.5 shrink-0 rounded-full"
                                  style={{ backgroundColor: primaryColor }}
                                />
                                <span className="max-w-[10rem] truncate">{primaryFlowLabel}</span>
                                <span className="shrink-0 text-hint">
                                  {t("insights.traffic.table.moreFlows", { count: group.rows.length - 1 })}
                                </span>
                              </button>
                            ) : (
                              renderFlowExitCell(group.primary)
                            )}
                          </td>

                          <td className="px-3 py-2.5 text-right">
                            <MetricCell
                              value={group.download}
                              unitMode={unitMode}
                              emphasized={direction === "download" || direction === "total"}
                            />
                          </td>

                          <td className="px-3 py-2.5 text-right">
                            <MetricCell
                              value={group.upload}
                              unitMode={unitMode}
                              emphasized={direction === "upload"}
                            />
                          </td>

                          <td className="px-3 py-2.5 text-right">
                            <ShareCell
                              metricValue={group.metricValue}
                              totalMetric={totalAllMetric}
                              color={primaryColor}
                            />
                          </td>

                          <td className="py-2.5 pl-3 text-right">
                            {unitMode === "bytes" ? (
                              <span className="text-xs font-medium text-ink">
                                {formatNumber(group.connectCount)}
                              </span>
                            ) : (
                              <MetricCell value={group.download + group.upload} unitMode="bps" emphasized />
                            )}
                          </td>
                        </tr>

                        {expanded
                          ? group.rows.map((subRow) => {
                              const subColor = FLOW_COLOR_CSS[subRow.routeColorKey];
                              return (
                                <tr
                                  key={subRow.id}
                                  className="bg-surface-subtle/35 transition-colors hover:bg-surface-subtle/65"
                                >
                                  <td className="py-2 pr-3 pl-9 text-xs text-hint" />
                                  <td className="px-3 py-2">{renderFlowExitCell(subRow)}</td>
                                  <td className="px-3 py-2 text-right">
                                    <MetricCell
                                      value={subRow.download}
                                      unitMode={unitMode}
                                      emphasized={direction === "download"}
                                    />
                                  </td>
                                  <td className="px-3 py-2 text-right">
                                    <MetricCell
                                      value={subRow.upload}
                                      unitMode={unitMode}
                                      emphasized={direction === "upload"}
                                    />
                                  </td>
                                  <td className="px-3 py-2 text-right">
                                    <ShareCell
                                      metricValue={subRow.metricValue}
                                      totalMetric={totalAllMetric}
                                      color={subColor}
                                    />
                                  </td>
                                  <td className="py-2 pl-3 text-right">
                                    {unitMode === "bytes" ? (
                                      <span className="text-xs text-muted">
                                        {formatNumber(subRow.connectCount)}
                                      </span>
                                    ) : (
                                      <MetricCell value={subRow.download + subRow.upload} unitMode="bps" />
                                    )}
                                  </td>
                                </tr>
                              );
                            })
                          : null}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <ul className="divide-y divide-hairline border-t border-hairline tabular-nums">
              {visibleGroups.map((group) => {
                const isMulti = group.rows.length > 1;
                const expanded = isMulti && expandedDevices.has(group.deviceId);
                const primaryColor = FLOW_COLOR_CSS[group.primary.routeColorKey];
                const primaryFlowLabel = formatFlowLabel(t, {
                  flowId: group.primary.flowId,
                  isDefault: group.primary.isDefault,
                  isUnattributed: group.primary.isUnattributed,
                  routeLabel: group.primary.routeLabel,
                });

                return (
                  <li key={group.deviceId} className="space-y-1.5 py-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 flex-1 items-center gap-1.5">
                        {isMulti ? (
                          <button
                            type="button"
                            aria-expanded={expanded}
                            aria-label={t(expanded ? "insights.traffic.table.collapseFlows" : "insights.traffic.table.expandFlows")}
                            onClick={() => toggleExpanded(group.deviceId)}
                            className="inline-flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-badge text-hint"
                          >
                            <ChevronRight
                              className={cn("size-3.5 transition-transform", expanded && "rotate-90")}
                              strokeWidth={1.8}
                              aria-hidden="true"
                            />
                          </button>
                        ) : null}
                        {renderSourceIdentity(group.primary)}
                      </div>
                      <span className="shrink-0 text-xs font-medium text-muted">
                        {formatShareText(group.metricValue, totalAllMetric)}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs">
                      <div className="min-w-0">
                        {isMulti ? (
                          <button
                            type="button"
                            aria-expanded={expanded}
                            onClick={() => toggleExpanded(group.deviceId)}
                            className="inline-flex cursor-pointer items-center gap-1 rounded-badge bg-surface-subtle px-1.5 py-0.5 text-xs font-medium text-ink"
                          >
                            <span
                              aria-hidden="true"
                              className="size-1.5 shrink-0 rounded-full"
                              style={{ backgroundColor: primaryColor }}
                            />
                            <span className="max-w-[8rem] truncate">{primaryFlowLabel}</span>
                            <span className="shrink-0 text-hint">
                              {t("insights.traffic.table.moreFlows", { count: group.rows.length - 1 })}
                            </span>
                          </button>
                        ) : (
                          renderFlowExitCell(group.primary)
                        )}
                      </div>

                      <div className="flex items-center gap-2.5 text-xs">
                        <TrafficPair
                          download={group.download}
                          upload={group.upload}
                          unitMode={unitMode}
                          emphasizedDirection={direction}
                        />
                        {unitMode === "bytes" && group.connectCount !== null ? (
                          <span className="text-hint">
                            {formatNumber(group.connectCount)} {t("insights.traffic.connectionsShort")}
                          </span>
                        ) : null}
                      </div>
                    </div>

                    {expanded ? (
                      <div className="mt-1.5 space-y-1.5 border-l border-hairline pl-3">
                        {group.rows.map((subRow) => (
                          <div key={subRow.id} className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            {renderFlowExitCell(subRow)}
                            <div className="flex items-center gap-2">
                              <TrafficPair
                                download={subRow.download}
                                upload={subRow.upload}
                                unitMode={unitMode}
                                emphasizedDirection={direction}
                              />
                              <span className="text-hint">{formatShareText(subRow.metricValue, totalAllMetric)}</span>
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}

          {remaining > 0 || visibleCount > INITIAL_PAGE_SIZE ? (
            <div className="mt-2 flex items-center justify-center gap-2 border-t border-hairline pt-2.5">
              {remaining > 0 ? (
                <Button variant="ghost" size="xs" onClick={() => setVisibleCount((c) => c + MORE_BATCH_SIZE)}>
                  {t("insights.traffic.table.showMoreBatch", { next: nextBatch, total: groups.length })}
                </Button>
              ) : null}
              {visibleCount > INITIAL_PAGE_SIZE ? (
                <Button variant="ghost" size="xs" onClick={() => setVisibleCount(INITIAL_PAGE_SIZE)}>
                  {t("insights.traffic.table.showLess")}
                </Button>
              ) : null}
            </div>
          ) : null}
        </>
      )}
    </section>
  );
}
