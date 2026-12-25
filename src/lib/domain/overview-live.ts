import type {
  ApiFlowConfig, ConnectRealtimeStatus, DNSRuleConfig, DnsLightweightSummaryResponse,
  DnsServiceStatus, EnrolledDevice, IfaceRealtimeStat, IfacesInfo, IpRealtimeStat,
  LanDeviceView, LanNetworkChoice, LandscapeMetricConfig, LandscapeStatus, ServiceStatus,
} from "@landscape-router/types/api/schemas/index.ts";
import {
  extractFlowExits, isIpv4Address, normalizeIp, normalizeMac, resolveLanDeviceIdentity,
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

function collectLiveWanIps(wanLinks: OverviewSnapshot["wanLinks"]): Set<string> {
  const ips = new Set<string>();
  for (const link of wanLinks) {
    if (link.ipv4) {
      const host = link.ipv4.split("/")[0]?.trim();
      if (host) ips.add(normalizeIp(host));
    }
    if (link.ipv6Prefix) {
      const [host, mask] = link.ipv6Prefix.split("/");
      if (host && (!mask || mask === "128")) {
        ips.add(normalizeIp(host));
      }
    }
  }
  return ips;
}

// One connection snapshot supplies protocol counts, per-device rates and per-flow attribution.
// A single device may use several flows. Never assign all of its bytes to its busiest one.
function activeTraffic(
  devices: ResolvedLanDevice[],
  connections: OverviewReadings["connections"],
  srcIpStats: IpRealtimeStat[] | null | undefined,
  flows: OverviewReadings["flows"],
  wanIps: ReadonlySet<string>,
) {
  const owners = onlineAddressOwners(devices);
  const allLanByIp = new Map<string, { owner: ResolvedLanDevice | null; online: boolean }>();
  const registerLanIp = (rawIp: string | null | undefined, device: ResolvedLanDevice) => {
    if (!rawIp) return;
    const key = normalizeIp(rawIp);
    const existing = allLanByIp.get(key);
    if (!existing) {
      allLanByIp.set(key, { owner: device, online: device.online });
      return;
    }
    if (existing.owner === device) return;
    if (device.online && !existing.online) {
      allLanByIp.set(key, { owner: device, online: true });
    } else if (!device.online && existing.online) {
      return;
    } else {
      allLanByIp.set(key, { owner: null, online: existing.online || device.online });
    }
  };
  for (const device of devices) {
    registerLanIp(device.ipv4?.ip, device);
    for (const addr of device.ipv6_addrs) registerLanIp(addr.ip, device);
  }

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

  interface FlowConnAccum {
    downloadBps: number;
    uploadBps: number;
    connectCount: number;
  }

  interface ExtraIpConnAccum {
    rawIp: string;
    byFlow: Map<number, FlowConnAccum>;
    downloadBps: number;
    uploadBps: number;
    connectCount: number;
  }

  const connByDeviceFlow = new Map<ResolvedLanDevice, Map<number, FlowConnAccum>>();
  const connCountByDevice = new Map<ResolvedLanDevice, number>();
  const extraConnsByIp = new Map<string, ExtraIpConnAccum>();
  let tcp = 0;
  let udp = 0;
  for (const connection of connections ?? []) {
    const { l4_proto, src_ip, flow_id, ingress_bps, egress_bps } = connection;
    if (l4_proto === 6) tcp++;
    if (l4_proto === 17) udp++;
    const dl = Math.max(0, ingress_bps);
    const ul = Math.max(0, egress_bps);
    const device = owners.get(src_ip);
    if (!device) {
      const normIp = normalizeIp(src_ip);
      if (!normIp) continue;
      let accum = extraConnsByIp.get(normIp);
      if (!accum) {
        accum = { rawIp: src_ip, byFlow: new Map(), downloadBps: 0, uploadBps: 0, connectCount: 0 };
        extraConnsByIp.set(normIp, accum);
      }
      const flowRec = accum.byFlow.get(flow_id) ?? { downloadBps: 0, uploadBps: 0, connectCount: 0 };
      flowRec.downloadBps += dl;
      flowRec.uploadBps += ul;
      flowRec.connectCount += 1;
      accum.byFlow.set(flow_id, flowRec);
      accum.downloadBps += dl;
      accum.uploadBps += ul;
      accum.connectCount += 1;
      continue;
    }
    connCountByDevice.set(device, (connCountByDevice.get(device) ?? 0) + 1);
    const deviceFlows = connByDeviceFlow.get(device) ?? new Map<number, FlowConnAccum>();
    const flowRec = deviceFlows.get(flow_id) ?? { downloadBps: 0, uploadBps: 0, connectCount: 0 };
    flowRec.downloadBps += dl;
    flowRec.uploadBps += ul;
    flowRec.connectCount += 1;
    deviceFlows.set(flow_id, flowRec);
    connByDeviceFlow.set(device, deviceFlows);
  }

  const srcStatsByDevice = new Map<ResolvedLanDevice, { downloadBps: number; uploadBps: number; activeConns: number }>();
  const extraSrcByIp = new Map<string, { rawIp: string; downloadBps: number; uploadBps: number; activeConns: number }>();
  for (const { ip, stats } of srcIpStats ?? []) {
    const dl = Math.max(0, stats.ingress_bps);
    const ul = Math.max(0, stats.egress_bps);
    const conns = Math.max(0, stats.active_conns);
    if (dl + ul <= 0 && conns <= 0) continue;
    const device = owners.get(ip);
    if (device) {
      const existing = srcStatsByDevice.get(device) ?? { downloadBps: 0, uploadBps: 0, activeConns: 0 };
      existing.downloadBps += dl;
      existing.uploadBps += ul;
      existing.activeConns += conns;
      srcStatsByDevice.set(device, existing);
    } else {
      const normIp = normalizeIp(ip);
      if (!normIp) continue;
      const existing = extraSrcByIp.get(normIp) ?? { rawIp: ip, downloadBps: 0, uploadBps: 0, activeConns: 0 };
      existing.downloadBps += dl;
      existing.uploadBps += ul;
      existing.activeConns += conns;
      extraSrcByIp.set(normIp, existing);
    }
  }

  const topDevices: TopDeviceSummary[] = [];
  const activeDeviceSet = new Set<ResolvedLanDevice>();
  let total = 0;
  for (const [device, flowMap] of connByDeviceFlow) {
    const activeFlows = Array.from(flowMap.entries()).filter(
      ([, rec]) => rec.downloadBps + rec.uploadBps > 0,
    );
    if (activeFlows.length === 0) continue;
    activeDeviceSet.add(device);
    let downloadBps = 0;
    let uploadBps = 0;
    const routeShares: DeviceRouteShare[] = [];
    for (const [flowId, rec] of flowMap) {
      const hasRate = rec.downloadBps + rec.uploadBps > 0;
      if (!hasRate && rec.connectCount <= 0) continue;
      let routeLabel: string;
      if (hasRate) {
        const route = ensureRoute(flowId);
        route.downloadBps += rec.downloadBps;
        route.uploadBps += rec.uploadBps;
        route.deviceCount++;
        downloadBps += rec.downloadBps;
        uploadBps += rec.uploadBps;
        routeLabel = route.routeLabel;
      } else {
        routeLabel = routes.get(flowId)?.routeLabel ?? routeLabelFor(flowId);
      }
      routeShares.push({
        flowId,
        ...(flowId === 0 ? { isDefault: true } : {}),
        routeLabel,
        downloadBps: rec.downloadBps,
        uploadBps: rec.uploadBps,
        connectCount: rec.connectCount,
      });
    }
    routeShares.sort(
      (a, b) => bandwidth(b) - bandwidth(a)
        || (b.connectCount ?? 0) - (a.connectCount ?? 0)
        || (a.flowId ?? 0) - (b.flowId ?? 0),
    );
    const routeLabel = routeShares[0]?.routeLabel ?? "";
    const { name, isUnnamed, ip, ipv6 } = resolveDeviceIdentity(device);
    total += downloadBps + uploadBps;
    const connectCount = connCountByDevice.get(device) ?? srcStatsByDevice.get(device)?.activeConns;
    topDevices.push({
      entryId: device.entry_id, deviceId: device.device_id ?? null, kind: "unknown",
      name, isUnnamed,
      ip, ipv6, mac: device.mac ?? null, ifaceName: device.iface_name ?? null,
      online: device.online, downloadBps, uploadBps, routeLabel, routeShares, sharePct: 0,
      ...(connectCount ? { connectCount } : {}),
    });
  }

  // Per-device fallback to srcIpStats whenever a device has positive rate evidence in srcIpStats
  // without a positive rate in connections (initial poll, missing connections, or mixed sampling),
  // without fabricating flow attribution or misclassifying positive-rate devices as silent.
  let unattributedDevices = 0;
  let unattributedDownloadBps = 0;
  let unattributedUploadBps = 0;
  for (const [device, srcStat] of srcStatsByDevice) {
    if (activeDeviceSet.has(device) || srcStat.downloadBps + srcStat.uploadBps <= 0) continue;
    activeDeviceSet.add(device);
    const { name, isUnnamed, ip, ipv6 } = resolveDeviceIdentity(device);
    total += srcStat.downloadBps + srcStat.uploadBps;
    unattributedDevices++;
    unattributedDownloadBps += srcStat.downloadBps;
    unattributedUploadBps += srcStat.uploadBps;
    const connectCount = srcStat.activeConns || connCountByDevice.get(device);
    topDevices.push({
      entryId: device.entry_id, deviceId: device.device_id ?? null, kind: "unknown",
      name, isUnnamed,
      ip, ipv6, mac: device.mac ?? null, ifaceName: device.iface_name ?? null,
      online: device.online, downloadBps: srcStat.downloadBps, uploadBps: srcStat.uploadBps,
      routeLabel: "",
      routeShares: [{
        isUnattributed: true,
        routeLabel: "",
        downloadBps: srcStat.downloadBps,
        uploadBps: srcStat.uploadBps,
        ...(connectCount ? { connectCount } : {}),
      }],
      sharePct: 0,
      ...(connectCount ? { connectCount } : {}),
    });
  }

  // Collect silent online LAN devices (0 bps in both connections and srcIpStats, with >= 1 active connection).
  // Strictly read-only against `routes` / `flowById` so silent flows never pollute Overview or Sankey routes.
  const silentCandidates = new Set<ResolvedLanDevice>([
    ...connByDeviceFlow.keys(),
    ...srcStatsByDevice.keys(),
  ]);
  const liveSilentDevices: TopDeviceSummary[] = [];
  for (const device of silentCandidates) {
    if (activeDeviceSet.has(device) || !device.online) continue;
    const srcStat = srcStatsByDevice.get(device);
    if ((srcStat?.downloadBps ?? 0) + (srcStat?.uploadBps ?? 0) > 0) continue;
    const connectCount = connCountByDevice.get(device) ?? srcStat?.activeConns ?? 0;
    if (connectCount <= 0) continue;
    const flowMap = connByDeviceFlow.get(device);
    const routeShares: DeviceRouteShare[] = flowMap && flowMap.size > 0
      ? Array.from(flowMap.entries())
          .filter(([, rec]) => rec.connectCount > 0)
          .sort((a, b) => b[1].connectCount - a[1].connectCount || a[0] - b[0])
          .map(([flowId, rec]) => ({
            flowId,
            ...(flowId === 0 ? { isDefault: true } : {}),
            routeLabel: routes.get(flowId)?.routeLabel ?? routeLabelFor(flowId),
            downloadBps: 0,
            uploadBps: 0,
            connectCount: rec.connectCount,
          }))
      : [{ isUnattributed: true, routeLabel: "", downloadBps: 0, uploadBps: 0, connectCount }];
    const { name, isUnnamed, ip, ipv6 } = resolveDeviceIdentity(device);
    liveSilentDevices.push({
      entryId: device.entry_id,
      deviceId: device.device_id ?? null,
      kind: "unknown",
      name,
      isUnnamed,
      ip,
      ipv6,
      mac: device.mac ?? null,
      ifaceName: device.iface_name ?? null,
      online: device.online,
      downloadBps: 0,
      uploadBps: 0,
      routeLabel: routeShares[0]?.routeLabel ?? "",
      routeShares,
      sharePct: 0,
      connectCount,
    });
  }
  liveSilentDevices.sort((a, b) => (b.connectCount ?? 0) - (a.connectCount ?? 0) || a.entryId.localeCompare(b.entryId));

  // Preserve non-LAN / unmatched / offline-LAN live sources separately for /insights/traffic
  // without altering Overview's LAN rankings. Merge multiple addresses (e.g. IPv4 + IPv6)
  // that resolve to the same offline LAN device before emitting summaries.
  interface ExtraGroupAccum {
    entryId: string;
    sourceKind: "lan" | "router" | "external" | "unidentified";
    matchedLan: ResolvedLanDevice | null;
    rawIp: string;
    connByFlow: Map<number, FlowConnAccum>;
    unattributedDl: number;
    unattributedUl: number;
    unattributedConns: number;
    silentUnattributedConns: number;
    totalConnCount: number;
    totalSrcActiveConns: number;
  }

  const extraIpKeys = new Set<string>([...extraConnsByIp.keys(), ...extraSrcByIp.keys()]);
  const groupedExtras = new Map<string, ExtraGroupAccum>();
  for (const normIp of extraIpKeys) {
    const connAccum = extraConnsByIp.get(normIp);
    const srcAccum = extraSrcByIp.get(normIp);
    const lanRecord = allLanByIp.get(normIp);

    let sourceKind: "lan" | "router" | "external" | "unidentified";
    if (wanIps.has(normIp)) {
      sourceKind = "router";
    } else if (lanRecord) {
      sourceKind = lanRecord.owner === null ? "unidentified" : "lan";
    } else if (devices.length === 0) {
      sourceKind = "unidentified";
    } else {
      sourceKind = "external";
    }

    const matchedLan = sourceKind === "lan" ? lanRecord?.owner ?? null : null;
    const entryId = matchedLan
      ? matchedLan.entry_id
      : sourceKind === "router"
        ? `router:${normIp}`
        : `ip:${normIp}`;
    const groupKey = matchedLan ? `lan:${matchedLan.entry_id}` : entryId;
    const rawIp = connAccum?.rawIp ?? srcAccum?.rawIp ?? normIp;

    let group = groupedExtras.get(groupKey);
    if (!group) {
      group = {
        entryId,
        sourceKind,
        matchedLan,
        rawIp,
        connByFlow: new Map(),
        unattributedDl: 0,
        unattributedUl: 0,
        unattributedConns: 0,
        silentUnattributedConns: 0,
        totalConnCount: 0,
        totalSrcActiveConns: 0,
      };
      groupedExtras.set(groupKey, group);
    }

    const hasPositiveConnForIp = Boolean(connAccum && connAccum.downloadBps + connAccum.uploadBps > 0);
    const useSrcFallback = Boolean(
      srcAccum && srcAccum.downloadBps + srcAccum.uploadBps > 0 && !hasPositiveConnForIp,
    );
    if (useSrcFallback && srcAccum) {
      group.totalSrcActiveConns += srcAccum.activeConns;
      group.unattributedDl += srcAccum.downloadBps;
      group.unattributedUl += srcAccum.uploadBps;
      const fallbackConns = Math.max(srcAccum.activeConns, connAccum?.connectCount ?? 0);
      group.unattributedConns += fallbackConns;
      group.totalConnCount += fallbackConns;
    } else {
      if (connAccum) {
        group.totalConnCount += connAccum.connectCount;
        for (const [flowId, rec] of connAccum.byFlow) {
          const existing = group.connByFlow.get(flowId) ?? { downloadBps: 0, uploadBps: 0, connectCount: 0 };
          existing.downloadBps += rec.downloadBps;
          existing.uploadBps += rec.uploadBps;
          existing.connectCount += rec.connectCount;
          group.connByFlow.set(flowId, existing);
        }
      }
      if (srcAccum) {
        group.totalSrcActiveConns += srcAccum.activeConns;
        if (!connAccum && srcAccum.activeConns > 0) {
          group.silentUnattributedConns += srcAccum.activeConns;
          group.totalConnCount += srcAccum.activeConns;
        }
      }
    }
  }

  const liveExtraSources: TopDeviceSummary[] = [];
  for (const group of groupedExtras.values()) {
    const routeShares: DeviceRouteShare[] = Array.from(group.connByFlow.entries())
      .filter(([, rec]) => rec.downloadBps + rec.uploadBps > 0 || rec.connectCount > 0)
      .map(([flowId, rec]) => ({
        flowId,
        ...(flowId === 0 ? { isDefault: true } : {}),
        routeLabel: routes.get(flowId)?.routeLabel ?? routeLabelFor(flowId),
        downloadBps: rec.downloadBps,
        uploadBps: rec.uploadBps,
        connectCount: rec.connectCount,
      }));

    if (group.unattributedDl + group.unattributedUl > 0) {
      const combinedUnattributedConns = group.unattributedConns + group.silentUnattributedConns;
      routeShares.push({
        isUnattributed: true,
        routeLabel: "",
        downloadBps: group.unattributedDl,
        uploadBps: group.unattributedUl,
        ...(combinedUnattributedConns > 0 ? { connectCount: combinedUnattributedConns } : {}),
      });
    } else if (group.silentUnattributedConns > 0) {
      routeShares.push({
        isUnattributed: true,
        routeLabel: "",
        downloadBps: 0,
        uploadBps: 0,
        connectCount: group.silentUnattributedConns,
      });
    }

    routeShares.sort(
      (a, b) => bandwidth(b) - bandwidth(a)
        || (b.connectCount ?? 0) - (a.connectCount ?? 0)
        || (a.flowId ?? 0) - (b.flowId ?? 0),
    );

    let downloadBps = 0;
    let uploadBps = 0;
    let shareConnSum = 0;
    for (const share of routeShares) {
      downloadBps += share.downloadBps;
      uploadBps += share.uploadBps;
      shareConnSum += share.connectCount ?? 0;
    }
    const connectCount = shareConnSum || group.totalConnCount || group.totalSrcActiveConns;
    if (downloadBps + uploadBps <= 0 && connectCount <= 0) continue;

    const isV4 = isIpv4Address(group.rawIp);
    const identity = group.matchedLan
      ? resolveDeviceIdentity(group.matchedLan)
      : {
          name: group.rawIp,
          isUnnamed: group.sourceKind !== "router",
          ip: isV4 ? group.rawIp : null,
          ipv6: isV4 ? null : group.rawIp,
        };

    liveExtraSources.push({
      entryId: group.entryId,
      deviceId: group.matchedLan?.device_id ?? null,
      kind: group.sourceKind === "router" ? "router" : "unknown",
      name: identity.name,
      isUnnamed: identity.isUnnamed,
      ip: identity.ip,
      ipv6: identity.ipv6,
      mac: group.matchedLan?.mac ?? null,
      ifaceName: group.matchedLan?.iface_name ?? null,
      online: group.matchedLan?.online ?? false,
      downloadBps,
      uploadBps,
      routeLabel: routeShares[0]?.routeLabel ?? "",
      routeShares,
      sharePct: 0,
      ...(connectCount > 0 ? { connectCount } : {}),
      sourceKind: group.sourceKind,
    });
  }
  liveExtraSources.sort(
    (a, b) => bandwidth(b) - bandwidth(a) || (b.connectCount ?? 0) - (a.connectCount ?? 0) || a.entryId.localeCompare(b.entryId),
  );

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
    liveSilentDevices,
    liveExtraSources,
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
  const wan = mapWanLinks(input, interfaces);
  const wanIps = collectLiveWanIps(wan.wanLinks);
  const { topDevices, liveSilentDevices, liveExtraSources, routes, counts } = activeTraffic(
    resolvedDevices,
    collectConnections ? input.connections : null,
    liveSrcIpStats,
    input.flows,
    wanIps,
  );
  const dnsStatus = dnsState(input.dnsStatus);
  const dnsToggle = input.metricConfig?.dns?.enabled;
  const hasDnsEvidence = (input.dnsSummary?.total_queries ?? 0) > 0;
  const collectDns = hasMetricReadings(input.metricStatus, dnsToggle, hasDnsEvidence)
    && (dnsStatus === "running" || dnsStatus === "degraded");
  return {
    ...wan,
    updatedAtIso: new Date(at).toISOString(), isStale: false,
    vitals: { ...mapSystemStatus(input.system), dnsStatus },
    lan: lanReadings(input, interfaces, resolvedDevices, liveSrcIpStats),
    kpis: {
      ...counts,
      dns: collectDns && input.dnsSummary ? mapDnsMetrics(input.dnsSummary, 5 * 60) : null,
      activeFlowsCount: input.flows?.filter((flow) => flow.enable).length ?? null,
      matchedRulesCount: input.rules?.filter((rule) => rule.enable).length ?? null,
    },
    topDevices,
    ...(liveSilentDevices.length ? { liveSilentDevices } : {}),
    ...(liveExtraSources.length ? { liveExtraSources } : {}),
    routes, tracePolicies: [], events: null,
  };
}
