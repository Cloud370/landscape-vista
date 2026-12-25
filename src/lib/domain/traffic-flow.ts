import type {
  ApiFlowConfig,
  EnrolledDevice,
  IpHistoryStat,
  LanDeviceView,
  LanNetworkChoice,
  LandscapeMetricConfig,
} from "@landscape-router/types/api/schemas/index.ts";
import type { BackendCapability } from "./compatibility.ts";
import {
  extractFlowExits,
  isBareIpAddress,
  isDefaultFlow,
  normalizeIp,
  normalizeMac,
  resolveLanDeviceIdentity,
} from "./flow-identity.ts";
import { insightAvailability } from "./insights.ts";
import {
  sampleDomainForRoute,
  type DeviceKind,
  type DeviceRouteShare,
  type OverviewSnapshot,
  type RouteExitTarget,
  type RouteTraffic,
  type TopDeviceSummary,
  type WanLinkSummary,
} from "./overview.ts";
import {
  createTopDevicesHysteresisState,
  EMA_ALPHA,
  emaStep,
  flowStableKey,
  NOISE_FLOOR_BPS,
  stepTopDevicesHysteresis,
} from "./overview-smoothing.ts";
import {
  assignStableRouteColors,
  centerOutwardOrder,
  formatContainerDisplayNames,
  isIpv4Address,
  orderExitsStably,
  orderRoutesCenterOutward,
  resolveRouteExits,
  sortDevicesByRouteBarycenter,
  stripLanSuffix,
  type TrafficDirection,
  type TrafficUnitMode,
  type WatershedDeviceNode,
  type WatershedExitEdge,
  type WatershedExitKind,
  type WatershedExitNode,
  type WatershedFlowColorKey,
  type WatershedModel,
  type WatershedRibbon,
  type WatershedRouteNode,
} from "./watershed.ts";

export type HistoricalTrafficWindowKey = "5m" | "15m" | "1h" | "24h";
export type TrafficWindowKey = "live" | HistoricalTrafficWindowKey;

export const TRAFFIC_WINDOW_MS: Record<HistoricalTrafficWindowKey, number> = {
  "5m": 5 * 60_000,
  "15m": 15 * 60_000,
  "1h": 60 * 60_000,
  "24h": 24 * 60 * 60_000,
};

interface TrafficHistoryAvailability {
  historySupported: boolean;
  unknown: boolean;
  windows: readonly TrafficWindowKey[];
  defaultWindow: TrafficWindowKey;
  retentionNarrowed: boolean;
}

export function resolveTrafficHistoryAvailability(
  capabilities: readonly BackendCapability[] | null | undefined,
  metricConfig?: LandscapeMetricConfig | null,
): TrafficHistoryAvailability {
  if (capabilities == null) {
    return {
      historySupported: false,
      unknown: true,
      windows: ["live"],
      defaultWindow: "live",
      retentionNarrowed: false,
    };
  }
  const avail = insightAvailability(capabilities, metricConfig ?? undefined);
  if (!avail.connectionHistory) {
    return {
      historySupported: false,
      unknown: false,
      windows: ["live"],
      defaultWindow: "live",
      retentionNarrowed: false,
    };
  }
  const effectiveDays = metricConfig?.connect?.summary_retention_days ?? metricConfig?.connect?.retention_1d_days;
  const allow24h = effectiveDays === undefined || effectiveDays >= 1;
  return {
    historySupported: true,
    unknown: false,
    windows: allow24h ? ["live", "5m", "15m", "1h", "24h"] : ["live", "5m", "15m", "1h"],
    defaultWindow: "5m",
    retentionNarrowed: !allow24h,
  };
}

function selectMetricValue(download: number, upload: number, direction: TrafficDirection): number {
  if (direction === "download") return Math.max(0, download);
  if (direction === "upload") return Math.max(0, upload);
  return Math.max(0, download) + Math.max(0, upload);
}

export interface TrafficExitCandidate {
  id: string;
  kind: WatershedExitKind;
  name: string;
  displayName: string;
  wanLink?: WanLinkSummary;
}

export interface TrafficAttributionRow {
  id: string;
  deviceId: string;
  device: TopDeviceSummary | null;
  deviceKind: DeviceKind;
  deviceName: string;
  deviceDisplayName: string;
  deviceIp: string | null;
  deviceUnnamed: boolean;
  routeId: string;
  flowId?: number;
  isDefault?: boolean;
  isUnattributed?: boolean;
  routeLabel: string;
  routeColorKey: WatershedFlowColorKey;
  sampleDomain: string;
  exitId: string | null;
  exitKind: WatershedExitKind | null;
  exitName: string;
  exitDisplayName: string;
  exitWanLink?: WanLinkSummary;
  exits: TrafficExitCandidate[];
  download: number;
  upload: number;
  metricValue: number;
  sharePct: number;
  connectCount: number | null;
}

export interface TrafficFlowView {
  unitMode: TrafficUnitMode;
  direction: TrafficDirection;
  model: WatershedModel;
  attributionRows: TrafficAttributionRow[];
  totalDownload: number;
  totalUpload: number;
  totalMetricValue: number;
  totalConnectCount: number | null;
  /** Maps collapsed device IDs to "dev:other" and collapsed route IDs to "route:other" for click-to-filter. */
  collapsedDeviceIds: ReadonlySet<string>;
  collapsedRouteIds: ReadonlySet<string>;
}

interface CatalogDevice {
  key: string;
  entryId: string;
  deviceId: string | null;
  name: string;
  displayName: string;
  isUnnamed: boolean;
  kind: DeviceKind;
  ip: string | null;
  ipv6: string | null;
  mac: string | null;
  ifaceName: string | null;
  online: boolean;
  liveSummary: TopDeviceSummary;
}

function resolveCatalogDevices(
  snapshot: OverviewSnapshot,
  lanDevices?: readonly LanDeviceView[] | null,
  enrolledDevices?: readonly EnrolledDevice[] | null,
  networks?: readonly LanNetworkChoice[] | null,
): { byIp: Map<string, CatalogDevice | null>; byKey: Map<string, CatalogDevice> } {
  const liveByEntryId = new Map<string, TopDeviceSummary>();
  const liveByIp = new Map<string, TopDeviceSummary>();
  for (const dev of snapshot.topDevices) {
    liveByEntryId.set(dev.entryId, dev);
    if (dev.ip) liveByIp.set(normalizeIp(dev.ip), dev);
    if (dev.ipv6) liveByIp.set(normalizeIp(dev.ipv6), dev);
  }

  const byKey = new Map<string, CatalogDevice>();
  const byIp = new Map<string, { owner: CatalogDevice | null; online: boolean }>();

  const registerIp = (rawIp: string | null | undefined, owner: CatalogDevice) => {
    if (!rawIp) return;
    const key = normalizeIp(rawIp);
    const existing = byIp.get(key);
    if (!existing) {
      byIp.set(key, { owner, online: owner.online });
      return;
    }
    if (existing.owner === owner) return;
    // Prefer an online device when a DHCP lease has been reassigned; otherwise mark ambiguous.
    if (owner.online && !existing.online) {
      byIp.set(key, { owner, online: true });
    } else if (!owner.online && existing.online) {
      return;
    } else {
      byIp.set(key, { owner: null, online: existing.online || owner.online });
    }
  };

  if (lanDevices?.length) {
    const ifaceByLan = new Map(networks?.map(({ id, iface_name }) => [id, iface_name]));
    const enrolledById = new Map<string, EnrolledDevice>();
    const enrolledByMac = new Map<string, EnrolledDevice | null>();
    for (const binding of enrolledDevices ?? []) {
      if (binding.id) enrolledById.set(binding.id, binding);
      if (binding.mac) {
        const mac = normalizeMac(binding.mac);
        enrolledByMac.set(mac, enrolledByMac.has(mac) ? null : binding);
      }
    }

    for (const dev of lanDevices) {
      const binding = (dev.device_id ? enrolledById.get(dev.device_id) : undefined)
        ?? (dev.mac ? enrolledByMac.get(normalizeMac(dev.mac)) ?? undefined : undefined);
      const lanIface = binding?.lan_network_id ? ifaceByLan.get(binding.lan_network_id) : undefined;
      const { name, isUnnamed, ip, ipv6 } = resolveLanDeviceIdentity(dev, binding);
      const matchedLive = liveByEntryId.get(dev.entry_id)
        ?? (ip ? liveByIp.get(normalizeIp(ip)) : undefined)
        ?? (ipv6 ? liveByIp.get(normalizeIp(ipv6)) : undefined);
      const kind: DeviceKind = matchedLive?.kind ?? "unknown";
      const ifaceName = dev.iface_name || lanIface || matchedLive?.ifaceName || null;
      const liveSummary: TopDeviceSummary = matchedLive
        ? { ...matchedLive, name, isUnnamed, ip: ip ?? matchedLive.ip, ipv6: ipv6 ?? matchedLive.ipv6 }
        : {
            entryId: dev.entry_id,
            deviceId: dev.device_id ?? binding?.id ?? null,
            name,
            isUnnamed,
            kind,
            ip,
            ipv6,
            mac: dev.mac ?? binding?.mac ?? null,
            ifaceName,
            routeLabel: "",
            downloadBps: 0,
            uploadBps: 0,
            sharePct: 0,
            online: dev.online,
          };

      const catalog: CatalogDevice = {
        key: dev.entry_id,
        entryId: dev.entry_id,
        deviceId: liveSummary.deviceId,
        name,
        displayName: stripLanSuffix(name),
        isUnnamed,
        kind,
        ip,
        ipv6,
        mac: liveSummary.mac,
        ifaceName,
        online: dev.online,
        liveSummary,
      };
      byKey.set(catalog.key, catalog);
      registerIp(ip, catalog);
      for (const addr of dev.ipv6_addrs) {
        registerIp(addr.ip, catalog);
      }
    }
  } else {
    for (const dev of snapshot.topDevices) {
      const displayName = stripLanSuffix(dev.name);
      const isUnnamed = Boolean(dev.isUnnamed || isBareIpAddress(displayName));
      const catalog: CatalogDevice = {
        key: dev.entryId,
        entryId: dev.entryId,
        deviceId: dev.deviceId,
        name: dev.name,
        displayName,
        isUnnamed,
        kind: dev.kind,
        ip: dev.ip,
        ipv6: dev.ipv6,
        mac: dev.mac,
        ifaceName: dev.ifaceName,
        online: dev.online,
        liveSummary: dev,
      };
      byKey.set(catalog.key, catalog);
      registerIp(dev.ip, catalog);
      registerIp(dev.ipv6, catalog);
    }
  }

  const resolvedByIp = new Map<string, CatalogDevice | null>();
  for (const [ip, entry] of byIp) {
    resolvedByIp.set(ip, entry.owner);
  }
  return { byIp: resolvedByIp, byKey };
}

