import type {
  ConnectHistoryStatus,
  ConnectRealtimeStatus,
  ConnectSortKey,
  FlowDirectoryEntry,
  GetConnectHistoryParams,
  IfaceDirectoryEntry,
  SortOrder,
} from "../../../lib/api/insights-meta.ts";
import type { SortComparator } from "../../../lib/domain/collection/stable-sort.ts";
import { flowColorForId } from "../../../lib/domain/flow-colors.ts";
import { isDefaultFlow, normalizeIp } from "../../../lib/domain/flow-identity.ts";
import { connectionQuery } from "../../../lib/domain/insights.ts";
import type { OverviewSnapshot, TopDeviceSummary } from "../../../lib/domain/overview.ts";

export type ConnectionsTabId = "live" | "history" | "ip" | "iface";
export type HistoryRangeKey = "15m" | "1h" | "6h" | "24h" | "7d";
type ConnectionStatusKey = "active" | "disabled" | "unknow";

export const CONNECTIONS_TABS: readonly ConnectionsTabId[] = ["live", "history", "iface", "ip"];
export const HISTORY_RANGES: readonly HistoryRangeKey[] = ["15m", "1h", "6h", "24h", "7d"];

export const HISTORY_RANGE_MS: Readonly<Record<HistoryRangeKey, number>> = {
  "15m": 15 * 60_000,
  "1h": 60 * 60_000,
  "6h": 6 * 60 * 60_000,
  "24h": 24 * 60 * 60_000,
  "7d": 7 * 24 * 60 * 60_000,
};

export interface FlowDisplayMeta {
  flowId: number;
  label: string;
  isDefault: boolean;
  color: string;
  exits: readonly string[];
}

interface ConnectionRowBase {
  id: string;
  srcIp: string;
  srcPort: number;
  dstIp: string;
  dstPort: number;
  l3Proto: number;
  l4Proto: number;
  protoKey: string;
  flowId: number;
  flowLabel: string;
  flowColor: string;
  flowExits: readonly string[];
  ifindex: number;
  ifaceName: string;
  gress: number;
  gressKey: "ingress" | "egress";
  status: ConnectionStatusKey;
  createTimeMs: number;
  lastReportTime: number;
  durationMs: number;
  traceId: number;
  srcDeviceName: string | null;
}

export interface LiveConnectionRow extends ConnectionRowBase {
  kind: "live";
  ingressBps: number;
  egressBps: number;
  totalBps: number;
  ingressPps: number;
  egressPps: number;
}

export interface HistoryConnectionRow extends ConnectionRowBase {
  kind: "history";
  ingressBytes: number;
  egressBytes: number;
  totalBytes: number;
  ingressPkts: number;
  egressPkts: number;
}

export type ConnectionDetailItem = LiveConnectionRow | HistoryConnectionRow;

interface LiveGlobalSummary {
  activeCount: number;
  endedCount: number;
  unknownStatusCount: number;
  inactiveCount: number;
  totalCount: number;
  tcpCount: number;
  udpCount: number;
  otherCount: number;
  zeroRateCount: number;
  totalDownloadBps: number;
  totalUploadBps: number;
}

export interface HistoryFilterDraft {
  range: HistoryRangeKey;
  srcIp: string;
  dstIp: string;
  srcPort: string;
  dstPort: string;
  proto: string;
  flowId: string;
  status: string;
}

export const EMPTY_HISTORY_FILTERS: HistoryFilterDraft = {
  range: "1h",
  srcIp: "",
  dstIp: "",
  srcPort: "",
  dstPort: "",
  proto: "",
  flowId: "",
  status: "",
};


export function parseConnectionsTab(raw: string | null): ConnectionsTabId {
  if (raw === "history" || raw === "ip" || raw === "iface" || raw === "live") return raw;
  return "live";
}

export function connectionRowId(row: { key: { cpu_id: number; create_time: string }; trace_id: number }): string {
  return `${row.key.cpu_id}:${row.key.create_time}:${row.trace_id}`;
}

