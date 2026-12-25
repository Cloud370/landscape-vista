import type {
  DnsLightweightSummaryResponse, IfaceRealtimeStat, IfacesInfo, LandscapeStatus, LanDeviceView, ServiceStatus,
} from "@landscape-router/types/api/schemas/index.ts";
import type { ServiceState } from "./overview";

// Some routers return explicit nulls for unavailable sensors, even when the SDK marks them optional.
type SystemSample = Pick<LandscapeStatus, "global_cpu_info" | "mem" | "uptime" | "load_avg"> & {
  global_cpu_temp?: number | null;
  cpus: (Pick<LandscapeStatus["cpus"][number], "brand" | "usage"> & { frequency?: number | null })[];
};

export function mapSystemStatus({ cpus, mem, uptime, load_avg, global_cpu_info, global_cpu_temp }: SystemSample) {
  const frequencies = cpus.map(({ frequency }) =>
    frequency != null && Number.isFinite(frequency) && frequency > 0 ? Math.round(frequency) : null,
  );
  return {
    cpuPct: Math.round(global_cpu_info),
    memoryPct: mem.total_mem > 0 ? Math.round(100 * mem.used_mem / mem.total_mem) : null,
    temperatureC: global_cpu_temp == null ? null : Math.round(global_cpu_temp),
    uptimeHours: Math.floor(uptime / 3600),
    hardware: {
      cpuModel: cpus[0]?.brand.trim() ?? "",
      coreUsagePct: cpus.map((cpu) => Math.round(cpu.usage)),
      ...(frequencies.some(Boolean) ? { coreFrequencyMHz: frequencies } : {}),
      loadAverage: [load_avg.one, load_avg.five, load_avg.fifteen],
      usedMemoryBytes: mem.used_mem,
      totalMemoryBytes: mem.total_mem,
      usedSwapBytes: mem.used_swap,
      totalSwapBytes: mem.total_swap,
    },
  };
}

type DnsWindow = Pick<DnsLightweightSummaryResponse,
  "total_queries" | "total_effective_queries" | "cache_hit_count" | "block_count" |
  "filter_count" | "nxdomain_count" | "error_count" | "avg_duration_ms" |
  "p50_duration_ms" | "p95_duration_ms" | "p99_duration_ms"
>;

export function mapDnsCounts(sample: DnsWindow) {
  const effective = sample.total_effective_queries;
  return {
    queries: sample.total_queries,
    effective,
    cacheHits: sample.cache_hit_count,
    cacheHitPct: effective > 0 ? Math.round(sample.cache_hit_count * 100 / effective) : null,
    blocked: sample.block_count,
    filtered: sample.filter_count,
    nxDomain: sample.nxdomain_count,
    errors: sample.error_count,
    averageMs: sample.avg_duration_ms,
    p50Ms: sample.p50_duration_ms,
    p95Ms: sample.p95_duration_ms,
    p99Ms: sample.p99_duration_ms,
  };
}

export function mapDnsMetrics(sample: DnsWindow, windowSeconds: number) {
  return { ...mapDnsCounts(sample), windowSeconds, qps: sample.total_queries / windowSeconds };
}

// NXDOMAIN and local answers can be effective. Neither is another slice of the total.
export function dnsBreakdown(dns: ReturnType<typeof mapDnsMetrics>) {
  return {
    hits: dns.cacheHits,
    misses: Math.max(0, dns.effective - dns.cacheHits),
    filtered: dns.filtered,
    blocked: dns.blocked,
    errors: dns.errors,
  };
}

export function serviceState(enabled: boolean, ...statuses: (ServiceStatus | undefined)[]): ServiceState {
  if (!enabled) return "disabled";
  if (statuses.some((status) => status?.t === "running")) return "running";
  if (statuses.some((status) => status?.t === "failed" || status?.t === "stop")) return "stopped";
  if (statuses.some((status) => status?.t === "disabled")) return "disabled";
  return "unknown";
}

// Aggregate metric status alone cannot distinguish a disabled collector from a quiet one.
export function hasMetricReadings(
  status: ServiceStatus | null | undefined, enabled: boolean | undefined, evidence: boolean,
) {
  return (!status || status.t === "running") && (enabled ?? evidence);
}

export function onlineAddressOwners<T extends LanDeviceView>(devices: T[]) {
  const owners = new Map<string, T | null>();
  for (const device of devices) {
    if (!device.online) continue;
    for (const ip of [device.ipv4?.ip, ...device.ipv6_addrs.map(({ ip }) => ip)]) {
      if (!ip) continue;
      const owner = owners.get(ip);
      owners.set(ip, owner === undefined || owner === device ? device : null);
    }
  }
  return owners;
}

export function interfaceReadings(ifaces: IfacesInfo, stats?: IfaceRealtimeStat[] | null) {
  const indices = new Map<string, number>();
  for (const { status } of [...ifaces.managed, ...ifaces.unmanaged]) {
    if (status) indices.set(status.iface_name, status.index);
  }
  const hasStats = Array.isArray(stats);
  const counters = new Map(stats?.map(({ ifindex, stats }) => [ifindex, stats]));
  function rates(index?: number) {
    const values = index === undefined ? undefined : counters.get(index);
    return { downloadBps: values?.ingress_bps ?? null, uploadBps: values?.egress_bps ?? null };
  }
  return { indices, rates, hasStats };
}

interface PortReading {
  ifaceName: string;
  dhcp: ServiceState;
  downloadBps: number | null;
  uploadBps: number | null;
}

type LanEntry = Pick<LanDeviceView, "online"> & {
  iface_name?: string | null;
  device_id?: string | null;
};

// Port counters are separate from the ranked clients. Never fabricate a fake port for unassigned devices.
export function summarizeLan(readings: PortReading[], devices: LanEntry[]) {
  const ports = new Map(readings.map((port) => [
    port.ifaceName, { ...port, online: 0, discovered: 0 },
  ]));
  let online = 0;
  let bound = 0;
  let unassignedOnline = 0;
  let unassignedCount = 0;
  for (const device of devices) {
    if (device.online) online++;
    if (device.device_id) bound++;
    const name = device.iface_name?.trim() || null;
    if (!name) {
      unassignedCount++;
      if (device.online) unassignedOnline++;
      continue;
    }
    const port = ports.get(name) ?? {
      ifaceName: name, dhcp: "unknown" as ServiceState, downloadBps: null, uploadBps: null, online: 0, discovered: 0,
    };
    port.discovered++;
    if (device.online) port.online++;
    ports.set(name, port);
  }
  return {
    ports: Array.from(ports.values()),
    online,
    discovered: devices.length,
    bound,
    unassignedOnline,
    unassignedCount,
  };
}
