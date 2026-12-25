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
  buildDeviceNameByIp,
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
  historySort: { key: ConnectSortKey; order: SortOrder };
  historyOffset: number;
  historyPageSize: number;
  historyRefreshNonce: number;
  ipDirection: "source" | "destination";
  ipScope: "live" | "history";
  ipHistoryRange: HistoryRangeKey;
  ipSort: { key: "ingress" | "egress"; order: SortOrder };
  ipRefreshNonce: number;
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

  const contextQuery = useQuery({
    queryKey: [...queryKeys.insights.all, "context", scopeKey] as const,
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
    queryKey: [...queryKeys.insights.all, "metric-status", scopeKey] as const,
    queryFn: ({ signal }) => insights.status(signal),
    staleTime: 30_000,
    retry: false,
    refetchOnWindowFocus: false,
  });

  const metricStatus = metricStatusQuery.data;
  const statusStopped = metricStatus?.t === "disabled" || metricStatus?.t === "stop" || metricStatus?.t === "failed";
  const collectorDisabled = metricConfig?.connect.enabled === false || statusStopped;
  const connectionsAvailable = insights.availability.connections && !collectorDisabled;
  const historyAvailable = insights.availability.connectionHistory && !collectorDisabled;
  const capabilitiesResolved = system.capabilities !== undefined && !contextQuery.isPending;

  const defaultFlowLabel = t("overview.flows.defaultFlow");
  const ifaces = useMemo(
    () => buildIfaceDirectory(contextQuery.data?.ifaceByIndex ?? {}, overview),
    [contextQuery.data?.ifaceByIndex, overview],
  );
  const flows = useMemo(
    () => buildFlowDirectory(contextQuery.data?.flowsById ?? {}, overview, defaultFlowLabel),
    [contextQuery.data?.flowsById, overview, defaultFlowLabel],
  );
  const deviceByIp = useMemo(() => buildDeviceNameByIp(overview), [overview]);
  const enrichCtx = useMemo(
    () => ({ flows, ifaces, deviceByIp, defaultFlowLabel }),
    [flows, ifaces, deviceByIp, defaultFlowLabel],
  );

  // Live connections query (active on Live tab, plus lightweight initial fetch so global header strip has live stats).
  const liveConnectionsQuery = useQuery({
    queryKey: [...queryKeys.insights.all, "connections-live", scopeKey] as const,
    enabled: capabilitiesResolved && connectionsAvailable,
    refetchInterval: !pageHidden && options.activeTab === "live" ? LIVE_POLL_MS : false,
    refetchOnWindowFocus: false,
    retry: false,
    queryFn: ({ signal }) => insights.connections({ limit: 0 }, signal),
  });

  // Persisted global stats from getConnectGlobalStats (honestly gated by connectionHistory).
  const globalStatsQuery = useQuery({
    queryKey: [...queryKeys.insights.all, "connections-global-stats", scopeKey] as const,
    enabled: capabilitiesResolved && historyAvailable,
    staleTime: 30_000,
    refetchOnWindowFocus: false,
    retry: false,
    queryFn: ({ signal }) => insights.globalStats(false, signal),
  });

  // Server-side Connection History query.
  const historyQuery = useQuery({
    queryKey: [
      ...queryKeys.insights.all,
      "connections-history",
      scopeKey,
      options.historyFilters,
      options.historySort,
      options.historyOffset,
      options.historyPageSize,
      options.historyRefreshNonce,
    ] as const,
    enabled: capabilitiesResolved && historyAvailable && options.activeTab === "history",
    placeholderData: keepPreviousData,
    refetchOnWindowFocus: false,
    retry: false,
    queryFn: ({ signal }) =>
      insights.connectionHistory(
        buildHistoryServerParams({
          filters: options.historyFilters,
          sortKey: options.historySort.key,
          sortOrder: options.historySort.order,
          limit: options.historyPageSize,
          offset: options.historyOffset,
          nowMs: Date.now(),
        }),
        signal,
      ),
  });

  // IP Stats query (live or historical).
  const effectiveIpScope: "live" | "history" =
    options.ipScope === "history" && historyAvailable ? "history" : "live";
  const ipStatsQuery = useQuery<IpRankingResult | null>({
    queryKey: [
      ...queryKeys.insights.all,
      "connections-ip-stats",
      scopeKey,
      options.ipDirection,
      effectiveIpScope,
      effectiveIpScope === "history" ? options.ipHistoryRange : "live",
      options.ipSort,
      options.ipRefreshNonce,
    ] as const,
    enabled:
      capabilitiesResolved
      && options.activeTab === "ip"
      && (effectiveIpScope === "live" ? connectionsAvailable : historyAvailable),
    placeholderData: keepPreviousData,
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
      const now = Date.now();
      return insights.historicalIpStats(
        options.ipDirection,
        {
          start_time: Math.max(0, now - HISTORY_RANGE_MS[options.ipHistoryRange]),
          end_time: now,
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
    enabled: capabilitiesResolved && connectionsAvailable && options.activeTab === "iface",
    refetchInterval: !pageHidden && options.activeTab === "iface" ? LIVE_POLL_MS : false,
    refetchOnWindowFocus: false,
    retry: false,
    queryFn: ({ signal }) => insights.interfaceStats(signal),
  });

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
    (options.activeTab === "live" && liveConnectionsQuery.isFetching)
    || (options.activeTab === "history" && historyQuery.isFetching)
    || (options.activeTab === "ip" && ipStatsQuery.isFetching)
    || (options.activeTab === "iface" && ifaceStatsQuery.isFetching);

  function refreshActive() {
    void metricStatusQuery.refetch();
    if (options.activeTab === "live") {
      void liveConnectionsQuery.refetch();
      if (historyAvailable) void globalStatsQuery.refetch();
    } else if (options.activeTab === "history") {
      void historyQuery.refetch();
      void globalStatsQuery.refetch();
    } else if (options.activeTab === "ip") {
      void ipStatsQuery.refetch();
    } else {
      void ifaceStatsQuery.refetch();
    }
  }

  return {
    capabilitiesResolved,
    collectorDisabled,
    connectionsAvailable,
    historyAvailable,
    ifaces,
    flows,
    deviceByIp,
    liveRows,
    liveSummary,
    liveLoading: !capabilitiesResolved || (connectionsAvailable && liveConnectionsQuery.isPending),
    liveError: connectionsAvailable && liveConnectionsQuery.isError,
    globalStats: historyAvailable ? (globalStatsQuery.data ?? null) : null,
    historyRows,
    historyTotal: historyQuery.data?.total ?? 0,
    historyLoading: historyAvailable && historyQuery.isPending && !historyQuery.data,
    historyFetching: historyQuery.isFetching,
    historyError: historyAvailable && historyQuery.isError,
    effectiveIpScope,
    ipStats: ipStatsQuery.data ?? null,
    ipLoading: ipStatsQuery.isPending && !ipStatsQuery.data,
    ipError: ipStatsQuery.isError,
    ifaceStats: ifaceStatsQuery.data ?? null,
    ifaceLoading: ifaceStatsQuery.isPending && !ifaceStatsQuery.data,
    ifaceError: ifaceStatsQuery.isError,
    isFetchingActive,
    refreshActive,
  };
}
