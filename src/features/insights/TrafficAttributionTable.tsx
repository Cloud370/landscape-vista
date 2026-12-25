import { useMemo, useState } from "react";
import { ArrowRight, Box, Compass, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { DeviceArtwork } from "@/components/icons/DeviceArtwork";
import { Button } from "@/components/ui/button";
import { Tooltip } from "@/components/ui/tooltip";
import { formatFlowLabel } from "@/features/overview/useOverviewMotion";
import type { WatershedFilter } from "@/features/overview/WatershedFlow";
import type { TopDeviceSummary, WanLinkSummary } from "@/lib/domain/overview";
import type { TrafficAttributionRow } from "@/lib/domain/traffic-flow";
import type { TrafficDirection, TrafficUnitMode, WatershedFlowColorKey } from "@/lib/domain/watershed";
import { cn, formatCompactBitRate, formatCompactBytes, formatNumber } from "@/lib/utils";

const DEFAULT_ROW_LIMIT = 15;

const FLOW_COLOR_CSS: Record<WatershedFlowColorKey, string> = {
  "0": "var(--vista-flow-0)",
  "1": "var(--vista-flow-1)",
  "2": "var(--vista-flow-2)",
  "3": "var(--vista-flow-3)",
  "4": "var(--vista-flow-4)",
  slate: "var(--vista-flow-slate)",
};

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
    <span className="inline-flex items-baseline whitespace-nowrap tabular-nums">
      <span className={cn("text-xs", emphasized ? "font-semibold text-ink" : "font-medium text-muted")}>
        {formatted.value}
      </span>
      {formatted.unit ? (
        <span className="ml-0.5 text-[0.6875rem] font-normal text-hint">{formatted.unit}</span>
      ) : null}
    </span>
  );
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
  const [expanded, setExpanded] = useState(false);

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

  const visibleRows = expanded ? filteredRows : filteredRows.slice(0, DEFAULT_ROW_LIMIT);
  const hasMore = filteredRows.length > DEFAULT_ROW_LIMIT;

  return (
    <section
      data-slot="traffic-attribution-table"
      className="rounded-card border border-hairline bg-surface px-4 py-3.5 shadow-card sm:px-5 lg:px-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-sm font-semibold text-ink">{t("insights.traffic.table.title")}</h3>
          <span className="rounded-badge bg-surface-subtle px-1.5 py-0.5 text-xs text-hint tabular-nums">
            {t("insights.traffic.table.entriesCount", { count: filteredRows.length })}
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

      {filteredRows.length === 0 ? (
        <p className="border-t border-hairline py-6 text-center text-xs text-muted">
          {t(selectedFilter ? "insights.traffic.table.emptyFiltered" : "insights.traffic.table.empty")}
        </p>
      ) : (
        <>
          {/* Desktop table */}
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full border-collapse text-left tabular-nums">
              <thead>
                <tr className="border-y border-hairline text-xs font-medium text-hint">
                  <th className="py-2 pr-3 font-medium">{t("insights.traffic.table.colDevice")}</th>
                  <th className="px-3 py-2 font-medium">{t("insights.traffic.table.colFlow")}</th>
                  <th className="px-3 py-2 font-medium">{t("insights.traffic.table.colExit")}</th>
                  <th className="px-3 py-2 text-right font-medium">{t("insights.traffic.table.colDownload")}</th>
                  <th className="px-3 py-2 text-right font-medium">{t("insights.traffic.table.colUpload")}</th>
                  <th className="w-[8.5rem] px-3 py-2 text-right font-medium">{t("insights.traffic.table.colShare")}</th>
                  <th className="py-2 pl-3 text-right font-medium">
                    {t(unitMode === "bytes" ? "insights.traffic.table.colConnections" : "insights.traffic.table.colTotal")}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-hairline">
                {visibleRows.map((row) => {
                  const flowColor = FLOW_COLOR_CSS[row.routeColorKey];
                  const flowLabel = formatFlowLabel(t, {
                    flowId: row.flowId,
                    isDefault: row.isDefault,
                    routeLabel: row.routeLabel,
                  });
                  const exitLabel = row.exitKind === "default" || !row.exitDisplayName
                    ? t("overview.watershed.defaultExit")
                    : row.exitDisplayName;
                  const canTrace = !capture && Boolean(row.sampleDomain);

                  return (
                    <tr
                      key={row.id}
                      className="transition-colors hover:bg-surface-subtle/60"
                    >
                      <td className="py-2.5 pr-3">
                        <div className="flex min-w-0 items-center gap-2">
                          <span className="grid size-6 shrink-0 place-items-center rounded-[6px] bg-surface-subtle">
                            <DeviceArtwork kind={row.deviceKind} className="size-3.5" />
                          </span>
                          {row.device ? (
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
                                {row.deviceDisplayName}
                              </span>
                              {!row.deviceUnnamed && row.deviceIp ? (
                                <span className="hidden shrink-0 font-mono text-[0.6875rem] text-hint xl:inline">
                                  {row.deviceIp}
                                </span>
                              ) : null}
                            </button>
                          ) : (
                            <span className="truncate text-[0.8125rem] font-medium text-ink">
                              {row.deviceDisplayName}
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="px-3 py-2.5">
                        {canTrace ? (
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
                        )}
                      </td>

                      <td className="px-3 py-2.5">
                        {row.exitWanLink ? (
                          <button
                            type="button"
                            onClick={() => onSelectWan(row.exitWanLink!)}
                            className="inline-flex max-w-[11rem] cursor-pointer items-center gap-1.5 text-xs font-medium text-muted transition-colors hover:text-accent focus-visible:outline-2 focus-visible:outline-accent"
                          >
                            <ArrowRight className="size-3 shrink-0 text-hint" strokeWidth={1.7} aria-hidden="true" />
                            <span className="truncate">{exitLabel}</span>
                          </button>
                        ) : row.exitKind === "container" ? (
                          <Tooltip content={row.exitName || exitLabel}>
                            <span className="inline-flex max-w-[11rem] items-center gap-1.5 font-mono text-xs text-muted">
                              <Box className="size-3 shrink-0 text-accent" strokeWidth={1.8} aria-hidden="true" />
                              <span className="truncate">{exitLabel}</span>
                            </span>
                          </Tooltip>
                        ) : (
                          <span className="inline-flex max-w-[11rem] items-center gap-1.5 text-xs text-hint">
                            <ArrowRight className="size-3 shrink-0 text-hint" strokeWidth={1.7} aria-hidden="true" />
                            <span className="truncate">{exitLabel}</span>
                          </span>
                        )}
                      </td>

                      <td className="px-3 py-2.5 text-right">
                        <MetricCell
                          value={row.download}
                          unitMode={unitMode}
                          emphasized={direction === "download" || direction === "total"}
                        />
                      </td>

                      <td className="px-3 py-2.5 text-right">
                        <MetricCell
                          value={row.upload}
                          unitMode={unitMode}
                          emphasized={direction === "upload"}
                        />
                      </td>

                      <td className="px-3 py-2.5">
                        <div className="flex items-center justify-end gap-2">
                          <span aria-hidden="true" className="h-1.5 w-14 overflow-hidden rounded-full bg-surface-subtle">
                            <span
                              className="vista-smooth-bar block h-full rounded-full"
                              style={{
                                width: `${Math.max(row.sharePct > 0 ? 4 : 0, Math.min(100, row.sharePct))}%`,
                                backgroundColor: flowColor,
                              }}
                            />
                          </span>
                          <span className="w-8 text-right text-xs text-muted">{row.sharePct}%</span>
                        </div>
                      </td>

                      <td className="py-2.5 pl-3 text-right">
                        {unitMode === "bytes" ? (
                          <span className="text-xs font-medium text-ink">
                            {formatNumber(row.connectCount)}
                          </span>
                        ) : (
                          <MetricCell value={row.download + row.upload} unitMode="bps" emphasized />
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile 390px stacked list */}
          <ul className="divide-y divide-hairline border-t border-hairline tabular-nums md:hidden">
            {visibleRows.map((row) => {
              const flowColor = FLOW_COLOR_CSS[row.routeColorKey];
              const flowLabel = formatFlowLabel(t, {
                flowId: row.flowId,
                isDefault: row.isDefault,
                routeLabel: row.routeLabel,
              });
              const exitLabel = row.exitKind === "default" || !row.exitDisplayName
                ? t("overview.watershed.defaultExit")
                : row.exitDisplayName;
              const canTrace = !capture && Boolean(row.sampleDomain);

              return (
                <li key={row.id} className="space-y-1.5 py-2.5">
                  <div className="flex items-center justify-between gap-2">
                    {row.device ? (
                      <button
                        type="button"
                        onClick={() => onSelectDevice(row.device!)}
                        className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left"
                      >
                        <span className="grid size-6 shrink-0 place-items-center rounded-[6px] bg-surface-subtle">
                          <DeviceArtwork kind={row.deviceKind} className="size-3.5" />
                        </span>
                        <span
                          className={cn(
                            "truncate text-[0.8125rem] font-medium text-ink",
                            row.deviceUnnamed && "font-mono text-xs",
                          )}
                        >
                          {row.deviceDisplayName}
                        </span>
                      </button>
                    ) : (
                      <span className="truncate text-[0.8125rem] font-medium text-ink">
                        {row.deviceDisplayName}
                      </span>
                    )}
                    <span className="shrink-0 text-xs font-medium text-muted">{row.sharePct}%</span>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs">
                    <div className="flex min-w-0 items-center gap-1.5">
                      {canTrace ? (
                        <button
                          type="button"
                          onClick={() => onTraceRoute(row.sampleDomain, row.device, row.flowId)}
                          className="inline-flex max-w-[9rem] cursor-pointer items-center gap-1 rounded-badge bg-surface-subtle px-1.5 py-0.5 text-xs font-medium text-ink"
                        >
                          <span
                            aria-hidden="true"
                            className="size-1.5 shrink-0 rounded-full"
                            style={{ backgroundColor: flowColor }}
                          />
                          <span className="truncate">{flowLabel}</span>
                        </button>
                      ) : (
                        <span className="inline-flex max-w-[9rem] items-center gap-1 rounded-badge bg-surface-subtle px-1.5 py-0.5 text-xs font-medium text-ink">
                          <span
                            aria-hidden="true"
                            className="size-1.5 shrink-0 rounded-full"
                            style={{ backgroundColor: flowColor }}
                          />
                          <span className="truncate">{flowLabel}</span>
                        </span>
                      )}
                      <span className="text-hint">·</span>
                      <span className={cn("truncate text-muted", row.exitKind === "container" && "font-mono")}>
                        {exitLabel}
                      </span>
                    </div>

                    <div className="flex items-center gap-2.5 text-xs">
                      <span className="inline-flex items-center gap-0.5 text-muted">
                        <span className="text-download">↓</span>
                        <MetricCell value={row.download} unitMode={unitMode} emphasized={direction !== "upload"} />
                      </span>
                      <span className="inline-flex items-center gap-0.5 text-muted">
                        <span className="text-upload">↑</span>
                        <MetricCell value={row.upload} unitMode={unitMode} emphasized={direction === "upload"} />
                      </span>
                      {unitMode === "bytes" && row.connectCount !== null ? (
                        <span className="text-hint">
                          {formatNumber(row.connectCount)} {t("insights.traffic.connectionsShort")}
                        </span>
                      ) : null}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>

          {hasMore ? (
            <div className="mt-2 flex justify-center border-t border-hairline pt-2.5">
              <Button variant="ghost" size="xs" onClick={() => setExpanded((v) => !v)}>
                {expanded
                  ? t("insights.traffic.table.showLess")
                  : t("insights.traffic.table.showMore", { count: filteredRows.length })}
              </Button>
            </div>
          ) : null}
        </>
      )}
    </section>
  );
}
