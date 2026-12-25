import type {
  ApiFlowConfig, ConnectRealtimeStatus, DNSRuleConfig, DnsLightweightSummaryResponse,
  DnsServiceStatus, IfaceRealtimeStat, IfacesInfo, LanDeviceView, LanNetworkChoice,
  LandscapeMetricConfig, LandscapeStatus, ServiceStatus,
} from "@landscape-router/types/api/schemas/index.ts";
import type {
  DeviceRouteShare, OverviewSnapshot, RouteExitTarget, RouteTraffic, RouterVitals, TopDeviceSummary,
} from "./overview";
import {
  hasMetricReadings, interfaceReadings, mapDnsMetrics, mapSystemStatus, onlineAddressOwners, serviceState, summarizeLan,
} from "./telemetry.ts";
import { mapWanLinks, type WanReadings } from "./wan.ts";

interface OverviewReadings extends WanReadings {
  system: LandscapeStatus;
  ifaces: IfacesInfo;
  devices: LanDeviceView[];
  networks?: LanNetworkChoice[] | null;
  dhcp?: Record<string, ServiceStatus> | null;
  metricStatus?: ServiceStatus | null;
  metricConfig?: LandscapeMetricConfig | null;
  ifaceStats?: IfaceRealtimeStat[] | null;
  connections?: ConnectRealtimeStatus[] | null;
  dnsStatus?: DnsServiceStatus | null;
  dnsSummary?: DnsLightweightSummaryResponse | null;
  flows?: ApiFlowConfig[] | null;
  rules?: DNSRuleConfig[] | null;
}

function dnsState(status: OverviewReadings["dnsStatus"]): RouterVitals["dnsStatus"] {
  switch (status?.phase) {
    case "running": return "running";
    case "degraded": return "degraded";
    case "failed": return "offline";
    case "stopped": return "disabled";
    default: return "unknown";
  }
}

function lanReadings(input: OverviewReadings, { indices, rates }: ReturnType<typeof interfaceReadings>) {
  const networks = new Map(input.networks?.map(({ iface_name, id }) => [iface_name, id]));
  const names = new Set(networks.keys());
  for (const { config } of input.ifaces.managed) {
    if (config.zone_type === "lan") names.add(config.name);
  }
  return summarizeLan(Array.from(names, (ifaceName) => {
    const id = networks.get(ifaceName);
    const status = id ? input.dhcp?.[id] : undefined;
    return { ifaceName, dhcp: serviceState(true, status), ...rates(indices.get(ifaceName)) };
  }), input.devices);
}

type Rates = Pick<TopDeviceSummary, "downloadBps" | "uploadBps">;
const bandwidth = (rate: Rates) => rate.downloadBps + rate.uploadBps;

function flowExits(flow: ApiFlowConfig): RouteExitTarget[] | undefined {
  if (!flow.flow_targets?.length) return undefined;
  return flow.flow_targets.map(({ target }) =>
    target.t === "interface"
      ? { kind: "interface", id: target.link_id }
      : { kind: "netns", id: target.container_name },
  );
}