interface ResolvedFlowMeta {
  flowId: number;
  isDefault: boolean;
  routeLabel: string;
  exits?: RouteExitTarget[];
  sampleDomain: string;
  enabled: boolean;
}

function buildFlowCatalog(
  snapshot: OverviewSnapshot,
  flows?: readonly ApiFlowConfig[] | null,
): Map<number, ResolvedFlowMeta> {
  const catalog = new Map<number, ResolvedFlowMeta>();

  const lookupSampleDomain = (flowId: number, routeLabel: string) => {
    const byId = snapshot.tracePolicies.find((p) => !p.blocked && p.flowId === flowId)?.domains[0];
    if (byId) return byId;
    if (routeLabel) return sampleDomainForRoute(routeLabel, snapshot);
    const defaultPolicy = snapshot.tracePolicies.find(
      (p) => !p.blocked && (p.flowId === 0 || p.flowName === "Default" || p.flowName === "Direct"),
    );
    return defaultPolicy?.domains[0] ?? (snapshot.tracePolicies.length ? "example.com" : "");
  };

  // Seed default flow #0 first so it is always localized as Default Flow unless explicitly renamed.
  catalog.set(0, {
    flowId: 0,
    isDefault: true,
    routeLabel: "",
    exits: undefined,
    sampleDomain: lookupSampleDomain(0, ""),
    enabled: true,
  });

  if (flows?.length) {
    for (const flow of flows) {
      const custom = flow.name?.trim() ?? "";
      const isDefault = flow.flow_id === 0;
      const routeLabel = isDefault
        ? (custom && custom !== "Default" && custom !== "#0" ? custom : "")
        : (custom || `#${flow.flow_id}`);
      catalog.set(flow.flow_id, {
        flowId: flow.flow_id,
        isDefault,
        routeLabel,
        exits: extractFlowExits(flow.flow_targets),
        sampleDomain: lookupSampleDomain(flow.flow_id, routeLabel),
        enabled: flow.enable,
      });
    }
  }

  for (const route of snapshot.capture?.routes ?? snapshot.routes ?? []) {
    if (route.isUnattributed || route.flowId === undefined) continue;
    const isDefault = route.flowId === 0;
    const prev = catalog.get(route.flowId);
    const cleanLabel = isDefault
      ? (route.routeLabel && route.routeLabel !== "Default" && route.routeLabel !== "Direct" ? route.routeLabel : "")
      : (route.routeLabel || `#${route.flowId}`);
    if (!prev) {
      catalog.set(route.flowId, {
        flowId: route.flowId,
        isDefault,
        routeLabel: cleanLabel,
        exits: route.exits,
        sampleDomain: lookupSampleDomain(route.flowId, route.routeLabel),
        enabled: true,
      });
    } else if (!prev.exits?.length && route.exits?.length) {
      prev.exits = route.exits;
    }
  }

  for (const policy of snapshot.tracePolicies) {
    if (policy.blocked) continue;
    const inferredId = policy.flowId ?? (policy.flowName === "Default" || policy.flowName === "Direct" ? 0 : undefined);
    if (inferredId === undefined) continue;
    const isDefault = inferredId === 0;
    const prev = catalog.get(inferredId);
    const label = isDefault ? "" : (policy.flowName?.trim() || `#${inferredId}`);
    if (!prev) {
      catalog.set(inferredId, {
        flowId: inferredId,
        isDefault,
        routeLabel: label,
        exits: policy.exits.length ? policy.exits : undefined,
        sampleDomain: policy.domains[0] ?? lookupSampleDomain(inferredId, label),
        enabled: true,
      });
    } else {
      if (!prev.exits?.length && policy.exits.length) prev.exits = policy.exits;
      if (!prev.sampleDomain && policy.domains[0]) prev.sampleDomain = policy.domains[0];
    }
  }

  return catalog;
}

function buildExitsForRoutes(
  routes: WatershedRouteNode[],
  snapshot: OverviewSnapshot,
  flowCatalog: ReadonlyMap<number, ResolvedFlowMeta>,
  collapsedExitTemplates: ReadonlyMap<string, Array<{ kind: WatershedExitKind; id: string; containerName?: string; wanId?: string; fallback: boolean }>>,
  maxIdleExits: number,
  options?: {
    useTrafficWeight?: boolean;
    wanRateOverrides?: ReadonlyMap<string, { downloadBps: number | null; uploadBps: number | null }>;
  },
): { exits: WatershedExitNode[]; exitEdges: WatershedExitEdge[]; exitById: Map<string, WatershedExitNode> } {
  const configuredWans = snapshot.wanLinks.filter((link) => link.state !== "unconfigured");
  const wanConfigIndex = new Map(configuredWans.map((link, idx) => [link.id, idx]));
  const wanIds = new Set(configuredWans.map((link) => link.id));

  const exitMap = new Map<string, WatershedExitNode>();
  for (const link of configuredWans) {
    const override = options?.wanRateOverrides?.get(link.id);
    const effectiveLink = override
      ? { ...link, downloadBps: override.downloadBps, uploadBps: override.uploadBps }
      : link;
    exitMap.set(`wan:${link.id}`, {
      id: `wan:${link.id}`,
      kind: "wan",
      name: effectiveLink.name,
      displayName: effectiveLink.name,
      wanLink: effectiveLink,
      downloadBps: effectiveLink.downloadBps,
      uploadBps: effectiveLink.uploadBps,
      state: effectiveLink.state,
      latencyMs: effectiveLink.latencyMs,
      packetLossPct: effectiveLink.packetLossPct,
    });
  }

  const exitEdges: WatershedExitEdge[] = [];
  for (const route of routes) {
    route.exitIds = [];
    const targets: Array<{ kind: WatershedExitKind; id: string; containerName?: string; wanId?: string; fallback: boolean }> =
      route.isOtherRoutes
        ? (collapsedExitTemplates.get(route.id) ?? [{ kind: "default", id: "exit:default", fallback: true }])
        : (() => {
            const meta = route.flowId !== undefined ? flowCatalog.get(route.flowId) : undefined;
            const resolved = resolveRouteExits(
              {
                flowId: route.flowId,
                isDefault: route.isDefault,
                isUnattributed: route.isUnattributed,
                routeLabel: route.routeLabel,
                exits: meta?.exits,
              },
              snapshot,
              wanIds,
            );
            return resolved.targets.map((t) => ({ ...t, fallback: resolved.fallback }));
          })();

    for (const target of targets) {
      if (!exitMap.has(target.id)) {
        if (target.kind === "container") {
          const rawName = target.containerName ?? target.id;
          exitMap.set(target.id, {
            id: target.id,
            kind: "container",
            name: rawName,
            displayName: rawName,
            containerName: rawName,
            downloadBps: null,
            uploadBps: null,
            state: "configured",
            latencyMs: null,
            packetLossPct: null,
          });
        } else if (target.kind === "default") {
          exitMap.set(target.id, {
            id: target.id,
            kind: "default",
            name: "",
            displayName: "",
            downloadBps: null,
            uploadBps: null,
            state: "configured",
            latencyMs: null,
            packetLossPct: null,
          });
        }
      }
      route.exitIds.push(target.id);
      exitEdges.push({
        id: `${route.id}=>${target.id}`,
        routeId: route.id,
        exitId: target.id,
        kind: target.kind,
        isFallbackDefault: target.fallback,
      });
    }
  }

  const containerNodes = Array.from(exitMap.values()).filter((e) => e.kind === "container" && e.containerName);
  if (containerNodes.length > 0) {
    const formattedNames = formatContainerDisplayNames(containerNodes.map((e) => e.containerName!));
    for (const node of containerNodes) {
      node.displayName = formattedNames.get(node.containerName!) ?? node.name;
    }
  }

  const exits = orderExitsStably(exitMap, exitEdges, wanConfigIndex, maxIdleExits, {
    routes,
    useTrafficWeight: options?.useTrafficWeight ?? false,
  });
  const exitById = new Map<string, WatershedExitNode>();
  for (const [id, node] of exitMap) exitById.set(id, node);
  return { exits, exitEdges, exitById };
}