export function l4ProtoKey(proto: number): string {
  return proto === 6 ? "tcp" : proto === 17 ? "udp" : proto === 1 ? "icmp" : proto === 58 ? "icmpv6" : `other:${proto}`;
}

export function parseL4ProtoInput(raw: string): number | undefined {
  const clean = raw.trim().toLowerCase();
  if (!clean) return undefined;
  const named: Readonly<Record<string, number>> = { tcp: 6, udp: 17, icmp: 1, icmpv6: 58 };
  if (clean in named) return named[clean];
  const num = Number(clean);
  return Number.isInteger(num) && num >= 0 && num <= 255 ? num : undefined;
}

export function normalizeHistoryStatus(code: number): ConnectionStatusKey {
  return code === 1 ? "active" : code === 2 ? "disabled" : "unknow";
}

export function statusKeyToCode(status: string): number | undefined {
  const clean = status.trim().toLowerCase();
  return clean === "active" || clean === "1" ? 1
    : clean === "disabled" || clean === "closed" || clean === "2" ? 2
      : clean === "unknow" || clean === "unknown" || clean === "0" ? 0
        : undefined;
}

export function formatEndpoint(ip: string, port: number, l4Proto: number): string {
  if (l4Proto === 1 || l4Proto === 58 || port <= 0) return ip;
  return ip.includes(":") ? `[${ip}]:${port}` : `${ip}:${port}`;
}

export function decomposeDuration(durationMs: number):
  | { kind: "subSecond" } | { kind: "seconds"; s: number } | { kind: "minutes"; m: number; s: number }
  | { kind: "hours"; h: number; m: number } | { kind: "days"; d: number; h: number } {
  const totalSec = Math.floor((Number.isFinite(durationMs) && durationMs > 0 ? durationMs : 0) / 1000);
  if (totalSec < 1) return { kind: "subSecond" };
  if (totalSec < 60) return { kind: "seconds", s: totalSec };
  const totalMin = Math.floor(totalSec / 60);
  if (totalMin < 60) return { kind: "minutes", m: totalMin, s: totalSec % 60 };
  const totalHours = Math.floor(totalMin / 60);
  return totalHours < 24
    ? { kind: "hours", h: totalHours, m: totalMin % 60 }
    : { kind: "days", d: Math.floor(totalHours / 24), h: totalHours % 24 };
}

export function buildIfaceDirectory(
  liveMap: Readonly<Record<number, IfaceDirectoryEntry>>,
  overview?: OverviewSnapshot,
  allowSyntheticFallback = false,
): Readonly<Record<number, IfaceDirectoryEntry>> {
  if (Object.keys(liveMap).length > 0) return liveMap;
  // Never invent sequential ifindexes in production when getIfaces fails — unknown interfaces stay `#ifindex`.
  if (!allowSyntheticFallback || !overview) return {};
  const fallback: Record<number, IfaceDirectoryEntry> = {};
  let nextIdx = 2;
  const seen = new Set<string>();
  for (const wan of overview.wanLinks) {
    if (!wan.ifaceName || seen.has(wan.ifaceName)) continue;
    seen.add(wan.ifaceName);
    fallback[nextIdx++] = { name: wan.ifaceName, role: "wan" };
  }
  for (const port of overview.lan.ports) {
    if (!port.ifaceName || seen.has(port.ifaceName)) continue;
    seen.add(port.ifaceName);
    fallback[nextIdx++] = { name: port.ifaceName, role: "lan" };
  }
  return fallback;
}

