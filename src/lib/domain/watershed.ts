import { isDefaultFlow, isIpv4Address, type FlowColorKey } from "./flow-identity.ts";
import {
  sampleDomainForRoute,
  type DeviceKind,
  type DeviceRouteShare,
  type LinkHealthState,
  type OverviewSnapshot,
  type RouteExitTarget,
  type RouteTraffic,
  type TopDeviceSummary,
  type WanLinkSummary,
} from "./overview.ts";

export { isIpv4Address };
export type WatershedFlowColorKey = FlowColorKey;
export type TrafficDirection = "total" | "download" | "upload";
export type TrafficUnitMode = "bps" | "bytes";
export type TrafficSourceKind = "lan" | "router" | "external" | "unidentified";

const FLOW_COLOR_KEYS: readonly Exclude<WatershedFlowColorKey, "slate">[] = [
  "0",
  "1",
  "2",
  "3",
  "4",
];

const WAN_ROLE_ORDER: Record<WanLinkSummary["role"], number> = {
  primary: 0,
  backup: 1,
  secondary: 2,
};

export interface WatershedDeviceNode {
  id: string;
  entryId: string | null;
  device: TopDeviceSummary | null;
  sourceKind?: TrafficSourceKind;
  kind: DeviceKind | "other";
  name: string;
  displayName: string;
  otherCount?: number;
  downloadBps: number;
  uploadBps: number;
  totalBps: number;
  metricValue?: number;
  connectCount?: number;
  primaryRouteId: string | null;
  colorKey: WatershedFlowColorKey;
}

export interface WatershedRouteNode {
  id: string;
  flowId?: number;
  isDefault?: boolean;
  isUnattributed?: boolean;
  blocked?: boolean;
  routeLabel: string;
  isOtherRoutes?: boolean;
  otherRoutesCount?: number;
  downloadBps: number;
  uploadBps: number;
  totalBps: number;
  metricValue?: number;
  connectCount?: number;
  deviceCount: number;
  sampleDomain: string;
  exitIds: string[];
  colorKey: WatershedFlowColorKey;
}

export type WatershedExitKind = "wan" | "container" | "default" | "idle-group";

export interface WatershedExitNode {
  id: string;
  kind: WatershedExitKind;
  name: string;
  displayName: string;
  wanLink?: WanLinkSummary;
  containerName?: string;
  otherCount?: number;
  collapsedExits?: WatershedExitNode[];
  downloadBps: number | null;
  uploadBps: number | null;
  state: LinkHealthState | "configured";
  latencyMs: number | null;
  packetLossPct: number | null;
}

export interface WatershedRibbon {
  id: string;
  deviceId: string;
  routeId: string;
  downloadBps: number;
  uploadBps: number;
  totalBps: number;
  metricValue?: number;
  connectCount?: number;
  colorKey: WatershedFlowColorKey;
}

export interface WatershedExitEdge {
  id: string;
  routeId: string;
  exitId: string;
  kind: WatershedExitKind;
  isFallbackDefault: boolean;
}

export interface WatershedModel {
  mode: "active" | "zero" | "metricsOff";
  unitMode?: TrafficUnitMode;
  direction?: TrafficDirection;
  stableSlots?: boolean;
  idleDeviceCount?: number;
  isOnboardingSingleRoute: boolean;
  devices: WatershedDeviceNode[];
  routes: WatershedRouteNode[];
  exits: WatershedExitNode[];
  ribbons: WatershedRibbon[];
  exitEdges: WatershedExitEdge[];
  totalFlowBps: number;
  totalFlowDownloadBps: number;
  totalFlowUploadBps: number;
  totalFlowValue?: number;
  totalConnectCount?: number;
}

interface PositionedSlot {
  id: string;
  y: number;
  h: number;
  centerY: number;
}

interface PositionedRibbon {
  ribbon: WatershedRibbon;
  srcY0: number;
  srcY1: number;
  dstY0: number;
  dstY1: number;
  thickness: number;
}

interface PositionedExitLine {
  edge: WatershedExitEdge;
  srcY: number;
  dstY: number;
  strokeWidth: number;
  isDashed: boolean;
}

interface WatershedGeometry {
  height: number;
  deviceSlots: Map<string, PositionedSlot>;
  routeSlots: Map<string, PositionedSlot>;
  exitSlots: Map<string, PositionedSlot>;
  deviceBarHeights: Map<string, number>;
  routeRailHeights: Map<string, number>;
  ribbons: PositionedRibbon[];
  exitLines: PositionedExitLine[];
}

/** Strips a trailing `.lan` mDNS/DHCP suffix (case-insensitive) while keeping hostnames intact. */
export function stripLanSuffix(name: string): string {
  const trimmed = name.trim();
  return /^.+\.lan$/i.test(trimmed) ? trimmed.slice(0, -4) : trimmed;
}

/**
 * Strips a shared segment-delimited prefix across multiple container names
 * (e.g. `landscape-hk-01`, `landscape-jp-02` -> `hk-01`, `jp-02`), while preserving
 * short prefixes that would leave bare numeric suffixes.
 */
export function stripCommonContainerPrefix(names: readonly string[]): Map<string, string> {
  const unique = Array.from(new Set(names.filter((n) => n.length > 0)));
  const result = new Map<string, string>();
  for (const name of unique) result.set(name, name);
  if (unique.length < 2) return result;

  let prefix = unique[0]!;
  for (let i = 1; i < unique.length; i++) {
    const candidate = unique[i]!;
    let match = 0;
    const limit = Math.min(prefix.length, candidate.length);
    while (match < limit && prefix[match] === candidate[match]) match++;
    prefix = prefix.slice(0, match);
    if (!prefix) break;
  }

  // Snap back to the last natural segment boundary (`-`, `_`, `.`, `/`).
  const delimMatch = /^(.*[-_./])/.exec(prefix);
  const segPrefix = delimMatch?.[1] ?? "";
  if (segPrefix.length < 4) return result;

  const stripped = unique.map((name) => name.slice(segPrefix.length));
  if (stripped.some((part) => part.length < 2 || /^\d+$/.test(part))) {
    return result;
  }

  for (let i = 0; i < unique.length; i++) {
    result.set(unique[i]!, stripped[i]!);
  }
  return result;
}

