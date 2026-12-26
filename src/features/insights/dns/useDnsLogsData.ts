import { useMemo } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { usePageHidden } from "@/features/overview/useOverviewMotion";
import { useOverviewQuery } from "@/features/overview/useOverviewQuery";
import { useRouterSystem } from "@/features/system/useRouterSystemQuery";
import { createInsightsApi } from "@/lib/api/insights";
import {
  fetchInsightsContext,
  type DnsSortKey,
  type SortOrder,
} from "@/lib/api/insights-meta";
import { useSession } from "@/lib/api/session";
import { queryKeys } from "@/lib/query-keys";
import {
  isModuleCollectorDisabled,
  resolvePersistenceProbeState,
} from "../connections/guards";
import { buildDeviceNameByIp, buildFlowDirectory } from "../connections/model";
import {
  buildDnsHistoryServerParams,
  DNS_WINDOW_MS,
  parseDnsFilters,
  type DnsPresetId,
  type DnsWindowKey,
} from "./model";

const LIVE_POLL_MS = 5_000;

export function useDnsLogsData(options: {
  window: DnsWindowKey;
  preset: DnsPresetId;
  debouncedQuery: string;
  sort: { key: DnsSortKey; order: SortOrder };
  offset: number;
  pageSize: number;
  windowAnchorMs: number;
  pauseLiveLogs: boolean;
  onLivePollTimestamp?: (ms: number) => void;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const session = useSession();
  const pageHidden = usePageHidden();
  const system = useRouterSystem();
  const overviewQuery = useOverviewQuery({ paused: true });
  const overview = overviewQuery.data;

  const scopeKey = useMemo(() => {
    if (!__VISTA_MOCK__) return session.sessionId ?? "live";
    return [
      overview?.updatedAtIso ?? "init",
      overview?.kpis.dns?.queries ?? 0,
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
    moduleEnabled: metricConfig?.dns.enabled,
    hasMetricConfig: metricConfig != null,
    aggregateStatus: metricStatus?.t ?? null,
  });
  const partialCollectorWarning = !collectorDisabled && metricStatus?.t === "failed";
  const dnsLiveEnabled = !contextQuery.isPending && insights.availability.dns && !collectorDisabled;
  const baseHistoryState = resolvePersistenceProbeState({
    capabilities: system.capabilities,
    contextPending: contextQuery.isPending,
    contextError: contextQuery.isError,
    availabilityEnabled: insights.availability.dnsHistory,
    collectorDisabled,
  });
  const historyQueryEnabled = baseHistoryState === "available";

  const defaultFlowLabel = t("overview.flows.defaultFlow");
  const flows = useMemo(
    () => buildFlowDirectory(contextQuery.data?.flowsById ?? {}, overview, defaultFlowLabel),
    [contextQuery.data?.flowsById, overview, defaultFlowLabel],
  );
  const deviceByIp = useMemo(() => buildDeviceNameByIp(overview), [overview]);

  const parsedFilters = useMemo(
    () => parseDnsFilters(options.debouncedQuery, options.preset, flows),
    [options.debouncedQuery, options.preset, flows],
  );

  const effectiveWindow: DnsWindowKey =
    options.window !== "5m" && historyQueryEnabled ? options.window : "5m";
  const isLiveSummary = effectiveWindow === "5m";
  const isLiveFirstPage = isLiveSummary && options.offset === 0;

  const liveDashboardQuery = useQuery({
    queryKey: [
      ...queryKeys.insights.all,
      "dns-live-dashboard",
      scopeKey,
      parsedFilters.flowId ?? "all",
    ] as const,
    enabled: dnsLiveEnabled && isLiveSummary,
    placeholderData: keepPreviousData,
    refetchInterval: !pageHidden && isLiveSummary ? LIVE_POLL_MS : false,
    refetchOnWindowFocus: false,
    retry: false,
    queryFn: ({ signal }) => insights.dnsDashboard({ flow_id: parsedFilters.flowId }, signal),
  });

  const summaryQuery = useQuery({
    queryKey: [
      ...queryKeys.insights.all,
      "dns-summary",
      scopeKey,
      effectiveWindow,
      parsedFilters.flowId ?? "all",
      options.windowAnchorMs,
    ] as const,
    enabled: historyQueryEnabled && !isLiveSummary,
    placeholderData: keepPreviousData,
    refetchOnWindowFocus: false,
    retry: false,
    queryFn: ({ signal }) => {
      const anchor = options.windowAnchorMs;
      return insights.dnsSummary(
        {
          start_time: Math.max(0, anchor - DNS_WINDOW_MS[effectiveWindow]),
          end_time: anchor,
          flow_id: parsedFilters.flowId,
        },
        signal,
      );
    },
  });

  // Anchor query window strictly while paging (offset > 0) or on historical windows.
  const logsKey = [
    ...queryKeys.insights.all,
    "dns-history",
    scopeKey,
    effectiveWindow,
    options.preset,
    options.debouncedQuery,
    parsedFilters.flowId ?? "all",
    options.sort,
    options.offset,
    options.pageSize,
    options.windowAnchorMs,
  ] as const;
  const logsQuery = useQuery({
    queryKey: logsKey,
    enabled: historyQueryEnabled,
    placeholderData: keepPreviousData,
    refetchInterval: !pageHidden && isLiveFirstPage && !options.pauseLiveLogs ? LIVE_POLL_MS : false,
    refetchOnReconnect: !options.pauseLiveLogs,
    refetchOnWindowFocus: false,
    retry: false,
    queryFn: async ({ signal }) => {
      const nowMs = isLiveFirstPage ? Date.now() : options.windowAnchorMs;
      const result = await insights.dnsHistory(
        buildDnsHistoryServerParams({
          rawQuery: options.debouncedQuery,
          preset: options.preset,
          window: effectiveWindow,
          sortKey: options.sort.key,
          sortOrder: options.sort.order,
          limit: options.pageSize,
          offset: options.offset,
          nowMs,
          flows,
        }),
        signal,
      );
      if (isLiveFirstPage && result && !signal.aborted) options.onLivePollTimestamp?.(nowMs);
      return result;
    },
  });

  const historyState = resolvePersistenceProbeState({
    capabilities: system.capabilities,
    contextPending: contextQuery.isPending,
    contextError: contextQuery.isError,
    availabilityEnabled: insights.availability.dnsHistory,
    collectorDisabled,
    endpointReturnedNull: logsQuery.isSuccess && logsQuery.data === null,
  });

  const summary = isLiveSummary
    ? (liveDashboardQuery.data?.summary ?? null)
    : (summaryQuery.data ?? null);
  const liveMinutes = isLiveSummary ? (liveDashboardQuery.data?.minutes ?? null) : null;
  const liveLatencyBuckets = isLiveSummary ? (liveDashboardQuery.data?.latency ?? null) : null;
  const summaryUnavailable = isLiveSummary
    ? (liveDashboardQuery.isSuccess && liveDashboardQuery.data === null)
    : (summaryQuery.isSuccess && summaryQuery.data === null);
  const summaryLoading = contextQuery.isPending
    || (isLiveSummary
      ? (dnsLiveEnabled && liveDashboardQuery.isPending)
      : (historyQueryEnabled && summaryQuery.isPending && !summaryQuery.data));
  const summaryError = isLiveSummary
    ? (dnsLiveEnabled && liveDashboardQuery.isError)
    : (historyQueryEnabled && summaryQuery.isError);

  const isFetching =
    system.isFetching
    || contextQuery.isFetching
    || liveDashboardQuery.isFetching
    || summaryQuery.isFetching
    || logsQuery.isFetching;

  function retryProbes() {
    system.refresh();
    void contextQuery.refetch();
    void metricStatusQuery.refetch();
  }

  function cancelLiveRefresh() {
    if (isLiveFirstPage && logsQuery.data && !logsQuery.isPlaceholderData) {
      void queryClient.cancelQueries({ queryKey: logsKey, exact: true });
    }
  }

  function refreshAll() {
    const requests: Promise<unknown>[] = [];
    if (system.capabilities === null || contextQuery.isError) {
      system.refresh();
      requests.push(contextQuery.refetch());
    }
    requests.push(metricStatusQuery.refetch());
    if (isLiveSummary && dnsLiveEnabled) requests.push(liveDashboardQuery.refetch());
    if (!isLiveSummary && historyQueryEnabled) requests.push(summaryQuery.refetch());
    if (historyQueryEnabled) requests.push(logsQuery.refetch());
    return Promise.all(requests);
  }

  return {
    overview,
    collectorDisabled,
    partialCollectorWarning,
    historyState,
    dnsHistoryAvailable: historyState === "available",
    effectiveWindow,
    flows,
    deviceByIp,
    parsedFilters,
    summary,
    liveMinutes,
    liveLatencyBuckets,
    summaryUnavailable,
    summaryLoading,
    summaryError,
    logsPage: logsQuery.data ?? null,
    logsPlaceholder: logsQuery.isPlaceholderData,
    logsLoading: historyState === "available" && logsQuery.isPending && !logsQuery.data,
    logsFetching: logsQuery.isFetching,
    logsError: historyState === "available" && logsQuery.isError,
    isFetching,
    retryProbes,
    cancelLiveRefresh,
    refreshAll,
  };
}