export function buildFlowDirectory(
  liveFlows: Readonly<Record<number, FlowDirectoryEntry>>,
  overview: OverviewSnapshot | undefined,
  defaultFlowLabel: string,
): ReadonlyMap<number, FlowDisplayMeta> {
  const map = new Map<number, FlowDisplayMeta>();

  const register = (flowId: number, label: string, exits: readonly string[]) => {
    const isDef = isDefaultFlow({ flowId });
    const existing = map.get(flowId);
    map.set(flowId, {
      flowId,
      label: isDef ? defaultFlowLabel : (label.trim() || existing?.label || `#${flowId}`),
      isDefault: isDef,
      color: flowColorForId(flowId),
      exits: exits.length > 0 ? exits : (existing?.exits ?? []),
    });
  };

  register(0, defaultFlowLabel, []);

  for (const flow of Object.values(liveFlows)) {
    register(flow.flowId, flow.label, flow.exits);
  }

  for (const route of overview?.routes ?? []) {
    if (route.flowId === undefined) continue;
    register(route.flowId, route.routeLabel, (route.exits ?? []).map((e) => e.id));
  }

  for (const policy of overview?.tracePolicies ?? []) {
    if (policy.flowId === undefined) continue;
    register(
      policy.flowId,
      policy.flowName ?? `#${policy.flowId}`,
      policy.exits.map((target) => target.id),
    );
  }

  return map;
}

export function buildDeviceNameByIp(overview?: OverviewSnapshot): ReadonlyMap<string, string> {
  const owners = new Map<string, string | null>();
  const all = [...(overview?.topDevices ?? []), ...(overview?.liveSilentDevices ?? [])];
  for (const dev of all) {
    if (dev.isUnnamed || !dev.name.trim()) continue;
    for (const rawIp of [dev.ip, dev.ipv6]) {
      if (!rawIp) continue;
      const key = normalizeIp(rawIp);
      const prev = owners.get(key);
      owners.set(key, prev === undefined || prev === dev.name ? dev.name : null);
    }
  }
  const clean = new Map<string, string>();
  for (const [ip, name] of owners.entries()) {
    if (name) clean.set(ip, name);
  }
  return clean;
}

function buildBaseRow(
  row: Pick<
    ConnectRealtimeStatus,
    "key" | "trace_id" | "src_ip" | "src_port" | "dst_ip" | "dst_port" | "l3_proto" | "l4_proto"
    | "flow_id" | "ifindex" | "gress" | "create_time_ms" | "last_report_time"
  >,
  status: ConnectionStatusKey,
  ctx: {
    flows: ReadonlyMap<number, FlowDisplayMeta>;
    ifaces: Readonly<Record<number, IfaceDirectoryEntry>>;
    deviceByIp: ReadonlyMap<string, string>;
    defaultFlowLabel: string;
  },
): ConnectionRowBase {
  const flowMeta = ctx.flows.get(row.flow_id);
  const iface = ctx.ifaces[row.ifindex];
  const durationMs = Math.max(0, row.last_report_time - row.create_time_ms);
  return {
    id: connectionRowId(row),
    srcIp: row.src_ip,
    srcPort: row.src_port,
    dstIp: row.dst_ip,
    dstPort: row.dst_port,
    l3Proto: row.l3_proto,
    l4Proto: row.l4_proto,
    protoKey: l4ProtoKey(row.l4_proto),
    flowId: row.flow_id,
    flowLabel: flowMeta?.label ?? (row.flow_id === 0 ? ctx.defaultFlowLabel : `#${row.flow_id}`),
    flowColor: flowMeta?.color ?? flowColorForId(row.flow_id),
    flowExits: flowMeta?.exits ?? [],
    ifindex: row.ifindex,
    ifaceName: iface?.name ?? `#${row.ifindex}`,
    gress: row.gress,
    gressKey: row.gress === 0 ? "ingress" : "egress",
    status,
    createTimeMs: row.create_time_ms,
    lastReportTime: row.last_report_time,
    durationMs,
    traceId: row.trace_id,
    srcDeviceName: ctx.deviceByIp.get(normalizeIp(row.src_ip)) ?? null,
  };
}

export function mapLiveConnections(
  rows: readonly ConnectRealtimeStatus[],
  ctx: {
    flows: ReadonlyMap<number, FlowDisplayMeta>;
    ifaces: Readonly<Record<number, IfaceDirectoryEntry>>;
    deviceByIp: ReadonlyMap<string, string>;
    defaultFlowLabel: string;
  },
): LiveConnectionRow[] {
  return rows.map((row) => {
    const ingressBps = Math.max(0, row.ingress_bps);
    const egressBps = Math.max(0, row.egress_bps);
    return {
      kind: "live",
      ...buildBaseRow(row, row.status, ctx),
      ingressBps,
      egressBps,
      totalBps: ingressBps + egressBps,
      ingressPps: Math.max(0, row.ingress_pps),
      egressPps: Math.max(0, row.egress_pps),
    };
  });
}

