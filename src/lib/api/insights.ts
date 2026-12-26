import {
  getConnectGlobalStats, getConnectHistory, getConnectMetricInfo, getConnectsInfo, getDnsHistory, getDnsLiveDashboard,
  getDnsSummary, getDstIpStats, getHistoryDstIpStats, getHistorySrcIpStats, getIfaceStats, getMetricStatus, getSrcIpStats,
} from "@landscape-router/types/api/metric/metric.ts";
import type {
  GetConnectHistoryParams, GetDnsHistoryParams, GetDnsLiveDashboardParams, GetDnsSummaryParams,
  GetMemoryModulesHistoryParams, GetMemoryPersistedHistoryParams, MetricChartRequest,
} from "@landscape-router/types/api/schemas/index.ts";
import {
  getMemoryModules, getMemoryModulesHistory, getMemoryPersistedHistory,
} from "@landscape-router/types/api/self-monitor/self-monitor.ts";
import {
  connectionQuery, dnsLogs, dnsQuery, dnsSummary, historyWindow, insightAvailability, type IpHistoryQuery,
  ipHistoryQuery, ipStats, liveDns, memoryQuery, memorySnapshot, memoryTrend, realtimeConnections,
} from "../domain/insights.ts";
import { capabilityReading } from "./client.ts";

async function read<T, R>(enabled: boolean, signal: AbortSignal | undefined, request: () => Promise<T>, map: (data: T) => R) {
  signal?.throwIfAborted();
  if (!enabled) return null;
  const data = await capabilityReading(request(), signal);
  return data == null ? null : map(data);
}

type Direction = "source" | "destination";

// Bind to the router's capability/config snapshot, never to a global feature switch.
export function createInsightsApi(...settings: Parameters<typeof insightAvailability>) {
  const enabled = insightAvailability(...settings);
  return {
    availability: enabled,
    status: (signal?: AbortSignal) => capabilityReading(getMetricStatus({ signal }), signal),
    connections: (params: GetConnectHistoryParams = {}, signal?: AbortSignal) =>
      read(enabled.connections, signal, () => getConnectsInfo({ signal }), (rows) => realtimeConnections(rows, params)),
    connectionHistory: (
      params: GetConnectHistoryParams & { exactSrcIp?: boolean; exactDstIp?: boolean } = {},
      signal?: AbortSignal,
    ) => {
      const { exactSrcIp, exactDstIp, ...rawParams } = params;
      const query = connectionQuery(rawParams);
      // TODO(upstream): GET /api/v1/metrics/connections/history uses SQL LIKE '%ip%' substring
      // matching (landscape-metric/src/connect/store/sqlite.rs:545). When a single-page response
      // already holds the complete result set (offset === 0 && items.length >= total), filter exact
      // IP matches at the API boundary so both rows and total remain accurate; for multi-page
      // responses, keep server rows & total unmodified and flag substringBleed honestly.
      return read(enabled.connectionHistory, signal, () => getConnectHistory(query, { signal }), (data) => {
        if ((!exactSrcIp || !query.src_ip) && (!exactDstIp || !query.dst_ip)) {
          return { ...data, substringBleed: false };
        }
        const targetSrc = exactSrcIp ? query.src_ip?.toLowerCase() : undefined;
        const targetDst = exactDstIp ? query.dst_ip?.toLowerCase() : undefined;
        const matchesExact = (item: (typeof data.items)[number]) =>
          (!targetSrc || item.src_ip.toLowerCase() === targetSrc)
          && (!targetDst || item.dst_ip.toLowerCase() === targetDst);
        const hasBleed = data.items.some((item) => !matchesExact(item));
        const offset = query.offset ?? 0;
        if (offset === 0 && data.items.length >= data.total) {
          const exactItems = data.items.filter(matchesExact);
          return { ...data, items: exactItems, total: exactItems.length, substringBleed: false };
        }
        return { ...data, substringBleed: hasBleed };
      });
    },
    connectionChart: (request: MetricChartRequest, signal?: AbortSignal) =>
      read(!request.resolution || request.resolution === "second" ? enabled.connections : enabled.connectionHistory,
        signal, () => getConnectMetricInfo(request, { signal }), (rows) => [...rows].sort((a, b) => a.report_time - b.report_time)),
    globalStats: (forceRefresh = false, signal?: AbortSignal) =>
      read(enabled.connectionHistory, signal, () => getConnectGlobalStats({ force_refresh: forceRefresh }, { signal }), (data) => data),
    interfaceStats: (signal?: AbortSignal) =>
      read(enabled.connections, signal, () => getIfaceStats({ signal }), (data) => data),
    liveIpStats(direction: Direction, sort: Pick<IpHistoryQuery, "sort_key" | "sort_order"> = {}, signal?: AbortSignal) {
      const request = direction === "source" ? getSrcIpStats : getDstIpStats;
      return read(enabled.connections, signal, () => request({ signal }), (rows) => ({ unit: "bps" as const, ...ipStats(rows, sort) }));
    },
    historicalIpStats(direction: Direction, params: IpHistoryQuery = {}, signal?: AbortSignal) {
      const request = direction === "source" ? getHistorySrcIpStats : getHistoryDstIpStats;
      return read(enabled.connectionHistory, signal, () => request(ipHistoryQuery(params), { signal }),
        (rows) => ({ unit: "bytes" as const, ...ipStats(rows, params) }));
    },
    dnsDashboard: (params: GetDnsLiveDashboardParams = {}, signal?: AbortSignal) =>
      read(enabled.dns, signal, () => getDnsLiveDashboard(params, { signal }), liveDns),
    dnsHistory: (params: GetDnsHistoryParams = {}, signal?: AbortSignal) =>
      read(enabled.dnsHistory, signal, () => getDnsHistory(dnsQuery(params), { signal }), dnsLogs),
    dnsSummary: (params: GetDnsSummaryParams, signal?: AbortSignal) =>
      read(enabled.dnsHistory, signal, () => getDnsSummary(historyWindow(params), { signal }), dnsSummary),
    memorySnapshot: (signal?: AbortSignal) =>
      read(enabled.memory, signal, () => getMemoryModules({ signal }), memorySnapshot),
    memorySeries: (params: GetMemoryModulesHistoryParams = {}, signal?: AbortSignal) =>
      read(enabled.memorySeries, signal, () => getMemoryModulesHistory(memoryQuery(params), { signal }),
        (data) => memoryTrend(data, false)),
    memoryHistory: (params: GetMemoryPersistedHistoryParams, signal?: AbortSignal) =>
      read(enabled.memoryHistory, signal, () => getMemoryPersistedHistory({ ...historyWindow(params), ...memoryQuery(params) },
        { signal }), (data) => memoryTrend(data, true)),
  };
}