function resolveExitCandidates(
  targets: readonly { kind: WatershedExitKind; id: string; containerName?: string; wanId?: string }[],
  exitById: ReadonlyMap<string, WatershedExitNode>,
): TrafficExitCandidate[] {
  const candidates: TrafficExitCandidate[] = [];
  const seen = new Set<string>();
  for (const target of targets) {
    if (seen.has(target.id)) continue;
    seen.add(target.id);
    const node = exitById.get(target.id);
    if (node) {
      candidates.push({
        id: node.id,
        kind: node.kind,
        name: node.name,
        displayName: node.displayName,
        ...(node.wanLink ? { wanLink: node.wanLink } : {}),
      });
    } else if (target.kind === "container") {
      const name = target.containerName ?? target.id;
      candidates.push({ id: target.id, kind: "container", name, displayName: name });
    } else if (target.kind === "default") {
      candidates.push({ id: target.id, kind: "default", name: "", displayName: "" });
    }
  }
  return candidates;
}

interface HistoricalTrafficFlowInput {
  stats: readonly IpHistoryStat[];
  snapshot: OverviewSnapshot;
  lanDevices?: readonly LanDeviceView[] | null;
  enrolledDevices?: readonly EnrolledDevice[] | null;
  networks?: readonly LanNetworkChoice[] | null;
  flows?: readonly ApiFlowConfig[] | null;
  direction?: TrafficDirection;
  maxDevices?: number;
  maxRoutes?: number;
  maxIdleExits?: number;
}

