import { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Database } from "lucide-react";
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
import { SegmentedControl, type SegmentedOption } from "@/components/ui/segmented-control";
import type { ConnectGlobalStats, ConnectSortKey, SortOrder } from "@/lib/api/insights-meta";
import type { ActiveCondition, SortSpec } from "@/lib/domain/collection";
import { useMediaQuery } from "@/lib/hooks/useMediaQuery";
import { formatCompactBytes, formatNumber } from "@/lib/utils";
import { formatProtoLabel } from "./ConnectionDetailModal";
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
  available: boolean;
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
  onChangeFilters: (next: HistoryFilterDraft) => void;
  onChangeSort: (next: { key: ConnectSortKey; order: SortOrder }) => void;
  onChangeOffset: (next: number) => void;
  onSelectRow: (row: HistoryConnectionRow) => void;
}

export function HistoryConnectionsView({
  available,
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

  if (!available) {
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

  const shownCount = rows?.length ?? 0;
  const from = total > 0 && shownCount > 0 ? offset + 1 : 0;
  const to = offset + shownCount;
  const hasPrev = offset > 0;
  const hasNext = offset + pageSize < total;
  const sortSpec: SortSpec = { key: sort.key, dir: sort.order };

  return (
    <DataView
      variant="embedded"
      dataSlot="connections-history-view"
      header={
        <>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <GuideHoverCard
              topic="connectionHistory"
              facts={
                globalStats
                  ? [
                      { label: t("connections.stats.active"), value: formatNumber(globalStats.total_connect_count) },
                      {
                        label: t("connections.stats.persistedVolume"),
                        value: `${formatCompactBytes(globalStats.total_ingress_bytes).value} ${formatCompactBytes(globalStats.total_ingress_bytes).unit}`,
                      },
                    ]
                  : []
              }
            >
              <span className="font-medium text-ink">{t("connections.tabs.history")}</span>
            </GuideHoverCard>
            {globalStats ? (
              <span className="text-hint tabular-nums">
                {t("connections.stats.persistedTotal", { count: formatNumber(globalStats.total_connect_count) })}
              </span>
            ) : null}
          </div>

          <SegmentedControl
            options={rangeOptions}
            value={filters.range}
            onChange={(nextRange) => handleImmediate({ ...filters, range: nextRange })}
            ariaLabel={t("connections.history.rangeLabel")}
          />
        </>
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
          <span className="text-hint tabular-nums">
            {total > 0
              ? t("connections.history.pageSummary", { from, to, total: formatNumber(total) })
              : t("connections.history.pageEmpty")}
          </span>
          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              variant="secondary"
              size="xs"
              disabled={!hasPrev || isFetching}
              onClick={() => onChangeOffset(Math.max(0, offset - pageSize))}
            >
              <ChevronLeft className="size-3.5" strokeWidth={1.8} aria-hidden="true" />
              {t("connections.history.prevPage")}
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="xs"
              disabled={!hasNext || isFetching}
              onClick={() => onChangeOffset(offset + pageSize)}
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
