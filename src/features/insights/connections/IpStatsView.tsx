import { useMemo, useState, type ComponentProps, type ReactNode } from "react";
import { ArrowUpRight, Filter, Network } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { CopyChip } from "@/components/ui/cells/copy-chip";
import { RateStack } from "@/components/ui/cells/rate-stack";
import { DataView } from "@/components/ui/data-view/data-view";
import { EmptyResult } from "@/components/ui/data-view/empty";
import { DataList } from "@/components/ui/data-view/list";
import { DataTable, type DataTableColumn } from "@/components/ui/data-view/table";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { MetricValue } from "@/components/ui/metric-value";
import { ScopePicker } from "@/components/ui/scope-picker";
import type { WorkbenchBar } from "@/components/ui/workbench-bar";
import { StatusDot } from "@/components/ui/status-dot";
import { Tooltip } from "@/components/ui/tooltip";
import type { IpRankingItem, IpRankingResult, SortOrder } from "@/lib/api/insights-meta";
import type { SortSpec } from "@/lib/domain/collection";
import { normalizeIp } from "@/lib/domain/flow-identity";
import { useMediaQuery } from "@/lib/hooks/useMediaQuery";
import { formatCompactBitRate, formatCompactBytes, formatNumber } from "@/lib/utils";
import { InsightsLedger } from "../InsightsLedger";
import { InsightToolbarAction } from "../InsightToolbarAction";
import { HISTORY_RANGES, type HistoryRangeKey } from "./model";

interface IpStatsViewProps {
  renderBar: (controls?: ComponentProps<typeof WorkbenchBar>) => ReactNode;
  warning: ReactNode;
  direction: "source" | "destination";
  scope: "live" | "history";
  historyAvailable: boolean;
  historyRange: HistoryRangeKey;
  sort: { key: "ingress" | "egress"; order: SortOrder };
  data: IpRankingResult | null;
  deviceByIp: ReadonlyMap<string, string>;
  isLoading: boolean;
  isUnavailable: boolean;
  isError: boolean;
  onChangeDirection: (next: "source" | "destination") => void;
  onChangeScope: (next: "live" | "history") => void;
  onChangeHistoryRange: (next: HistoryRangeKey) => void;
  onChangeSort: (next: { key: "ingress" | "egress"; order: SortOrder }) => void;
  onFilterConnections: (ip: string, direction: "source" | "destination") => void;
  onInspectTraffic: (ip: string) => void;
}

