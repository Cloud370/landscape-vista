import type { IpHistoryStat } from "@landscape-router/types/api/schemas/index.ts";
import { mapSystemStatus, summarizeLan } from "@/lib/domain/telemetry";
import { mapTracePolicy, type TracePolicy } from "@/lib/domain/trace";
import type { OverviewSnapshot } from "@/lib/domain/overview";
import type { MockScenarioId } from "./scenarios";
import type { memorySnapshot } from "@/lib/domain/insights";

export function memorySample(): Parameters<typeof memorySnapshot>[0] {
  const modules = Object.entries({
    dns: 34_890_752, geo: 18_471_296, route: 6_935_616, metric: 26_182_912, webserver: 4_368_192,
    firewall: 2_719_744, gateway: 9_242_624, flow: 3_821_568, unattributed: 1_026_784,
  }).map(([subsystem, live_bytes]) => {
    const freed_bytes = live_bytes * 6;
    const free_events = Math.floor(freed_bytes / 160);
    return {
      subsystem, live_bytes, allocated_bytes: live_bytes + freed_bytes, freed_bytes,
      alloc_events: free_events + Math.floor(live_bytes / 192), free_events,
    };
  });
  const total_live_bytes = modules.reduce((sum, item) => sum + item.live_bytes, 0);
  const process_rss_bytes = 153_272_320;
  return {
    timestamp_ms: Date.now(), modules,
    meta: { process_rss_bytes, total_live_bytes, untracked_bytes: process_rss_bytes - total_live_bytes },
  };
}

type Port = [ifaceName: string, online: number, discovered: number, downloadBps: number, uploadBps: number, dhcp?: "running" | "disabled"];

export function lanSample(bound: number, ...ports: Port[]) {
  const readings = ports.map(([ifaceName, , , downloadBps, uploadBps, dhcp = "running"]) => ({
    ifaceName, downloadBps, uploadBps, dhcp,
  }));
  const devices = ports.flatMap(([iface_name, online, count]) =>
    Array.from({ length: count }, (_, i) => ({ iface_name, online: i < online })),
  );
  return summarizeLan(readings, devices.map((device, i) => ({
    ...device, device_id: i < bound ? `bound-${i}` : null,
  })));
}

export function systemSample(
  brand: string, cores: [usage: number, frequencyMHz: number][],
  [one, five, fifteen]: [number, number, number], temperature: number | null,
  hours: number, memoryMiB: number, swapMiB: number, totalSwapMiB = 2048,
) {
  const MiB = 1024 ** 2;
  return mapSystemStatus({
    global_cpu_info: cores.reduce((sum, [usage]) => sum + usage, 0) / cores.length,
    global_cpu_temp: temperature,
    cpus: cores.map(([usage, frequency]) => ({ brand, usage, frequency })),
    uptime: hours * 3600,
    load_avg: { one, five, fifteen },
    mem: {
      used_mem: memoryMiB * MiB, total_mem: 8192 * MiB,
      used_swap: swapMiB * MiB, total_swap: totalSwapMiB * MiB,
    },
  });
}

