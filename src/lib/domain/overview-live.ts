import type {
  ApiFlowConfig, ConnectRealtimeStatus, DNSRuleConfig, DnsLightweightSummaryResponse,
  DnsServiceStatus, EnrolledDevice, IfaceRealtimeStat, IfacesInfo, IpRealtimeStat,
  LanDeviceView, LanNetworkChoice, LandscapeMetricConfig, LandscapeStatus, ServiceStatus,
} from "@landscape-router/types/api/schemas/index.ts";
import {
  extractFlowExits, normalizeMac, resolveLanDeviceIdentity,
} from "./flow-identity.ts";
import type {
  DeviceRouteShare, OverviewSnapshot, RouteTraffic, RouterVitals, TopDeviceSummary,
} from "./overview";
import {
  hasMetricReadings, interfaceReadings, mapDnsMetrics, mapSystemStatus, onlineAddressOwners, serviceState, summarizeLan,
} from "./telemetry.ts";
import { mapWanLinks, type WanReadings } from "./wan.ts";

interface OverviewReadings extends WanReadings {
  system: LandscapeStatus;
  ifaces: IfacesInfo;
  devices: LanDeviceView[];
  enrolledDevices?: EnrolledDevice[] | null;
  networks?: LanNetworkChoice[] | null;
  dhcp?: Record<string, ServiceStatus> | null;
  metricStatus?: ServiceStatus | null;
  metricConfig?: LandscapeMetricConfig | null;
  ifaceStats?: IfaceRealtimeStat[] | null;
  srcIpStats?: IpRealtimeStat[] | null;
  connections?: ConnectRealtimeStatus[] | null;
  dnsStatus?: DnsServiceStatus | null;
  dnsSummary?: DnsLightweightSummaryResponse | null;
  flows?: ApiFlowConfig[] | null;
  rules?: DNSRuleConfig[] | null;
}

interface ResolvedLanDevice extends LanDeviceView {
  fake_name?: string;
}