/** Middle-truncates long identifiers (such as container names) while preserving head and tail context. */
export function middleEllipsis(text: string, maxLen = 18): string {
  if (text.length <= maxLen || maxLen < 5) return text;
  const tailLen = Math.max(4, Math.min(7, Math.floor((maxLen - 1) * 0.38)));
  const headLen = maxLen - 1 - tailLen;
  return `${text.slice(0, headLen)}\u2026${text.slice(text.length - tailLen)}`;
}

/** Strips shared prefixes across multiple containers and applies middle ellipsis to overlong names. */
export function formatContainerDisplayNames(names: readonly string[], maxLen = 18): Map<string, string> {
  const stripped = stripCommonContainerPrefix(names);
  const formatted = new Map<string, string>();
  for (const [original, clean] of stripped) {
    formatted.set(original, middleEllipsis(clean, maxLen));
  }
  return formatted;
}

/**
 * Reorders items sorted descending by weight `[r0, r1, r2, ...]` so the largest item `r0`
 * anchors the vertical center axis and smaller items fan out symmetrically above and below:
 * - 1 -> [r0]
 * - 2 -> [r0, r1]
 * - 3 -> [r1, r0, r2]
 * - 4 -> [r2, r0, r1, r3]
 * - 5 -> [r3, r1, r0, r2, r4]
 * - 6 -> [r4, r2, r0, r1, r3, r5]
 */
export function centerOutwardOrder<T>(descending: readonly T[]): T[] {
  const n = descending.length;
  if (n <= 2) return [...descending];
  const out: T[] = [descending[0]!];
  const startAbove = n % 2 === 1;
  for (let i = 1; i < n; i++) {
    const placeAbove = startAbove ? i % 2 === 1 : i % 2 === 0;
    if (placeAbove) out.unshift(descending[i]!);
    else out.push(descending[i]!);
  }
  return out;
}

/**
 * Applies center-outward ordering to regular routes while keeping any collapsed
 * "other k flows" remainder anchored at the bottom.
 */
export function orderRoutesCenterOutward<R extends { isOtherRoutes?: boolean }>(descendingRoutes: readonly R[]): R[] {
  const regular = descendingRoutes.filter((r) => !r.isOtherRoutes);
  const folded = descendingRoutes.filter((r) => r.isOtherRoutes);
  return [...centerOutwardOrder(regular), ...folded];
}

/**
 * Orders regular devices by the traffic-weighted barycenter of their connected routes
 * to minimize ribbon crossings. Devices sharing the exact same barycenter (cluster >= 3)
 * fan out center-outward so large devices sit near the middle rather than bunching at top.
 * Aggregated `other` device rows stay anchored at the bottom.
 */
export function sortDevicesByRouteBarycenter<
  D extends { id: string; kind: DeviceKind | "other"; totalBps: number; sourceKind?: TrafficSourceKind },
  R extends { id: string },
  E extends { deviceId: string; routeId: string; totalBps: number },
>(devices: readonly D[], routes: readonly R[], ribbons: readonly E[]): D[] {
  const routePos = new Map(routes.map((route, idx) => [route.id, idx]));
  const devicePos = new Map(devices.map((dev, idx) => [dev.id, idx]));

  const barycenter = new Map<string, number>();
  for (const dev of devices) {
    let weighted = 0;
    let weightSum = 0;
    for (const r of ribbons) {
      if (r.deviceId !== dev.id) continue;
      const pos = routePos.get(r.routeId);
      if (pos === undefined) continue;
      weighted += pos * r.totalBps;
      weightSum += r.totalBps;
    }
    barycenter.set(dev.id, weightSum > 0 ? weighted / weightSum : routes.length);
  }

  const isNonLan = (d: D) =>
    d.sourceKind === "router" || d.sourceKind === "external" || d.sourceKind === "unidentified";
  const regular = devices.filter((d) => d.kind !== "other" && !isNonLan(d));
  const nonLan = devices.filter((d) => d.kind !== "other" && isNonLan(d));
  const others = devices.filter((d) => d.kind === "other");

  regular.sort((a, b) => {
    const ba = barycenter.get(a.id) ?? 0;
    const bb = barycenter.get(b.id) ?? 0;
    if (Math.abs(ba - bb) > 1e-9) return ba - bb;
    if (b.totalBps !== a.totalBps) return b.totalBps - a.totalBps;
    return (devicePos.get(a.id) ?? 0) - (devicePos.get(b.id) ?? 0);
  });

  // Within clusters of >= 3 devices sharing the exact same barycenter, arrange center-outward.
  const balanced: D[] = [];
  let i = 0;
  while (i < regular.length) {
    const baseBary = barycenter.get(regular[i]!.id) ?? 0;
    let j = i + 1;
    while (j < regular.length && Math.abs((barycenter.get(regular[j]!.id) ?? 0) - baseBary) <= 1e-9) {
      j++;
    }
    const cluster = regular.slice(i, j);
    if (cluster.length >= 3) {
      balanced.push(...centerOutwardOrder(cluster));
    } else {
      balanced.push(...cluster);
    }
    i = j;
  }

  nonLan.sort((a, b) => {
    const rank = (d: D) => (d.sourceKind === "router" ? 0 : d.sourceKind === "external" ? 1 : 2);
    const rd = rank(a) - rank(b);
    if (rd !== 0) return rd;
    if (b.totalBps !== a.totalBps) return b.totalBps - a.totalBps;
    return (devicePos.get(a.id) ?? 0) - (devicePos.get(b.id) ?? 0);
  });

  return [...balanced, ...nonLan, ...others];
}

function shareKey(flowId: number | undefined, routeLabel: string, isUnattributed?: boolean) {
  if (isUnattributed) return "unattributed";
  return flowId !== undefined ? `flow:${flowId}` : `label:${routeLabel}`;
}

export function nodeMetric(item: { totalBps: number; metricValue?: number }): number {
  return item.metricValue ?? item.totalBps;
}

function isNeutralDefaultRoute(route: {
  flowId?: number;
  isDefault?: boolean;
  isUnattributed?: boolean;
  blocked?: boolean;
  routeLabel: string;
  isOtherRoutes?: boolean;
}): boolean {
  return Boolean(
    route.isOtherRoutes
    || route.isUnattributed
    || route.blocked
    || isDefaultFlow(route),
  );
}

/**
 * Assigns deterministic mineral blue-cyan hues to routes based on stable config identity
 * (ascending flowId, then label) so flow hues never swap when switching windows or directions.
 * Default / Direct / collapsed remainder flows stay neutral slate.
 */
