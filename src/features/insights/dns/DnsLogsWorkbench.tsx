import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, ChartNoAxesCombined, CircleAlert, Database } from "lucide-react";
import { useNavigate, useSearchParams } from "react-router";
import { useTranslation } from "react-i18next";
import { WorkspaceFrame } from "@/components/layout/WorkspaceFrame";
import { Button } from "@/components/ui/button";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { RefreshButton } from "@/components/ui/refresh-button";
import { QuerySearch, type QuerySuggestionGroup } from "@/components/ui/data-view/search-field";
import { LedgerFrame } from "@/components/ui/ledger-frame";
import { ScopePicker } from "@/components/ui/scope-picker";
import { WorkbenchBar } from "@/components/ui/workbench-bar";
import type { DnsLogItem, DnsSortKey, SortOrder } from "@/lib/api/insights-meta";
import {
  removeQueryText,
  removeQueryToken,
  upsertQueryToken,
  type ActiveCondition,
} from "@/lib/domain/collection";
import { normalizeIp } from "@/lib/domain/flow-identity";
import type { LoggedDnsQuery } from "@/lib/domain/trace";
import type { TopDeviceSummary } from "@/lib/domain/overview";
import { formatNumber } from "@/lib/utils";
import { InsightToolbarAction } from "../InsightToolbarAction";
import { DnsLogDetailModal } from "./DnsLogDetailModal";
import { DnsLogsTable } from "./DnsLogsTable";
import { DnsSummaryStrip } from "./DnsSummaryStrip";
import {
  DNS_PRESETS,
  DNS_WINDOWS,
  DNS_QUERY_TYPES,
  DNS_TOKEN_KEY_SET,
  extractManagedDnsSearchSlice,
  readDnsStateFromSearchParams,
  SLOW_QUERY_THRESHOLD_MS,
  stripStatusTokens,
  writeDnsStateToSearchParams,
  type DnsPresetId,
  type DnsWindowKey,
} from "./model";
import { useDnsLogsData } from "./useDnsLogsData";

const DomainTraceDrawer = lazy(() =>
  import("@/features/diagnostics/DomainTraceDrawer").then((mod) => ({ default: mod.DomainTraceDrawer })),
);

const PAGE_SIZE = 30;
const SEARCH_DEBOUNCE_MS = 250;