function resolveDevices(
  devices: LanDeviceView[],
  enrolledDevices: EnrolledDevice[] | null | undefined,
  networks: LanNetworkChoice[] | null | undefined,
): ResolvedLanDevice[] {
  const ifaceByLan = new Map(networks?.map(({ id, iface_name }) => [id, iface_name]));
  const byId = new Map<string, EnrolledDevice>();
  const byMac = new Map<string, EnrolledDevice | null>();
  for (const binding of enrolledDevices ?? []) {
    if (binding.id) byId.set(binding.id, binding);
    if (binding.mac) {
      const mac = normalizeMac(binding.mac);
      byMac.set(mac, byMac.has(mac) ? null : binding);
    }
  }
  return devices.map((device) => {
    const binding = (device.device_id ? byId.get(device.device_id) : undefined)
      ?? (device.mac ? byMac.get(normalizeMac(device.mac)) ?? undefined : undefined);
    if (!binding) return device;
    const lanIface = binding.lan_network_id ? ifaceByLan.get(binding.lan_network_id) : undefined;
    return {
      ...device,
      device_id: device.device_id ?? binding.id,
      iface_name: device.iface_name || lanIface,
      fake_name: binding.fake_name,
    };
  });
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

type Rates = Pick<TopDeviceSummary, "downloadBps" | "uploadBps">;
const bandwidth = (rate: Rates) => rate.downloadBps + rate.uploadBps;

function lanReadings(
  input: OverviewReadings,
  { indices, rates }: ReturnType<typeof interfaceReadings>,
  devices: ResolvedLanDevice[],
  liveSrcIpStats: IpRealtimeStat[] | null | undefined,
) {
  const networks = new Map(input.networks?.map(({ iface_name, id }) => [iface_name, id]));
  const names = new Set(networks.keys());
  for (const { config } of input.ifaces.managed) {
    if (config.zone_type === "lan") names.add(config.name);
  }

  let srcByIface: Map<string, Rates> | null = null;
  let hasUnassignedActiveSrc = false;
  if (liveSrcIpStats) {
    srcByIface = new Map();
    const owners = onlineAddressOwners(devices);
    const offlineIps = new Set<string>();
    for (const dev of devices) {
      if (dev.online) continue;
      if (dev.ipv4?.ip) offlineIps.add(dev.ipv4.ip);
      for (const addr of dev.ipv6_addrs) offlineIps.add(addr.ip);
    }
    for (const { ip, stats } of liveSrcIpStats) {
      if (stats.ingress_bps + stats.egress_bps <= 0) continue;
      const owner = owners.get(ip);
      const iface = owner?.iface_name?.trim();
      if (!iface) {
        // Only flag unassigned traffic when the IP isn't merely an offline device deliberately ignored.
        if (owner !== undefined || !offlineIps.has(ip)) {
          hasUnassignedActiveSrc = true;
        }
        continue;
      }
      const sum = srcByIface.get(iface) ?? { downloadBps: 0, uploadBps: 0 };
      sum.downloadBps += stats.ingress_bps;
      sum.uploadBps += stats.egress_bps;
      srcByIface.set(iface, sum);
    }
  }

  return summarizeLan(Array.from(names, (ifaceName) => {
    const id = networks.get(ifaceName);
    const status = id ? input.dhcp?.[id] : undefined;
    const direct = rates(indices.get(ifaceName));
    const fallbackRate = srcByIface?.get(ifaceName);
    const portRates = direct.downloadBps === null && srcByIface
      ? (fallbackRate ?? (hasUnassignedActiveSrc ? { downloadBps: null, uploadBps: null } : { downloadBps: 0, uploadBps: 0 }))
      : direct;
    return { ifaceName, dhcp: serviceState(true, status), ...portRates };
  }), devices);
}

function resolveDeviceIdentity(device: ResolvedLanDevice) {
  return resolveLanDeviceIdentity(device, { fake_name: device.fake_name });
}

// One connection snapshot supplies protocol counts, per-device rates and per-flow attribution.
// A single device may use several flows. Never assign all of its bytes to its busiest one.
function activeTraffic(
  devices: ResolvedLanDevice[],
  connections: OverviewReadings["connections"],
  srcIpStats: IpRealtimeStat[] | null | undefined,
  flows: OverviewReadings["flows"],
) {
  const owners = onlineAddressOwners(devices);
  const flowById = new Map<number, ApiFlowConfig>();
  for (const flow of flows ?? []) {
    flowById.set(flow.flow_id, flow);
  }
  const routeLabelFor = (flowId: number) => {
    const custom = flowById.get(flowId)?.name?.trim();
    if (custom) return custom;
    return flowId === 0 ? "" : `#${flowId}`;
  };

  // Seed stable config-driven routes: default flow #0 always included, plus all enabled flows in ascending flow_id order.
  const routes = new Map<number, RouteTraffic>();
  const ensureRoute = (flowId: number): RouteTraffic => {
    const existing = routes.get(flowId);
    if (existing) return existing;
    const config = flowById.get(flowId);
    const exits = config ? extractFlowExits(config.flow_targets) : undefined;
    const blocked = Boolean(flowId !== 0 && config?.flow_targets != null && !exits?.length);
    const route: RouteTraffic = {
      flowId,
      isDefault: flowId === 0,
      ...(blocked ? { blocked: true } : {}),
      routeLabel: routeLabelFor(flowId),
      deviceCount: 0,
      downloadBps: 0,
      uploadBps: 0,
      ...(blocked ? { exits: [] } : exits ? { exits } : {}),
    };
    routes.set(flowId, route);
    return route;
  };
  ensureRoute(0);
  const enabledFlows = (flows ?? [])
    .filter((flow) => flow.enable && flow.flow_id !== 0)
    .sort((a, b) => a.flow_id - b.flow_id);
  for (const flow of enabledFlows) {
    ensureRoute(flow.flow_id);
  }

  const byDevice = new Map<ResolvedLanDevice, Map<number, Rates>>();
  let tcp = 0;
  let udp = 0;
  for (const connection of connections ?? []) {
    const { l4_proto, src_ip, flow_id, ingress_bps, egress_bps } = connection;
    if (l4_proto === 6) tcp++;
    if (l4_proto === 17) udp++;
    const device = owners.get(src_ip);
    if (!device || !(ingress_bps + egress_bps > 0)) continue;
    const deviceRoutes = byDevice.get(device) ?? new Map<number, Rates>();
    const rate = deviceRoutes.get(flow_id) ?? { downloadBps: 0, uploadBps: 0 };
    rate.downloadBps += ingress_bps;
    rate.uploadBps += egress_bps;
    deviceRoutes.set(flow_id, rate);
    byDevice.set(device, deviceRoutes);
  }

  const topDevices: TopDeviceSummary[] = [];
  let total = 0;
  for (const [device, traffic] of byDevice) {
    let downloadBps = 0;
    let uploadBps = 0;
    const routeShares: DeviceRouteShare[] = [];
    for (const [flowId, rate] of traffic) {
      const route = ensureRoute(flowId);
      route.downloadBps += rate.downloadBps;
      route.uploadBps += rate.uploadBps;
      route.deviceCount++;
      downloadBps += rate.downloadBps;
      uploadBps += rate.uploadBps;
      routeShares.push({
        flowId,
        ...(flowId === 0 ? { isDefault: true } : {}),
        routeLabel: route.routeLabel,
        downloadBps: rate.downloadBps,
        uploadBps: rate.uploadBps,
      });
    }
    routeShares.sort((a, b) => bandwidth(b) - bandwidth(a));
    const routeLabel = routeShares[0]?.routeLabel ?? "";
    const { name, isUnnamed, ip, ipv6 } = resolveDeviceIdentity(device);
    total += downloadBps + uploadBps;
    topDevices.push({
      entryId: device.entry_id, deviceId: device.device_id ?? null, kind: "unknown",
      name, isUnnamed,
      ip, ipv6, mac: device.mac ?? null, ifaceName: device.iface_name ?? null,
      online: device.online, downloadBps, uploadBps, routeLabel, routeShares, sharePct: 0,
    });
  }

  // Fallback to srcIpStats on the initial poll (or when connections are unavailable) without fabricating flow attribution.
  let unattributedDevices = 0;
  let unattributedDownloadBps = 0;
  let unattributedUploadBps = 0;
  if (topDevices.length === 0 && srcIpStats?.length) {
    const fallbackByDevice = new Map<ResolvedLanDevice, Rates>();
    for (const { ip, stats } of srcIpStats) {
      const device = owners.get(ip);
      if (!device || !(stats.ingress_bps + stats.egress_bps > 0)) continue;
      const rate = fallbackByDevice.get(device) ?? { downloadBps: 0, uploadBps: 0 };
      rate.downloadBps += stats.ingress_bps;
      rate.uploadBps += stats.egress_bps;
      fallbackByDevice.set(device, rate);
    }
    for (const [device, rate] of fallbackByDevice) {
      const { name, isUnnamed, ip, ipv6 } = resolveDeviceIdentity(device);
      total += rate.downloadBps + rate.uploadBps;
      unattributedDevices++;
      unattributedDownloadBps += rate.downloadBps;
      unattributedUploadBps += rate.uploadBps;
      topDevices.push({
        entryId: device.entry_id, deviceId: device.device_id ?? null, kind: "unknown",
        name, isUnnamed,
        ip, ipv6, mac: device.mac ?? null, ifaceName: device.iface_name ?? null,
        online: device.online, downloadBps: rate.downloadBps, uploadBps: rate.uploadBps,
        routeLabel: "",
        routeShares: [{
          isUnattributed: true,
          routeLabel: "",
          downloadBps: rate.downloadBps,
          uploadBps: rate.uploadBps,
        }],
        sharePct: 0,
      });
    }
  }

  topDevices.sort((a, b) => bandwidth(b) - bandwidth(a));
  for (const device of topDevices) {
    device.sharePct = total > 0 ? Math.round(bandwidth(device) * 100 / total) : 0;
  }

  const orderedRoutes = Array.from(routes.values()).sort((a, b) => (a.flowId ?? 0) - (b.flowId ?? 0));
  if (unattributedDevices > 0 && unattributedDownloadBps + unattributedUploadBps > 0) {
    orderedRoutes.push({
      isUnattributed: true,
      routeLabel: "",
      deviceCount: unattributedDevices,
      downloadBps: unattributedDownloadBps,
      uploadBps: unattributedUploadBps,
    });
  }
  return {
    topDevices,
    routes: orderedRoutes,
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
    input.connections?.length
    || input.ifaceStats?.some((item) => item.stats.ingress_bps > 0 || item.stats.egress_bps > 0)
    || input.srcIpStats?.some((item) => item.stats.ingress_bps > 0 || item.stats.egress_bps > 0 || item.stats.active_conns > 0),
  );
  const collectConnections = hasMetricReadings(input.metricStatus, connectToggle, hasConnectEvidence);
  const resolvedDevices = resolveDevices(input.devices, input.enrolledDevices, input.networks);
  const liveSrcIpStats = collectConnections ? input.srcIpStats : null;
  const interfaces = interfaceReadings(input.ifaces, collectConnections ? input.ifaceStats : null);
  const { topDevices, routes, counts } = activeTraffic(
    resolvedDevices,
    collectConnections ? input.connections : null,
    liveSrcIpStats,
    input.flows,
  );
  const dnsStatus = dnsState(input.dnsStatus);
  const dnsToggle = input.metricConfig?.dns?.enabled;
  const hasDnsEvidence = (input.dnsSummary?.total_queries ?? 0) > 0;
  const collectDns = hasMetricReadings(input.metricStatus, dnsToggle, hasDnsEvidence)
    && (dnsStatus === "running" || dnsStatus === "degraded");
  return {
    ...mapWanLinks(input, interfaces),
    updatedAtIso: new Date(at).toISOString(), isStale: false,
    vitals: { ...mapSystemStatus(input.system), dnsStatus },
    lan: lanReadings(input, interfaces, resolvedDevices, liveSrcIpStats),
    kpis: {
      ...counts,
      dns: collectDns && input.dnsSummary ? mapDnsMetrics(input.dnsSummary, 5 * 60) : null,
      activeFlowsCount: input.flows?.filter((flow) => flow.enable).length ?? null,
      matchedRulesCount: input.rules?.filter((rule) => rule.enable).length ?? null,
    },
    topDevices, routes, tracePolicies: [], events: null,
  };
}