export function assignStableRouteColors(routes: readonly WatershedRouteNode[]): Map<string, WatershedFlowColorKey> {
  const colorById = new Map<string, WatershedFlowColorKey>();
  const uniqueRoutes = Array.from(new Map(routes.map((r) => [r.id, r])).values());
  const nonNeutral = uniqueRoutes
    .filter((r) => !isNeutralDefaultRoute(r))
    .sort((a, b) => {
      if (a.flowId !== undefined && b.flowId !== undefined && a.flowId !== b.flowId) {
        return a.flowId - b.flowId;
      }
      if (a.flowId !== undefined && b.flowId === undefined) return -1;
      if (a.flowId === undefined && b.flowId !== undefined) return 1;
      return a.routeLabel.localeCompare(b.routeLabel) || a.id.localeCompare(b.id);
    });
  for (let i = 0; i < nonNeutral.length; i++) {
    colorById.set(nonNeutral[i]!.id, FLOW_COLOR_KEYS[i % FLOW_COLOR_KEYS.length]!);
  }
  for (const route of uniqueRoutes) {
    if (!colorById.has(route.id)) colorById.set(route.id, "slate");
  }
  return colorById;
}

export function resolveRouteExits(
  route: { flowId?: number; isDefault?: boolean; isUnattributed?: boolean; blocked?: boolean; routeLabel: string; exits?: RouteExitTarget[] },
  snapshot: OverviewSnapshot,
  wanIds: Set<string>,
): { targets: Array<{ kind: WatershedExitKind; id: string; containerName?: string; wanId?: string }>; fallback: boolean } {
  if (route.isUnattributed || route.blocked) {
    return { targets: [], fallback: false };
  }
  const configuredWans = snapshot.wanLinks.filter((link) => link.state !== "unconfigured");
  const mapTargets = (raw: RouteExitTarget[]) => {
    const out: Array<{ kind: WatershedExitKind; id: string; containerName?: string; wanId?: string }> = [];
    for (const target of raw) {
      if (target.kind === "netns") {
        out.push({ kind: "container", id: `container:${target.id}`, containerName: target.id });
      } else if (wanIds.has(target.id)) {
        out.push({ kind: "wan", id: `wan:${target.id}`, wanId: target.id });
      }
    }
    return out;
  };

  // 1. Live flow_targets reported directly from Landscape flows
  if (route.exits?.length) {
    const mapped = mapTargets(route.exits);
    if (mapped.length) return { targets: mapped, fallback: false };
  }

  // 2. Policy lookup (skip for capture snapshots where tracePolicies hold demo examples)
  if (!snapshot.capture) {
    const matched = snapshot.tracePolicies.find((policy) =>
      route.flowId !== undefined
        ? policy.flowId === route.flowId
        : (policy.flowName !== null && policy.flowName === route.routeLabel),
    );
    if (matched?.exits.length) {
      const mapped = mapTargets(matched.exits);
      if (mapped.length) return { targets: mapped, fallback: false };
    }
  }

  // 3. Implicit default flow (strictly numeric flow 0 when flowId is present; name fallback only when ID absent)
  if (isDefaultFlow(route) && !snapshot.capture) {
    const defaultWans = configuredWans.filter((link) => link.defaultRoute);
    const chosen = defaultWans.length
      ? defaultWans
      : configuredWans.filter((link) => link.role === "primary");
    const finalChosen = chosen.length ? chosen : configuredWans.slice(0, 1);
    if (finalChosen.length) {
      return {
        targets: finalChosen.map((link) => ({ kind: "wan", id: `wan:${link.id}`, wanId: link.id })),
        fallback: false,
      };
    }
  }

  // 4. Honest fallback when the configured exit is not recorded in this snapshot
  return { targets: [{ kind: "default", id: "exit:default" }], fallback: true };
}

/**
 * Orders exits cleanly and stably:
 * - Connected exits align to the vertical indices of their feeding (already center-weighted &
 *   stabilized) routes so the heaviest main trunk runs straight through the center with minimal
 *   crossings. In live mode (`useTrafficWeight: false`), alignment uses purely structural route
 *   index so exits never bounce between polls; ties break by config/identity order.
 * - Unconnected alert WANs (offline/degraded) sit below connected exits in role/config order.
 * - Unconnected idle exits sit at bottom in role/config order (folded if > maxIdleExits).
 */
export function orderExitsStably(
  exitMap: ReadonlyMap<string, WatershedExitNode>,
  exitEdges: readonly WatershedExitEdge[],
  wanConfigIndex: ReadonlyMap<string, number>,
  maxIdleExits: number,
  options?: {
    routes?: readonly WatershedRouteNode[];
    useTrafficWeight?: boolean;
  },
): WatershedExitNode[] {
  const connectedIds = new Set(exitEdges.map((edge) => edge.exitId));
  const routes = options?.routes;
  const useTrafficWeight = options?.useTrafficWeight ?? false;

  const routeAnchor = new Map<string, number>();
  if (routes?.length) {
    const routeIndex = new Map(routes.map((route, idx) => [route.id, idx]));
    const routeWeight = new Map(
      routes.map((route) => [route.id, useTrafficWeight ? Math.max(1, nodeMetric(route)) : 1]),
    );
    const incomingByExit = new Map<string, Array<{ idx: number; w: number }>>();
    for (const edge of exitEdges) {
      const idx = routeIndex.get(edge.routeId);
      if (idx === undefined) continue;
      const list = incomingByExit.get(edge.exitId) ?? [];
      list.push({ idx, w: routeWeight.get(edge.routeId) ?? 1 });
      incomingByExit.set(edge.exitId, list);
    }
    for (const [exitId, list] of incomingByExit) {
      const wSum = list.reduce((s, item) => s + item.w, 0);
      const mean = wSum > 0 ? list.reduce((s, item) => s + item.idx * item.w, 0) / wSum : 0;
      routeAnchor.set(exitId, mean);
    }
  }

  const compareConfigIdentity = (a: WatershedExitNode, b: WatershedExitNode): number => {
    const kindRank = (e: WatershedExitNode) =>
      e.kind === "container" ? 0 : e.kind === "wan" ? 1 : 2;
    const kr = kindRank(a) - kindRank(b);
    if (kr !== 0) return kr;
    if (a.kind === "container" && b.kind === "container") {
      return (a.containerName ?? a.name).localeCompare(b.containerName ?? b.name);
    }
    if (a.kind === "wan" && b.kind === "wan" && a.wanLink && b.wanLink) {
      const roleDiff = WAN_ROLE_ORDER[a.wanLink.role] - WAN_ROLE_ORDER[b.wanLink.role];
      if (roleDiff !== 0) return roleDiff;
      const idxA = wanConfigIndex.get(a.wanLink.id) ?? Number.MAX_SAFE_INTEGER;
      const idxB = wanConfigIndex.get(b.wanLink.id) ?? Number.MAX_SAFE_INTEGER;
      if (idxA !== idxB) return idxA - idxB;
      return a.wanLink.id.localeCompare(b.wanLink.id);
    }
    return a.id.localeCompare(b.id);
  };

  const connectedExits: WatershedExitNode[] = [];
  const alertUnconnectedExits: WatershedExitNode[] = [];
  const idleExits: WatershedExitNode[] = [];

  for (const exit of exitMap.values()) {
    if (connectedIds.has(exit.id)) {
      connectedExits.push(exit);
    } else if (exit.state === "offline" || exit.state === "degraded") {
      alertUnconnectedExits.push(exit);
    } else {
      idleExits.push(exit);
    }
  }

  connectedExits.sort((a, b) => {
    const anchorA = routeAnchor.get(a.id);
    const anchorB = routeAnchor.get(b.id);
    if (anchorA !== undefined && anchorB !== undefined && Math.abs(anchorA - anchorB) > 1e-9) {
      return anchorA - anchorB;
    }
    return compareConfigIdentity(a, b);
  });
  alertUnconnectedExits.sort(compareConfigIdentity);
  idleExits.sort(compareConfigIdentity);

  const foldedIdleExits: WatershedExitNode[] =
    idleExits.length > maxIdleExits
      ? [
          {
            id: "exit:idle-group",
            kind: "idle-group",
            name: "",
            displayName: "",
            otherCount: idleExits.length,
            collapsedExits: idleExits,
            downloadBps: null,
            uploadBps: null,
            state: "configured",
            latencyMs: null,
            packetLossPct: null,
          },
        ]
      : idleExits;

  return [...connectedExits, ...alertUnconnectedExits, ...foldedIdleExits];
}

