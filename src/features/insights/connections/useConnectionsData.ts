import { useMemo } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { usePageHidden } from "@/features/overview/useOverviewMotion";
import { useOverviewQuery } from "@/features/overview/useOverviewQuery";
import { useRouterSystem } from "@/features/system/useRouterSystemQuery";
import { createInsightsApi } from "@/lib/api/insights";
import {
  fetchInsightsContext,
  type ConnectSortKey,
  type IpRankingResult,
  type SortOrder,
} from "@/lib/api/insights-meta";
import { useSession } from "@/lib/api/session";
import { queryKeys } from "@/lib/query-keys";
import {
  isModuleCollectorDisabled,
  resolvePersistenceProbeState,
} from "./guards";
import {
  buildDeviceNameByIp,
  buildConnectionDevicesByIp,
  buildFlowDirectory,
  buildHistoryServerParams,
  buildIfaceDirectory,
  HISTORY_RANGE_MS,
  mapHistoryConnections,
  mapLiveConnections,
  summarizeLiveConnections,
  type ConnectionsTabId,
  type HistoryFilterDraft,
  type HistoryRangeKey,
} from "./model";

const LIVE_POLL_MS = 5_000;

export function useConnectionsData(options: {
  activeTab: ConnectionsTabId;
  historyFilters: HistoryFilterDraft;
  historyExact?: { exactSrcIp: boolean; exactDstIp: boolean };
  historySort: { key: ConnectSortKey; order: SortOrder };
  historyOffset: number;
  historyPageSize: number;
  historyAnchorMs: number;
  ipDirection: "source" | "destination";
  ipScope: "live" | "history";
  ipHistoryRange: HistoryRangeKey;
  ipSort: { key: "ingress" | "egress"; order: SortOrder };
  ipHistoryAnchorMs: number;
}) {
  const { t } = useTranslation();
  const session = useSession();
  const pageHidden = usePageHidden();
  const system = useRouterSystem();
  const overviewQuery = useOverviewQuery({ paused: true });
  const overview = overviewQuery.data;

  // Bind scenario changes in mock/demo mode so switching scenarios refreshes all metrics immediately.
  const scopeKey = useMemo(() => {
    if (!__VISTA_MOCK__) return session.sessionId ?? "live";
    return [
      overview?.updatedAtIso ?? "init",
      overview?.wanLinks.map((w) => `${w.id}:${w.state}`).join(",") ?? "",
      overview?.lan.online ?? 0,
    ].join("|");
  }, [session.sessionId, overview]);

  const sessionScope = session.sessionId ?? "anon";
  const contextQuery = useQuery({
    queryKey: [...queryKeys.insights.all, "context", sessionScope] as const,
    queryFn: ({ signal }) => fetchInsightsContext(signal),
    staleTime: 60_000,
    retry: false,
    refetchOnWindowFocus: false,
  });

  const metricConfig = contextQuery.data?.metricConfig ?? undefined;
  const insights = useMemo(
    () => createInsightsApi(system.capabilities ?? null, metricConfig),
    [system.capabilities, metricConfig],
  );

  const metricStatusQuery = useQuery({
    queryKey: [...queryKeys.insights.all, "metric-status", sessionScope] as const,
    queryFn: ({ signal }) => insights.status(signal),
    staleTime: 30_000,
    retry: false,
    refetchOnWindowFocus: false,
  });

  const metricStatus = metricStatusQuery.data;
  const collectorDisabled = isModuleCollectorDisabled({
    moduleEnabled: metricConfig?.connect.enabled,
    hasMetricConfig: metricConfig != null,
    aggregateStatus: metricStatus?.t ?? null,
  });
  const partialCollectorWarning = !collectorDisabled && metricStatus?.t === "failed";
  const connectionsEnabled = !contextQuery.isPending && insights.availability.connections && !collectorDisabled;
  const baseHistoryState = resolvePersistenceProbeState({
    capabilities: system.capabilities,
    contextPending: contextQuery.isPending,
    contextError: contextQuery.isError,
    availabilityEnabled: insights.availability.connectionHistory,
    collectorDisabled,
  });
  const historyQueryEnabled = baseHistoryState === "available";

  const defaultFlowLabel = t("overview.flows.defaultFlow");
  const ifaces = useMemo(
    () => buildIfaceDirectory(contextQuery.data?.ifaceByIndex ?? {}, overview, __VISTA_MOCK__),
    [contextQuery.data?.ifaceByIndex, overview],
  );
  const flows = useMemo(
    () => buildFlowDirectory(contextQuery.data?.flowsById ?? {}, overview, defaultFlowLabel),
    [contextQuery.data?.flowsById, overview, defaultFlowLabel],
  );
  const deviceByIp = useMemo(() => buildDeviceNameByIp(overview), [overview]);
  const connectionDevicesByIp = useMemo(() => buildConnectionDevicesByIp(overview), [overview]);
  const enrichCtx = useMemo(
    () => ({ flows, ifaces, deviceByIp, defaultFlowLabel }),
    [flows, ifaces, deviceByIp, defaultFlowLabel],
  );

  // Live connections query (polled every 5s when Live tab is active and visible).
  const liveConnectionsQuery = useQuery({
    queryKey: [...queryKeys.insights.all, "connections-live", scopeKey] as const,
    enabled: connectionsEnabled,
    placeholderData: keepPreviousData,
    refetchInterval: !pageHidden && options.activeTab === "live" ? LIVE_POLL_MS : false,
    refetchOnWindowFocus: false,
    retry: false,
    queryFn: ({ signal }) => insights.connections({ limit: 0 }, signal),
  });

  // Persisted global stats from getConnectGlobalStats (honestly gated by confirmed persistence).
  const globalStatsQuery = useQuery({
    queryKey: [...queryKeys.insights.all, "connections-global-stats", scopeKey] as const,
    enabled: historyQueryEnabled,
    staleTime: 30_000,
    refetchOnWindowFocus: false,
    retry: false,
    queryFn: ({ signal }) => insights.globalStats(false, signal),
  });

  // Server-side Connection History query with anchored time window across pagination.
  const historyQuery = useQuery({
    queryKey: [
      ...queryKeys.insights.all,
      "connections-history",
      scopeKey,
      options.historyFilters,
      options.historyExact ?? null,
      options.historySort,
      options.historyOffset,
      options.historyPageSize,
      options.historyAnchorMs,
    ] as const,
    enabled: historyQueryEnabled && options.activeTab === "history",
    placeholderData: keepPreviousData,
    refetchOnWindowFocus: false,
    retry: false,
    queryFn: ({ signal }) =>
      insights.connectionHistory(
        {
          ...buildHistoryServerParams({
            filters: options.historyFilters,
            sortKey: options.historySort.key,
            sortOrder: options.historySort.order,
            limit: options.historyPageSize,
            offset: options.historyOffset,
            nowMs: options.historyAnchorMs,
          }),
          exactSrcIp: options.historyExact?.exactSrcIp,
          exactDstIp: options.historyExact?.exactDstIp,
        },
        signal,
      ),
  });

  const historyState = resolvePersistenceProbeState({
    capabilities: system.capabilities,
    contextPending: contextQuery.isPending,
    contextError: contextQuery.isError,
    availabilityEnabled: insights.availability.connectionHistory,
    collectorDisabled,
    endpointReturnedNull: historyQuery.isSuccess && historyQuery.data === null,
  });

  // IP Stats query (live or historical with anchored time window).
  const effectiveIpScope: "live" | "history" =
    options.ipScope === "history" && historyState === "available" ? "history" : "live";
  const ipStatsQuery = useQuery<IpRankingResult | null>({
    queryKey: [
      ...queryKeys.insights.all,
      "connections-ip-stats",
      scopeKey,
      options.ipDirection,
      effectiveIpScope,
      effectiveIpScope === "history" ? options.ipHistoryRange : "live",
      options.ipSort,
      effectiveIpScope === "history" ? options.ipHistoryAnchorMs : 0,
    ] as const,
    enabled:
      options.activeTab === "ip"
      && (effectiveIpScope === "live" ? connectionsEnabled : historyState === "available"),
    refetchInterval: !pageHidden && options.activeTab === "ip" && effectiveIpScope === "live" ? LIVE_POLL_MS : false,
    refetchOnWindowFocus: false,
    retry: false,
    queryFn: ({ signal }): Promise<IpRankingResult | null> => {
      if (effectiveIpScope === "live") {
        return insights.liveIpStats(
          options.ipDirection,
          { sort_key: options.ipSort.key, sort_order: options.ipSort.order },
          signal,
        );
      }
      const anchor = options.ipHistoryAnchorMs;
      return insights.historicalIpStats(
        options.ipDirection,
        {
          start_time: Math.max(0, anchor - HISTORY_RANGE_MS[options.ipHistoryRange]),
          end_time: anchor,
          limit: 100,
          sort_key: options.ipSort.key,
          sort_order: options.ipSort.order,
        },
        signal,
      );
    },
  });

  // Interface metrics query.
  const ifaceStatsQuery = useQuery({
    queryKey: [...queryKeys.insights.all, "connections-iface-stats", scopeKey] as const,
    enabled: connectionsEnabled && options.activeTab === "iface",
    refetchInterval: !pageHidden && options.activeTab === "iface" ? LIVE_POLL_MS : false,
    refetchOnWindowFocus: false,
    retry: false,
    queryFn: ({ signal }) => insights.interfaceStats(signal),
  });

  const liveUnavailable = liveConnectionsQuery.isSuccess && liveConnectionsQuery.data === null;
  const liveRows = useMemo(
    () => (liveConnectionsQuery.data ? mapLiveConnections(liveConnectionsQuery.data.items, enrichCtx) : null),
    [liveConnectionsQuery.data, enrichCtx],
  );
  const liveSummary = useMemo(() => summarizeLiveConnections(liveRows), [liveRows]);

  const historyRows = useMemo(
    () => (historyQuery.data ? mapHistoryConnections(historyQuery.data.items, enrichCtx) : null),
    [historyQuery.data, enrichCtx],
  );

  const isFetchingActive =
    system.isFetching
    || contextQuery.isFetching
    || (options.activeTab === "live" && liveConnectionsQuery.isFetching)
    || (options.activeTab === "history" && historyQuery.isFetching)
    || (options.activeTab === "ip" && ipStatsQuery.isFetching)
    || (options.activeTab === "iface" && ifaceStatsQuery.isFetching);

  function retryProbes() {
    system.refresh();
    void contextQuery.refetch();
    void metricStatusQuery.refetch();
  }

  function refreshActive(windowChanged = false) {
    const requests: Promise<unknown>[] = [];
    if (system.capabilities === null || contextQuery.isError) {
      system.refresh();
      requests.push(contextQuery.refetch());
    }
    requests.push(metricStatusQuery.refetch());
    if (options.activeTab === "live") {
      if (connectionsEnabled) requests.push(liveConnectionsQuery.refetch());
      if (historyQueryEnabled) requests.push(globalStatsQuery.refetch());
    } else if (options.activeTab === "history") {
      if (historyQueryEnabled) {
        if (!windowChanged) requests.push(historyQuery.refetch());
        requests.push(globalStatsQuery.refetch());
      }
    } else if (options.activeTab === "ip") {
      if (!windowChanged) requests.push(ipStatsQuery.refetch());
    } else if (connectionsEnabled) {
      requests.push(ifaceStatsQuery.refetch());
    }
    return Promise.all(requests);
  }

  return {
    collectorDisabled,
    partialCollectorWarning,
    historyState,
    historyAvailable: historyState === "available",
    ifaces,
    flows,
    deviceByIp,
    connectionDevicesByIp,
    capture: Boolean(overview?.capture),
    liveRows,
    liveSummary,
    liveUnavailable,
    liveLoading: contextQuery.isPending || (connectionsEnabled && liveConnectionsQuery.isPending),
    liveError: connectionsEnabled && liveConnectionsQuery.isError,
    globalStats: historyQueryEnabled ? (globalStatsQuery.data ?? null) : null,
    historyRows,
    historyTotal: historyQuery.data?.total ?? 0,
    historySubstringBleed: historyQuery.data?.substringBleed ?? false,
    historyLoading: historyState === "available" && historyQuery.isPending && !historyQuery.data,
    historyFetching: historyQuery.isFetching,
    historyError: historyState === "available" && historyQuery.isError,
    effectiveIpScope,
    ipStats: ipStatsQuery.data ?? null,
    ipUnavailable: ipStatsQuery.isSuccess && ipStatsQuery.data === null,
    ipLoading: ipStatsQuery.isPending && !ipStatsQuery.data,
    ipError: ipStatsQuery.isError,
    ifaceStats: ifaceStatsQuery.data ?? null,
    ifaceUnavailable: ifaceStatsQuery.isSuccess && ifaceStatsQuery.data === null,
    ifaceLoading: ifaceStatsQuery.isPending && !ifaceStatsQuery.data,
    ifaceError: ifaceStatsQuery.isError,
    isFetchingActive,
    retryProbes,
    refreshActive,
  };
}