export function DnsLogsWorkbench() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  // Read initial URL once on mount; external navigations reconcile via managedSlice below.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const initialState = useMemo(() => readDnsStateFromSearchParams(searchParams), []);
  const [windowKey, setWindowKey] = useState<DnsWindowKey>(initialState.window);
  const [preset, setPreset] = useState<DnsPresetId>(initialState.preset);
  const [rawQuery, setRawQuery] = useState<string>(initialState.rawQuery);
  const [debouncedQuery, setDebouncedQuery] = useState<string>(initialState.rawQuery);
  const [sort, setSort] = useState<{ key: DnsSortKey; order: SortOrder }>({ key: "time", order: "desc" });
  const [offset, setOffset] = useState(0);
  const [windowAnchorMs, setWindowAnchorMs] = useState(() => Date.now());
  const [selectedLog, setSelectedLog] = useState<DnsLogItem | null>(null);
  const [autoLocks, setAutoLocks] = useState({ focus: false, hover: false });
  const [manualPaused, setManualPaused] = useState(false);
  const [showCharts, setShowCharts] = useState(true);
  const [traceTarget, setTraceTarget] = useState<{ query: LoggedDnsQuery; device: TopDeviceSummary | null } | null>(null);

  const searchParamsRef = useRef(searchParams);
  searchParamsRef.current = searchParams;
  const livePollAnchorRef = useRef(windowAnchorMs);
  const stateRef = useRef({ windowKey, preset, rawQuery, debouncedQuery });
  stateRef.current = { windowKey, preset, rawQuery, debouncedQuery };

  const managedSlice = useMemo(() => extractManagedDnsSearchSlice(searchParams), [searchParams]);
  const lastManagedSliceRef = useRef<string>(managedSlice);

  // Outbound ONLY: writes managed params and records the slice so it never bounces back inbound.
  const commitUrl = useCallback(
    (next: { window: DnsWindowKey; preset: DnsPresetId; rawQuery: string }) => {
      const nextParams = writeDnsStateToSearchParams(searchParamsRef.current, next);
      lastManagedSliceRef.current = extractManagedDnsSearchSlice(nextParams);
      if (nextParams.toString() !== searchParamsRef.current.toString()) {
        searchParamsRef.current = nextParams;
        setSearchParams(nextParams, { replace: true });
      }
    },
    [setSearchParams],
  );

  // Inbound ONLY: react strictly to external URL navigations (deep-links, Back/Forward).
  useEffect(() => {
    if (managedSlice === lastManagedSliceRef.current) return;
    lastManagedSliceRef.current = managedSlice;
    const incoming = readDnsStateFromSearchParams(searchParamsRef.current);
    setWindowKey(incoming.window);
    setPreset(incoming.preset);
    setRawQuery(incoming.rawQuery);
    setDebouncedQuery(incoming.rawQuery);
    setOffset(0);
    if (incoming.window === "5m" || incoming.window !== stateRef.current.windowKey) setWindowAnchorMs(Date.now());
  }, [managedSlice]);

  // Debounce local search input without mutating the draft text or losing spaces mid-typing.
  useEffect(() => {
    const trimmed = rawQuery.trim();
    if (trimmed === stateRef.current.debouncedQuery) return;
    const timer = window.setTimeout(() => {
      setDebouncedQuery(trimmed);
      setOffset(0);
      if (stateRef.current.windowKey === "5m") setWindowAnchorMs(Date.now());
      commitUrl({
        window: stateRef.current.windowKey,
        preset: stateRef.current.preset,
        rawQuery: trimmed,
      });
    }, SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [rawQuery, commitUrl]);

  const frozen = manualPaused || autoLocks.focus || autoLocks.hover || selectedLog !== null || traceTarget !== null;
  const vm = useDnsLogsData({
    window: windowKey,
    preset,
    debouncedQuery,
    sort,
    offset,
    pageSize: PAGE_SIZE,
    windowAnchorMs,
    pauseLiveLogs: frozen,
    onLivePollTimestamp: (ms) => {
      livePollAnchorRef.current = ms;
    },
  });

  const setAutoLock = (reason: "focus" | "hover", locked: boolean) => {
    if (locked) vm.cancelLiveRefresh();
    setAutoLocks((previous) => previous[reason] === locked ? previous : { ...previous, [reason]: locked });
  };

  const handleSelectLog = (item: DnsLogItem) => {
    vm.cancelLiveRefresh();
    setSelectedLog(item);
  };

  const handleWindowChange = (nextWindow: DnsWindowKey) => {
    setWindowKey(nextWindow);
    setOffset(0);
    setWindowAnchorMs(Date.now());
    commitUrl({ window: nextWindow, preset, rawQuery: rawQuery.trim() });
  };

  const handlePresetChange = (nextId: string) => {
    const nextPreset = (DNS_PRESETS.find((id) => id === nextId) ?? "all") as DnsPresetId;
    // Outcome presets replace any conflicting `status:` token in the search query.
    const nextQuery =
      nextPreset === "block" || nextPreset === "filter" || nextPreset === "error" || nextPreset === "hit"
        ? stripStatusTokens(rawQuery)
        : rawQuery;
    const trimmed = nextQuery.trim();
    setPreset(nextPreset);
    setRawQuery(nextQuery);
    setDebouncedQuery(trimmed);
    setOffset(0);
    if (windowKey === "5m") setWindowAnchorMs(Date.now());
    commitUrl({ window: windowKey, preset: nextPreset, rawQuery: trimmed });
  };

  const handleQueryChange = (nextQuery: string) => {
    setRawQuery(nextQuery);
  };

  const handleSelectToken = useCallback(
    (key: string, value: string) => {
      const cur = stateRef.current;
      let nextPreset = cur.preset;
      let nextQuery = cur.rawQuery;
      if (key === "status") {
        const lower = value.trim().toLowerCase();
        if (lower === "block" || lower === "filter" || lower === "error" || lower === "hit") {
          nextPreset = lower;
          nextQuery = stripStatusTokens(nextQuery);
        } else {
          if (nextPreset !== "all" && nextPreset !== "slow") nextPreset = "all";
          nextQuery = upsertQueryToken(stripStatusTokens(nextQuery), "status", lower, DNS_TOKEN_KEY_SET);
        }
      } else {
        nextQuery = upsertQueryToken(nextQuery, key, value, DNS_TOKEN_KEY_SET);
      }
      const trimmed = nextQuery.trim();
      setPreset(nextPreset);
      setRawQuery(nextQuery);
      setDebouncedQuery(trimmed);
      setOffset(0);
      if (cur.windowKey === "5m") setWindowAnchorMs(Date.now());
      commitUrl({ window: cur.windowKey, preset: nextPreset, rawQuery: trimmed });
    },
    [commitUrl],
  );

  const handleClearAll = () => {
    setPreset("all");
    setRawQuery("");
    setDebouncedQuery("");
    setOffset(0);
    if (windowKey === "5m") setWindowAnchorMs(Date.now());
    commitUrl({ window: windowKey, preset: "all", rawQuery: "" });
  };

  const handleToggleSort = (key: string) => {
    if (key !== "time" && key !== "domain" && key !== "duration") return;
    setOffset(0);
    setSort((prev) =>
      prev.key === key
        ? { key, order: prev.order === "desc" ? "asc" : "desc" }
        : { key, order: key === "domain" ? "asc" : "desc" },
    );
  };

  const handleChangeOffset = (nextOffset: number) => {
    // Lock live 5m paging to the timestamp of page 1 when leaving offset 0.
    if (offset === 0 && nextOffset > 0 && windowKey === "5m") {
      setWindowAnchorMs(livePollAnchorRef.current);
    }
    setOffset(nextOffset);
  };

  // Label-only presets: never show 5m-summary totals next to the server-paginated log table count.
  const presetOptions = DNS_PRESETS.map((value) => ({ value, label: t(`dnsLogs.presets.${value}`) }));
  const windows = (vm.dnsHistoryAvailable ? DNS_WINDOWS : [vm.effectiveWindow])
    .map((value) => ({ value, label: t(`dnsLogs.windows.${value}`) }));

  const suggestionGroups = useMemo<QuerySuggestionGroup[]>(() => {
    const flowEntries = [...vm.flows.values()].sort((a, b) => a.flowId - b.flowId);
    return [
      {
        key: "domain",
        label: t("dnsLogs.tokenDomain"),
        options: (vm.summary?.domains ?? []).slice(0, 6).map((d) => ({
          value: d.name,
          label: d.name,
          count: d.count,
        })),
      },
      {
        key: "src",
        label: t("dnsLogs.tokenSrc"),
        options: (vm.summary?.clients ?? []).slice(0, 6).map((c) => ({
          value: c.name,
          label: c.name,
          count: c.count,
        })),
      },
      {
        key: "type",
        label: t("dnsLogs.tokenType"),
        options: DNS_QUERY_TYPES.map((rr) => ({ value: rr, label: rr })),
      },
      {
        key: "flow",
        label: t("dnsLogs.tokenFlow"),
        options: flowEntries.map((flow) => ({
          value: String(flow.flowId),
          label: flow.label,
          color: flow.color,
        })),
      },
    ];
  }, [vm.flows, vm.summary, t]);

  const activeConditions = useMemo<ActiveCondition[]>(() => {
    const list: ActiveCondition[] = [];
    const pf = vm.parsedFilters;
    if (preset === "slow") {
      list.push({ id: "preset:slow", kind: "preset", key: "preset", label: t("dnsLogs.tokenSlow"), valueLabel: t("dnsLogs.slowValue", { ms: SLOW_QUERY_THRESHOLD_MS }) });
    } else if (preset !== "all") {
      list.push({ id: `preset:${preset}`, kind: "preset", key: "preset", label: t(`dnsLogs.presets.${preset}`) });
    }
    if (pf.domain) list.push({ id: "token:domain", kind: "token", key: "domain", value: pf.domain, label: t("dnsLogs.tokenDomain"), valueLabel: pf.domain });
    if (pf.srcIp) list.push({ id: "token:src", kind: "token", key: "src", value: pf.srcIp, label: t("dnsLogs.tokenSrc"), valueLabel: pf.srcIp });
    if (pf.queryType) list.push({ id: "token:type", kind: "token", key: "type", value: pf.queryType, label: t("dnsLogs.tokenType"), valueLabel: pf.queryType });
    if (pf.flowId !== undefined) {
      list.push({ id: "token:flow", kind: "token", key: "flow", value: pf.flowToken, label: t("dnsLogs.tokenFlow"), valueLabel: vm.flows.get(pf.flowId)?.label ?? `#${pf.flowId}` });
    }
    if (pf.status && (preset === "all" || preset === "slow")) {
      list.push({ id: "token:status", kind: "token", key: "status", value: pf.status, label: t("dnsLogs.tokenStatus"), valueLabel: t(`dnsLogs.outcomes.${pf.status}`) });
    }
    return list;
  }, [vm.parsedFilters, vm.flows, preset, t]);

  const handleRemoveCondition = (id: string) => {
    if (id.startsWith("preset:")) {
      handlePresetChange("all");
      return;
    }
    const cond = activeConditions.find((c) => c.id === id);
    if (!cond || !cond.value) return;
    let nextQuery = removeQueryToken(rawQuery, cond.key, cond.value, DNS_TOKEN_KEY_SET);
    if (nextQuery === rawQuery && (cond.key === "domain" || cond.key === "src")) {
      nextQuery = removeQueryText(rawQuery, DNS_TOKEN_KEY_SET);
    }
    const trimmed = nextQuery.trim();
    setRawQuery(nextQuery);
    setDebouncedQuery(trimmed);
    setOffset(0);
    if (windowKey === "5m") setWindowAnchorMs(Date.now());
    commitUrl({ window: windowKey, preset, rawQuery: trimmed });
  };

  const handleTraceDomain = (query: LoggedDnsQuery) => {
    const client = normalizeIp(query.client);
    const device = [...(vm.overview?.topDevices ?? []), ...(vm.overview?.liveSilentDevices ?? [])]
      .find((item) => [item.ip, item.ipv6].some((ip) => ip && normalizeIp(ip) === client)) ?? null;
    setTraceTarget({ query, device });
  };

  const logsAvailable = vm.historyState === "available";
  const hasLiveFeed = logsAvailable && vm.effectiveWindow === "5m" && offset === 0;
  const chartPanelOpen = showCharts || !logsAvailable;

  return (
    <section data-slot="dns-logs-workbench" aria-busy={vm.isFetching}>
      <WorkspaceFrame bar={
        <WorkbenchBar
          heading={
            <h1 className="text-sm font-semibold text-ink">
              <GuideHoverCard
                topic="dnsLogStatus"
                facts={
                  vm.summary
                    ? [
                        { label: t("dnsLogs.summary.totalQueries"), value: formatNumber(vm.summary.queries) },
                        { label: t("dnsLogs.summary.failures"), value: formatNumber(vm.summary.errors) },
                      ]
                    : []
                }
              >
                {t("dnsLogs.title")}
              </GuideHoverCard>
            </h1>
          }
          views={
            <ScopePicker label={t("dnsLogs.windowLabel")} value={vm.effectiveWindow}
              options={windows} onChange={handleWindowChange} />
          }
          scope={logsAvailable && (
            <ScopePicker label={t("dnsLogs.presetsLabel")} value={preset} options={presetOptions} onChange={handlePresetChange} />
          )}
          search={logsAvailable && (
            <QuerySearch value={rawQuery} onChange={handleQueryChange}
              placeholder={t("dnsLogs.searchPlaceholder")} clearLabel={t("collection.searchClear")}
              suggestionsLabel={t("collection.suggestionsLabel")} suggestions={suggestionGroups}
              onSelectToken={handleSelectToken}
              className="w-full sm:w-full sm:flex-1 lg:w-full @min-[44rem]/workbench-bar:@max-[52rem]/workbench-bar:[&_kbd]:hidden" />
          )}
          headingMeta={vm.logsPage && (
            <span data-slot="dns-filtered-result-count">
              {t("dnsLogs.table.filteredResults", { count: formatNumber(vm.logsPage.total) })}
            </span>
          )}
          actions={
            <>
              {(logsAvailable || (!vm.collectorDisabled && vm.summary)) && <InsightToolbarAction visibleLabel icon={ChartNoAxesCombined} label={t(showCharts ? "dnsLogs.stage.hideCharts" : "dnsLogs.stage.showCharts")}
                data-action="toggle-dns-charts" aria-expanded={showCharts} aria-controls={logsAvailable ? "dns-summary-panel" : "dns-summary-charts"}
                onClick={() => setShowCharts(!showCharts)} />}
              {hasLiveFeed && <Button type="button" size="sm" variant={manualPaused ? "subtle" : "ghost"}
                data-action="pause-dns-live" onClick={() => {
                  if (!manualPaused) vm.cancelLiveRefresh();
                  setManualPaused(!manualPaused);
                }}>
                {t(manualPaused ? "collection.resumeLive" : "collection.pauseLive")}
              </Button>}
              <RefreshButton label={t("dnsLogs.refresh")} action="refresh-dns" onRefresh={() => {
                  setWindowAnchorMs(Date.now());
                  setOffset(0);
                  return vm.refreshAll();
                }} />
            </>
          }
        />
      }>
        {vm.collectorDisabled ? (
          <div
            data-slot="dns-collector-disabled"
            role="status"
            className="flex flex-col items-center gap-2 px-5 py-12 text-center"
          >
            <CircleAlert className="size-5 text-warn" strokeWidth={1.7} aria-hidden="true" />
            <p className="text-sm font-medium text-ink">{t("dnsLogs.collectorDisabledTitle")}</p>
            <p className="max-w-lg text-xs leading-relaxed text-muted">{t("dnsLogs.collectorDisabledDesc")}</p>
          </div>
        ) : (
          <>
            <div id="dns-summary-panel" hidden={!chartPanelOpen}>
              {chartPanelOpen && (
                <DnsSummaryStrip
                  summary={vm.summary}
                  liveMinutes={vm.liveMinutes}
                  liveLatencyBuckets={vm.liveLatencyBuckets}
                  window={vm.effectiveWindow}
                  showCharts={showCharts}
                  activePreset={preset}
                  activeStatusToken={vm.parsedFilters.status}
                  activeDomainFilter={vm.parsedFilters.domain}
                  activeClientFilter={vm.parsedFilters.srcIp}
                  deviceByIp={vm.deviceByIp}
                  isLoading={vm.summaryLoading}
                  isUnavailable={vm.summaryUnavailable}
                  isError={vm.summaryError}
                  onSelectPreset={handlePresetChange}
                  onSelectToken={handleSelectToken}
                />
              )}
            </div>

            {vm.partialCollectorWarning ? (
              <div
                data-slot="metric-status-warning"
                role="status"
                className="flex items-start gap-2 border-b border-warn/25 bg-warn-soft px-3 py-2 text-xs text-warn"
              >
                <AlertTriangle className="mt-0.5 size-3.5 shrink-0" strokeWidth={1.8} aria-hidden="true" />
                <span>{t("dnsLogs.partialCollectorWarning")}</span>
              </div>
            ) : null}

            {vm.historyState === "pending" ? (
              <LedgerFrame label={t("dnsLogs.title")} state={{ kind: "loading", message: t("common.loading") }} />
            ) : vm.historyState === "probe_error" ? (
              <div
                data-slot="dns-history-probe-error"
                role="status"
                className="flex flex-col items-center gap-2 border-t border-hairline px-5 py-10 text-center"
              >
                <AlertTriangle className="size-5 text-warn" strokeWidth={1.7} aria-hidden="true" />
                <p className="text-sm font-medium text-ink">{t("dnsLogs.probeErrorTitle")}</p>
                <p className="max-w-lg text-xs leading-relaxed text-muted">{t("dnsLogs.probeErrorDesc")}</p>
                <Button type="button" variant="secondary" size="xs" onClick={vm.retryProbes}>
                  {t("common.retry")}
                </Button>
              </div>
            ) : vm.historyState === "unavailable" ? (
              <div
                data-slot="dns-history-unavailable"
                role="status"
                className="flex flex-col items-center gap-2 border-t border-hairline px-5 py-10 text-center"
              >
                <Database className="size-5 text-hint" strokeWidth={1.6} aria-hidden="true" />
                <p className="text-sm font-medium text-ink">{t("dnsLogs.historyUnavailableTitle")}</p>
                <p className="max-w-lg text-xs leading-relaxed text-muted">{t("dnsLogs.historyUnavailableDesc")}</p>
              </div>
            ) : (
              <DnsLogsTable
                items={vm.logsPage?.items ?? []}
                total={vm.logsPage?.total ?? 0}
                offset={offset}
                pageSize={PAGE_SIZE}
                activeConditions={activeConditions}
                sort={sort}
                flows={vm.flows}
                deviceByIp={vm.deviceByIp}
                isLoading={vm.logsLoading}
                isFetching={vm.logsFetching}
                isPlaceholder={vm.logsPlaceholder}
                isError={vm.logsError}
                onSelectToken={handleSelectToken}
                onRemoveCondition={handleRemoveCondition}
                onClearAll={handleClearAll}
                onToggleSort={handleToggleSort}
                onChangeOffset={handleChangeOffset}
                onRetry={vm.refreshAll}
                onSelectRow={handleSelectLog}
                setAutoLock={setAutoLock}
              />
            )}
          </>
        )}
      </WorkspaceFrame>

      <DnsLogDetailModal
        item={selectedLog}
        flowMeta={selectedLog ? (vm.flows.get(selectedLog.flowId) ?? null) : null}
        deviceName={selectedLog ? (vm.deviceByIp.get(normalizeIp(selectedLog.client)) ?? null) : null}
        onClose={() => setSelectedLog(null)}
        onFilterByClient={(ip) => handleSelectToken("src", ip)}
        onTraceDomain={handleTraceDomain}
      />

      {traceTarget ? (
        <Suspense fallback={null}>
          <DomainTraceDrawer
            open
            onOpenChange={(open) => { if (!open) setTraceTarget(null); }}
            snapshot={vm.overview}
            logged={traceTarget.query}
            deviceContext={traceTarget.device}
            onManageNetwork={() => navigate("/network/flows")}
          />
        </Suspense>
      ) : null}
    </section>
  );
}
