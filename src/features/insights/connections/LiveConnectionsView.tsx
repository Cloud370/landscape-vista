import { useCallback, useMemo, useState, type ReactNode } from "react";
import { Database, Network } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { ActiveFilterBar } from "@/components/ui/data-view/active-filters";
import type { ToolbarSortOption } from "@/components/ui/data-view/data-toolbar";
import { EmptyResult } from "@/components/ui/data-view/empty";
import { DataList } from "@/components/ui/data-view/list";
import { LiveLock } from "@/components/ui/data-view/live-lock";
import { LoadMoreBar } from "@/components/ui/data-view/pager";
import { QuerySearch, type QuerySuggestionGroup } from "@/components/ui/data-view/search-field";
import { DataTable } from "@/components/ui/data-view/table";
import { ScopePicker } from "@/components/ui/scope-picker";
import { WorkbenchBar } from "@/components/ui/workbench-bar";
import {
  matchesIp,
  matchesText,
  removeQueryToken,
  upsertQueryToken,
  type EmptyRecoveryHint,
  type FacetSpec,
  type SortDirection,
  type SortSpec,
} from "@/lib/domain/collection";
import { useCollectionView, type ExternalCollectionFilter } from "@/lib/hooks/useCollectionView";
import { useMediaQuery } from "@/lib/hooks/useMediaQuery";
import { InsightsFilters } from "../InsightsFilters";
import { InsightsLedger } from "../InsightsLedger";
import { InsightToolbarAction } from "../InsightToolbarAction";
import { formatProtoLabel } from "./ConnectionDetailModal";
import { ConnectionsScatterStage } from "./ConnectionsScatterStage";
import { buildLiveConnectionColumns, LiveConnectionMobileRow } from "./LiveConnectionCells";
import {
  getLiveConnectionHysteresisMetric,
  LIVE_CONNECTION_COMPARATORS,
  parseL4ProtoInput,
  type FlowDisplayMeta,
  type LiveConnectionRow,
} from "./model";
import {
  matchesDurationBucket,
  matchesScatterRegion,
  type MobileDurationBucketId,
  type ScatterRegionId,
} from "./scatter-model";

const INITIAL_PAGE_SIZE = 30;
const PAGE_STEP = 50;
const TOKEN_KEYS = ["proto", "flow", "src", "dst", "port", "status", "iface"] as const;
const EXTERNAL_URL_TOKENS = ["src", "dst", "flow", "proto", "iface"] as const;
const TOKEN_KEY_SET = new Set<string>(TOKEN_KEYS);
const DEFAULT_SORT: SortSpec = { key: "ingress", dir: "desc" };
const DEFAULT_SORT_DIR: Readonly<Record<string, SortDirection>> = {
  ingress: "desc",
  egress: "desc",
  duration: "desc",
  src: "asc",
  dst: "asc",
  proto: "asc",
};

interface LiveConnectionsViewProps {
  views: ReactNode;
  actions: ReactNode;
  warning: ReactNode;
  rows: readonly LiveConnectionRow[];
  flows: ReadonlyMap<number, FlowDisplayMeta>;
  isLoading: boolean;
  isUnavailable: boolean;
  isError: boolean;
  onRetry: () => void;
  onSelectRow: (row: LiveConnectionRow) => void;
}