export function buildHistoricalTrafficFlow(input: HistoricalTrafficFlowInput): TrafficFlowView {
  const direction = input.direction ?? "total";
  const maxDeviceRows = Math.max(2, input.maxDevices ?? 6);
  const maxRouteRows = Math.max(2, input.maxRoutes ?? 6);
  const maxIdleExits = Math.max(0, input.maxIdleExits ?? 2);

  const { byIp } = resolveCatalogDevices(
    input.snapshot,
    input.lanDevices,
    input.enrolledDevices,
    input.networks,
  );
  const flowCatalog = buildFlowCatalog(input.snapshot, input.flows);
  const configuredWans = input.snapshot.wanLinks.filter((link) => link.state !== "unconfigured");
  const wanIds = new Set(configuredWans.map((link) => link.id));

  const ensureFlowMeta = (flowId: number): ResolvedFlowMeta => {
    const existing = flowCatalog.get(flowId);
    if (existing) return existing;
    const isDefault = flowId === 0;
    const created: ResolvedFlowMeta = {
      flowId,
      isDefault,
      routeLabel: isDefault ? "" : `#${flowId}`,
      sampleDomain: input.snapshot.tracePolicies.length ? "example.com" : "",
      enabled: true,
    };
    flowCatalog.set(flowId, created);
    return created;
  };

  interface DeviceAccum {
    catalog: CatalogDevice;
    byFlow: Map<number, { download: number; upload: number; connectCount: number }>;
    download: number;
    upload: number;
    connectCount: number;
  }

  const devicesMap = new Map<string, DeviceAccum>();
  let totalDownload = 0;
  let totalUpload = 0;
  let totalConnectCount = 0;

  for (const stat of input.stats) {
    const dl = Math.max(0, Number.isFinite(stat.total_ingress_bytes) ? stat.total_ingress_bytes : 0);
    const ul = Math.max(0, Number.isFinite(stat.total_egress_bytes) ? stat.total_egress_bytes : 0);
    const conns = Math.max(0, Number.isFinite(stat.connect_count) ? stat.connect_count : 0);
    if (dl + ul <= 0) continue;

    const normIp = normalizeIp(stat.ip);
    const matched = byIp.get(normIp) ?? null;
    const devKey = matched ? matched.key : `ip:${normIp}`;

    let accum = devicesMap.get(devKey);
    if (!accum) {
      const isV4 = isIpv4Address(stat.ip);
      const catalog: CatalogDevice = matched ?? {
        key: devKey,
        entryId: devKey,
        deviceId: null,
        name: stat.ip,
        displayName: stat.ip,
        isUnnamed: true,
        kind: "unknown",
        ip: isV4 ? stat.ip : null,
        ipv6: isV4 ? null : stat.ip,
        mac: null,
        ifaceName: null,
        online: false,
        liveSummary: {
          entryId: devKey,
          deviceId: null,
          name: stat.ip,
          isUnnamed: true,
          kind: "unknown",
          ip: isV4 ? stat.ip : null,
          ipv6: isV4 ? null : stat.ip,
          mac: null,
          ifaceName: null,
          routeLabel: "",
          downloadBps: 0,
          uploadBps: 0,
          sharePct: 0,
          online: false,
        },
      };
      accum = { catalog, byFlow: new Map(), download: 0, upload: 0, connectCount: 0 };
      devicesMap.set(devKey, accum);
    }

    const flowEntry = accum.byFlow.get(stat.flow_id) ?? { download: 0, upload: 0, connectCount: 0 };
    flowEntry.download += dl;
    flowEntry.upload += ul;
    flowEntry.connectCount += conns;
    accum.byFlow.set(stat.flow_id, flowEntry);

    accum.download += dl;
    accum.upload += ul;
    accum.connectCount += conns;
    totalDownload += dl;
    totalUpload += ul;
    totalConnectCount += conns;
  }

  const activeDevices = Array.from(devicesMap.values())
    .map((entry) => ({
      ...entry,
      metricValue: selectMetricValue(entry.download, entry.upload, direction),
    }))
    .filter((entry) => entry.metricValue > 0)
    .sort((a, b) => b.metricValue - a.metricValue || a.catalog.key.localeCompare(b.catalog.key));

  const needsOtherDevice = activeDevices.length > maxDeviceRows;
  const directLimit = needsOtherDevice ? maxDeviceRows - 1 : maxDeviceRows;
  const visibleDevices = activeDevices.slice(0, directLimit);
  const overflowDevices = activeDevices.slice(directLimit);
  const collapsedDeviceIds = new Set(overflowDevices.map((d) => `dev:${d.catalog.key}`));

  let devices: WatershedDeviceNode[] = [];
  let ribbons: WatershedRibbon[] = [];
  const routeBuckets = new Map<number, {
    flowId: number;
    meta: ResolvedFlowMeta;
    download: number;
    upload: number;
    metricValue: number;
    connectCount: number;
    deviceKeys: Set<string>;
  }>();

  const addRouteContribution = (
    deviceNodeId: string,
    realDeviceKey: string,
    flowId: number,
    dl: number,
    ul: number,
    conns: number,
  ) => {
    const metricVal = selectMetricValue(dl, ul, direction);
    if (metricVal <= 0) return;
    const meta = ensureFlowMeta(flowId);
    const routeId = `route:flow:${flowId}`;
    const bucket = routeBuckets.get(flowId) ?? {
      flowId,
      meta,
      download: 0,
      upload: 0,
      metricValue: 0,
      connectCount: 0,
      deviceKeys: new Set<string>(),
    };
    bucket.download += dl;
    bucket.upload += ul;
    bucket.metricValue += metricVal;
    bucket.connectCount += conns;
    bucket.deviceKeys.add(realDeviceKey);
    routeBuckets.set(flowId, bucket);

    const existing = ribbons.find((r) => r.deviceId === deviceNodeId && r.routeId === routeId);
    if (existing) {
      existing.downloadBps += dl;
      existing.uploadBps += ul;
      existing.totalBps += dl + ul;
      existing.metricValue = (existing.metricValue ?? 0) + metricVal;
      existing.connectCount = (existing.connectCount ?? 0) + conns;
    } else {
      ribbons.push({
        id: `${deviceNodeId}->${routeId}`,
        deviceId: deviceNodeId,
        routeId,
        downloadBps: dl,
        uploadBps: ul,
        totalBps: dl + ul,
        metricValue: metricVal,
        connectCount: conns,
        colorKey: "slate",
      });
    }
  };

  for (const item of visibleDevices) {
    const id = `dev:${item.catalog.key}`;
    devices.push({
      id,
      entryId: item.catalog.entryId,
      device: item.catalog.liveSummary,
      kind: item.catalog.kind,
      name: item.catalog.name,
      displayName: item.catalog.displayName,
      downloadBps: item.download,
      uploadBps: item.upload,
      totalBps: item.download + item.upload,
      metricValue: item.metricValue,
      connectCount: item.connectCount,
      primaryRouteId: null,
      colorKey: "slate",
    });
    for (const [flowId, share] of item.byFlow) {
      addRouteContribution(id, item.catalog.key, flowId, share.download, share.upload, share.connectCount);
    }
  }

  if (overflowDevices.length > 0) {
    const otherId = "dev:other";
    let otherDl = 0;
    let otherUl = 0;
    let otherConns = 0;
    for (const item of overflowDevices) {
      otherDl += item.download;
      otherUl += item.upload;
      otherConns += item.connectCount;
      for (const [flowId, share] of item.byFlow) {
        addRouteContribution(otherId, item.catalog.key, flowId, share.download, share.upload, share.connectCount);
      }
    }
    const otherMetric = selectMetricValue(otherDl, otherUl, direction);
    if (otherMetric > 0) {
      devices.push({
        id: otherId,
        entryId: null,
        device: null,
        kind: "other",
        name: "",
        displayName: "",
        otherCount: overflowDevices.length,
        downloadBps: otherDl,
        uploadBps: otherUl,
        totalBps: otherDl + otherUl,
        metricValue: otherMetric,
        connectCount: otherConns,
        primaryRouteId: null,
        colorKey: "slate",
      });
    }
  }

  const totalMetricValue = selectMetricValue(totalDownload, totalUpload, direction);
  const mode: WatershedModel["mode"] = totalMetricValue > 0 ? "active" : "zero";

  // Historical routes: active flows descending by cumulative metricValue; fold overflow > maxRouteRows into slate.
  const activeRouteBuckets = Array.from(routeBuckets.values())
    .sort((a, b) => b.metricValue - a.metricValue || a.flowId - b.flowId);

  const collapsedRouteIds = new Set<string>();
  const collapsedExitTemplates = new Map<string, Array<{ kind: WatershedExitKind; id: string; containerName?: string; wanId?: string; fallback: boolean }>>();
  let routes: WatershedRouteNode[] = [];

  if (activeRouteBuckets.length > maxRouteRows) {
    const kept = activeRouteBuckets.slice(0, maxRouteRows - 1);
    const overflow = activeRouteBuckets.slice(maxRouteRows - 1);
    const otherRouteId = "route:other";

    const otherDeviceKeys = new Set<string>();
    let otherDl = 0;
    let otherUl = 0;
    let otherMetric = 0;
    let otherConns = 0;
    const otherTargets: Array<{ kind: WatershedExitKind; id: string; containerName?: string; wanId?: string; fallback: boolean }> = [];
    const seenExitIds = new Set<string>();

    for (const item of overflow) {
      const routeId = `route:flow:${item.flowId}`;
      collapsedRouteIds.add(routeId);
      otherDl += item.download;
      otherUl += item.upload;
      otherMetric += item.metricValue;
      otherConns += item.connectCount;
      for (const dk of item.deviceKeys) otherDeviceKeys.add(dk);
      const resolved = resolveRouteExits(
        { flowId: item.flowId, isDefault: item.meta.isDefault, routeLabel: item.meta.routeLabel, exits: item.meta.exits },
        input.snapshot,
        wanIds,
      );
      for (const target of resolved.targets) {
        if (!seenExitIds.has(target.id)) {
          seenExitIds.add(target.id);
          otherTargets.push({ ...target, fallback: resolved.fallback });
        }
      }
    }
    collapsedExitTemplates.set(otherRouteId, otherTargets);

    const mergedRibbons = new Map<string, WatershedRibbon>();
    for (const r of ribbons) {
      const targetRouteId = collapsedRouteIds.has(r.routeId) ? otherRouteId : r.routeId;
      const key = `${r.deviceId}->${targetRouteId}`;
      const existing = mergedRibbons.get(key);
      if (existing) {
        existing.downloadBps += r.downloadBps;
        existing.uploadBps += r.uploadBps;
        existing.totalBps += r.totalBps;
        existing.metricValue = (existing.metricValue ?? 0) + (r.metricValue ?? r.totalBps);
        existing.connectCount = (existing.connectCount ?? 0) + (r.connectCount ?? 0);
      } else {
        mergedRibbons.set(key, {
          ...r,
          id: key,
          routeId: targetRouteId,
        });
      }
    }
    ribbons = Array.from(mergedRibbons.values());

    routes = [
      ...kept.map((item): WatershedRouteNode => ({
        id: `route:flow:${item.flowId}`,
        flowId: item.flowId,
        isDefault: item.meta.isDefault,
        routeLabel: item.meta.routeLabel,
        downloadBps: item.download,
        uploadBps: item.upload,
        totalBps: item.download + item.upload,
        metricValue: item.metricValue,
        connectCount: item.connectCount,
        deviceCount: item.deviceKeys.size,
        sampleDomain: item.meta.sampleDomain,
        exitIds: [],
        colorKey: "slate",
      })),
      {
        id: otherRouteId,
        routeLabel: "",
        isOtherRoutes: true,
        otherRoutesCount: overflow.length,
        downloadBps: otherDl,
        uploadBps: otherUl,
        totalBps: otherDl + otherUl,
        metricValue: otherMetric,
        connectCount: otherConns,
        deviceCount: otherDeviceKeys.size,
        sampleDomain: "",
        exitIds: [],
        colorKey: "slate",
      },
    ];
  } else {
    routes = activeRouteBuckets.map((item): WatershedRouteNode => ({
      id: `route:flow:${item.flowId}`,
      flowId: item.flowId,
      isDefault: item.meta.isDefault,
      routeLabel: item.meta.routeLabel,
      downloadBps: item.download,
      uploadBps: item.upload,
      totalBps: item.download + item.upload,
      metricValue: item.metricValue,
      connectCount: item.connectCount,
      deviceCount: item.deviceKeys.size,
      sampleDomain: item.meta.sampleDomain,
      exitIds: [],
      colorKey: "slate",
    }));

    // Retain idle configured flows (ascending flow_id) within the maxRouteRows cap so right-side topology stays anchored.
    const seenFlowIds = new Set(routes.map((r) => r.flowId));
    const idleConfigured = Array.from(flowCatalog.values())
      .filter((meta) => meta.enabled && !seenFlowIds.has(meta.flowId))
      .sort((a, b) => a.flowId - b.flowId);
    for (const meta of idleConfigured) {
      if (routes.length >= maxRouteRows) break;
      routes.push({
        id: `route:flow:${meta.flowId}`,
        flowId: meta.flowId,
        isDefault: meta.isDefault,
        routeLabel: meta.routeLabel,
        downloadBps: 0,
        uploadBps: 0,
        totalBps: 0,
        metricValue: 0,
        connectCount: 0,
        deviceCount: 0,
        sampleDomain: meta.sampleDomain,
        exitIds: [],
        colorKey: "slate",
      });
    }
  }

  // Arrange historical routes center-outward (heaviest main trunk centered, smaller flows fanning symmetrically; folded remainder at bottom).
  routes = orderRoutesCenterOutward(routes);

  // Assign deterministic colors based on stable flow identity (default & collapsed stay slate).
  const allCatalogRoutesForColor: WatershedRouteNode[] = Array.from(flowCatalog.values()).map((meta) => ({
    id: `route:flow:${meta.flowId}`,
    flowId: meta.flowId,
    isDefault: meta.isDefault,
    routeLabel: meta.routeLabel,
    downloadBps: 0,
    uploadBps: 0,
    totalBps: 0,
    deviceCount: 0,
    sampleDomain: meta.sampleDomain,
    exitIds: [],
    colorKey: "slate",
  }));
  const routeColorById = assignStableRouteColors([...allCatalogRoutesForColor, ...routes]);
  for (const route of routes) {
    route.colorKey = route.isOtherRoutes ? "slate" : (routeColorById.get(route.id) ?? "slate");
  }
  for (const ribbon of ribbons) {
    ribbon.colorKey = routeColorById.get(ribbon.routeId) ?? "slate";
  }
  for (const dev of devices) {
    let best: WatershedRibbon | null = null;
    for (const r of ribbons) {
      if (r.deviceId !== dev.id) continue;
      if (!best || (r.metricValue ?? r.totalBps) > (best.metricValue ?? best.totalBps)) best = r;
    }
    dev.primaryRouteId = best?.routeId ?? null;
    dev.colorKey = best?.colorKey ?? "slate";
  }

  // Order devices by route barycenter of the centered routes so heavy devices converge on the center axis with minimal crossings.
  devices = sortDevicesByRouteBarycenter(
    devices,
    routes,
    ribbons.map((r) => ({ ...r, totalBps: r.metricValue ?? r.totalBps })),
  );

  const { exits, exitEdges, exitById } = buildExitsForRoutes(
    routes,
    input.snapshot,
    flowCatalog,
    collapsedExitTemplates,
    maxIdleExits,
    { useTrafficWeight: true },
  );

  // Build complete attribution rows for the table below (every active Device × Flow pair).
  const attributionRows: TrafficAttributionRow[] = [];
  for (const item of activeDevices) {
    for (const [flowId, share] of item.byFlow) {
      const metricValue = selectMetricValue(share.download, share.upload, direction);
      if (metricValue <= 0) continue;
      const meta = ensureFlowMeta(flowId);
      const routeId = `route:flow:${flowId}`;
      const resolved = resolveRouteExits(
        { flowId, isDefault: meta.isDefault, routeLabel: meta.routeLabel, exits: meta.exits },
        input.snapshot,
        wanIds,
      );
      const exitCandidates = resolveExitCandidates(resolved.targets, exitById);
      const primaryExit = exitCandidates[0];
      attributionRows.push({
        id: `${item.catalog.key}::${flowId}`,
        deviceId: `dev:${item.catalog.key}`,
        device: item.catalog.liveSummary,
        deviceKind: item.catalog.kind,
        deviceName: item.catalog.name,
        deviceDisplayName: item.catalog.displayName,
        deviceIp: item.catalog.ip ?? item.catalog.ipv6,
        deviceUnnamed: item.catalog.isUnnamed,
        routeId,
        flowId,
        isDefault: meta.isDefault,
        routeLabel: meta.routeLabel,
        routeColorKey: routeColorById.get(routeId) ?? "slate",
        sampleDomain: meta.sampleDomain,
        exitId: primaryExit?.id ?? null,
        exitKind: primaryExit?.kind ?? null,
        exitName: primaryExit?.name ?? "",
        exitDisplayName: primaryExit?.displayName ?? "",
        exitWanLink: primaryExit?.wanLink,
        exits: exitCandidates,
        download: share.download,
        upload: share.upload,
        metricValue,
        sharePct: totalMetricValue > 0 ? Math.round((metricValue / totalMetricValue) * 100) : 0,
        connectCount: share.connectCount,
      });
    }
  }
  attributionRows.sort((a, b) => b.metricValue - a.metricValue || a.id.localeCompare(b.id));

  const model: WatershedModel = {
    mode,
    unitMode: "bytes",
    direction,
    stableSlots: false,
    isOnboardingSingleRoute: input.snapshot.needsInitialSetup && routes.length <= 1,
    devices,
    routes,
    exits,
    ribbons,
    exitEdges,
    totalFlowBps: totalDownload + totalUpload,
    totalFlowDownloadBps: totalDownload,
    totalFlowUploadBps: totalUpload,
    totalFlowValue: totalMetricValue,
    totalConnectCount,
  };

  return {
    unitMode: "bytes",
    direction,
    model,
    attributionRows,
    totalDownload,
    totalUpload,
    totalMetricValue,
    totalConnectCount,
    collapsedDeviceIds,
    collapsedRouteIds,
  };
}

