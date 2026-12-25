import type {
  ConnectRealtimeStatus, DnsHistoryResponse, DnsLiveDashboard, DnsSummaryResponse, GetConnectHistoryParams,
  GetDnsHistoryParams, GetDnsSummaryParams, GetMemoryModulesHistoryParams, GetMemoryPersistedHistoryParams,
  IpHistoryStat, IpRealtimeStat, LandscapeMetricConfig, LandscapeSelfMonitorConfig, MemHistoryResponse,
  MemorySeriesResponse, MemorySnapshot,
} from "@landscape-router/types/api/schemas/index.ts";
import type { BackendCapability } from "./compatibility.ts";
import { mapDnsCounts } from "./telemetry.ts";

export function insightAvailability(
  flags: readonly BackendCapability[] | null, metrics?: LandscapeMetricConfig, monitor?: LandscapeSelfMonitorConfig,
) {
  const persistent = flags?.includes("metric_persistent") ?? false;
  const memory = flags?.includes("mem_track") ?? false;
  const connections = metrics?.connect.enabled !== false;
  const dns = metrics?.dns.enabled !== false;
  return {
    connections, dns, memory,
    connectionHistory: persistent && connections && metrics?.connect.store.backend !== "memory",
    dnsHistory: persistent && dns && metrics?.dns.store.backend !== "memory",
    memorySeries: memory && monitor?.enabled !== false,
    memoryHistory: memory && persistent && monitor?.enabled !== false && monitor?.history_enabled !== false,
  };
}

function integer(value: number, max = Number.MAX_SAFE_INTEGER) {
  if (!Number.isFinite(value)) throw new RangeError("Invalid metric parameter");
  return Math.max(0, Math.min(max, Math.trunc(value)));
}

function range(start?: number, end?: number, zeroMeansNow = false) {
  const first = start == null ? undefined : integer(start);
  const last = end == null ? undefined : integer(end);
  return first != null && last != null && first > last && !(zeroMeansNow && last === 0)
    ? [last, first] as const : [first, last] as const;
}

function page(params: GetConnectHistoryParams | GetDnsHistoryParams, defaultLimit: number, allowAll = false) {
  const [start_time, end_time] = range(params.start_time, params.end_time);
  const limit = allowAll && params.limit === 0 ? 0 : Math.max(1, integer(params.limit ?? defaultLimit, 200));
  return { start_time, end_time, limit, offset: integer(params.offset ?? 0, 10_000), src_ip: params.src_ip?.trim() || undefined };
}

// Despite their names, port_start and port_end are source and destination equality filters.
export function connectionQuery(params: GetConnectHistoryParams) {
  return { ...params, ...page(params, 100, true), dst_ip: params.dst_ip?.trim() || undefined };
}

export function realtimeConnections(rows: ConnectRealtimeStatus[], params: GetConnectHistoryParams) {
  const query = connectionQuery(params);
  const matching = rows.filter((row) =>
    (query.start_time == null || row.last_report_time >= query.start_time)
    && (query.end_time == null || row.last_report_time <= query.end_time)
    && (!query.src_ip || row.src_ip.includes(query.src_ip)) && (!query.dst_ip || row.dst_ip.includes(query.dst_ip))
    && (query.port_start == null || row.src_port === query.port_start)
    && (query.port_end == null || row.dst_port === query.port_end)
    && (query.status == null || row.status === ["unknow", "active", "disabled"][query.status])
    && (["ifindex", "flow_id", "gress", "l3_proto", "l4_proto"] as const)
      .every((key) => query[key] == null || row[key] === query[key]));
  function value(row: ConnectRealtimeStatus) {
    switch (query.sort_key) {
      case "port": return row.src_port;
      case "ingress": return row.ingress_bps;
      case "egress": return row.egress_bps;
      case "duration": return row.last_report_time - row.create_time_ms;
      default: return row.last_report_time;
    }
  }
  matching.sort((a, b) => (value(a) - value(b)) * (query.sort_order === "asc" ? 1 : -1));
  return { total: matching.length, items: matching.slice(query.offset, query.limit ? query.offset + query.limit : undefined) };
}

// The grouped SQL query only implements common filters and orders by one traffic direction.
export type IpHistoryQuery = Pick<GetConnectHistoryParams,
  "start_time" | "end_time" | "src_ip" | "dst_ip" | "flow_id" | "ifindex" | "limit" | "sort_order"
> & { sort_key?: "ingress" | "egress" };

export function ipHistoryQuery(params: IpHistoryQuery) {
  const { start_time, end_time, src_ip, limit } = page(params, 10);
  return {
    start_time, end_time, src_ip, dst_ip: params.dst_ip?.trim() || undefined, limit,
    flow_id: params.flow_id, ifindex: params.ifindex, sort_order: params.sort_order, sort_key: params.sort_key,
  };
}

