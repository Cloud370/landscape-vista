import type { mapDnsMetrics, mapSystemStatus, summarizeLan } from "./telemetry";
import type { TracePolicy } from "./trace";

export type LinkHealthState =
  | "running"
  | "online"
  | "degraded"
  | "offline"
  | "unknown"
  | "unconfigured"
  | "stale";

export type LinkMediaKind = "fiber" | "cellular" | "tunnel" | "ethernet";

export type DeviceKind =
  | "tv"
  | "laptop"
  | "phone"
  | "desktop"
  | "nas"
  | "console"
  | "router"
  | "iot"
  | "unknown";

export type TimeRangeKey = "15m" | "1h" | "24h";

export interface WanLinkSummary {
  id: string;
  ifaceName: string;
  name: string;
  role: "primary" | "backup" | "secondary";
  media: LinkMediaKind;
  probeEnabled: boolean;
  defaultRoute?: boolean;
  session: { kind: "PPPoE" | "Ethernet"; physicalIface: string };
  services: {
    session: ServiceState;
    v4: ServiceState;
    pd: ServiceState;
    nat: ServiceState;
    mss: ServiceState;
    firewall: ServiceState;
    healthCheck: ServiceState;
    mssValue?: number;
  };
  state: LinkHealthState;
  latencyMs: number | null;
  packetLossPct: number | null;
  downloadBps: number | null;
  uploadBps: number | null;
  addressHidden?: boolean;
  ipv4: string | null;
  ipv6Prefix: string | null;
  sparklineMs: number[];
  lastProbeSecondsAgo: number | null;
}

export type ServiceState = "running" | "disabled" | "stopped" | "unknown";

interface TrafficPoint {
  timeLabel: string;
  downloadMbps: number | null;
  uploadMbps: number | null;
  latencyMs: number | null;
}

export interface TrafficWindowData {
  all: TrafficPoint[];
  byWan: Record<string, TrafficPoint[]>;
}

export interface OperationalKpis {
  tcpConnections: number | null;
  udpConnections: number | null;
  otherConnections?: number;
  dns: ReturnType<typeof mapDnsMetrics> | null;
  activeFlowsCount: number | null;
  matchedRulesCount: number | null;
}

export interface DeviceRouteShare {
  flowId?: number;
  isDefault?: boolean;
  isUnattributed?: boolean;
  routeLabel: string;
  downloadBps: number;
  uploadBps: number;
  connectCount?: number;
}

export interface RouteExitTarget {
  kind: "interface" | "netns";
  id: string;
}

export interface TopDeviceSummary {
  entryId: string;
  deviceId: string | null;
  name: string;
  isUnnamed?: boolean;
  kind: DeviceKind;
  ip: string | null;
  ipv6: string | null;
  mac: string | null;
  ifaceName: string | null;
  routeLabel: string;
  routeShares?: DeviceRouteShare[];
  downloadBps: number;
  uploadBps: number;
  sharePct: number;
  online: boolean;
  connectCount?: number;
  sourceKind?: "lan" | "router" | "external" | "unidentified";
}

type NetworkEventLevel = "info" | "warn" | "danger" | "healthy";

export interface NetworkEventItem {
  id: string;
  timeLabel: string;
  level: NetworkEventLevel;
  titleKey: string;
  detailKey?: string;
  params?: Record<string, string | number>;
}

export interface RouterVitals extends ReturnType<typeof mapSystemStatus> {
  history?: { cpuPct: number[]; memoryPct: number[]; minutes?: number };
  dnsStatus: LinkHealthState | "disabled";
}