export function traceSamples(scenario: MockScenarioId): TracePolicy[] {
  const wan = { t: "interface", link_id: "wan-fiber-1" } as const;
  const cached = scenario !== "incident";
  function policy(
    domains: string[], geoKey: string | null, flowName: string, id: number,
    ip: string, target: typeof wan | string | null,
  ): TracePolicy {
    const record = { name: "", rr_type: "A", ttl: 300, data: ip };
    const container = typeof target === "string";
    return {
      domains,
      ...mapTracePolicy({
        check: {
          rule_id: geoKey ? `rule-${id}` : undefined,
          rule_filter: container ? "only_ipv4" : "unfilter",
          query_filtered: false,
          records: [record],
          cache_records: cached ? [{ ...record, ttl: 214 }] : undefined,
        },
        ruleLabel: geoKey,
        upstream: container
          ? { protocol: "DoT", address: "192.0.2.53", port: 853 }
          : { protocol: "UDP", address: "198.51.100.53", port: 53 },
        mark: { action: { t: id > 0 ? "redirect" : "direct" }, flow_id: id },
        flowName,
        targets: target === null ? [] : [{
          target: container ? { t: "netns", container_name: target } : target,
        }],
      }),
    };
  }

  const direct = scenario === "onboarding" ? "Default" : "Direct";
  const fallback = policy([], null, direct, 0, "203.0.113.50", wan);
  if (scenario === "onboarding") return [fallback];
  return [
    policy(["netflix.com", "youtube.com", "disneyplus.com"], "geosite:streaming", "HK Stream", 102, "203.0.113.27", "mi-01"),
    policy(["github.com", "npmjs.com"], "geosite:dev", scenario === "incident" ? "Work HK" : "Work", 104, "203.0.113.91", "xray"),
    policy(["playstation.net", "steam.com"], "geosite:gaming", "Gaming JP", 106, "203.0.113.23", "mi-02"),
    policy(["bilibili.com", "cn"], "geosite:cn", direct, 0, "198.51.100.21", wan),
    policy(["blocked.example"], "domain:blocked.example", "Restricted", 108, "192.0.2.17", null),
    fallback,
  ];
}

function windowProfileFactor(kind: string, windowSec: number): { dl: number; ul: number; connPerMin: number } {
  // Subtle realistic duty-cycle variation by window length so 5m / 15m / 1h / 24h tell distinct stories.
  if (windowSec <= 360) {
    // 5m: streaming burst dominates
    if (kind === "tv") return { dl: 0.68, ul: 0.65, connPerMin: 28 };
    if (kind === "nas") return { dl: 0.72, ul: 0.85, connPerMin: 18 };
    if (kind === "laptop") return { dl: 0.64, ul: 0.68, connPerMin: 68 };
    if (kind === "console") return { dl: 0.66, ul: 0.72, connPerMin: 14 };
    return { dl: 0.62, ul: 0.62, connPerMin: 36 };
  }
  if (windowSec <= 1_200) {
    // 15m: balanced work + streaming
    if (kind === "tv") return { dl: 0.56, ul: 0.54, connPerMin: 20 };
    if (kind === "nas") return { dl: 0.82, ul: 1.15, connPerMin: 22 };
    if (kind === "laptop") return { dl: 0.78, ul: 0.84, connPerMin: 58 };
    if (kind === "console") return { dl: 0.58, ul: 0.62, connPerMin: 12 };
    return { dl: 0.54, ul: 0.56, connPerMin: 30 };
  }
  if (windowSec <= 7_200) {
    // 1h: workstation downloads & NAS off-site sync rise
    if (kind === "tv") return { dl: 0.34, ul: 0.34, connPerMin: 14 };
    if (kind === "nas") return { dl: 0.96, ul: 1.85, connPerMin: 20 };
    if (kind === "laptop") return { dl: 0.66, ul: 0.82, connPerMin: 48 };
    if (kind === "console") return { dl: 0.44, ul: 0.52, connPerMin: 8 };
    return { dl: 0.42, ul: 0.50, connPerMin: 24 };
  }
  // 24h: sustained NAS backup + daytime workstation + evening TV
  if (kind === "tv") return { dl: 0.16, ul: 0.15, connPerMin: 7 };
  if (kind === "nas") return { dl: 0.62, ul: 1.38, connPerMin: 15 };
  if (kind === "laptop") return { dl: 0.36, ul: 0.42, connPerMin: 28 };
  if (kind === "console") return { dl: 0.18, ul: 0.22, connPerMin: 4 };
  return { dl: 0.22, ul: 0.26, connPerMin: 14 };
}