export function IpStatsView({
  renderBar,
  warning,
  direction,
  scope,
  historyAvailable,
  historyRange,
  sort,
  data,
  deviceByIp,
  isLoading,
  isUnavailable,
  isError,
  onChangeDirection,
  onChangeScope,
  onChangeHistoryRange,
  onChangeSort,
  onFilterConnections,
  onInspectTraffic,
}: IpStatsViewProps) {
  const { t } = useTranslation();
  const isDesktop = useMediaQuery("(min-width: 768px)");

  const [showAnalysis, setShowAnalysis] = useState(true);
  const directionOptions = [
    { value: "source", label: t("connections.ip.source") },
    { value: "destination", label: t("connections.ip.destination") },
  ] as const;
  const scopeOptions = [
    { value: "live" as const, label: t("connections.ip.live") },
    ...(historyAvailable ? HISTORY_RANGES.map((value) => ({
      value, label: `${t("connections.ip.history")} · ${t(`connections.history.ranges.${value}`)}`,
    })) : []),
  ];

  const unitMode = data?.unit === "bytes" ? "bytes" : "bps";
  const formatMetric = unitMode === "bytes" ? formatCompactBytes : formatCompactBitRate;
  const sortSpec: SortSpec = { key: sort.key, dir: sort.order };

  const handleToggleSort = (key: string) => {
    if (key !== "ingress" && key !== "egress") return;
    if (sort.key === key) {
      onChangeSort({ key, order: sort.order === "desc" ? "asc" : "desc" });
    } else {
      onChangeSort({ key, order: "desc" });
    }
  };

  const columns = useMemo<DataTableColumn<IpRankingItem>[]>(
    () => [
      {
        id: "ip",
        label: t("connections.ip.colIp"),
        priority: 0,
        renderCell: (row) => {
          const devName = deviceByIp.get(normalizeIp(row.ip));
          return (
            <div className="min-w-0 max-w-[18rem]">
              <CopyChip
                value={row.ip}
                size="sm"
                copyLabel={t("collection.copyValue", { value: row.ip })}
                copiedLabel={t("collection.copied")}
              />
              {devName ? <p className="truncate pl-1 text-[0.6875rem] text-hint">{devName}</p> : null}
            </div>
          );
        },
      },
      {
        id: "conns",
        label: t("connections.ip.colConns"),
        align: "right",
        priority: 1,
        renderCell: (row) => <span className="text-xs font-medium text-ink">{formatNumber(row.count)}</span>,
      },
      {
        id: "ingress",
        label: t("connections.ip.colDownload"),
        align: "right",
        sortKey: "ingress",
        priority: 0,
        renderCell: (row) => {
          const dl = formatMetric(row.ingress);
          return <MetricValue value={dl.value} unit={dl.unit} weight="semibold" />;
        },
      },
      {
        id: "egress",
        label: t("connections.ip.colUpload"),
        align: "right",
        sortKey: "egress",
        priority: 1,
        renderCell: (row) => {
          const ul = formatMetric(row.egress);
          return <MetricValue value={ul.value} unit={ul.unit} tone="muted" />;
        },
      },
      {
        id: "packets",
        label: t("connections.ip.colPackets"),
        align: "right",
        priority: 2,
        renderCell: (row) => {
          const pktsKey = unitMode === "bytes" ? "connections.ip.pktsUnit" : "connections.ip.ppsUnit";
          return (
            <span className="text-xs whitespace-nowrap text-muted">
              {`↓ ${t(pktsKey, { count: formatNumber(row.ingressPackets) })} · ↑ ${t(pktsKey, { count: formatNumber(row.egressPackets) })}`}
            </span>
          );
        },
      },
      {
        id: "actions",
        label: t("connections.ip.colActions"),
        align: "right",
        priority: 0,
        renderCell: (row) => (
          <div className="inline-flex items-center justify-end gap-1">
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={() => onFilterConnections(row.ip, direction)}
            >
              <Filter className="size-3" strokeWidth={1.8} aria-hidden="true" />
              {t("connections.ip.filterConnections")}
            </Button>
            {direction === "source" ? (
              <Button
                type="button"
                variant="ghost"
                size="xs"
                onClick={() => onInspectTraffic(row.ip)}
              >
                {t("connections.ip.openTraffic")}
                <ArrowUpRight className="size-3" strokeWidth={1.8} aria-hidden="true" />
              </Button>
            ) : null}
          </div>
        ),
      },
    ],
    [deviceByIp, direction, formatMetric, onFilterConnections, onInspectTraffic, t, unitMode],
  );

  const items = useMemo(() => data?.items ?? [], [data?.items]);
  const topRanking = useMemo(() => {
    const slice = items.slice(0, 8);
    const maxCombined = slice.reduce((max, row) => Math.max(max, row.ingress + row.egress), 0);
    return { rows: slice, maxCombined };
  }, [items]);

  return (
    <>
      {renderBar({
        scope: (
          <div className="flex min-w-0 items-center gap-1.5">
            <ScopePicker label={t("connections.ip.directionLabel")} value={direction}
              options={directionOptions} onChange={onChangeDirection} />
            <ScopePicker label={t("connections.ip.scopeLabel")} value={scope === "history" ? historyRange : "live"}
              options={scopeOptions} onChange={(value) => {
                if (value === "live") onChangeScope("live");
                else if (scope !== "history" || value !== historyRange) {
                  onChangeScope("history");
                  onChangeHistoryRange(value);
                }
              }} />
          </div>
        ),
        meta: data && (
          <span className="hidden @min-[55rem]/workbench-bar:inline">
            {t("connections.ip.totalSummary", { count: formatNumber(items.length), conns: formatNumber(data.totals.count) })}
          </span>
        ),
        actions: topRanking.rows.length > 0 && (
          <InsightToolbarAction visibleLabel icon={Network} label={t("connections.scatter.analysis")} aria-expanded={showAnalysis}
            aria-controls="ip-ranking-panel" onClick={() => setShowAnalysis(!showAnalysis)} />
        ),
      })}
      {warning}
      <div data-slot="connections-ip-view">
        <InsightsLedger label={t("connections.tabs.ip")}>
      {isLoading ? (
        <p className="py-12 text-center text-xs text-muted">{t("common.loading")}</p>
      ) : isUnavailable ? (
        <EmptyResult kind="empty" title={t("connections.ip.unavailableTitle")} />
      ) : isError ? (
        <div className="py-10 text-center text-xs text-muted">
          <p className="font-medium text-ink">{t("connections.loadErrorTitle")}</p>
          <p className="mt-1">{t("connections.loadErrorDesc")}</p>
        </div>
      ) : items.length === 0 ? (
        <EmptyResult kind="empty" title={t("connections.ip.empty")} />
      ) : (
        <>
          {/* Top 8 Shared-Scale Bidirectional Ranking Stage */}
          {topRanking.rows.length > 0 && showAnalysis ? (
            <div id="ip-ranking-panel">
              <DataView variant="embedded" dataSlot="ip-ranking-stage">
                <div className="px-4 tabular-nums sm:px-5 lg:px-6">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="flex items-center gap-1.5 font-medium text-ink">
                  <GuideHoverCard
                    topic="ifaceIpStats"
                    facts={[
                      { label: t("connections.ip.directionLabel"), value: t(direction === "source" ? "connections.ip.source" : "connections.ip.destination") },
                      { label: t("connections.ip.scopeLabel"), value: t(scope === "history" ? "connections.ip.history" : "connections.ip.live") },
                      { label: t("connections.ip.colConns"), value: formatNumber(data?.totals.count ?? 0) },
                    ]}
                  >
                    {t(
                      sort.order === "asc"
                        ? direction === "source"
                          ? "connections.ip.stageLowestSourceTitle"
                          : "connections.ip.stageLowestDestTitle"
                        : direction === "source"
                          ? "connections.ip.stageTopSourceTitle"
                          : "connections.ip.stageTopDestTitle",
                      {
                        count: topRanking.rows.length,
                        metric: t(
                          sort.key === "ingress"
                            ? "connections.ip.colDownload"
                            : "connections.ip.colUpload",
                        ),
                      },
                    )}
                  </GuideHoverCard>
                </span>
                <div className="flex items-center gap-3 text-[0.6875rem] text-hint">
                  <span className="inline-flex items-center gap-1">
                    <StatusDot tone="download" size="sm" />
                    <span>{t("connections.ip.colDownload")}</span>
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <StatusDot tone="upload" size="sm" />
                    <span>{t("connections.ip.colUpload")}</span>
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-1.5 lg:grid-cols-2 lg:gap-x-6">
                {topRanking.rows.map((row, idx) => {
                  const devName = deviceByIp.get(normalizeIp(row.ip));
                  const total = row.ingress + row.egress;
                  const scaleBase = topRanking.maxCombined > 0 ? topRanking.maxCombined : 1;
                  const dlPct = total > 0 ? (row.ingress / scaleBase) * 100 : 0;
                  const ulPct = total > 0 ? (row.egress / scaleBase) * 100 : 0;
                  const dl = formatMetric(row.ingress);
                  const ul = formatMetric(row.egress);

                  return (
                    <div
                      key={row.ip}
                      className="group/bar flex items-center gap-2 rounded-control px-2 py-1.5 transition-colors hover:bg-surface-subtle/75"
                    >
                      <button
                        type="button"
                        onClick={() => onFilterConnections(row.ip, direction)}
                        className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 text-left focus-visible:outline-2 focus-visible:outline-accent"
                      >
                        <span className="w-4 shrink-0 text-right font-mono text-[0.6875rem] text-hint">
                          {idx + 1}
                        </span>
                        <div className="w-28 shrink-0 sm:w-36">
                          <p className="truncate text-xs font-medium text-ink">
                            {devName ?? row.ip}
                          </p>
                          <p className="truncate font-mono text-[0.6875rem] text-hint">
                            {devName ? row.ip : t("insights.traffic.connectionsCount", { count: row.count })}
                          </p>
                        </div>

                        {/* Shared-scale dual-tone horizontal bar */}
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex h-2 w-full overflow-hidden rounded-full bg-surface-subtle">
                            {dlPct > 0 ? (
                              <span
                                className="vista-smooth-bar h-full bg-download"
                                style={{ width: `${Math.max(1.5, dlPct)}%` }}
                              />
                            ) : null}
                            {ulPct > 0 ? (
                              <span
                                className="vista-smooth-bar h-full border-l border-surface bg-upload"
                                style={{ width: `${Math.max(1.5, ulPct)}%` }}
                              />
                            ) : null}
                          </div>
                          <div className="flex items-center justify-between gap-2 text-[0.6875rem]">
                            <span className="font-mono text-ink">{`↓ ${dl.value} ${dl.unit}`}</span>
                            <span className="font-mono text-muted">{`↑ ${ul.value} ${ul.unit}`}</span>
                          </div>
                        </div>
                      </button>

                      {direction === "source" ? (
                        <Tooltip content={t("connections.ip.openTraffic")}>
                          <button
                            type="button"
                            aria-label={t("connections.ip.openTraffic")}
                            onClick={() => onInspectTraffic(row.ip)}
                            className="inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-control text-hint transition-colors hover:bg-surface hover:text-accent focus-visible:outline-2 focus-visible:outline-accent"
                          >
                            <ArrowUpRight className="size-3.5" strokeWidth={1.8} aria-hidden="true" />
                          </button>
                        </Tooltip>
                      ) : null}
                    </div>
                  );
                })}
              </div>
                </div>
              </DataView>
            </div>
          ) : null}

          {isDesktop ? (
            <DataTable
              columns={columns}
              rows={items}
              getRowId={(row) => row.ip}
              sort={sortSpec}
              onToggleSort={handleToggleSort}
            />
          ) : (
            <DataList
              rows={items}
              getRowId={(row) => row.ip}
              renderItem={(row) => {
                const devName = deviceByIp.get(normalizeIp(row.ip));
                return (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <CopyChip
                          value={row.ip}
                          size="sm"
                          copyLabel={t("collection.copyValue", { value: row.ip })}
                          copiedLabel={t("collection.copied")}
                        />
                        {devName ? <p className="truncate pl-1 text-[0.6875rem] text-hint">{devName}</p> : null}
                      </div>
                      <span className="shrink-0 text-xs text-muted">
                        {t("insights.traffic.connectionsCount", { count: row.count })}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <RateStack download={row.ingress} upload={row.egress} unitMode={unitMode} />
                      <div className="flex items-center gap-1">
                        <Button
                          type="button"
                          variant="ghost"
                          size="xs"
                          onClick={() => onFilterConnections(row.ip, direction)}
                        >
                          {t("connections.ip.filterConnections")}
                        </Button>
                        {direction === "source" ? (
                          <Button
                            type="button"
                            variant="ghost"
                            size="xs"
                            onClick={() => onInspectTraffic(row.ip)}
                          >
                            {t("connections.ip.openTraffic")}
                          </Button>
                        ) : null}
                      </div>
                    </div>
                  </div>
                );
              }}
            />
          )}
        </>
      )}
        </InsightsLedger>
      </div>
    </>
  );
}