export function mapHistoryConnections(
  rows: readonly ConnectHistoryStatus[],
  ctx: {
    flows: ReadonlyMap<number, FlowDisplayMeta>;
    ifaces: Readonly<Record<number, IfaceDirectoryEntry>>;
    deviceByIp: ReadonlyMap<string, string>;
    defaultFlowLabel: string;
  },
): HistoryConnectionRow[] {
  return rows.map((row) => {
    const ingressBytes = Math.max(0, row.total_ingress_bytes);
    const egressBytes = Math.max(0, row.total_egress_bytes);
    return {
      kind: "history",
      ...buildBaseRow(row, normalizeHistoryStatus(row.status), ctx),
      ingressBytes,
      egressBytes,
      totalBytes: ingressBytes + egressBytes,
      ingressPkts: Math.max(0, row.total_ingress_pkts),
      egressPkts: Math.max(0, row.total_egress_pkts),
    };
  });
}

export function summarizeLiveConnections(rows: readonly LiveConnectionRow[] | null): LiveGlobalSummary | null {
  if (!rows) return null;
  let activeCount = 0;
  let endedCount = 0;
  let unknownStatusCount = 0;
  let tcpCount = 0;
  let udpCount = 0;
  let otherCount = 0;
  let zeroRateCount = 0;
  let totalDownloadBps = 0;
  let totalUploadBps = 0;
  for (const row of rows) {
    // Scope protocol counts, zero-rate count, and throughput strictly to active sessions so metrics stay unified.
    if (row.status !== "active") {
      if (row.status === "disabled") endedCount++;
      else unknownStatusCount++;
      continue;
    }
    activeCount++;
    if (row.l4Proto === 6) tcpCount++;
    else if (row.l4Proto === 17) udpCount++;
    else otherCount++;
    if (row.totalBps <= 0) zeroRateCount++;
    totalDownloadBps += row.ingressBps;
    totalUploadBps += row.egressBps;
  }
  return {
    activeCount,
    endedCount,
    unknownStatusCount,
    inactiveCount: endedCount + unknownStatusCount,
    totalCount: rows.length,
    tcpCount,
    udpCount,
    otherCount,
    zeroRateCount,
    totalDownloadBps,
    totalUploadBps,
  };
}

export const LIVE_CONNECTION_COMPARATORS: Readonly<Record<string, SortComparator<LiveConnectionRow>>> = {
  ingress: (a, b) => a.ingressBps - b.ingressBps || a.egressBps - b.egressBps,
  egress: (a, b) => a.egressBps - b.egressBps || a.ingressBps - b.ingressBps,
  total: (a, b) => a.totalBps - b.totalBps,
  duration: (a, b) => a.durationMs - b.durationMs,
  src: (a, b) => a.srcIp.localeCompare(b.srcIp) || a.srcPort - b.srcPort,
  dst: (a, b) => a.dstIp.localeCompare(b.dstIp) || a.dstPort - b.dstPort,
  proto: (a, b) => a.l4Proto - b.l4Proto,
};

export function getLiveConnectionHysteresisMetric(row: LiveConnectionRow, sortKey: string): number | null {
  return sortKey === "ingress" ? row.ingressBps
    : sortKey === "egress" ? row.egressBps
      : sortKey === "total" ? row.totalBps
        : null;
}

function parseOptionalPort(raw: string): number | undefined {
  if (!raw.trim()) return undefined;
  const num = Number(raw.trim());
  return Number.isInteger(num) && num >= 0 && num <= 65535 ? num : undefined;
}