// One connection snapshot supplies protocol counts, per-device rates and per-flow attribution.
// A single device may use several flows. Never assign all of its bytes to its busiest one.
function activeTraffic(
  devices: LanDeviceView[], connections: OverviewReadings["connections"], flows: OverviewReadings["flows"],
) {
  const owners = onlineAddressOwners(devices);
  const names = new Map(flows?.map(({ flow_id, name }) => [flow_id, name?.trim() || `#${flow_id}`]));
  const targets = new Map<number, RouteExitTarget[]>();
  for (const flow of flows ?? []) {
    const exits = flowExits(flow);
    if (exits) targets.set(flow.flow_id, exits);
  }
  const byDevice = new Map<LanDeviceView, Map<number, Rates>>();
  let tcp = 0;
  let udp = 0;
  for (const connection of connections ?? []) {
    const { l4_proto, src_ip, flow_id, ingress_bps, egress_bps } = connection;
    if (l4_proto === 6) tcp++;
    if (l4_proto === 17) udp++;
    const device = owners.get(src_ip);
    if (!device || !(ingress_bps + egress_bps > 0)) continue;
    const routes = byDevice.get(device) ?? new Map<number, Rates>();
    const rate = routes.get(flow_id) ?? { downloadBps: 0, uploadBps: 0 };
    rate.downloadBps += ingress_bps;
    rate.uploadBps += egress_bps;
    routes.set(flow_id, rate);
    byDevice.set(device, routes);
  }

  const routes = new Map<number, RouteTraffic>();
  const topDevices: TopDeviceSummary[] = [];
  let total = 0;
  for (const [device, traffic] of byDevice) {
    let downloadBps = 0;
    let uploadBps = 0;
    const routeShares: DeviceRouteShare[] = [];
    for (const [flowId, rate] of traffic) {
      const route = routes.get(flowId) ?? {
        flowId,
        routeLabel: names.get(flowId) ?? `#${flowId}`,
        deviceCount: 0,
        downloadBps: 0,
        uploadBps: 0,
        ...(targets.has(flowId) ? { exits: targets.get(flowId) } : {}),
      };
      route.downloadBps += rate.downloadBps;
      route.uploadBps += rate.uploadBps;
      route.deviceCount++;
      routes.set(flowId, route);
      downloadBps += rate.downloadBps;
      uploadBps += rate.uploadBps;
      routeShares.push({
        flowId,
        routeLabel: route.routeLabel,
        downloadBps: rate.downloadBps,
        uploadBps: rate.uploadBps,
      });
    }
    routeShares.sort((a, b) => bandwidth(b) - bandwidth(a));
    const routeLabel = routeShares[0]?.routeLabel ?? "";
    const ip = device.ipv4?.ip ?? null;
    const ipv6 = device.ipv6_addrs[0]?.ip ?? null;
    total += downloadBps + uploadBps;
    topDevices.push({
      entryId: device.entry_id, deviceId: device.device_id ?? null, kind: "unknown",
      name: device.display_name?.trim() || device.hostname || ip || ipv6 || device.mac || device.entry_id,
      ip, ipv6, mac: device.mac ?? null, ifaceName: device.iface_name ?? null,
      online: device.online, downloadBps, uploadBps, routeLabel, routeShares, sharePct: 0,
    });
  }
  topDevices.sort((a, b) => bandwidth(b) - bandwidth(a));
  for (const device of topDevices) device.sharePct = Math.round(bandwidth(device) * 100 / total);
  return {
    topDevices, routes: Array.from(routes.values()),
    counts: {
      tcpConnections: connections ? tcp : null,
      udpConnections: connections ? udp : null,
      otherConnections: connections ? connections.length - tcp - udp : undefined,
    },
  };
}

export type OverviewReading = Omit<OverviewSnapshot, "seriesByRange">;

export function mapLiveOverview(input: OverviewReadings, at: number): OverviewReading {
  const connectToggle = input.metricConfig?.connect?.enabled;
  const hasConnectEvidence = Boolean(
    input.connections?.length || input.ifaceStats?.some((item) => item.stats.ingress_bps > 0 || item.stats.egress_bps > 0),
  );
  const collectConnections = hasMetricReadings(input.metricStatus, connectToggle, hasConnectEvidence);
  const interfaces = interfaceReadings(input.ifaces, collectConnections ? input.ifaceStats : null);
  const { topDevices, routes, counts } = activeTraffic(input.devices, collectConnections ? input.connections : null, input.flows);
  const dnsStatus = dnsState(input.dnsStatus);
  const dnsToggle = input.metricConfig?.dns?.enabled;
  const hasDnsEvidence = (input.dnsSummary?.total_queries ?? 0) > 0;
  const collectDns = hasMetricReadings(input.metricStatus, dnsToggle, hasDnsEvidence)
    && (dnsStatus === "running" || dnsStatus === "degraded");
  return {
    ...mapWanLinks(input, interfaces),
    updatedAtIso: new Date(at).toISOString(), isStale: false,
    vitals: { ...mapSystemStatus(input.system), dnsStatus },
    lan: lanReadings(input, interfaces),
    kpis: {
      ...counts,
      dns: collectDns && input.dnsSummary ? mapDnsMetrics(input.dnsSummary, 5 * 60) : null,
      activeFlowsCount: input.flows?.filter((flow) => flow.enable).length ?? null,
      matchedRulesCount: input.rules?.filter((rule) => rule.enable).length ?? null,
    },
    topDevices, routes, tracePolicies: [], events: null,
  };
}