function deviceShares(device: TopDeviceSummary): DeviceRouteShare[] {
  if (device.routeShares !== undefined) {
    const positive = device.routeShares.filter((share) => share.downloadBps + share.uploadBps > 0);
    if (positive.length > 0) return positive;
    if (device.downloadBps + device.uploadBps > 0) {
      return [{ isUnattributed: true, routeLabel: "", downloadBps: device.downloadBps, uploadBps: device.uploadBps }];
    }
    return [];
  }
  if (device.downloadBps + device.uploadBps <= 0) return [];
  if (!device.routeLabel.trim()) {
    return [{ isUnattributed: true, routeLabel: "", downloadBps: device.downloadBps, uploadBps: device.uploadBps }];
  }
  return [{ routeLabel: device.routeLabel, downloadBps: device.downloadBps, uploadBps: device.uploadBps }];
}

export function buildWatershedModel(
  snapshot: OverviewSnapshot,
  options: { maxDevices?: number; maxRoutes?: number; maxIdleExits?: number } = {},
): WatershedModel {
  const maxDeviceRows = Math.max(2, options.maxDevices ?? 6);
  const maxRouteRows = Math.max(2, options.maxRoutes ?? 6);
  const maxIdleExits = Math.max(0, options.maxIdleExits ?? 2);

  const activeDevices = snapshot.topDevices
    .filter((device) => device.online && device.downloadBps + device.uploadBps > 0)
    .sort((a, b) => (b.downloadBps + b.uploadBps) - (a.downloadBps + a.uploadBps));

  const configuredWans = snapshot.wanLinks.filter((link) => link.state !== "unconfigured");
  const wanById = new Map(configuredWans.map((link) => [link.id, link]));
  const wanConfigIndex = new Map(configuredWans.map((link, idx) => [link.id, idx]));
  const wanIds = new Set(wanById.keys());

  const routeSourceMap = new Map<string, RouteTraffic>();
  for (const route of snapshot.capture?.routes ?? snapshot.routes ?? []) {
    routeSourceMap.set(shareKey(route.flowId, route.routeLabel, route.isUnattributed), route);
  }

  // Check whether capture snapshot carries residual devices beyond activeDevices
  const captureHasResidual = Boolean(
    snapshot.capture?.routes.some((route) => route.deviceCount > activeDevices.length),
  );
  const needsOtherRow = activeDevices.length > maxDeviceRows
    || (captureHasResidual && activeDevices.length >= maxDeviceRows);
  const directLimit = needsOtherRow ? maxDeviceRows - 1 : maxDeviceRows;

  let devices: WatershedDeviceNode[] = [];
  let ribbons: WatershedRibbon[] = [];
  const routeBuckets = new Map<string, {
    id: string;
    key: string;
    flowId?: number;
    isDefault?: boolean;
    isUnattributed?: boolean;
    blocked?: boolean;
    routeLabel: string;
    downloadBps: number;
    uploadBps: number;
    deviceIds: Set<string>;
    exits?: RouteExitTarget[];
  }>();

  const addRibbon = (deviceId: string, share: DeviceRouteShare) => {
    const totalBps = share.downloadBps + share.uploadBps;
    if (totalBps <= 0) return;
    const rKey = shareKey(share.flowId, share.routeLabel, share.isUnattributed);
    const source = routeSourceMap.get(rKey)
      ?? (share.flowId === undefined && !share.isUnattributed
        ? Array.from(routeSourceMap.values()).find((item) => !item.isUnattributed && item.routeLabel === share.routeLabel)
        : undefined);
    const bucketKey = source ? shareKey(source.flowId, source.routeLabel, source.isUnattributed) : rKey;
    const routeId = `route:${bucketKey}`;
    const resolvedFlowId = share.isUnattributed ? undefined : (share.flowId ?? source?.flowId);
    const bucket = routeBuckets.get(bucketKey) ?? {
      id: routeId,
      key: bucketKey,
      flowId: resolvedFlowId,
      isDefault: !share.isUnattributed && isDefaultFlow({
        flowId: resolvedFlowId,
        isDefault: share.isDefault ?? source?.isDefault,
        routeLabel: source?.routeLabel ?? share.routeLabel,
      }),
      isUnattributed: Boolean(share.isUnattributed || source?.isUnattributed),
      blocked: Boolean(!share.isUnattributed && source?.blocked),
      routeLabel: share.isUnattributed ? "" : (source?.routeLabel ?? share.routeLabel),
      downloadBps: 0,
      uploadBps: 0,
      deviceIds: new Set<string>(),
      exits: share.isUnattributed || source?.blocked ? [] : source?.exits,
    };
    bucket.downloadBps += share.downloadBps;
    bucket.uploadBps += share.uploadBps;
    bucket.deviceIds.add(deviceId);
    routeBuckets.set(bucketKey, bucket);

    const existing = ribbons.find((item) => item.deviceId === deviceId && item.routeId === routeId);
    if (existing) {
      existing.downloadBps += share.downloadBps;
      existing.uploadBps += share.uploadBps;
      existing.totalBps += totalBps;
    } else {
      ribbons.push({
        id: `${deviceId}->${routeId}`,
        deviceId,
        routeId,
        downloadBps: share.downloadBps,
        uploadBps: share.uploadBps,
        totalBps,
        colorKey: "slate",
      });
    }
  };

  const visibleDevices = activeDevices.slice(0, directLimit);
  const overflowDevices = activeDevices.slice(directLimit);

  for (const device of visibleDevices) {
    const shares = deviceShares(device);
    if (!shares.length) continue;
    const id = `dev:${device.entryId}`;
    const dl = shares.reduce((sum, item) => sum + item.downloadBps, 0);
    const ul = shares.reduce((sum, item) => sum + item.uploadBps, 0);
    devices.push({
      id,
      entryId: device.entryId,
      device,
      kind: device.kind,
      name: device.name,
      displayName: stripLanSuffix(device.name),
      downloadBps: dl,
      uploadBps: ul,
      totalBps: dl + ul,
      primaryRouteId: null,
      colorKey: "slate",
    });
    for (const share of shares) addRibbon(id, share);
  }

  let otherCount = overflowDevices.length;
  let otherDownloadBps = 0;
  let otherUploadBps = 0;
  const otherShares = new Map<string, DeviceRouteShare>();

  const accumulateOther = (share: DeviceRouteShare) => {
    const key = shareKey(share.flowId, share.routeLabel, share.isUnattributed);
    const current = otherShares.get(key) ?? {
      flowId: share.flowId,
      isDefault: share.isDefault,
      isUnattributed: share.isUnattributed,
      routeLabel: share.routeLabel,
      downloadBps: 0,
      uploadBps: 0,
    };
    current.downloadBps += share.downloadBps;
    current.uploadBps += share.uploadBps;
    otherShares.set(key, current);
    otherDownloadBps += share.downloadBps;
    otherUploadBps += share.uploadBps;
  };

  for (const device of overflowDevices) {
    for (const share of deviceShares(device)) accumulateOther(share);
  }

  // Capture snapshots (e.g. `sample`) may record extra low-rate devices in capture.routes
  // beyond topDevices. Represent the exact residual honestly in the "other N" node.
  if (snapshot.capture?.routes.length) {
    let extraDevices = 0;
    for (const route of snapshot.capture.routes) {
      const key = shareKey(route.flowId, route.routeLabel);
      const existing = routeBuckets.get(key);
      const assignedDl = existing?.downloadBps ?? 0;
      const assignedUl = existing?.uploadBps ?? 0;
      const residualDl = Math.max(0, route.downloadBps - assignedDl);
      const residualUl = Math.max(0, route.uploadBps - assignedUl);
      const missingCount = Math.max(0, route.deviceCount - (existing?.deviceIds.size ?? 0));
      if (residualDl + residualUl > 0 && missingCount > 0) {
        extraDevices += missingCount;
        accumulateOther({
          flowId: route.flowId,
          routeLabel: route.routeLabel,
          downloadBps: residualDl,
          uploadBps: residualUl,
        });
      }
    }
    otherCount += extraDevices;
  }

  if (otherCount > 0 && otherDownloadBps + otherUploadBps > 0) {
    const otherId = "dev:other";
    devices.push({
      id: otherId,
      entryId: null,
      device: null,
      kind: "other",
      name: "",
      displayName: "",
      otherCount,
      downloadBps: otherDownloadBps,
      uploadBps: otherUploadBps,
      totalBps: otherDownloadBps + otherUploadBps,
      primaryRouteId: null,
      colorKey: "slate",
    });
    for (const share of otherShares.values()) addRibbon(otherId, share);
  }

  const totalFlowDownloadBps = devices.reduce((sum, item) => sum + item.downloadBps, 0);
  const totalFlowUploadBps = devices.reduce((sum, item) => sum + item.uploadBps, 0);
  const totalFlowBps = totalFlowDownloadBps + totalFlowUploadBps;
  const mode: WatershedModel["mode"] = totalFlowBps > 0
    ? "active"
    : snapshot.kpis.tcpConnections === null
      ? "metricsOff"
      : "zero";

  // Build route list sorted by total throughput descending.
  const rawRoutes = Array.from(routeBuckets.values())
    .map((bucket) => ({
      id: bucket.id,
      flowId: bucket.flowId,
      isDefault: bucket.isDefault,
      isUnattributed: bucket.isUnattributed,
      blocked: bucket.blocked,
      routeLabel: bucket.routeLabel,
      downloadBps: bucket.downloadBps,
      uploadBps: bucket.uploadBps,
      totalBps: bucket.downloadBps + bucket.uploadBps,
      deviceIds: bucket.deviceIds,
      deviceCount: snapshot.capture?.routes.find((r) => shareKey(r.flowId, r.routeLabel, r.isUnattributed) === bucket.key)?.deviceCount
        ?? bucket.deviceIds.size,
      sampleDomain: bucket.isUnattributed ? "" : sampleDomainForRoute(bucket.routeLabel, snapshot),
      exits: bucket.exits,
    }))
    .sort((a, b) => b.totalBps - a.totalBps);

  // Fold routes beyond maxRouteRows (default 6): keep top (maxRouteRows - 1) + "other k flows" (slate).
  let routes: WatershedRouteNode[] = [];
  const collapsedExitTemplates = new Map<string, Array<{ kind: WatershedExitKind; id: string; containerName?: string; wanId?: string; fallback: boolean }>>();

  if (mode !== "active") {
    const seen = new Set<string>();
    const configured: WatershedRouteNode[] = [];
    for (const policy of snapshot.tracePolicies) {
      if (policy.blocked || !policy.flowName || seen.has(policy.flowName)) continue;
      seen.add(policy.flowName);
      configured.push({
        id: `route:cfg:${policy.flowName}`,
        flowId: policy.flowId,
        routeLabel: policy.flowName,
        downloadBps: 0,
        uploadBps: 0,
        totalBps: 0,
        deviceCount: 0,
        sampleDomain: policy.domains[0] ?? "",
        exitIds: [],
        colorKey: "slate",
      });
    }
    routes = configured.slice(0, maxRouteRows);
  } else if (rawRoutes.length > maxRouteRows) {
    const kept = rawRoutes.slice(0, maxRouteRows - 1);
    const overflow = rawRoutes.slice(maxRouteRows - 1);
    const overflowIds = new Set(overflow.map((r) => r.id));
    const otherRouteId = "route:other";

    const otherDeviceIds = new Set<string>();
    let otherDl = 0;
    let otherUl = 0;
    const otherResolvedTargets: Array<{ kind: WatershedExitKind; id: string; containerName?: string; wanId?: string; fallback: boolean }> = [];
    const seenOtherExitIds = new Set<string>();

    for (const item of overflow) {
      otherDl += item.downloadBps;
      otherUl += item.uploadBps;
      for (const dId of item.deviceIds) otherDeviceIds.add(dId);
      const resolved = resolveRouteExits(item, snapshot, wanIds);
      for (const target of resolved.targets) {
        if (!seenOtherExitIds.has(target.id)) {
          seenOtherExitIds.add(target.id);
          otherResolvedTargets.push({ ...target, fallback: resolved.fallback });
        }
      }
    }
    collapsedExitTemplates.set(otherRouteId, otherResolvedTargets);

    // Re-aggregate ribbons pointing into overflow routes into `route:other`.
    const mergedRibbons = new Map<string, WatershedRibbon>();
    for (const r of ribbons) {
      const targetRouteId = overflowIds.has(r.routeId) ? otherRouteId : r.routeId;
      const key = `${r.deviceId}->${targetRouteId}`;
      const existing = mergedRibbons.get(key);
      if (existing) {
        existing.downloadBps += r.downloadBps;
        existing.uploadBps += r.uploadBps;
        existing.totalBps += r.totalBps;
      } else {
        mergedRibbons.set(key, {
          id: key,
          deviceId: r.deviceId,
          routeId: targetRouteId,
          downloadBps: r.downloadBps,
          uploadBps: r.uploadBps,
          totalBps: r.totalBps,
          colorKey: "slate",
        });
      }
    }
    ribbons = Array.from(mergedRibbons.values());

    routes = [
      ...kept.map((item): WatershedRouteNode => ({
        id: item.id,
        flowId: item.flowId,
        isDefault: item.isDefault,
        isUnattributed: item.isUnattributed,
        ...(item.blocked ? { blocked: true } : {}),
        routeLabel: item.routeLabel,
        downloadBps: item.downloadBps,
        uploadBps: item.uploadBps,
        totalBps: item.totalBps,
        deviceCount: item.deviceCount,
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
        deviceCount: otherDeviceIds.size,
        sampleDomain: "",
        exitIds: [],
        colorKey: "slate",
      },
    ];
  } else {
    routes = rawRoutes.map((item): WatershedRouteNode => ({
      id: item.id,
      flowId: item.flowId,
      isDefault: item.isDefault,
      isUnattributed: item.isUnattributed,
      ...(item.blocked ? { blocked: true } : {}),
      routeLabel: item.routeLabel,
      downloadBps: item.downloadBps,
      uploadBps: item.uploadBps,
      totalBps: item.totalBps,
      deviceCount: item.deviceCount,
      sampleDomain: item.sampleDomain,
      exitIds: [],
      colorKey: "slate",
    }));
  }

  // Arrange regular routes center-outward (heaviest centered, smaller flanking symmetrically, folded at bottom).
  routes = orderRoutesCenterOutward(routes);

  // Assign deterministic mineral blue-cyan classification colors; Direct / Default / collapsed flows stay slate.
  const routeColorById = assignStableRouteColors(routes);
  for (const route of routes) {
    route.colorKey = routeColorById.get(route.id) ?? "slate";
  }

  // Paint ribbons by destination flow color and assign each device its primary flow color.
  for (const ribbon of ribbons) {
    ribbon.colorKey = routeColorById.get(ribbon.routeId) ?? "slate";
  }
  for (const dev of devices) {
    let bestRoute: WatershedRibbon | null = null;
    for (const r of ribbons) {
      if (r.deviceId !== dev.id) continue;
      if (!bestRoute || r.totalBps > bestRoute.totalBps) bestRoute = r;
    }
    dev.primaryRouteId = bestRoute?.routeId ?? null;
    dev.colorKey = bestRoute?.colorKey ?? "slate";
  }

  // Order devices by traffic-weighted barycenter of their centered routes to minimize crossings.
  devices = sortDevicesByRouteBarycenter(devices, routes, ribbons);

  // Resolve exits and edges (strictly excluding state === "unconfigured" physical ports).
  const exitMap = new Map<string, WatershedExitNode>();
  for (const link of configuredWans) {
    exitMap.set(`wan:${link.id}`, {
      id: `wan:${link.id}`,
      kind: "wan",
      name: link.name,
      displayName: link.name,
      wanLink: link,
      downloadBps: link.downloadBps,
      uploadBps: link.uploadBps,
      state: link.state,
      latencyMs: link.latencyMs,
      packetLossPct: link.packetLossPct,
    });
  }

  const exitEdges: WatershedExitEdge[] = [];
  for (const route of routes) {
    const targets: Array<{ kind: WatershedExitKind; id: string; containerName?: string; wanId?: string; fallback: boolean }> =
      route.isOtherRoutes
        ? (collapsedExitTemplates.get(route.id) ?? [{ kind: "default", id: "exit:default", fallback: true }])
        : (() => {
            const source = routeSourceMap.get(shareKey(route.flowId, route.routeLabel, route.isUnattributed));
            const resolved = resolveRouteExits(
              {
                flowId: route.flowId,
                isDefault: route.isDefault,
                isUnattributed: route.isUnattributed,
                blocked: route.blocked || source?.blocked,
                routeLabel: route.routeLabel,
                exits: source?.exits,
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

  // Apply shared-prefix stripping + middle ellipsis to container exit display names.
  const containerNodes = Array.from(exitMap.values()).filter((e) => e.kind === "container" && e.containerName);
  if (containerNodes.length > 0) {
    const formattedNames = formatContainerDisplayNames(containerNodes.map((e) => e.containerName!));
    for (const node of containerNodes) {
      node.displayName = formattedNames.get(node.containerName!) ?? node.name;
    }
  }

  const exits = orderExitsStably(exitMap, exitEdges, wanConfigIndex, maxIdleExits, {
    routes,
    useTrafficWeight: true,
  });
  const isOnboardingSingleRoute = snapshot.needsInitialSetup && routes.length <= 1;

  return {
    mode,
    unitMode: "bps",
    direction: "total",
    isOnboardingSingleRoute,
    devices,
    routes,
    exits,
    ribbons,
    exitEdges,
    totalFlowBps,
    totalFlowDownloadBps,
    totalFlowUploadBps,
    totalFlowValue: totalFlowBps,
  };
}

const MIN_DIAGRAM_H = 176;
const STABLE_LIVE_MIN_H = 284;
const DEVICE_ROW_H = 44;
const DEVICE_GAP = 4;
const DEVICE_BAR_MIN = 4;
const DEVICE_BAR_MAX = 34;

const ROUTE_ROW_H = 52;
const ROUTE_GAP = 4;
const ROUTE_MAX_EVEN_GAP = 16;
const ROUTE_RAIL_MIN = 6;
const ROUTE_RAIL_MULTI_MAX = 44;
const ROUTE_RAIL_SINGLE_MAX = 88;

const EXIT_ROW_H = 52;
const EXIT_GAP = 6;
const EXIT_MAX_EVEN_GAP = 18;

const RIBBON_MIN_H = 2.4;
const RIBBON_SEAM = 0.8;

/**
 * Evenly distributes fixed-height rows centered inside `totalHeight` with a bounded gap.
 * Positions depend ONLY on item count and diagram height, never on instantaneous traffic weights.
 */
function layoutColumnEvenly(
  ids: readonly string[],
  rowH: number,
  minGap: number,
  maxGap: number,
  totalHeight: number,
): Map<string, PositionedSlot> {
  const result = new Map<string, PositionedSlot>();
  const count = ids.length;
  if (count === 0) return result;
  const gap = count > 1
    ? Math.max(minGap, Math.min(maxGap, Math.floor((totalHeight - count * rowH) / (count + 1))))
    : minGap;
  const blockH = count * rowH + Math.max(0, count - 1) * gap;
  let y = Math.max(0, (totalHeight - blockH) / 2);
  for (const id of ids) {
    const roundedY = Math.round(y * 10) / 10;
    result.set(id, { id, y: roundedY, h: rowH, centerY: roundedY + rowH / 2 });
    y += rowH + gap;
  }
  return result;
}

function exitStrokeWidth(routeVal: number, maxRouteVal: number, isFallback: boolean): { strokeWidth: number; isDashed: boolean } {
  if (routeVal <= 0) return { strokeWidth: 1.2, isDashed: true };
  if (isFallback) return { strokeWidth: 1.5, isDashed: true };
  if (maxRouteVal <= 0) return { strokeWidth: 1.5, isDashed: false };
  const logVal = Math.log10(Math.max(1, routeVal));
  const logMax = Math.log10(Math.max(10, maxRouteVal));
  const logMin = Math.max(0, logMax - 3);
  const t = Math.max(0, Math.min(1, (logVal - logMin) / Math.max(1, logMax - logMin)));
  return { strokeWidth: Math.round((1.5 + t * 2.0) * 10) / 10, isDashed: false };
}

export function computeWatershedGeometry(
  model: WatershedModel,
  options?: { minHeight?: number },
): WatershedGeometry {
  const deviceSlots = new Map<string, PositionedSlot>();
  const routeSlots = new Map<string, PositionedSlot>();
  const exitSlots = new Map<string, PositionedSlot>();
  const deviceBarHeights = new Map<string, number>();
  const routeRailHeights = new Map<string, number>();

  const minFloorH = options?.minHeight ?? (model.stableSlots ? STABLE_LIVE_MIN_H : MIN_DIAGRAM_H);
  const routeTotal = model.routes.length * ROUTE_ROW_H + Math.max(0, model.routes.length - 1) * ROUTE_GAP;
  const exitTotal = model.exits.length * EXIT_ROW_H + Math.max(0, model.exits.length - 1) * EXIT_GAP;

  if (model.mode !== "active") {
    const height = Math.ceil(Math.max(minFloorH, exitTotal, routeTotal));

    const placedExits = layoutColumnEvenly(
      model.exits.map((e) => e.id),
      EXIT_ROW_H,
      EXIT_GAP,
      EXIT_MAX_EVEN_GAP,
      height,
    );
    for (const [k, v] of placedExits) exitSlots.set(k, v);

    const placedRoutes = layoutColumnEvenly(
      model.routes.map((r) => r.id),
      ROUTE_ROW_H,
      ROUTE_GAP,
      ROUTE_MAX_EVEN_GAP,
      height,
    );
    for (const [k, v] of placedRoutes) routeSlots.set(k, v);
    for (const route of model.routes) {
      routeRailHeights.set(route.id, 16);
    }

    const exitLines: PositionedExitLine[] = model.exitEdges.flatMap((edge) => {
      const src = routeSlots.get(edge.routeId);
      const dst = exitSlots.get(edge.exitId);
      return src && dst ? [{ edge, srcY: src.centerY, dstY: dst.centerY, strokeWidth: 1.2, isDashed: true }] : [];
    });

    return { height, deviceSlots, routeSlots, exitSlots, deviceBarHeights, routeRailHeights, ribbons: [], exitLines };
  }

  const devTotal = model.devices.length * DEVICE_ROW_H + Math.max(0, model.devices.length - 1) * DEVICE_GAP;
  const height = Math.ceil(Math.max(minFloorH, devTotal, routeTotal, exitTotal));

  const routeOrder = new Map(model.routes.map((r, i) => [r.id, i]));
  const deviceOrder = new Map(model.devices.map((d, i) => [d.id, i]));
  const routeValueById = new Map(model.routes.map((r) => [r.id, nodeMetric(r)]));

  const ribbonsByDevice = new Map<string, WatershedRibbon[]>();
  const ribbonsByRoute = new Map<string, WatershedRibbon[]>();
  for (const r of model.ribbons) {
    const dList = ribbonsByDevice.get(r.deviceId) ?? [];
    dList.push(r);
    ribbonsByDevice.set(r.deviceId, dList);
    const rList = ribbonsByRoute.get(r.routeId) ?? [];
    rList.push(r);
    ribbonsByRoute.set(r.routeId, rList);
  }
  for (const list of ribbonsByDevice.values()) {
    list.sort((a, b) => (routeOrder.get(a.routeId) ?? 0) - (routeOrder.get(b.routeId) ?? 0));
  }
  for (const list of ribbonsByRoute.values()) {
    list.sort((a, b) => (deviceOrder.get(a.deviceId) ?? 0) - (deviceOrder.get(b.deviceId) ?? 0));
  }

  // Choose a single px/unit scale so ribbon bands match both device 3px bars and flow 6px rails.
  const maxDeviceVal = Math.max(1, ...model.devices.map((d) => nodeMetric(d)));
  const maxRouteVal = Math.max(1, ...model.routes.map((r) => nodeMetric(r)));
  const maxRouteRailH = model.routes.length === 1
    ? Math.min(ROUTE_RAIL_SINGLE_MAX, height - 32)
    : ROUTE_RAIL_MULTI_MAX;
  const pxPerUnit = Math.min(DEVICE_BAR_MAX / maxDeviceVal, maxRouteRailH / maxRouteVal);

  const thicknessByRibbon = new Map<string, number>();
  for (const r of model.ribbons) {
    const t = Math.max(RIBBON_MIN_H, nodeMetric(r) * pxPerUnit);
    thicknessByRibbon.set(r.id, Math.round(t * 10) / 10);
  }

  // Devices stack cleanly centered vertically inside diagram height, every row fixed 44px.
  let dy = (height - devTotal) / 2;
  for (const d of model.devices) {
    const y = Math.round(dy * 10) / 10;
    deviceSlots.set(d.id, { id: d.id, y, h: DEVICE_ROW_H, centerY: y + DEVICE_ROW_H / 2 });
    dy += DEVICE_ROW_H + DEVICE_GAP;
  }

  // Routes sit on stable even grid slots so flow labels never bounce vertically across polls.
  const placedRoutes = layoutColumnEvenly(
    model.routes.map((r) => r.id),
    ROUTE_ROW_H,
    ROUTE_GAP,
    ROUTE_MAX_EVEN_GAP,
    height,
  );
  for (const [k, v] of placedRoutes) routeSlots.set(k, v);

  // Exits ALWAYS sit on stable even grid slots centered in diagram height, never shifting with traffic.
  const placedExits = layoutColumnEvenly(
    model.exits.map((e) => e.id),
    EXIT_ROW_H,
    EXIT_GAP,
    EXIT_MAX_EVEN_GAP,
    height,
  );
  for (const [k, v] of placedExits) exitSlots.set(k, v);

  // Compute source spans (anchored to device 3px bar) and destination spans (anchored to flow 6px rail).
  const srcSpans = new Map<string, { y0: number; y1: number }>();
  for (const dev of model.devices) {
    const slot = deviceSlots.get(dev.id);
    const list = ribbonsByDevice.get(dev.id) ?? [];
    if (!slot) continue;
    const rawSum = list.reduce((s, r) => s + (thicknessByRibbon.get(r.id) ?? RIBBON_MIN_H), 0);
    const seamTotal = Math.max(0, list.length - 1) * RIBBON_SEAM;
    const compress = rawSum + seamTotal > DEVICE_BAR_MAX && rawSum > 0
      ? (DEVICE_BAR_MAX - seamTotal) / rawSum
      : 1;
    const stackH = rawSum * compress + seamTotal;
    deviceBarHeights.set(
      dev.id,
      Math.round(Math.max(DEVICE_BAR_MIN, Math.min(DEVICE_BAR_MAX, stackH)) * 10) / 10,
    );
    let cursor = slot.centerY - stackH / 2;
    for (const r of list) {
      const h = (thicknessByRibbon.get(r.id) ?? RIBBON_MIN_H) * compress;
      srcSpans.set(r.id, { y0: cursor, y1: cursor + h });
      cursor += h + RIBBON_SEAM;
    }
  }

  const dstSpans = new Map<string, { y0: number; y1: number }>();
  for (const route of model.routes) {
    const slot = routeSlots.get(route.id);
    const list = ribbonsByRoute.get(route.id) ?? [];
    if (!slot) continue;
    if (nodeMetric(route) <= 0 || list.length === 0) {
      routeRailHeights.set(route.id, 16);
      continue;
    }
    const rawSum = list.reduce((s, r) => s + (thicknessByRibbon.get(r.id) ?? RIBBON_MIN_H), 0);
    const seamTotal = Math.max(0, list.length - 1) * RIBBON_SEAM;
    const compress = rawSum + seamTotal > maxRouteRailH && rawSum > 0
      ? (maxRouteRailH - seamTotal) / rawSum
      : 1;
    const stackH = rawSum * compress + seamTotal;
    routeRailHeights.set(
      route.id,
      Math.round(Math.max(ROUTE_RAIL_MIN, Math.min(maxRouteRailH, stackH)) * 10) / 10,
    );
    let cursor = slot.centerY - stackH / 2;
    for (const r of list) {
      const h = (thicknessByRibbon.get(r.id) ?? RIBBON_MIN_H) * compress;
      dstSpans.set(r.id, { y0: cursor, y1: cursor + h });
      cursor += h + RIBBON_SEAM;
    }
  }

  const positionedRibbons: PositionedRibbon[] = model.ribbons.flatMap((ribbon) => {
    const src = srcSpans.get(ribbon.id);
    const dst = dstSpans.get(ribbon.id);
    if (!src || !dst) return [];
    const thickness = Math.max(src.y1 - src.y0, dst.y1 - dst.y0);
    return [{
      ribbon,
      srcY0: src.y0,
      srcY1: src.y1,
      dstY0: dst.y0,
      dstY1: dst.y1,
      thickness,
    }];
  });

  const exitLines: PositionedExitLine[] = model.exitEdges.flatMap((edge) => {
    const src = routeSlots.get(edge.routeId);
    const dst = exitSlots.get(edge.exitId);
    if (!src || !dst) return [];
    const rVal = routeValueById.get(edge.routeId) ?? 0;
    const { strokeWidth, isDashed } = exitStrokeWidth(rVal, maxRouteVal, edge.isFallbackDefault);
    return [{ edge, srcY: src.centerY, dstY: dst.centerY, strokeWidth, isDashed }];
  });

  return {
    height,
    deviceSlots,
    routeSlots,
    exitSlots,
    deviceBarHeights,
    routeRailHeights,
    ribbons: positionedRibbons,
    exitLines,
  };
}