// ============================================================================
// Live Smoothed Traffic Flow (EMA + <1 Kbps noise floor + 1.2x/15s hysteresis)
// ============================================================================

interface TrackedLiveDeviceShares {
  device: TopDeviceSummary;
  shares: Map<string, {
    flowId?: number;
    isDefault?: boolean;
    isUnattributed?: boolean;
    routeLabel: string;
    downloadBps: number;
    uploadBps: number;
  }>;
}

const LIVE_ROUTE_REORDER_INTERVAL_MS = 30_000;
const LIVE_ROUTE_REORDER_RATIO = 1.5;
const LIVE_ROUTE_REORDER_CONFIRM_SAMPLES = 2;

export interface LiveTrafficSmootherState {
  resetKey: string | null;
  lastAtMs: number | null;
  lastSnapshot: OverviewSnapshot | null;
  lastDirection: TrafficDirection | null;
  lastMaxIdleExits: number | null;
  totalDownloadBps: number | null;
  totalUploadBps: number | null;
  wanRates: ReadonlyMap<string, { downloadBps: number | null; uploadBps: number | null }>;
  deviceShares: ReadonlyMap<string, TrackedLiveDeviceShares>;
  topDevicesState: ReturnType<typeof createTopDevicesHysteresisState>;
  pinnedRouteKeys: readonly string[];
  centerAnchorRouteKey: string | null;
  routeChallengerKey: string | null;
  routeChallengerStreak: number;
  lastRouteOrderAtMs: number | null;
  view: TrafficFlowView | null;
}

export function createLiveTrafficSmootherState(): LiveTrafficSmootherState {
  return {
    resetKey: null,
    lastAtMs: null,
    lastSnapshot: null,
    lastDirection: null,
    lastMaxIdleExits: null,
    totalDownloadBps: null,
    totalUploadBps: null,
    wanRates: new Map(),
    deviceShares: new Map(),
    topDevicesState: createTopDevicesHysteresisState(),
    pinnedRouteKeys: [],
    centerAnchorRouteKey: null,
    routeChallengerKey: null,
    routeChallengerStreak: 0,
    lastRouteOrderAtMs: null,
    view: null,
  };
}

function normalizeLiveShares(device: TopDeviceSummary): DeviceRouteShare[] {
  if (device.routeShares !== undefined) {
    const positive = device.routeShares.filter((s) => s.downloadBps + s.uploadBps > 0);
    if (positive.length > 0) return positive;
    if (device.downloadBps + device.uploadBps > 0) {
      return [{
        isUnattributed: true,
        routeLabel: "",
        downloadBps: device.downloadBps,
        uploadBps: device.uploadBps,
      }];
    }
    return [];
  }
  if (device.downloadBps + device.uploadBps <= 0) return [];
  const label = device.routeLabel.trim();
  if (!label) {
    return [{
      isUnattributed: true,
      routeLabel: "",
      downloadBps: device.downloadBps,
      uploadBps: device.uploadBps,
    }];
  }
  const isDefault = label === "Default" || label === "Direct";
  return [{
    ...(isDefault ? { isDefault: true } : {}),
    routeLabel: label,
    downloadBps: device.downloadBps,
    uploadBps: device.uploadBps,
  }];
}

function resolveStableLiveRoutes(snapshot: OverviewSnapshot): RouteTraffic[] {
  const map = new Map<string, RouteTraffic>();

  const register = (route: RouteTraffic) => {
    if (route.isUnattributed) return;
    const isDefault = isDefaultFlow(route);
    const cleanLabel = isDefault
      ? (route.routeLabel && route.routeLabel !== "Default" && route.routeLabel !== "Direct" && route.routeLabel !== "#0"
          ? route.routeLabel
          : "")
      : route.routeLabel;
    const key = flowStableKey({ flowId: route.flowId, routeLabel: cleanLabel });
    const existing = map.get(key);
    if (!existing) {
      map.set(key, {
        ...route,
        isDefault,
        routeLabel: cleanLabel,
        downloadBps: 0,
        uploadBps: 0,
        deviceCount: 0,
      });
    } else if (!existing.exits?.length && route.exits?.length) {
      existing.exits = route.exits;
    }
  };

  if (snapshot.capture?.routes?.length) {
    for (const r of snapshot.capture.routes) register(r);
  } else if (snapshot.routes?.length) {
    for (const r of snapshot.routes) register(r);
  } else {
    for (const policy of snapshot.tracePolicies) {
      if (policy.blocked || !policy.flowName) continue;
      const inferredId = policy.flowId ?? (policy.flowName === "Default" || policy.flowName === "Direct" ? 0 : undefined);
      register({
        flowId: inferredId,
        isDefault: inferredId === 0,
        routeLabel: policy.flowName,
        deviceCount: 0,
        downloadBps: 0,
        uploadBps: 0,
        ...(policy.exits.length ? { exits: policy.exits } : {}),
      });
    }
  }

  // Always include flow 0 if we have configured WANs and no routes seeded yet.
  if (map.size === 0 && snapshot.wanLinks.some((w) => w.state !== "unconfigured")) {
    register({ flowId: 0, isDefault: true, routeLabel: "", deviceCount: 0, downloadBps: 0, uploadBps: 0 });
  }

  return Array.from(map.values()).sort((a, b) => {
    const aDef = isDefaultFlow(a) ? 0 : 1;
    const bDef = isDefaultFlow(b) ? 0 : 1;
    if (aDef !== bDef) return aDef - bDef;
    if (a.flowId !== undefined && b.flowId !== undefined && a.flowId !== b.flowId) return a.flowId - b.flowId;
    return a.routeLabel.localeCompare(b.routeLabel);
  });
}