export function LiveConnectionsView({
  views,
  actions,
  warning,
  rows,
  flows,
  isLoading,
  isUnavailable,
  isError,
  onRetry,
  onSelectRow,
}: LiveConnectionsViewProps) {
  const { t } = useTranslation();
  const isDesktop = useMediaQuery("(min-width: 768px)");
  const [showScatter, setShowScatter] = useState(false);

  const [regionFilter, setRegionFilter] = useState<ScatterRegionId | null>(null);
  const [durationBucket, setDurationBucket] = useState<MobileDurationBucketId | null>(null);
  const [hoveredTableRowId, setHoveredTableRowId] = useState<string | null>(null);
  const [hoveredScatterRowIds, setHoveredScatterRowIds] = useState<ReadonlySet<string> | null>(null);

  const protoLabelByKey = useCallback(
    (key: string): string => {
      if (key === "tcp") return t("connections.proto.tcp");
      if (key === "udp") return t("connections.proto.udp");
      if (key === "icmp") return t("connections.proto.icmp");
      if (key === "icmpv6") return t("connections.proto.icmpv6");
      if (key.startsWith("other:")) return t("connections.proto.other", { num: key.slice(6) });
      return key.toUpperCase();
    },
    [t],
  );

  const facets = useMemo<FacetSpec<LiveConnectionRow>[]>(
    () => [
      {
        id: "fproto",
        label: t("connections.live.facetProto"),
        multi: true,
        getValues: (row) => [row.protoKey],
        formatOption: (value) => ({ label: protoLabelByKey(value) }),
      },
      {
        id: "fflow",
        label: t("connections.live.facetFlow"),
        multi: true,
        getValues: (row) => [String(row.flowId)],
        formatOption: (value) => {
          const meta = flows.get(Number(value));
          return { label: meta?.label ?? `#${value}`, color: meta?.color };
        },
      },
      {
        id: "fstatus",
        label: t("connections.live.facetStatus"),
        multi: true,
        getValues: (row) => [row.status],
        formatOption: (value) => ({ label: t(`connections.status.${value}`, { defaultValue: value }) }),
      },
      {
        id: "fgress",
        label: t("connections.live.facetGress"),
        multi: true,
        getValues: (row) => [row.gressKey],
        formatOption: (value) => ({ label: t(`connections.gress.${value}`, { defaultValue: value }) }),
      },
    ],
    [flows, protoLabelByKey, t],
  );

  const searchConfig = useMemo(
    () => ({
      getTextFields: (row: LiveConnectionRow) => ({
        primary: row.srcDeviceName ?? row.srcIp,
        secondary: [row.dstIp, row.flowLabel, row.ifaceName, formatProtoLabel(t, row.l4Proto)],
        ips: [row.srcIp, row.dstIp],
      }),
      tokenKeys: TOKEN_KEYS,
      tokenLabels: {
        proto: t("connections.live.tokenProto"),
        flow: t("connections.live.tokenFlow"),
        src: t("connections.live.tokenSrc"),
        dst: t("connections.live.tokenDst"),
        port: t("connections.live.tokenPort"),
        status: t("connections.live.tokenStatus"),
        iface: t("connections.detail.iface"),
      },
      tokenMatchers: {
        proto: (row: LiveConnectionRow, val: string) => {
          const parsed = parseL4ProtoInput(val);
          if (parsed !== undefined) return row.l4Proto === parsed;
          return matchesText(formatProtoLabel(t, row.l4Proto), val) || matchesText(row.protoKey, val);
        },
        flow: (row: LiveConnectionRow, val: string) =>
          String(row.flowId) === val.trim() || matchesText(row.flowLabel, val),
        iface: (row: LiveConnectionRow, val: string) =>
          String(row.ifindex) === val.trim() || matchesText(row.ifaceName, val),
        src: (row: LiveConnectionRow, val: string) =>
          matchesIp(row.srcIp, val) || (row.srcDeviceName ? matchesText(row.srcDeviceName, val) : false),
        dst: (row: LiveConnectionRow, val: string) => matchesIp(row.dstIp, val),
        port: (row: LiveConnectionRow, val: string) => {
          const num = Number(val.trim());
          return Number.isInteger(num) && (row.srcPort === num || row.dstPort === num);
        },
        status: (row: LiveConnectionRow, val: string) => {
          const clean = val.trim().toLowerCase();
          return row.status === clean || matchesText(t(`connections.status.${row.status}`), clean);
        },
      },
      formatTokenValue: (key: string, val: string) => {
        if (key === "flow") {
          const id = Number(val);
          if (Number.isInteger(id)) return flows.get(id)?.label ?? val;
        }
        if (key === "iface") return rows.find((row) => String(row.ifindex) === val)?.ifaceName ?? val;
        if (key === "proto") {
          const num = parseL4ProtoInput(val);
          if (num !== undefined) return formatProtoLabel(t, num);
        }
        if (key === "status" && (val === "active" || val === "disabled" || val === "unknow")) {
          return t(`connections.status.${val}`);
        }
        return val;
      },
      textConditionLabel: t("collection.searchLabel"),
    }),
    [flows, rows, t],
  );

  const externalFilters = useMemo<ExternalCollectionFilter<LiveConnectionRow>[]>(() => {
    const list: ExternalCollectionFilter<LiveConnectionRow>[] = [];
    if (regionFilter) {
      list.push({
        id: `scatter-region:${regionFilter}`,
        key: "scatterRegion",
        label: t("connections.scatter.filterRegionLabel"),
        valueLabel:
          regionFilter === "zero"
            ? t("connections.scatter.filterRegionZero")
            : t(`connections.scatter.filterRegions.${regionFilter}`),
        predicate: (row) => matchesScatterRegion(row, regionFilter),
        onRemove: () => setRegionFilter(null),
      });
    }
    if (durationBucket) {
      list.push({
        id: `scatter-duration:${durationBucket}`,
        key: "scatterDuration",
        label: t("connections.live.colDuration"),
        valueLabel: t(`connections.scatter.buckets.${durationBucket}`),
        predicate: (row) => matchesDurationBucket(row, durationBucket),
        onRemove: () => setDurationBucket(null),
      });
    }
    return list;
  }, [regionFilter, durationBucket, t]);

  // CRITICAL UX: Start order-frozen by default (`defaultFrozen: true`) so 600+ rows stay readable.
  const view = useCollectionView<LiveConnectionRow>({
    items: rows,
    getId: (row) => row.id,
    search: searchConfig,
    facets,
    comparators: LIVE_CONNECTION_COMPARATORS,
    defaultSort: DEFAULT_SORT,
    defaultSortDirByKey: DEFAULT_SORT_DIR,
    live: {
      enabled: true,
      defaultFrozen: true,
      hysteresisRatio: 1.25,
      getHysteresisMetric: getLiveConnectionHysteresisMetric,
    },
    pageSize: INITIAL_PAGE_SIZE,
    pageStep: PAGE_STEP,
    urlSync: {
      enabled: true,
      externalTokenParams: EXTERNAL_URL_TOKENS,
    },
    externalFilters,
  });

  // Shared rate scale across visible rows so download/upload micro-bars are directly comparable.
  const maxRateBps = useMemo(() => {
    let max = 0;
    for (const row of view.visibleItems) {
      if (row.ingressBps > max) max = row.ingressBps;
      if (row.egressBps > max) max = row.egressBps;
    }
    return max;
  }, [view.visibleItems]);

  const suggestionGroups = useMemo<QuerySuggestionGroup[]>(() => {
    const protoFacet = view.computedFacets.find((f) => f.id === "fproto");
    const flowFacet = view.computedFacets.find((f) => f.id === "fflow");
    const statusFacet = view.computedFacets.find((f) => f.id === "fstatus");
    const portCounts = new Map<number, number>();
    for (const row of rows) {
      if (row.dstPort > 0) portCounts.set(row.dstPort, (portCounts.get(row.dstPort) ?? 0) + 1);
    }
    const topPorts = [...portCounts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([port, count]) => ({ value: String(port), label: String(port), count }));

    return [
      {
        key: "proto",
        label: t("connections.live.tokenProto"),
        options: (protoFacet?.options ?? []).map((opt) => ({
          value: opt.value.startsWith("other:") ? opt.value.slice(6) : opt.value,
          label: opt.label,
          count: opt.count,
        })),
      },
      {
        key: "flow",
        label: t("connections.live.tokenFlow"),
        options: (flowFacet?.options ?? []).map((opt) => ({
          value: opt.value,
          label: opt.label,
          count: opt.count,
          color: opt.color,
        })),
      },
      { key: "port", label: t("connections.live.tokenPort"), options: topPorts },
      {
        key: "status",
        label: t("connections.live.tokenStatus"),
        options: (statusFacet?.options ?? []).map((opt) => ({
          value: opt.value,
          label: opt.label,
          count: opt.count,
        })),
      },
    ];
  }, [rows, view.computedFacets, t]);

  const sortOptions = useMemo<ToolbarSortOption[]>(
    () => [
      { key: "ingress", label: t("connections.live.colDownload") },
      { key: "egress", label: t("connections.live.colUpload") },
      { key: "duration", label: t("connections.live.colDuration") },
      { key: "src", label: t("connections.live.colSource") },
      { key: "dst", label: t("connections.live.colDestination") },
    ],
    [t],
  );

  const columns = useMemo(
    () =>
      buildLiveConnectionColumns(t, {
        maxRateBps,
        highlightedRowIds: hoveredScatterRowIds,
        onFilterFlow: (flowId) => view.upsertToken("flow", String(flowId)),
      }),
    [t, maxRateBps, hoveredScatterRowIds, view],
  );

  const liveLockTooltip = view.liveLock.pendingReorderCount > 0 && view.liveLock.isFrozen
    ? t("collection.liveLockTipPending", { count: view.liveLock.pendingReorderCount })
    : view.liveLock.isFrozen
      ? t("collection.liveLockTipFrozen")
      : t("collection.liveLockTipLive");

  const formatRecovery = (hint: EmptyRecoveryHint) => {
    const label = hint.condition.valueLabel
      ? `${hint.condition.label}: ${hint.condition.valueLabel}`
      : hint.condition.label;
    return t("collection.recoverRemove", { label, count: hint.recoveredCount });
  };

  const handleToggleRegion = useCallback((region: ScatterRegionId) => {
    setRegionFilter((prev) => (prev === region ? null : region));
  }, []);

  const handleToggleDurationBucket = useCallback((bucket: MobileDurationBucketId) => {
    setDurationBucket((prev) => (prev === bucket ? null : bucket));
  }, []);

  const handleToggleProto = useCallback(
    (protoKey: string) => {
      view.toggleFacetValue("fproto", protoKey);
    },
    [view],
  );

  const scopeToken = view.parsedQuery.tokens.find(({ key }) => key === "flow" || key === "iface");
  const { observedFlows, scopeOptions } = useMemo(() => {
    const interfaces = new Map(rows.map((row) => [row.ifindex, row.ifaceName]));
    const observedFlows = new Map(rows.map((row) => [row.flowId, { label: row.flowLabel, color: row.flowColor }]));
    for (const [id, flow] of flows) observedFlows.set(id, flow);
    const scopeOptions = [
      ...[...observedFlows].sort(([a], [b]) => a - b).map(([id, flow]) => ({
        value: `flow:${id}`, label: flow.label, code: `#${id}`, searchText: t("connections.live.facetFlow"),
      })),
      ...[...interfaces].map(([id, label]) => ({
        value: `iface:${id}`, label, searchText: t("connections.detail.iface"),
      })),
    ];
    return { observedFlows, scopeOptions };
  }, [rows, flows, t]);
  const scopeValue = scopeToken ? `${scopeToken.key}:${scopeToken.value}` : "all";
  const setScope = (next: string) => {
    const cleared = view.parsedQuery.tokens
      .filter(({ key }) => key === "flow" || key === "iface")
      .reduce((query, { key, value }) => removeQueryToken(query, key, value, TOKEN_KEY_SET), view.rawQuery);
    const [key, value] = next.split(":");
    view.setQuery(key && value ? upsertQueryToken(cleared, key, value, TOKEN_KEY_SET) : cleared);
  };
  const selectedFlow = scopeToken?.key === "flow" ? observedFlows.get(Number(scopeToken.value)) : undefined;
  const available = !isLoading && !isUnavailable && !isError;

  return (
    <>
      <WorkbenchBar
        views={views}
        scope={available && (
          <div className="flex min-w-0 items-center gap-1.5 @min-[44rem]/workbench-bar:w-32">
            {selectedFlow && <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full" style={{ backgroundColor: selectedFlow.color }} />}
            <ScopePicker label={t("connections.live.scopeLabel")} value={scopeValue} onChange={setScope}
              all={{ value: "all", label: t("connections.live.scopeAll") }} options={scopeOptions} />
          </div>
        )}
        search={available && (
          <div className="flex min-w-0 items-center gap-1">
            <QuerySearch
              value={view.rawQuery}
              onChange={view.setQuery}
              placeholder={t("connections.live.searchPlaceholder")}
              clearLabel={t("collection.searchClear")}
              suggestionsLabel={t("collection.suggestionsLabel")}
              suggestions={suggestionGroups}
              onSelectToken={view.upsertToken}
              onFocusChange={(focused) => view.liveLock.setAutoLock("search", focused)}
              className="w-full sm:w-full sm:flex-1 lg:w-full @min-[44rem]/workbench-bar:@max-[52rem]/workbench-bar:[&_kbd]:hidden"
            />
            <InsightsFilters facets={view.computedFacets}
              toggleFacetValue={view.toggleFacetValue} clearFacet={view.clearFacet}
              sort={view.sort} sortOptions={sortOptions} toggleSort={view.toggleSort}
              onOpenChange={(open) => view.liveLock.setAutoLock("popover", open)} />
          </div>
        )}
        liveLock={available && (
          <LiveLock
            isFrozen={view.liveLock.isFrozen}
            manualPaused={view.liveLock.manualPaused}
            pendingReorderCount={view.liveLock.pendingReorderCount}
            liveLabel={t("collection.live")}
            frozenLabel={t("connections.live.orderLocked")}
            pendingLabel={(displayCount) => t("collection.pendingUpdates", { displayCount })}
            tooltip={liveLockTooltip}
            onToggleManual={view.liveLock.toggleManualLock}
            onApplyOrder={view.liveLock.applyPendingOrder}
          />
        )}
        actions={
          <>
            {available && <InsightToolbarAction icon={Network} label={t("connections.scatter.analysis")}
              data-action="toggle-connection-analysis" aria-expanded={showScatter} aria-controls="connections-scatter"
              onClick={() => {
                setShowScatter(!showScatter);
                setHoveredScatterRowIds(null);
              }} />}
            {actions}
          </>
        }
      />
      {warning}
      <div id="connections-scatter" hidden={!showScatter}>
        {showScatter ? (
          <ConnectionsScatterStage
            rows={rows}
            isDesktop={isDesktop}
            activeRegion={regionFilter}
            activeDurationBucket={durationBucket}
            selectedProtos={view.selectedFacets.fproto ?? []}
            hoveredTableRowId={hoveredTableRowId}
            onToggleRegion={handleToggleRegion}
            onToggleDurationBucket={handleToggleDurationBucket}
            onToggleProto={handleToggleProto}
            onHoverRowIds={setHoveredScatterRowIds}
            onSelectRow={onSelectRow}
          />
        ) : null}
      </div>

      <div data-slot="connections-live-view">
        {view.activeConditions.length > 0 && (
          <div className="py-1.5">
          <ActiveFilterBar
            conditions={view.activeConditions}
            resultSummary={t("collection.resultCount", { count: view.totalMatchedCount })}
            clearAllLabel={t("collection.clearAll")}
            removeLabel={(label) => t("collection.removeCondition", { label })}
            onRemove={view.removeCondition}
            onClearAll={view.clearAllFilters}
          />
          </div>
        )}
        <InsightsLedger label={t("connections.tabs.live")}>
          {isLoading ? (
            <p className="py-12 text-center text-xs text-muted">{t("common.loading")}</p>
          ) : isUnavailable ? (
            <div data-slot="connections-live-unavailable" role="status"
              className="flex flex-col items-center gap-2 px-5 py-12 text-center">
              <Database className="size-5 text-hint" strokeWidth={1.6} aria-hidden="true" />
              <p className="text-sm font-medium text-ink">{t("connections.live.unavailableTitle")}</p>
              <p className="max-w-lg text-xs leading-relaxed text-muted">{t("connections.live.unavailableDesc")}</p>
            </div>
          ) : isError ? (
            <div className="flex flex-col items-center gap-2 py-10 text-center text-xs text-muted">
              <p className="font-medium text-ink">{t("connections.loadErrorTitle")}</p>
              <p>{t("connections.loadErrorDesc")}</p>
              <Button type="button" variant="secondary" size="xs" onClick={onRetry}>{t("common.retry")}</Button>
            </div>
          ) : view.visibleItems.length === 0 ? (
          <EmptyResult
            kind={view.activeConditions.length > 0 ? "filtered" : "empty"}
            title={t(view.activeConditions.length > 0 ? "connections.live.emptyFiltered" : "connections.live.empty")}
            description={view.activeConditions.length > 0 ? t("collection.emptyFilteredDesc") : undefined}
            recoveryHints={view.recoveryHints}
            formatRecoveryLabel={formatRecovery}
            clearAllLabel={t("collection.clearAllFilters")}
            onRemoveCondition={view.removeCondition}
            onClearAll={view.clearAllFilters}
          />
        ) : isDesktop ? (
          <DataTable
            columns={columns}
            rows={view.visibleItems}
            getRowId={(row) => row.id}
            sort={view.sort}
            onToggleSort={view.toggleSort}
            onRowActivate={onSelectRow}
            onRowClick={onSelectRow}
            onRowHoverChange={(row) => setHoveredTableRowId(row?.id ?? null)}
            onTableHoverChange={(hovered) => view.liveLock.setAutoLock("hover", hovered)}
            onFocusLockChange={(focused) => view.liveLock.setAutoLock("focus", focused)}
          />
        ) : (
          <DataList
            rows={view.visibleItems}
            getRowId={(row) => row.id}
            renderItem={(row) => <LiveConnectionMobileRow row={row} t={t} onSelect={onSelectRow} />}
          />
        )}
        </InsightsLedger>
        {available && (
          <LoadMoreBar
            summary={t("collection.showingSummary", {
              shown: view.visibleItems.length,
              total: view.totalMatchedCount,
            })}
            remainingCount={view.remainingCount}
            canCollapse={view.visibleItems.length > INITIAL_PAGE_SIZE}
            loadMoreLabel={t("connections.live.showMoreBatch", {
              next: view.nextBatchCount,
              total: view.totalMatchedCount,
            })}
            collapseLabel={t("connections.live.showLess")}
            onLoadMore={view.loadMore}
            onCollapse={view.resetPagination}
          />
        )}
      </div>
    </>
  );
}