export interface OverviewSnapshot {
  needsInitialSetup: boolean;
  capture?: {
    minutes: number;
    version: string;
    idleLinks: number;
    netns: number;
    interfaces: number;
    blocked: number;
    dnsRules: number;
    routes: RouteTraffic[];
  };
  updatedAtIso: string;
  isStale: boolean;
  totalDownloadBps: number | null;
  totalUploadBps: number | null;
  primaryLatencyMs: number | null;
  kpis: OperationalKpis;
  lan: ReturnType<typeof summarizeLan>;
  tracePolicies: TracePolicy[];
  wanLinks: WanLinkSummary[];
  seriesByRange: Record<TimeRangeKey, TrafficWindowData> | { sample: TrafficWindowData };
  topDevices: TopDeviceSummary[];
  liveSilentDevices?: TopDeviceSummary[];
  liveExtraSources?: TopDeviceSummary[];
  routes?: RouteTraffic[];
  events: NetworkEventItem[] | null;
  vitals: RouterVitals;
}

interface TrafficViewSelection {
  activeWanId: string;
  series: TrafficPoint[];
  downloadBps: number | null;
  uploadBps: number | null;
  latencyMs: number | null;
}

export interface RouteTraffic extends Pick<TopDeviceSummary, "routeLabel" | "downloadBps" | "uploadBps"> {
  flowId?: number;
  isDefault?: boolean;
  isUnattributed?: boolean;
  blocked?: boolean;
  deviceCount: number;
  exits?: RouteExitTarget[];
}

interface RouteDistributionItem extends RouteTraffic {
  totalBps: number;
  sharePct: number;
  sampleDomain: string;
}

interface TrafficSeriesStats {
  peakDownloadMbps: number | null;
  minLatencyMs: number | null;
  maxLatencyMs: number | null;
}

export function sampleDomainForRoute(routeLabel: string, snapshot: OverviewSnapshot): string {
  return snapshot.tracePolicies.find((entry) => entry.flowName === routeLabel)?.domains[0] ?? (snapshot.tracePolicies.length ? "example.com" : "");
}

function routesByDevice(devices: TopDeviceSummary[]) {
  const buckets = new Map<string, RouteTraffic>();
  for (const device of devices) {
    if (!device.online) continue;
    const shares: DeviceRouteShare[] = device.routeShares !== undefined
      ? (device.routeShares.length > 0
          ? device.routeShares
          : (device.downloadBps + device.uploadBps > 0
              ? [{ isUnattributed: true, routeLabel: "", downloadBps: device.downloadBps, uploadBps: device.uploadBps }]
              : []))
      : (device.downloadBps + device.uploadBps > 0
          ? (device.routeLabel.trim()
              ? [{ routeLabel: device.routeLabel, downloadBps: device.downloadBps, uploadBps: device.uploadBps }]
              : [{ isUnattributed: true, routeLabel: "", downloadBps: device.downloadBps, uploadBps: device.uploadBps }])
          : []);
    const seen = new Set<string>();
    for (const share of shares) {
      if (share.downloadBps + share.uploadBps <= 0) continue;
      const key = share.isUnattributed
        ? "unattributed"
        : share.flowId !== undefined
          ? `flow:${share.flowId}`
          : `label:${share.routeLabel}`;
      const bucket = buckets.get(key) ?? {
        flowId: share.isUnattributed ? undefined : share.flowId,
        ...(share.isUnattributed ? { isUnattributed: true } : share.flowId === 0 ? { isDefault: true } : {}),
        routeLabel: share.isUnattributed ? "" : share.routeLabel,
        deviceCount: 0,
        downloadBps: 0,
        uploadBps: 0,
      };
      if (!seen.has(key)) {
        bucket.deviceCount++;
        seen.add(key);
      }
      bucket.downloadBps += share.downloadBps;
      bucket.uploadBps += share.uploadBps;
      buckets.set(key, bucket);
    }
  }
  return Array.from(buckets.values());
}

export function summarizeRouteDistribution(snapshot: OverviewSnapshot): RouteDistributionItem[] {
  const routes = snapshot.capture?.routes ?? snapshot.routes ?? routesByDevice(snapshot.topDevices);
  const total = routes.reduce((sum, route) => sum + route.downloadBps + route.uploadBps, 0);
  return routes.map((route) => {
    const totalBps = route.downloadBps + route.uploadBps;
    return {
      ...route, totalBps,
      sharePct: total > 0 ? Math.round((totalBps / total) * 100) : 0,
      sampleDomain: sampleDomainForRoute(route.routeLabel, snapshot),
    };
  }).sort((a, b) => b.totalBps - a.totalBps);
}