export function stepLiveTrafficSmoothing(
  prev: LiveTrafficSmootherState,
  snapshot: OverviewSnapshot,
  options?: {
    direction?: TrafficDirection;
    resetKey?: string | null;
    alpha?: number;
    maxDevices?: number;
    maxRoutes?: number;
    maxIdleExits?: number;
  },
): { state: LiveTrafficSmootherState; view: TrafficFlowView } {
  const direction = options?.direction ?? "total";
  const resetKey = options?.resetKey ?? null;
  const alpha = options?.alpha ?? EMA_ALPHA;
  const maxDeviceRows = Math.max(2, options?.maxDevices ?? 6);
  const maxRouteRows = Math.max(2, options?.maxRoutes ?? 6);
  const maxIdleExits = Math.max(0, options?.maxIdleExits ?? 2);
  const parsedAt = Date.parse(snapshot.updatedAtIso);
  const atMs = Number.isFinite(parsedAt) ? parsedAt : Date.now();

  if (
    prev.lastSnapshot === snapshot
    && prev.resetKey === resetKey
    && prev.lastDirection === direction
    && prev.lastMaxIdleExits === maxIdleExits
    && prev.view
  ) {
    return { state: prev, view: prev.view };
  }

  const shouldReset = prev.resetKey !== resetKey || (prev.lastAtMs !== null && atMs < prev.lastAtMs);
  const base = shouldReset ? createLiveTrafficSmootherState() : prev;
  const sameSnapshotOnlyDirectionChanged = !shouldReset && prev.lastSnapshot === snapshot;

  // 1. EMA smooth totals & WAN link live speeds (skip extra EMA step if only direction/expand toggled on same snapshot).
  let totalDownloadBps = base.totalDownloadBps;
  let totalUploadBps = base.totalUploadBps;
  let nextWanRates: Map<string, { downloadBps: number | null; uploadBps: number | null }>;
  let nextDeviceShares: Map<string, TrackedLiveDeviceShares>;

  if (sameSnapshotOnlyDirectionChanged) {
    nextWanRates = new Map(base.wanRates);
    nextDeviceShares = new Map(base.deviceShares);
  } else {
    totalDownloadBps = emaStep(snapshot.totalDownloadBps, base.totalDownloadBps, alpha);
    totalUploadBps = emaStep(snapshot.totalUploadBps, base.totalUploadBps, alpha);

    nextWanRates = new Map();
    for (const wan of snapshot.wanLinks) {
      const prior = base.wanRates.get(wan.id);
      nextWanRates.set(wan.id, {
        downloadBps: emaStep(wan.downloadBps, prior?.downloadBps, alpha),
        uploadBps: emaStep(wan.uploadBps, prior?.uploadBps, alpha),
      });
    }

    // Smooth per-(device, flow) routeShares so ribbons glide without 5-second jumps.
    nextDeviceShares = new Map();
    const seenDevices = new Set<string>();
    for (const dev of snapshot.topDevices) {
      if (!dev.online) continue;
      seenDevices.add(dev.entryId);
      const prior = base.deviceShares.get(dev.entryId);
      const sharesMap = new Map<string, {
        flowId?: number;
        isDefault?: boolean;
        isUnattributed?: boolean;
        routeLabel: string;
        downloadBps: number;
        uploadBps: number;
      }>();
      const rawShares = normalizeLiveShares(dev);
      const seenKeys = new Set<string>();

      for (const share of rawShares) {
        const key = flowStableKey(share);
        seenKeys.add(key);
        const priorShare = prior?.shares.get(key);
        const dl = emaStep(share.downloadBps, priorShare?.downloadBps, alpha) ?? 0;
        const ul = emaStep(share.uploadBps, priorShare?.uploadBps, alpha) ?? 0;
        if (dl + ul >= 1) {
          sharesMap.set(key, {
            flowId: share.isUnattributed ? undefined : share.flowId,
            isDefault: !share.isUnattributed && isDefaultFlow(share),
            isUnattributed: Boolean(share.isUnattributed),
            routeLabel: share.isUnattributed ? "" : share.routeLabel,
            downloadBps: dl,
            uploadBps: ul,
          });
        }
      }
      if (prior) {
        for (const [key, priorShare] of prior.shares) {
          if (seenKeys.has(key)) continue;
          const dl = emaStep(0, priorShare.downloadBps, alpha) ?? 0;
          const ul = emaStep(0, priorShare.uploadBps, alpha) ?? 0;
          if (dl + ul >= 1) {
            sharesMap.set(key, { ...priorShare, downloadBps: dl, uploadBps: ul });
          }
        }
      }
      if (sharesMap.size > 0) {
        nextDeviceShares.set(dev.entryId, { device: dev, shares: sharesMap });
      }
    }
    // Smoothly decay previously active online devices that briefly dropped out of the snapshot.
    for (const [entryId, prior] of base.deviceShares) {
      if (seenDevices.has(entryId) || !prior.device.online) continue;
      const sharesMap = new Map<string, {
        flowId?: number;
        isDefault?: boolean;
        isUnattributed?: boolean;
        routeLabel: string;
        downloadBps: number;
        uploadBps: number;
      }>();
      for (const [key, priorShare] of prior.shares) {
        const dl = emaStep(0, priorShare.downloadBps, alpha) ?? 0;
        const ul = emaStep(0, priorShare.uploadBps, alpha) ?? 0;
        if (dl + ul >= 1) {
          sharesMap.set(key, { ...priorShare, downloadBps: dl, uploadBps: ul });
        }
      }
      if (sharesMap.size > 0) {
        nextDeviceShares.set(entryId, {
          device: { ...prior.device, downloadBps: 0, uploadBps: 0 },
          shares: sharesMap,
        });
      }
    }
  }

  // 2. Drive Top-Devices 1.2x / 15s hysteresis & <1 Kbps noise floor from the EXACT same
  // EMA-smoothed `nextDeviceShares` used by the diagram, resetting hysteresis on direction change.
  const smoothedProjectedDevices: TopDeviceSummary[] = [];
  for (const [, tracked] of nextDeviceShares) {
    let dl = 0;
    let ul = 0;
    for (const share of tracked.shares.values()) {
      dl += share.downloadBps;
      ul += share.uploadBps;
    }
    smoothedProjectedDevices.push({
      ...tracked.device,
      downloadBps: direction === "upload" ? 0 : dl,
      uploadBps: direction === "download" ? 0 : ul,
    });
  }
  const directionChanged = base.lastDirection !== direction;
  const hysteresisBase = directionChanged ? createTopDevicesHysteresisState() : base.topDevicesState;
  const topStep = sameSnapshotOnlyDirectionChanged && !directionChanged
    ? {
        state: base.topDevicesState,
        result: {
          items: base.topDevicesState.slotIds
            .map((id) => base.topDevicesState.tracked.get(id))
            .filter((entry): entry is NonNullable<typeof entry> => Boolean(entry))
            .map((entry) => ({
              device: entry.device,
              rawDownloadBps: entry.rawDownloadBps,
              rawUploadBps: entry.rawUploadBps,
              smoothedDownloadBps: entry.smoothedDownloadBps,
              smoothedUploadBps: entry.smoothedUploadBps,
              smoothedTotalBps: entry.smoothedDownloadBps + entry.smoothedUploadBps,
              historyBps: entry.historyBps,
            })),
          idleDeviceCount: Math.max(0, snapshot.lan.online - base.topDevicesState.slotIds.length),
          activeDeviceCount: base.topDevicesState.slotIds.length,
        },
      }
    : stepTopDevicesHysteresis(hysteresisBase, smoothedProjectedDevices, atMs, {
        totalOnlineDevices: snapshot.lan.online,
        maxItems: maxDeviceRows,
        noiseFloorBps: NOISE_FLOOR_BPS,
        alpha: 1,
      });

  // Determine which tracked devices remain outside the top board (including <1 Kbps heartbeat devices).
  const eligibleTotalCount = Array.from(nextDeviceShares.values()).filter((entry) => {
    let dl = 0;
    let ul = 0;
    for (const s of entry.shares.values()) {
      dl += s.downloadBps;
      ul += s.uploadBps;
    }
    return selectMetricValue(dl, ul, direction) >= NOISE_FLOOR_BPS;
  }).length;

  const hasSubFloorOrOverflow = nextDeviceShares.size > maxDeviceRows
    || (eligibleTotalCount > maxDeviceRows)
    || Array.from(nextDeviceShares.keys()).some((id) => !topStep.result.items.some((item) => item.device.entryId === id));
  const directLimit = hasSubFloorOrOverflow ? maxDeviceRows - 1 : maxDeviceRows;
  const visibleIds = topStep.result.items.slice(0, directLimit).map((item) => item.device.entryId);
  const visibleIdSet = new Set(visibleIds);

  // 3. Seed stable configured routes in ascending config order (default #0 first).
  const flowCatalog = buildFlowCatalog(snapshot);
  const seededRoutes = resolveStableLiveRoutes(snapshot);
  const configuredWans = snapshot.wanLinks.filter((link) => link.state !== "unconfigured");
  const wanIds = new Set(configuredWans.map((link) => link.id));

  interface RouteAccum {
    id: string;
    key: string;
    flowId?: number;
    isDefault: boolean;
    isUnattributed: boolean;
    routeLabel: string;
    downloadBps: number;
    uploadBps: number;
    metricValue: number;
    deviceIds: Set<string>;
    sampleDomain: string;
    exits?: RouteExitTarget[];
  }

  const routeMap = new Map<string, RouteAccum>();
  const keyByLabel = new Map<string, string>();
  const ensureRouteAccum = (info: {
    flowId?: number;
    isDefault?: boolean;
    isUnattributed?: boolean;
    routeLabel: string;
    exits?: RouteExitTarget[];
  }): RouteAccum => {
    if (info.isUnattributed) {
      const key = "unattributed";
      const existing = routeMap.get(key);
      if (existing) return existing;
      const created: RouteAccum = {
        id: "route:unattributed",
        key,
        flowId: undefined,
        isDefault: false,
        isUnattributed: true,
        routeLabel: "",
        downloadBps: 0,
        uploadBps: 0,
        metricValue: 0,
        deviceIds: new Set<string>(),
        sampleDomain: "",
        exits: [],
      };
      routeMap.set(key, created);
      return created;
    }

    const isDefault = isDefaultFlow(info);
    const flowId = info.flowId ?? (isDefault ? 0 : undefined);
    const meta = flowId !== undefined ? flowCatalog.get(flowId) : undefined;
    const cleanLabel = isDefault
      ? (meta?.routeLabel ?? "")
      : (meta?.routeLabel || info.routeLabel || (flowId !== undefined ? `#${flowId}` : ""));
    const directKey = flowStableKey({ flowId, routeLabel: cleanLabel });
    // Strict numeric flowId identity: never coalesce two distinct flowIds that share a name.
    const labelKey = flowId === undefined && info.routeLabel ? keyByLabel.get(info.routeLabel) : undefined;
    const matchedKey = routeMap.has(directKey)
      ? directKey
      : (labelKey ?? directKey);
    const existing = routeMap.get(matchedKey);
    if (existing) return existing;

    const created: RouteAccum = {
      id: `route:${matchedKey}`,
      key: matchedKey,
      flowId,
      isDefault,
      isUnattributed: false,
      routeLabel: cleanLabel,
      downloadBps: 0,
      uploadBps: 0,
      metricValue: 0,
      deviceIds: new Set<string>(),
      sampleDomain: meta?.sampleDomain ?? sampleDomainForRoute(info.routeLabel, snapshot),
      exits: info.exits ?? meta?.exits,
    };
    routeMap.set(matchedKey, created);
    if (flowId === undefined) {
      if (info.routeLabel) keyByLabel.set(info.routeLabel, matchedKey);
      if (cleanLabel) keyByLabel.set(cleanLabel, matchedKey);
    }
    return created;
  };

  for (const r of seededRoutes) {
    ensureRouteAccum({ flowId: r.flowId, isDefault: r.isDefault, routeLabel: r.routeLabel, exits: r.exits });
  }

  // 4. Build visible devices, "other N" overflow/noise aggregate, ribbons, and attribution rows.
  const devices: WatershedDeviceNode[] = [];
  let ribbons: WatershedRibbon[] = [];
  const collapsedDeviceIds = new Set<string>();
  const rawAttributions: Array<{
    device: TopDeviceSummary;
    deviceNodeId: string;
    route: RouteAccum;
    downloadBps: number;
    uploadBps: number;
    metricValue: number;
  }> = [];

  const attachDeviceShares = (
    deviceNodeId: string,
    tracked: TrackedLiveDeviceShares,
    recordAttribution: boolean,
  ) => {
    for (const share of tracked.shares.values()) {
      const metricValue = selectMetricValue(share.downloadBps, share.uploadBps, direction);
      if (metricValue <= 0) continue;
      const route = ensureRouteAccum({
        flowId: share.flowId,
        isDefault: share.isDefault,
        isUnattributed: share.isUnattributed,
        routeLabel: share.routeLabel,
      });
      route.downloadBps += share.downloadBps;
      route.uploadBps += share.uploadBps;
      route.metricValue += metricValue;
      route.deviceIds.add(tracked.device.entryId);

      const existing = ribbons.find((r) => r.deviceId === deviceNodeId && r.routeId === route.id);
      if (existing) {
        existing.downloadBps += share.downloadBps;
        existing.uploadBps += share.uploadBps;
        existing.totalBps += share.downloadBps + share.uploadBps;
        existing.metricValue = (existing.metricValue ?? 0) + metricValue;
      } else {
        ribbons.push({
          id: `${deviceNodeId}->${route.id}`,
          deviceId: deviceNodeId,
          routeId: route.id,
          downloadBps: share.downloadBps,
          uploadBps: share.uploadBps,
          totalBps: share.downloadBps + share.uploadBps,
          metricValue,
          colorKey: "slate",
        });
      }

      if (recordAttribution && metricValue >= NOISE_FLOOR_BPS) {
        rawAttributions.push({
          device: tracked.device,
          deviceNodeId: `dev:${tracked.device.entryId}`,
          route,
          downloadBps: share.downloadBps,
          uploadBps: share.uploadBps,
          metricValue,
        });
      }
    }
  };

  for (const entryId of visibleIds) {
    const tracked = nextDeviceShares.get(entryId);
    if (!tracked) continue;
    let dl = 0;
    let ul = 0;
    for (const share of tracked.shares.values()) {
      dl += share.downloadBps;
      ul += share.uploadBps;
    }
    const metricValue = selectMetricValue(dl, ul, direction);
    if (metricValue < NOISE_FLOOR_BPS) continue;

    const id = `dev:${entryId}`;
    devices.push({
      id,
      entryId,
      device: {
        ...tracked.device,
        downloadBps: dl,
        uploadBps: ul,
      },
      kind: tracked.device.kind,
      name: tracked.device.name,
      displayName: stripLanSuffix(tracked.device.name),
      downloadBps: dl,
      uploadBps: ul,
      totalBps: dl + ul,
      metricValue,
      primaryRouteId: null,
      colorKey: "slate",
    });
    attachDeviceShares(id, tracked, true);
  }

  // Fold overflow devices and sub-1Kbps heartbeat devices cleanly into "other N" ONLY when aggregate >= 1 Kbps.
  const remainderTracked: TrackedLiveDeviceShares[] = [];
  let remainderDl = 0;
  let remainderUl = 0;
  let subFloorCount = 0;
  for (const [entryId, tracked] of nextDeviceShares) {
    if (visibleIdSet.has(entryId)) continue;
    let dl = 0;
    let ul = 0;
    for (const s of tracked.shares.values()) {
      dl += s.downloadBps;
      ul += s.uploadBps;
    }
    const metricVal = selectMetricValue(dl, ul, direction);
    if (metricVal <= 0) continue;
    if (metricVal < NOISE_FLOOR_BPS) subFloorCount++;
    remainderTracked.push(tracked);
    remainderDl += dl;
    remainderUl += ul;
  }

  const remainderMetric = selectMetricValue(remainderDl, remainderUl, direction);
  if (remainderTracked.length > 0 && remainderMetric >= NOISE_FLOOR_BPS) {
    const otherId = "dev:other";
    for (const tracked of remainderTracked) {
      collapsedDeviceIds.add(`dev:${tracked.device.entryId}`);
      attachDeviceShares(otherId, tracked, true);
    }
    devices.push({
      id: otherId,
      entryId: null,
      device: null,
      kind: "other",
      name: "",
      displayName: "",
      otherCount: remainderTracked.length,
      downloadBps: remainderDl,
      uploadBps: remainderUl,
      totalBps: remainderDl + remainderUl,
      metricValue: remainderMetric,
      primaryRouteId: null,
      colorKey: "slate",
    });
  }

  // 5. Apply strong live hysteresis (30s cooldown + 1.5x ratio + 2 confirmations) to the
  // visible route set BEFORE center-outward ordering so >6 flows never flip slots every 5s.
  const allRoutesRaw = Array.from(routeMap.values());
  const compareRouteDescending = (a: RouteAccum, b: RouteAccum) => {
    if (b.metricValue !== a.metricValue) return b.metricValue - a.metricValue;
    const aRank = a.isUnattributed ? 2 : a.isDefault ? 0 : 1;
    const bRank = b.isUnattributed ? 2 : b.isDefault ? 0 : 1;
    if (aRank !== bRank) return aRank - bRank;
    if (a.flowId !== undefined && b.flowId !== undefined && a.flowId !== b.flowId) return a.flowId - b.flowId;
    return a.key.localeCompare(b.key);
  };
  const descendingRoutes = [...allRoutesRaw].sort(compareRouteDescending);
  const topCandidate = descendingRoutes[0] ?? null;
  const hasRouteOverflow = allRoutesRaw.length > maxRouteRows;
  const visibleLimit = hasRouteOverflow ? maxRouteRows - 1 : allRoutesRaw.length;

  const prevRouteOrderAtMs = base.lastRouteOrderAtMs;
  let nextPinnedRouteKeys: string[];
  let nextCenterAnchorKey: string | null;
  let nextRouteChallengerKey: string | null = null;
  let nextRouteChallengerStreak = 0;
  let nextLastRouteOrderAtMs: number;

  if (prevRouteOrderAtMs === null || directionChanged || base.pinnedRouteKeys.length === 0) {
    const initialVisible = descendingRoutes.slice(0, visibleLimit);
    nextPinnedRouteKeys = centerOutwardOrder(initialVisible).map((r) => r.key);
    nextCenterAnchorKey = initialVisible[0]?.key ?? null;
    nextLastRouteOrderAtMs = atMs;
  } else {
    const presentKeys = new Set(allRoutesRaw.map((r) => r.key));
    const survivingVisible = base.pinnedRouteKeys.filter((k) => presentKeys.has(k));

    if (survivingVisible.length !== visibleLimit) {
      // Flow count changed or crossed the fold boundary: stabilize visible set and re-center cleanly.
      const filled = [...survivingVisible];
      const filledSet = new Set(filled);
      for (const r of descendingRoutes) {
        if (filled.length >= visibleLimit) break;
        if (!filledSet.has(r.key)) {
          filled.push(r.key);
          filledSet.add(r.key);
        }
      }
      const selected = filled
        .slice(0, visibleLimit)
        .map((k) => routeMap.get(k))
        .filter((item): item is RouteAccum => Boolean(item))
        .sort(compareRouteDescending);
      nextPinnedRouteKeys = centerOutwardOrder(selected).map((r) => r.key);
      nextCenterAnchorKey = selected[0]?.key ?? null;
      nextLastRouteOrderAtMs = atMs;
    } else {
      const visibleSet = new Set(survivingVisible);
      const anchorKey = base.centerAnchorRouteKey && visibleSet.has(base.centerAnchorRouteKey)
        ? base.centerAnchorRouteKey
        : (topCandidate?.key ?? null);
      const anchorMetric = anchorKey ? (routeMap.get(anchorKey)?.metricValue ?? 0) : 0;
      const topMetric = topCandidate?.metricValue ?? 0;
      const elapsed = atMs - prevRouteOrderAtMs;

      const hasCenterChallenger = Boolean(
        topCandidate
        && anchorKey
        && topCandidate.key !== anchorKey
        && topMetric >= NOISE_FLOOR_BPS
        && topMetric > Math.max(anchorMetric, NOISE_FLOOR_BPS) * LIVE_ROUTE_REORDER_RATIO,
      );

      let overflowChallenger: RouteAccum | null = null;
      if (hasRouteOverflow) {
        const strongestOverflow = descendingRoutes.find((r) => !visibleSet.has(r.key)) ?? null;
        let weakestVisibleMetric = Infinity;
        for (const key of survivingVisible) {
          weakestVisibleMetric = Math.min(weakestVisibleMetric, routeMap.get(key)?.metricValue ?? 0);
        }
        if (
          strongestOverflow
          && strongestOverflow.metricValue >= NOISE_FLOOR_BPS
          && strongestOverflow.metricValue > Math.max(weakestVisibleMetric, NOISE_FLOOR_BPS) * LIVE_ROUTE_REORDER_RATIO
        ) {
          overflowChallenger = strongestOverflow;
        }
      }

      const challengerKey = hasCenterChallenger
        ? (topCandidate?.key ?? null)
        : (overflowChallenger?.key ?? null);

      if (!sameSnapshotOnlyDirectionChanged && elapsed >= LIVE_ROUTE_REORDER_INTERVAL_MS && challengerKey) {
        const streak = base.routeChallengerKey === challengerKey ? base.routeChallengerStreak + 1 : 1;
        if (streak >= LIVE_ROUTE_REORDER_CONFIRM_SAMPLES) {
          const nextVisible = descendingRoutes.slice(0, visibleLimit);
          nextPinnedRouteKeys = centerOutwardOrder(nextVisible).map((r) => r.key);
          nextCenterAnchorKey = nextVisible[0]?.key ?? null;
          nextLastRouteOrderAtMs = atMs;
        } else {
          nextPinnedRouteKeys = survivingVisible;
          nextCenterAnchorKey = anchorKey;
          nextRouteChallengerKey = challengerKey;
          nextRouteChallengerStreak = streak;
          nextLastRouteOrderAtMs = prevRouteOrderAtMs;
        }
      } else {
        nextPinnedRouteKeys = survivingVisible;
        nextCenterAnchorKey = anchorKey;
        nextLastRouteOrderAtMs = prevRouteOrderAtMs;
      }
    }
  }

  const keptVisibleRoutes = nextPinnedRouteKeys
    .map((key) => routeMap.get(key))
    .filter((item): item is RouteAccum => Boolean(item));
  const keptVisibleKeySet = new Set(keptVisibleRoutes.map((r) => r.key));

  const collapsedRouteIds = new Set<string>();
  const collapsedExitTemplates = new Map<string, Array<{ kind: WatershedExitKind; id: string; containerName?: string; wanId?: string; fallback: boolean }>>();
  let routes: WatershedRouteNode[] = [];

  if (hasRouteOverflow) {
    const kept = keptVisibleRoutes;
    const overflow = descendingRoutes.filter((r) => !keptVisibleKeySet.has(r.key));
    const otherRouteId = "route:other";

    const otherDevIds = new Set<string>();
    let otherDl = 0;
    let otherUl = 0;
    let otherMetric = 0;
    const otherTargets: Array<{ kind: WatershedExitKind; id: string; containerName?: string; wanId?: string; fallback: boolean }> = [];
    const seenExitIds = new Set<string>();

    for (const r of overflow) {
      collapsedRouteIds.add(r.id);
      otherDl += r.downloadBps;
      otherUl += r.uploadBps;
      otherMetric += r.metricValue;
      for (const d of r.deviceIds) otherDevIds.add(d);
      const resolved = resolveRouteExits(
        { flowId: r.flowId, isDefault: r.isDefault, isUnattributed: r.isUnattributed, routeLabel: r.routeLabel, exits: r.exits },
        snapshot,
        wanIds,
      );
      for (const target of resolved.targets) {
        if (!seenExitIds.has(target.id)) {
          seenExitIds.add(target.id);
          otherTargets.push({ ...target, fallback: resolved.fallback });
        }
      }
    }
    collapsedExitTemplates.set(otherRouteId, otherTargets);

    const mergedRibbons = new Map<string, WatershedRibbon>();
    for (const r of ribbons) {
      const targetRouteId = collapsedRouteIds.has(r.routeId) ? otherRouteId : r.routeId;
      const key = `${r.deviceId}->${targetRouteId}`;
      const existing = mergedRibbons.get(key);
      if (existing) {
        existing.downloadBps += r.downloadBps;
        existing.uploadBps += r.uploadBps;
        existing.totalBps += r.totalBps;
        existing.metricValue = (existing.metricValue ?? 0) + (r.metricValue ?? r.totalBps);
      } else {
        mergedRibbons.set(key, { ...r, id: key, routeId: targetRouteId });
      }
    }
    ribbons = Array.from(mergedRibbons.values());

    routes = [
      ...kept.map((item): WatershedRouteNode => ({
        id: item.id,
        flowId: item.flowId,
        isDefault: item.isDefault,
        isUnattributed: item.isUnattributed,
        routeLabel: item.routeLabel,
        downloadBps: item.downloadBps,
        uploadBps: item.uploadBps,
        totalBps: item.downloadBps + item.uploadBps,
        metricValue: item.metricValue,
        deviceCount: item.deviceIds.size,
        sampleDomain: item.sampleDomain,
        exitIds: [],
        colorKey: "slate",
      })),
      {
        id: otherRouteId,
        routeLabel: "",
        isOtherRoutes: true,
        otherRoutesCount: overflow.length,
        downloadBps: otherDl,
        uploadBps: otherUl,
        totalBps: otherDl + otherUl,
        metricValue: otherMetric,
        deviceCount: otherDevIds.size,
        sampleDomain: "",
        exitIds: [],
        colorKey: "slate",
      },
    ];
  } else {
    routes = keptVisibleRoutes.map((item): WatershedRouteNode => ({
      id: item.id,
      flowId: item.flowId,
      isDefault: item.isDefault,
      isUnattributed: item.isUnattributed,
      routeLabel: item.routeLabel,
      downloadBps: item.downloadBps,
      uploadBps: item.uploadBps,
      totalBps: item.downloadBps + item.uploadBps,
      metricValue: item.metricValue,
      deviceCount: item.deviceIds.size,
      sampleDomain: item.sampleDomain,
      exitIds: [],
      colorKey: "slate",
    }));
  }

  // Deterministic colors & ribbon painting.
  const routeColorById = assignStableRouteColors(routes);
  for (const route of routes) {
    route.colorKey = route.isOtherRoutes ? "slate" : (routeColorById.get(route.id) ?? "slate");
  }
  for (const ribbon of ribbons) {
    ribbon.colorKey = routeColorById.get(ribbon.routeId) ?? "slate";
  }
  for (const dev of devices) {
    let best: WatershedRibbon | null = null;
    for (const r of ribbons) {
      if (r.deviceId !== dev.id) continue;
      if (!best || (r.metricValue ?? r.totalBps) > (best.metricValue ?? best.totalBps)) best = r;
    }
    dev.primaryRouteId = best?.routeId ?? null;
    dev.colorKey = best?.colorKey ?? "slate";
  }

  // Align regular devices to the centered routes by barycenter so major devices converge near the center axis with minimal crossings.
  const orderedDevices = sortDevicesByRouteBarycenter(
    devices,
    routes,
    ribbons.map((r) => ({ ...r, totalBps: r.metricValue ?? r.totalBps })),
  );

  const totalFlowDownloadBps = orderedDevices.reduce((sum, d) => sum + d.downloadBps, 0);
  const totalFlowUploadBps = orderedDevices.reduce((sum, d) => sum + d.uploadBps, 0);
  const totalFlowValue = orderedDevices.reduce((sum, d) => sum + (d.metricValue ?? d.totalBps), 0);
  const mode: WatershedModel["mode"] = totalFlowValue > 0
    ? "active"
    : snapshot.kpis.tcpConnections === null
      ? "metricsOff"
      : "zero";

  // Align connected exits structurally to the stabilized center-weighted routes (useTrafficWeight: false guarantees zero live bounce).
  const { exits, exitEdges, exitById } = buildExitsForRoutes(
    routes,
    snapshot,
    flowCatalog,
    collapsedExitTemplates,
    maxIdleExits,
    { useTrafficWeight: false, wanRateOverrides: nextWanRates },
  );

  const attributionRows: TrafficAttributionRow[] = rawAttributions
    .map((entry) => {
      const resolved = resolveRouteExits(
        {
          flowId: entry.route.flowId,
          isDefault: entry.route.isDefault,
          isUnattributed: entry.route.isUnattributed,
          routeLabel: entry.route.routeLabel,
          exits: entry.route.exits,
        },
        snapshot,
        wanIds,
      );
      const exitCandidates = resolveExitCandidates(resolved.targets, exitById);
      const primaryExit = exitCandidates[0];
      const displayName = stripLanSuffix(entry.device.name);
      return {
        id: `${entry.device.entryId}::${entry.route.key}`,
        deviceId: entry.deviceNodeId,
        device: entry.device,
        deviceKind: entry.device.kind,
        deviceName: entry.device.name,
        deviceDisplayName: displayName,
        deviceIp: entry.device.ip ?? entry.device.ipv6,
        deviceUnnamed: Boolean(entry.device.isUnnamed || isBareIpAddress(displayName)),
        routeId: entry.route.id,
        flowId: entry.route.flowId,
        isDefault: entry.route.isDefault,
        isUnattributed: entry.route.isUnattributed,
        routeLabel: entry.route.routeLabel,
        routeColorKey: routeColorById.get(entry.route.id) ?? "slate",
        sampleDomain: entry.route.sampleDomain,
        exitId: primaryExit?.id ?? null,
        exitKind: primaryExit?.kind ?? null,
        exitName: primaryExit?.name ?? "",
        exitDisplayName: primaryExit?.displayName ?? "",
        exitWanLink: primaryExit?.wanLink,
        exits: exitCandidates,
        download: entry.downloadBps,
        upload: entry.uploadBps,
        metricValue: entry.metricValue,
        sharePct: totalFlowValue > 0 ? Math.round((entry.metricValue / totalFlowValue) * 100) : 0,
        connectCount: null,
      };
    })
    .sort((a, b) => b.metricValue - a.metricValue || a.id.localeCompare(b.id));

  const idleDeviceCount = Math.max(topStep.result.idleDeviceCount, subFloorCount);
  const model: WatershedModel = {
    mode,
    unitMode: "bps",
    direction,
    stableSlots: true,
    idleDeviceCount,
    isOnboardingSingleRoute: snapshot.needsInitialSetup && routes.length <= 1,
    devices: orderedDevices,
    routes,
    exits,
    ribbons,
    exitEdges,
    totalFlowBps: totalFlowDownloadBps + totalFlowUploadBps,
    totalFlowDownloadBps,
    totalFlowUploadBps,
    totalFlowValue,
  };

  const view: TrafficFlowView = {
    unitMode: "bps",
    direction,
    model,
    attributionRows,
    totalDownload: totalDownloadBps ?? totalFlowDownloadBps,
    totalUpload: totalUploadBps ?? totalFlowUploadBps,
    totalMetricValue: selectMetricValue(
      totalDownloadBps ?? totalFlowDownloadBps,
      totalUploadBps ?? totalFlowUploadBps,
      direction,
    ),
    totalConnectCount: null,
    collapsedDeviceIds,
    collapsedRouteIds,
  };

  const state: LiveTrafficSmootherState = {
    resetKey,
    lastAtMs: atMs,
    lastSnapshot: snapshot,
    lastDirection: direction,
    lastMaxIdleExits: maxIdleExits,
    totalDownloadBps,
    totalUploadBps,
    wanRates: nextWanRates,
    deviceShares: nextDeviceShares,
    topDevicesState: topStep.state,
    pinnedRouteKeys: nextPinnedRouteKeys,
    centerAnchorRouteKey: nextCenterAnchorKey,
    routeChallengerKey: nextRouteChallengerKey,
    routeChallengerStreak: nextRouteChallengerStreak,
    lastRouteOrderAtMs: nextLastRouteOrderAtMs,
    view,
  };

  return { state, view };
}