export function buildHistoryServerParams(input: {
  filters: HistoryFilterDraft;
  sortKey: ConnectSortKey;
  sortOrder: SortOrder;
  limit: number;
  offset: number;
  nowMs: number;
}): GetConnectHistoryParams {
  const { filters, sortKey, sortOrder, limit, offset, nowMs } = input;
  const flowId = filters.flowId.trim() !== "" && Number.isInteger(Number(filters.flowId))
    ? Number(filters.flowId) : undefined;
  return connectionQuery({
    start_time: Math.max(0, nowMs - HISTORY_RANGE_MS[filters.range]),
    end_time: nowMs,
    src_ip: filters.srcIp.trim() || undefined,
    dst_ip: filters.dstIp.trim() || undefined,
    port_start: parseOptionalPort(filters.srcPort),
    port_end: parseOptionalPort(filters.dstPort),
    l4_proto: parseL4ProtoInput(filters.proto),
    flow_id: flowId,
    status: statusKeyToCode(filters.status),
    sort_key: sortKey,
    sort_order: sortOrder,
    limit,
    offset,
  });
}

export function readInitialHistoryFiltersFromParams(params: URLSearchParams): HistoryFilterDraft {
  const rawRange = params.get("range");
  const range: HistoryRangeKey =
    rawRange === "15m" || rawRange === "1h" || rawRange === "6h" || rawRange === "24h" || rawRange === "7d"
      ? rawRange : "1h";
  const protoNum = parseL4ProtoInput(params.get("proto") ?? "");
  const statusCode = statusKeyToCode(params.get("status") ?? "");
  return {
    range,
    srcIp: params.get("src")?.trim() ?? "",
    dstIp: params.get("dst")?.trim() ?? "",
    srcPort: params.get("srcPort")?.trim() ?? "",
    dstPort: params.get("dstPort")?.trim() ?? "",
    proto: protoNum !== undefined ? String(protoNum) : "",
    flowId: params.get("flow")?.trim() ?? "",
    status: statusCode === undefined ? "" : normalizeHistoryStatus(statusCode),
  };
}

const historyFilterParams = {
  range: "range", srcIp: "src", dstIp: "dst", srcPort: "srcPort", dstPort: "dstPort",
  proto: "proto", flowId: "flow", status: "status",
} as const;

export function writeHistoryLink(
  params: URLSearchParams,
  filters: HistoryFilterDraft,
  end: number,
  exact?: "src" | "dst" | null,
): URLSearchParams {
  const next = new URLSearchParams(params);
  next.set("tab", "history");
  next.set("end", String(end));
  for (const key of Object.keys(historyFilterParams) as (keyof HistoryFilterDraft)[]) {
    const param = historyFilterParams[key];
    const value = filters[key].trim();
    if (value) next.set(param, value);
    else next.delete(param);
  }
  if (exact === "src" && filters.srcIp.trim()) next.set("exact", "src");
  else if (exact === "dst" && filters.dstIp.trim()) next.set("exact", "dst");
  else next.delete("exact");
  return next;
}

export function readHistoryExactFromParams(params: URLSearchParams): { exactSrcIp: boolean; exactDstIp: boolean } {
  const exact = params.get("exact");
  return {
    exactSrcIp: exact === "src" && Boolean(params.get("src")?.trim()),
    exactDstIp: exact === "dst" && Boolean(params.get("dst")?.trim()),
  };
}

export function readHistoryAnchorFromParams(params: URLSearchParams, fallback = Date.now()): number {
  const end = Number(params.get("end"));
  return Number.isSafeInteger(end) && end > 0 && end <= 8.64e15 ? end : fallback;
}

export function buildConnectionDevicesByIp(overview?: OverviewSnapshot): ReadonlyMap<string, TopDeviceSummary> {
  const owners = new Map<string, TopDeviceSummary | null>();
  const devices = [...(overview?.topDevices ?? []), ...(overview?.liveSilentDevices ?? [])];
  for (const device of devices) {
    const target = device.deviceId ?? device.entryId;
    if (!target) continue;
    for (const address of [device.ip, device.ipv6]) {
      if (!address) continue;
      const ip = normalizeIp(address);
      const previous = owners.get(ip);
      owners.set(ip, previous === undefined || (previous && (previous.deviceId ?? previous.entryId) === target)
        ? device
        : null);
    }
  }
  return new Map([...owners].flatMap(([ip, target]) => target ? [[ip, target] as const] : []));
}
