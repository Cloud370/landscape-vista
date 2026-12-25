import type {
  ApiFlowConfig,
  EnrolledDevice,
  LanDeviceView,
  LanNetworkChoice,
} from "@landscape-router/types/api/schemas/index.ts";
import {
  extractFlowExits,
  isBareIpAddress,
  normalizeIp,
  normalizeMac,
  resolveLanDeviceIdentity,
} from "./flow-identity.ts";
import {
  sampleDomainForRoute,
  type DeviceKind,
  type OverviewSnapshot,
  type RouteExitTarget,
  type TopDeviceSummary,
} from "./overview.ts";
import type { TrafficExitCandidate } from "./traffic-flow-types.ts";
import {
  formatContainerDisplayNames,
  orderExitsStably,
  resolveRouteExits,
  stripLanSuffix,
  type WatershedExitEdge,
  type WatershedExitKind,
  type WatershedExitNode,
  type WatershedRouteNode,
} from "./watershed.ts";

export interface CatalogDevice {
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

export interface ResolvedFlowMeta {
  flowId: number;
  isDefault: boolean;
  blocked?: boolean;
  routeLabel: string;
  exits?: RouteExitTarget[];
  sampleDomain: string;
  enabled: boolean;
}

export function collectWanIps(snapshot: OverviewSnapshot): Set<string> {
  const ips = new Set<string>();
  for (const link of snapshot.wanLinks) {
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

export function resolveCatalogDevices(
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
    for (const dev of [...snapshot.topDevices, ...(snapshot.liveSilentDevices ?? [])]) {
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

export function buildFlowCatalog(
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
      const exits = extractFlowExits(flow.flow_targets);
      const blocked = !isDefault && flow.flow_targets != null && !exits?.length;
      catalog.set(flow.flow_id, {
        flowId: flow.flow_id,
        isDefault,
        ...(blocked ? { blocked: true, exits: [] } : { exits }),
        routeLabel,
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
        ...(route.blocked ? { blocked: true, exits: [] } : { exits: route.exits }),
        routeLabel: cleanLabel,
        sampleDomain: lookupSampleDomain(route.flowId, route.routeLabel),
        enabled: true,
      });
    } else {
      if (route.blocked && !prev.exits?.length) {
        prev.blocked = true;
        prev.exits = [];
      } else if (!prev.exits?.length && route.exits?.length) {
        prev.exits = route.exits;
      }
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

export function buildExitsForRoutes(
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
                blocked: Boolean(route.blocked || meta?.blocked),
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

export function resolveExitCandidates(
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