export function historySrcIpStatsSample(
  snapshot: OverviewSnapshot,
  params: {
    startTime?: number;
    endTime?: number;
    flowId?: number;
    sortKey?: string;
    sortOrder?: string;
    limit?: number;
  },
): IpHistoryStat[] {
  const now = Date.now();
  const endMs = params.endTime && params.endTime > 0 ? params.endTime : now;
  const startMs = params.startTime && params.startTime > 0 ? params.startTime : endMs - 300_000;
  const windowSec = Math.max(60, Math.round((endMs - startMs) / 1000));
  const windowMin = Math.max(1, windowSec / 60);

  const rows: IpHistoryStat[] = [];
  for (const device of snapshot.topDevices) {
    const profile = windowProfileFactor(device.kind, windowSec);
    const shares = device.routeShares?.length
      ? device.routeShares
      : [{ flowId: 0, routeLabel: device.routeLabel, downloadBps: device.downloadBps, uploadBps: device.uploadBps }];
    const totalBps = Math.max(1, shares.reduce((sum, s) => sum + s.downloadBps + s.uploadBps, 0));

    for (const share of shares) {
      const flowId = share.flowId ?? 0;
      if (params.flowId !== undefined && flowId !== params.flowId) continue;

      const dlBytes = Math.round((share.downloadBps / 8) * windowSec * profile.dl);
      const ulBytes = Math.round((share.uploadBps / 8) * windowSec * profile.ul);
      if (dlBytes + ulBytes <= 0) continue;

      const shareWeight = (share.downloadBps + share.uploadBps) / totalBps;
      const totalConns = Math.max(1, Math.round(profile.connPerMin * windowMin * shareWeight));

      const pushRow = (ip: string, ratio: number) => {
        const ingress = Math.round(dlBytes * ratio);
        const egress = Math.round(ulBytes * ratio);
        if (ingress + egress <= 0) return;
        rows.push({
          ip,
          flow_id: flowId,
          total_ingress_bytes: ingress,
          total_egress_bytes: egress,
          total_ingress_pkts: Math.max(1, Math.round(ingress / 1280)),
          total_egress_pkts: Math.max(1, Math.round(egress / 960)),
          connect_count: Math.max(1, Math.round(totalConns * ratio)),
        });
      };

      if (device.ip && device.ipv6) {
        // Split dual-stack devices across IPv4 and IPv6 so demo exercises real IPv4+IPv6 merging.
        pushRow(device.ip, 0.72);
        pushRow(device.ipv6, 0.28);
      } else if (device.ip) {
        pushRow(device.ip, 1);
      } else if (device.ipv6) {
        pushRow(device.ipv6, 1);
      }
    }
  }

  for (const silent of snapshot.liveSilentDevices ?? []) {
    if (!silent.ip) continue;
    const flowId = silent.routeShares?.[0]?.flowId ?? 0;
    if (params.flowId !== undefined && flowId !== params.flowId) continue;
    const conns = Math.max(1, silent.connectCount ?? 1);
    const ingress = Math.round(conns * 38_400 * Math.min(4, windowMin / 5));
    const egress = Math.round(conns * 14_200 * Math.min(4, windowMin / 5));
    rows.push({
      ip: silent.ip,
      flow_id: flowId,
      total_ingress_bytes: ingress,
      total_egress_bytes: egress,
      total_ingress_pkts: Math.max(1, Math.round(ingress / 512)),
      total_egress_pkts: Math.max(1, Math.round(egress / 512)),
      connect_count: conns,
    });
  }

  const mergedRows = params.flowId === undefined
    ? [...rows.reduce((map, row) => {
        const existing = map.get(row.ip);
        if (!existing) {
          map.set(row.ip, { ...row, flow_id: 0 });
        } else {
          existing.total_ingress_bytes += row.total_ingress_bytes;
          existing.total_egress_bytes += row.total_egress_bytes;
          existing.total_ingress_pkts += row.total_ingress_pkts;
          existing.total_egress_pkts += row.total_egress_pkts;
          existing.connect_count += row.connect_count;
        }
        return map;
      }, new Map<string, IpHistoryStat>()).values()]
    : rows;

  const sortCol = params.sortKey === "egress" ? "total_egress_bytes" : "total_ingress_bytes";
  const dir = params.sortOrder === "asc" ? 1 : -1;
  mergedRows.sort((a, b) => (a[sortCol] - b[sortCol]) * dir || a.ip.localeCompare(b.ip));

  const limit = params.limit && params.limit > 0 ? Math.min(200, params.limit) : 200;
  return mergedRows.slice(0, limit);
}
