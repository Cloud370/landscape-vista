import { mapSystemStatus, summarizeLan } from "@/lib/domain/telemetry";
import { mapTracePolicy, type TracePolicy } from "@/lib/domain/trace";
import type { MockScenarioId } from "./scenarios";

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
