import type { TopDeviceSummary } from "./domain/overview";

function scope<Name extends string>(name: Name) {
  return { all: ["vista", name] as const };
}

const system = scope("system");
const insights = scope("insights");
const trace = scope("trace");
const dnsScope = scope("dns");
type TraceDevice = Pick<TopDeviceSummary, "entryId" | "ip" | "ipv6" | "mac">;

export const queryKeys = {
  system: {
    ...system,
    info: [...system.all, "info"],
    capabilities: [...system.all, "capabilities"],
  },
  overview: scope("overview"),
  trace: {
    ...trace,
    domain: (domain: string, flowId: number, recordType = "A") =>
      [...trace.all, "domain", domain, flowId, recordType] as const,
    device: (device?: TraceDevice | null) =>
      [...trace.all, "device", device?.entryId, device?.ip, device?.ipv6, device?.mac] as const,
  },
  devices: scope("devices"),
  topology: scope("topology"),
  flows: scope("flows"),
  dns: { ...dnsScope, flowReadings: [...dnsScope.all, "flow-readings"] as const },
  geo: scope("geo"),
  security: scope("security"),
  containers: scope("containers"),
  domains: scope("domains"),
  gateway: scope("gateway"),
  insights: {
    ...insights,
    memory: [...insights.all, "memory"] as const,
    metricConfig: [...insights.all, "metric-config"] as const,
    trafficHistory: (window: string, direction: string, scopeKey: string) =>
      [...insights.all, "traffic-history", window, direction, scopeKey] as const,
  },
  config: scope("config"),
} as const;

// Invalidate by prefix after a successful write, including any per-device or per-flow reads.
const { overview, devices, topology, flows, dns, geo, security, containers, domains, gateway, config } = queryKeys;
const networkViews = [overview.all, trace.all] as const;
export const invalidationKeys = {
  topology: [topology.all, devices.all, flows.all, security.all, ...networkViews],
  deviceBinding: [devices.all, topology.all, flows.all, dns.all, ...networkViews],
  flows: [flows.all, devices.all, dns.all, insights.all, ...networkViews],
  dns: [dns.all, insights.all, ...networkViews],
  geo: [geo.all, flows.all, dns.all, security.all, ...networkViews],
  security: [security.all, flows.all, ...networkViews],
  containers: [containers.all, flows.all, ...networkViews],
  domains: [domains.all, dns.all, gateway.all, ...networkViews],
  gateway: [gateway.all, domains.all, ...networkViews],
  config: [config.all, system.all, dns.all, domains.all, gateway.all, insights.all, ...networkViews],
} as const;