export function summarizeTrafficStats(series: TrafficPoint[]): TrafficSeriesStats {
  let peakDownloadMbps: number | null = null;
  let minLatencyMs: number | null = null;
  let maxLatencyMs: number | null = null;

  for (const pt of series) {
    if (pt.downloadMbps !== null && (peakDownloadMbps === null || pt.downloadMbps > peakDownloadMbps)) {
      peakDownloadMbps = pt.downloadMbps;
    }
    if (pt.latencyMs !== null && Number.isFinite(pt.latencyMs)) {
      minLatencyMs = minLatencyMs === null ? pt.latencyMs : Math.min(minLatencyMs, pt.latencyMs);
      maxLatencyMs = maxLatencyMs === null ? pt.latencyMs : Math.max(maxLatencyMs, pt.latencyMs);
    }
  }

  return {
    peakDownloadMbps,
    minLatencyMs: minLatencyMs === null ? null : Math.round(minLatencyMs),
    maxLatencyMs: maxLatencyMs === null ? null : Math.round(maxLatencyMs),
  };
}

export function isVitalsElevated(vitals: RouterVitals): boolean {
  return (
    vitals.cpuPct >= 80 ||
    (vitals.memoryPct ?? 0) >= 85 ||
    (vitals.temperatureC !== null && vitals.temperatureC >= 75)
  );
}

export function selectTrafficView(
  snapshot: OverviewSnapshot,
  range: TimeRangeKey,
  wanFilter: string,
): TrafficViewSelection {
  const windows = snapshot.seriesByRange;
  const windowData = "sample" in windows ? windows.sample : windows[range];
  const matchedWan =
    snapshot.wanLinks.length > 1 && wanFilter !== "all"
      ? snapshot.wanLinks.find((link) => link.id === wanFilter)
      : undefined;

  const wanSeries = matchedWan ? windowData.byWan[matchedWan.id] : undefined;
  const activeWan = wanSeries ? matchedWan : undefined;
  const measuredLink = activeWan ?? snapshot.wanLinks.find((link) => link.role === "primary");
  const latencyMs = activeWan ? activeWan.latencyMs : snapshot.primaryLatencyMs;
  const series = wanSeries ?? windowData.all;
  const hideLatency = measuredLink?.probeEnabled === false;

  return {
    activeWanId: activeWan?.id ?? "all",
    series: hideLatency ? series.map((point) => ({ ...point, latencyMs: null })) : series,
    downloadBps: activeWan ? activeWan.downloadBps : snapshot.totalDownloadBps,
    uploadBps: activeWan ? activeWan.uploadBps : snapshot.totalUploadBps,
    latencyMs: hideLatency ? null : latencyMs,
  };
}

export function summarizeWanLinkCounts(links: WanLinkSummary[]): {
  online: number;
  running: number;
  degraded: number;
  offline: number;
  unknown: number;
  configured: number;
} {
  let online = 0;
  let running = 0;
  let degraded = 0;
  let offline = 0;
  let unknown = 0;
  let configured = 0;

  for (const link of links) {
    if (link.state === "unconfigured") continue;
    configured += 1;
    if (link.state === "online") online += 1;
    else if (link.state === "running") running += 1;
    else if (link.state === "degraded") degraded += 1;
    else if (link.state === "offline") offline += 1;
    else unknown += 1;
  }

  return { online, running, degraded, offline, unknown, configured };
}

export function normalizeDomainInput(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/[/?#].*$/, "")
    .replace(/:\d+$/, "")
    .replace(/^\.+|\.+$/g, "");
}

export function looksLikeDomain(raw: string): boolean {
  const cleaned = normalizeDomainInput(raw);
  return cleaned.length <= 253 && cleaned.includes(".") && cleaned.split(".").every(
    (label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label),
  );
}