export function ipStats(rows: IpRealtimeStat[] | IpHistoryStat[], sort: Pick<IpHistoryQuery, "sort_key" | "sort_order"> = {}) {
  const items = rows.map((row) => "stats" in row
    ? { ip: row.ip, count: row.stats.active_conns, ingress: row.stats.ingress_bps, egress: row.stats.egress_bps,
        ingressPackets: row.stats.ingress_pps, egressPackets: row.stats.egress_pps }
    : { ip: row.ip, count: row.connect_count, ingress: row.total_ingress_bytes, egress: row.total_egress_bytes,
        ingressPackets: row.total_ingress_pkts, egressPackets: row.total_egress_pkts });
  const key = sort.sort_key ?? "ingress";
  items.sort((a, b) => (a[key] - b[key]) * (sort.sort_order === "asc" ? 1 : -1) || a.ip.localeCompare(b.ip));
  const totals = { count: 0, ingress: 0, egress: 0, ingressPackets: 0, egressPackets: 0 };
  for (const row of items) {
    totals.count += row.count;
    totals.ingress += row.ingress;
    totals.egress += row.egress;
    totals.ingressPackets += row.ingressPackets;
    totals.egressPackets += row.egressPackets;
  }
  return { items, totals };
}

export function dnsQuery(params: GetDnsHistoryParams) {
  const [min_duration_ms, max_duration_ms] = range(params.min_duration_ms, params.max_duration_ms);
  return {
    ...params, ...page(params, 20), domain: params.domain?.trim().toLowerCase() || undefined,
    query_type: params.query_type?.trim().toUpperCase() || undefined, min_duration_ms, max_duration_ms,
  };
}

export function historyWindow<T extends GetDnsSummaryParams | GetMemoryPersistedHistoryParams>(params: T) {
  const [start_time, end_time] = range(params.start_time, params.end_time, true);
  return { ...params, start_time: start_time ?? 0, end_time: end_time ?? 0 };
}

export function dnsSummary(data: DnsSummaryResponse) {
  return {
    ...mapDnsCounts(data), maxMs: data.max_duration_ms,
    byType: {
      v4: { total: data.total_v4, hits: data.hit_count_v4 }, v6: { total: data.total_v6, hits: data.hit_count_v6 },
      other: { total: data.total_other, hits: data.hit_count_other },
    },
    clients: data.top_clients, domains: data.top_domains, blockedDomains: data.top_blocked, slowest: data.slowest_domains,
  };
}

export function liveDns(data: DnsLiveDashboard) {
  return {
    summary: dnsSummary(data.summary), minutes: [...data.minutes].sort((a, b) => a.start_ms - b.start_ms),
    latency: data.latency.map(({ upper_ms, count }) => ({ upperMs: upper_ms ?? null, count })),
  };
}

export function dnsLogs({ items, total }: DnsHistoryResponse) {
  return { total, items: items.map((row) => ({
    timestampMs: row.report_time, client: row.src_ip, domain: row.domain, queryType: row.query_type,
    outcome: row.status, responseCode: row.response_code, answers: row.answers, durationMs: row.duration_ms, flowId: row.flow_id,
  })) };
}

export function memoryQuery(params: GetMemoryModulesHistoryParams) {
  return { subsystem: params.subsystem?.trim() || undefined, limit: params.limit == null ? undefined : integer(params.limit) };
}

export function memorySnapshot({ timestamp_ms, modules, meta }: MemorySnapshot) {
  const total = meta.total_live_bytes;
  return {
    timestampMs: timestamp_ms, meta,
    modules: modules.map((item) => ({ ...item, share: total > 0 ? item.live_bytes / total : null }))
      .sort((a, b) => b.live_bytes - a.live_bytes),
  };
}

// Recent snapshots have five counters. Persisted minutes have four aggregates, in another order.
export function memoryTrend(data: MemorySeriesResponse | MemHistoryResponse, persisted: boolean) {
  return {
    persisted, precise: "precise" in data ? data.precise ?? null : null,
    timeline: data.timestamps.map((timestampMs, i) => ({ timestampMs, meta: data.meta?.[i] ?? null })),
    series: data.series.map(({ subsystem, points }) => ({
      subsystem, points: data.timestamps.map((timestampMs, i) => {
        const point = points[i];
        if (!point || point.length !== (persisted ? 4 : 5)) return null;
        // Persisted history pads missing minutes with [0, 0, 0, 0] (store.rs), indistinguishable from empty data.
        if (persisted && point.every((value) => value === 0)) return null;
        return persisted
          ? { timestampMs, avgBytes: point[0], maxBytes: point[1], allocatedDelta: point[2], freedDelta: point[3] }
          : { timestampMs, allocatedBytes: point[0], freedBytes: point[1], liveBytes: point[2],
              allocations: point[3], frees: point[4] };
      }),
    })),
  };
}
