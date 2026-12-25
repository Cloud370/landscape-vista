import { useMemo, useState } from "react";
import { AlertTriangle, ChevronLeft, ChevronRight, Database } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { RateStack } from "@/components/ui/cells/rate-stack";
import { TruncateMiddle } from "@/components/ui/cells/truncate-middle";
import { ActiveFilterBar } from "@/components/ui/data-view/active-filters";
import { DataView } from "@/components/ui/data-view/data-view";
import { EmptyResult } from "@/components/ui/data-view/empty";
import { DataList } from "@/components/ui/data-view/list";
import { DataTable } from "@/components/ui/data-view/table";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { MeterBar } from "@/components/ui/meter-bar";
import { SegmentedControl, type SegmentedOption } from "@/components/ui/segmented-control";
import { StatusDot } from "@/components/ui/status-dot";
import type { ConnectGlobalStats, ConnectSortKey, SortOrder } from "@/lib/api/insights-meta";
import type { ActiveCondition, SortSpec } from "@/lib/domain/collection";
import { useMediaQuery } from "@/lib/hooks/useMediaQuery";
import { formatCompactBytes, formatNumber } from "@/lib/utils";
import { formatProtoLabel } from "./ConnectionDetailModal";
import { computeServerPageBounds, type PersistenceProbeState } from "./guards";
import { buildHistoryConnectionColumns, formatHistoryTime, HistoryFilterBar } from "./HistoryFilterBar";
import {
  EMPTY_HISTORY_FILTERS,
  formatEndpoint,
  HISTORY_RANGES,
  type FlowDisplayMeta,
  type HistoryConnectionRow,
  type HistoryFilterDraft,
  type HistoryRangeKey,
} from "./model";

interface HistoryConnectionsViewProps {
  persistenceState: PersistenceProbeState;
  rows: readonly HistoryConnectionRow[] | null;
  total: number;
  globalStats: ConnectGlobalStats | null;
  flows: ReadonlyMap<number, FlowDisplayMeta>;
  filters: HistoryFilterDraft;
  sort: { key: ConnectSortKey; order: SortOrder };
  offset: number;
  pageSize: number;
  isLoading: boolean;
  isFetching: boolean;
  isError: boolean;
  onRetryProbes: () => void;
  onChangeFilters: (next: HistoryFilterDraft) => void;
  onChangeSort: (next: { key: ConnectSortKey; order: SortOrder }) => void;
  onChangeOffset: (next: number) => void;
  onSelectRow: (row: HistoryConnectionRow) => void;
}

