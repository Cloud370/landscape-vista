import { useMemo } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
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
  refreshNonce: number;
}) {
  const { t } = useTranslation();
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
  const collectorDisabled = metricConfig?.dns.enabled === false || statusStopped;
  const dnsLiveAvailable = insights.availability.dns && !collectorDisabled;
  const dnsHistoryAvailable = insights.availability.dnsHistory && !collectorDisabled;
  const capabilitiesResolved = system.capabilities !== undefined && !contextQuery.isPending;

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
    options.window !== "5m" && dnsHistoryAvailable ? options.window : "5m";
  const isLiveSummary = effectiveWindow === "5m";

  const liveDashboardQuery = useQuery({
    queryKey: [
      ...queryKeys.insights.all,
      "dns-live-dashboard",
      scopeKey,
      parsedFilters.flowId ?? "all",
      options.refreshNonce,
    ] as const,
    enabled: capabilitiesResolved && dnsLiveAvailable && isLiveSummary,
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
      options.refreshNonce,
    ] as const,
    enabled: capabilitiesResolved && dnsHistoryAvailable && !isLiveSummary,
    placeholderData: keepPreviousData,
    refetchOnWindowFocus: false,
    retry: false,
    queryFn: ({ signal }) => {
      const now = Date.now();
      return insights.dnsSummary(
        {
          start_time: Math.max(0, now - DNS_WINDOW_MS[effectiveWindow]),
          end_time: now,
          flow_id: parsedFilters.flowId,
        },
        signal,
      );
    },
  });

  const logsQuery = useQuery({
    queryKey: [
      ...queryKeys.insights.all,
      "dns-history",
      scopeKey,
      effectiveWindow,
      options.preset,
      options.debouncedQuery,
      options.sort,
      options.offset,
      options.pageSize,
      options.refreshNonce,
    ] as const,
    enabled: capabilitiesResolved && dnsHistoryAvailable,
    placeholderData: keepPreviousData,
    refetchInterval: !pageHidden && isLiveSummary && options.offset === 0 ? LIVE_POLL_MS : false,
    refetchOnWindowFocus: false,
    retry: false,
    queryFn: ({ signal }) =>
      insights.dnsHistory(
        buildDnsHistoryServerParams({
          rawQuery: options.debouncedQuery,
          preset: options.preset,
          window: effectiveWindow,
          sortKey: options.sort.key,
          sortOrder: options.sort.order,
          limit: options.pageSize,
          offset: options.offset,
          nowMs: Date.now(),
          flows,
        }),
        signal,
      ),
  });

  const summary = isLiveSummary
    ? (liveDashboardQuery.data?.summary ?? null)
    : (summaryQuery.data ?? null);
  const summaryLoading = !capabilitiesResolved
    || (isLiveSummary ? (dnsLiveAvailable && liveDashboardQuery.isPending) : (dnsHistoryAvailable && summaryQuery.isPending && !summaryQuery.data));
  const summaryError = isLiveSummary
    ? (dnsLiveAvailable && liveDashboardQuery.isError)
    : (dnsHistoryAvailable && summaryQuery.isError);

  const isFetching =
    liveDashboardQuery.isFetching || summaryQuery.isFetching || logsQuery.isFetching;

  function refreshAll() {
    void metricStatusQuery.refetch();
    if (isLiveSummary && dnsLiveAvailable) void liveDashboardQuery.refetch();
    if (!isLiveSummary && dnsHistoryAvailable) void summaryQuery.refetch();
    if (dnsHistoryAvailable) void logsQuery.refetch();
  }

  return {
    overview,
    capabilitiesResolved,
    collectorDisabled,
    dnsLiveAvailable,
    dnsHistoryAvailable,
    effectiveWindow,
    flows,
    deviceByIp,
    parsedFilters,
    summary,
    summaryLoading,
    summaryError,
    logsPage: logsQuery.data ?? null,
    logsLoading: dnsHistoryAvailable && logsQuery.isPending && !logsQuery.data,
    logsFetching: logsQuery.isFetching,
    logsError: dnsHistoryAvailable && logsQuery.isError,
    isFetching,
    refreshAll,
  };
}