export function HistoryConnectionsView({
  persistenceState,
  rows,
  total,
  globalStats,
  flows,
  filters,
  sort,
  offset,
  pageSize,
  isLoading,
  isFetching,
  isError,
  onRetryProbes,
  onChangeFilters,
  onChangeSort,
  onChangeOffset,
  onSelectRow,
}: HistoryConnectionsViewProps) {
  const { t, i18n } = useTranslation();
  const isDesktop = useMediaQuery("(min-width: 768px)");
  const [draft, setDraft] = useState<HistoryFilterDraft>(filters);
  const [drawerOpen, setDrawerOpen] = useState(false);

  const [lastSyncedFilters, setLastSyncedFilters] = useState(filters);
  if (lastSyncedFilters !== filters) {
    setLastSyncedFilters(filters);
    setDraft(filters);
  }

  const rangeOptions = useMemo<SegmentedOption<HistoryRangeKey>[]>(
    () => HISTORY_RANGES.map((key) => ({ value: key, label: t(`connections.history.ranges.${key}`) })),
    [t],
  );

  const activeConditions = useMemo<ActiveCondition[]>(() => {
    const list: ActiveCondition[] = [];
    if (filters.srcIp.trim()) {
      list.push({ id: "srcIp", kind: "token", key: "srcIp", label: t("connections.history.filterSrcIp"), valueLabel: filters.srcIp.trim() });
    }
    if (filters.dstIp.trim()) {
      list.push({ id: "dstIp", kind: "token", key: "dstIp", label: t("connections.history.filterDstIp"), valueLabel: filters.dstIp.trim() });
    }
    if (filters.srcPort.trim()) {
      list.push({ id: "srcPort", kind: "token", key: "srcPort", label: t("connections.history.filterSrcPort"), valueLabel: filters.srcPort.trim() });
    }
    if (filters.dstPort.trim()) {
      list.push({ id: "dstPort", kind: "token", key: "dstPort", label: t("connections.history.filterDstPort"), valueLabel: filters.dstPort.trim() });
    }
    if (filters.proto) {
      list.push({
        id: "proto",
        kind: "facet",
        key: "proto",
        label: t("connections.history.filterProto"),
        valueLabel: formatProtoLabel(t, Number(filters.proto)),
      });
    }
    if (filters.flowId !== "") {
      const meta = flows.get(Number(filters.flowId));
      list.push({
        id: "flowId",
        kind: "facet",
        key: "flowId",
        label: t("connections.history.filterFlow"),
        valueLabel: meta?.label ?? `#${filters.flowId}`,
      });
    }
    if (filters.status) {
      list.push({
        id: "status",
        kind: "facet",
        key: "status",
        label: t("connections.history.filterStatus"),
        valueLabel: t(`connections.status.${filters.status}`),
      });
    }
    return list;
  }, [filters, flows, t]);

  const columns = useMemo(
    () => buildHistoryConnectionColumns(t, i18n.language),
    [i18n.language, t],
  );

  const handleToggleSort = (key: string) => {
    const validKey = (["time", "port", "ingress", "egress", "duration"] as const).find((k) => k === key);
    if (!validKey) return;
    onChangeSort(
      sort.key === validKey
        ? { key: validKey, order: sort.order === "desc" ? "asc" : "desc" }
        : { key: validKey, order: "desc" },
    );
  };

  if (persistenceState === "pending") {
    return <p className="border-t border-hairline py-12 text-center text-xs text-muted">{t("common.loading")}</p>;
  }

  if (persistenceState === "probe_error") {
    return (
      <div
        data-slot="connections-history-probe-error"
        role="status"
        className="flex flex-col items-center gap-2 border-t border-hairline px-5 py-12 text-center"
      >
        <AlertTriangle className="size-5 text-warn" strokeWidth={1.7} aria-hidden="true" />
        <p className="text-sm font-medium text-ink">{t("connections.probeErrorTitle")}</p>
        <p className="max-w-lg text-xs leading-relaxed text-muted">{t("connections.probeErrorDesc")}</p>
        <Button type="button" variant="secondary" size="xs" onClick={onRetryProbes}>
          {t("common.retry")}
        </Button>
      </div>
    );
  }

  if (persistenceState === "unavailable") {
    return (
      <div
        data-slot="connections-history-unavailable"
        role="status"
        className="flex flex-col items-center gap-2 border-t border-hairline px-5 py-12 text-center"
      >
        <Database className="size-5 text-hint" strokeWidth={1.6} aria-hidden="true" />
        <p className="text-sm font-medium text-ink">{t("connections.history.unavailableTitle")}</p>
        <p className="max-w-lg text-xs leading-relaxed text-muted">{t("connections.history.unavailableDesc")}</p>
      </div>
    );
  }

  const handleApply = (event?: React.FormEvent) => {
    event?.preventDefault();
    onChangeFilters({ ...draft });
    setDrawerOpen(false);
  };

  const handleImmediate = (next: HistoryFilterDraft) => {
    setDraft(next);
    onChangeFilters(next);
  };

  const handleReset = () => {
    const next: HistoryFilterDraft = { ...EMPTY_HISTORY_FILTERS, range: filters.range };
    setDraft(next);
    onChangeFilters(next);
    setDrawerOpen(false);
  };

  const handleRemoveCondition = (id: string) => {
    const next: HistoryFilterDraft = { ...filters, [id]: "" };
    setDraft(next);
    onChangeFilters(next);
  };

  const page = computeServerPageBounds({
    total,
    offset,
    pageSize,
    shownCount: rows?.length ?? 0,
  });
  const sortSpec: SortSpec = { key: sort.key, dir: sort.order };

  // Honest router-wide persisted byte split (never fabricated from the current 50-row page).
  const globalDl = globalStats ? formatCompactBytes(globalStats.total_ingress_bytes) : null;
  const globalUl = globalStats ? formatCompactBytes(globalStats.total_egress_bytes) : null;
  const globalTotalBytes = globalStats
    ? Math.max(0, globalStats.total_ingress_bytes) + Math.max(0, globalStats.total_egress_bytes)
    : 0;
  const globalDlPct = globalStats && globalTotalBytes > 0
    ? Math.round((Math.max(0, globalStats.total_ingress_bytes) * 100) / globalTotalBytes)
    : 0;
  const globalUlPct = globalTotalBytes > 0 ? 100 - globalDlPct : 0;

  return (
    <DataView
      variant="embedded"
      dataSlot="connections-history-view"
      header={
        <div className="flex w-full flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <GuideHoverCard
                topic="connectionHistory"
                facts={
                  globalStats && globalDl && globalUl
                    ? [
                        { label: t("connections.history.persistedCountLabel"), value: formatNumber(globalStats.total_connect_count) },
                        {
                          label: t("connections.stats.persistedVolume"),
                          value: `↓ ${globalDl.value} ${globalDl.unit} · ↑ ${globalUl.value} ${globalUl.unit}`,
                        },
                      ]
                    : []
                }
              >
                <span className="font-medium text-ink">{t("connections.tabs.history")}</span>
              </GuideHoverCard>
              <Badge variant="neutral" size="sm">
                {t("connections.history.windowBadge", { range: t(`connections.history.ranges.${filters.range}`) })}
              </Badge>
              <span className="text-hint tabular-nums">
                {t("connections.history.matchedSummary", { count: formatNumber(total) })}
              </span>
            </div>

            <SegmentedControl
              options={rangeOptions}
              value={filters.range}
              onChange={(nextRange) => handleImmediate({ ...filters, range: nextRange })}
              ariaLabel={t("connections.history.rangeLabel")}
            />
          </div>

          {/* Honest cumulative volume proportion bar from getConnectGlobalStats */}
          {globalStats && globalDl && globalUl ? (
            <div
              data-slot="history-volume-stage"
              className="rounded-control border border-hairline bg-surface-subtle/45 px-3 py-2.5 text-xs tabular-nums"
            >
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
                  <span className="font-medium text-ink">
                    {t("connections.stats.persistedTotal", { count: formatNumber(globalStats.total_connect_count) })}
                  </span>
                  <span className="text-[0.6875rem] text-hint">{t("connections.history.globalScopeNote")}</span>
                </div>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[0.6875rem]">
                  <span className="inline-flex items-center gap-1.5 text-ink">
                    <StatusDot tone="download" size="sm" />
                    <span>{`↓ ${globalDl.value} ${globalDl.unit}`}</span>
                    <span className="text-hint">{`${globalDlPct}%`}</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5 text-muted">
                    <StatusDot tone="upload" size="sm" />
                    <span>{`↑ ${globalUl.value} ${globalUl.unit}`}</span>
                    <span className="text-hint">{`${globalUlPct}%`}</span>
                  </span>
                  {globalStats.last_calculate_time > 0 ? (
                    <span className="hidden text-hint sm:inline">
                      {t("connections.stats.lastCalculated", {
                        time: formatHistoryTime(globalStats.last_calculate_time, i18n.language),
                      })}
                    </span>
                  ) : null}
                </div>
              </div>
              {globalTotalBytes > 0 ? (
                <div className="mt-2">
                  <MeterBar
                    size="md"
                    gap="hairline"
                    segments={[
                      { tone: "download", value: Math.max(0, globalStats.total_ingress_bytes) },
                      { tone: "upload", value: Math.max(0, globalStats.total_egress_bytes) },
                    ]}
                  />
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      }
      toolbar={
        <HistoryFilterBar
          t={t}
          isDesktop={isDesktop}
          draft={draft}
          activeCount={activeConditions.length}
          flows={flows}
          drawerOpen={drawerOpen}
          onDrawerOpenChange={setDrawerOpen}
          onDraftChange={setDraft}
          onApply={handleApply}
          onImmediateChange={handleImmediate}
          onReset={handleReset}
        />
      }
      activeFilters={
        <ActiveFilterBar
          conditions={activeConditions}
          resultSummary={t("collection.resultCount", { count: total })}
          clearAllLabel={t("collection.clearAll")}
          removeLabel={(label) => t("collection.removeCondition", { label })}
          onRemove={handleRemoveCondition}
          onClearAll={handleReset}
        />
      }
      footer={
        <div
          data-slot="server-pager"
          className="flex flex-wrap items-center justify-between gap-2 border-t border-hairline px-4 pt-2.5 pb-1 text-xs sm:px-5 lg:px-6"
        >
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-hint tabular-nums">
            <span>
              {total > 0
                ? t("connections.history.pageSummary", { from: page.from, to: page.to, total: formatNumber(total) })
                : t("connections.history.pageEmpty")}
            </span>
            {page.truncated ? (
              <span>
                {`· ${t("connections.history.offsetCapped", { max: formatNumber(page.maxReachableItems) })}`}
              </span>
            ) : null}
          </div>
          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              variant="secondary"
              size="xs"
              disabled={!page.hasPrev || isFetching}
              onClick={() => onChangeOffset(page.prevOffset)}
            >
              <ChevronLeft className="size-3.5" strokeWidth={1.8} aria-hidden="true" />
              {t("connections.history.prevPage")}
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="xs"
              disabled={!page.hasNext || isFetching}
              onClick={() => onChangeOffset(page.nextOffset)}
            >
              {t("connections.history.nextPage")}
              <ChevronRight className="size-3.5" strokeWidth={1.8} aria-hidden="true" />
            </Button>
          </div>
        </div>
      }
    >
      {isLoading ? (
        <p className="py-12 text-center text-xs text-muted">{t("common.loading")}</p>
      ) : isError ? (
        <div className="py-10 text-center text-xs text-muted">
          <p className="font-medium text-ink">{t("connections.loadErrorTitle")}</p>
          <p className="mt-1">{t("connections.loadErrorDesc")}</p>
        </div>
      ) : !rows || rows.length === 0 ? (
        <EmptyResult
          kind={activeConditions.length > 0 ? "filtered" : "empty"}
          title={t(activeConditions.length > 0 ? "connections.history.emptyFiltered" : "connections.history.empty")}
          clearAllLabel={t("collection.clearAllFilters")}
          onClearAll={activeConditions.length > 0 ? handleReset : undefined}
        />
      ) : isDesktop ? (
        <DataTable
          columns={columns}
          rows={rows}
          getRowId={(row) => row.id}
          sort={sortSpec}
          onToggleSort={handleToggleSort}
          onRowActivate={onSelectRow}
          onRowClick={onSelectRow}
        />
      ) : (
        <DataList
          rows={rows}
          getRowId={(row) => row.id}
          renderItem={(row) => {
            const srcEp = formatEndpoint(row.srcIp, row.srcPort, row.l4Proto);
            const dstEp = formatEndpoint(row.dstIp, row.dstPort, row.l4Proto);
            return (
              <button
                type="button"
                onClick={() => onSelectRow(row)}
                className="flex w-full cursor-pointer flex-col gap-1.5 text-left"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="flex min-w-0 items-center gap-1.5 text-xs font-medium">
                    <Badge variant={row.l4Proto === 6 ? "accent" : "neutral"} size="sm">
                      {formatProtoLabel(t, row.l4Proto)}
                    </Badge>
                    <TruncateMiddle value={srcEp} maxLen={22} mono />
                  </span>
                  <span className="shrink-0 font-mono text-[0.6875rem] text-hint">
                    {formatHistoryTime(row.lastReportTime, i18n.language)}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 text-xs">
                  <TruncateMiddle value={dstEp} maxLen={24} mono tone="muted" />
                  <RateStack download={row.ingressBytes} upload={row.egressBytes} unitMode="bytes" />
                </div>
              </button>
            );
          }}
        />
      )}
    </DataView>
  );
}
