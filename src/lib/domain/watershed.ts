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

export type WatershedFlowColorKey = "0" | "1" | "2" | "3" | "4" | "slate";

const FLOW_COLOR_KEYS: readonly Exclude<WatershedFlowColorKey, "slate">[] = [
  "0",
  "1",
  "2",
  "3",
  "4",
];

export interface WatershedDeviceNode {
  id: string;
  entryId: string | null;
  device: TopDeviceSummary | null;
  kind: DeviceKind | "other";
  name: string;
  displayName: string;
  otherCount?: number;
  downloadBps: number;
  uploadBps: number;
  totalBps: number;
  primaryRouteId: string | null;
  colorKey: WatershedFlowColorKey;
}

export interface WatershedRouteNode {
  id: string;
  flowId?: number;
  routeLabel: string;
  isOtherRoutes?: boolean;
  otherRoutesCount?: number;
  downloadBps: number;
  uploadBps: number;
  totalBps: number;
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
  isOnboardingSingleRoute: boolean;
  devices: WatershedDeviceNode[];
  routes: WatershedRouteNode[];
  exits: WatershedExitNode[];
  ribbons: WatershedRibbon[];
  exitEdges: WatershedExitEdge[];
  totalFlowBps: number;
  totalFlowDownloadBps: number;
  totalFlowUploadBps: number;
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

/** Returns true when a display name is a raw IPv4 address. */
export function isIpv4Address(name: string): boolean {
  return /^(?:\d{1,3}\.){3}\d{1,3}$/.test(name.trim());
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
 * Orders regular devices by the traffic-weighted barycenter of their connected routes
 * (breaking ties by total throughput descending) to minimize ribbon crossings.
 * Aggregated `other` device rows stay anchored at the bottom.
 */
export function sortDevicesByRouteBarycenter<
  D extends { id: string; kind: DeviceKind | "other"; totalBps: number },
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

  return [...devices].sort((a, b) => {
    const aOther = a.kind === "other";
    const bOther = b.kind === "other";
    if (aOther !== bOther) return aOther ? 1 : -1;
    const ba = barycenter.get(a.id) ?? 0;
    const bb = barycenter.get(b.id) ?? 0;
    if (Math.abs(ba - bb) > 1e-9) return ba - bb;
    if (b.totalBps !== a.totalBps) return b.totalBps - a.totalBps;
    return (devicePos.get(a.id) ?? 0) - (devicePos.get(b.id) ?? 0);
  });
}

function shareKey(flowId: number | undefined, routeLabel: string) {
  return flowId !== undefined ? `flow:${flowId}` : `label:${routeLabel}`;
}

function isNeutralDefaultRoute(route: { flowId?: number; routeLabel: string; isOtherRoutes?: boolean }): boolean {
  return Boolean(
    route.isOtherRoutes
    || route.flowId === 0
    || route.routeLabel === "Default"
    || route.routeLabel === "Direct",
  );
}

function deviceShares(device: TopDeviceSummary): DeviceRouteShare[] {
  if (device.routeShares?.length) {
    return device.routeShares.filter((share) => share.downloadBps + share.uploadBps > 0);
  }
  if (device.downloadBps + device.uploadBps <= 0) return [];
  return [{ routeLabel: device.routeLabel, downloadBps: device.downloadBps, uploadBps: device.uploadBps }];
}

function resolveRouteExits(
  route: { flowId?: number; routeLabel: string; exits?: RouteExitTarget[] },
  snapshot: OverviewSnapshot,
  wanIds: Set<string>,
): { targets: Array<{ kind: WatershedExitKind; id: string; containerName?: string; wanId?: string }>; fallback: boolean } {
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
      (route.flowId !== undefined && policy.flowId === route.flowId)
      || (policy.flowName !== null && policy.flowName === route.routeLabel),
    );
    if (matched?.exits.length) {
      const mapped = mapTargets(matched.exits);
      if (mapped.length) return { targets: mapped, fallback: false };
    }
  }

  // 3. Implicit default flow (flow 0 / Direct / Default) maps to default-route or primary WAN
  const isDefaultName = route.flowId === 0 || route.routeLabel === "Default" || route.routeLabel === "Direct";
  if (isDefaultName && !snapshot.capture) {
    const defaultWans = snapshot.wanLinks.filter((link) => link.defaultRoute);
    const chosen = defaultWans.length
      ? defaultWans
      : snapshot.wanLinks.filter((link) => link.role === "primary");
    if (chosen.length) {
      return {
        targets: chosen.map((link) => ({ kind: "wan", id: `wan:${link.id}`, wanId: link.id })),
        fallback: false,
      };
    }
  }

  // 4. Honest fallback when the configured exit is not recorded in this snapshot
  return { targets: [{ kind: "default", id: "exit:default" }], fallback: true };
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

  const wanById = new Map(snapshot.wanLinks.map((link) => [link.id, link]));
  const wanIds = new Set(wanById.keys());

  const routeSourceMap = new Map<string, RouteTraffic>();
  for (const route of snapshot.capture?.routes ?? snapshot.routes ?? []) {
    routeSourceMap.set(shareKey(route.flowId, route.routeLabel), route);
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
    flowId?: number;
    routeLabel: string;
    downloadBps: number;
    uploadBps: number;
    deviceIds: Set<string>;
    exits?: RouteExitTarget[];
  }>();

  const addRibbon = (deviceId: string, share: DeviceRouteShare) => {
    const totalBps = share.downloadBps + share.uploadBps;
    if (totalBps <= 0) return;
    const rKey = shareKey(share.flowId, share.routeLabel);
    const source = routeSourceMap.get(rKey)
      ?? Array.from(routeSourceMap.values()).find((item) => item.routeLabel === share.routeLabel);
    const bucketKey = source ? shareKey(source.flowId, source.routeLabel) : rKey;
    const routeId = `route:${bucketKey}`;
    const bucket = routeBuckets.get(bucketKey) ?? {
      id: routeId,
      flowId: share.flowId ?? source?.flowId,
      routeLabel: source?.routeLabel ?? share.routeLabel,
      downloadBps: 0,
      uploadBps: 0,
      deviceIds: new Set<string>(),
      exits: source?.exits,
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
    const key = shareKey(share.flowId, share.routeLabel);
    const current = otherShares.get(key) ?? {
      flowId: share.flowId,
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
      routeLabel: bucket.routeLabel,
      downloadBps: bucket.downloadBps,
      uploadBps: bucket.uploadBps,
      totalBps: bucket.downloadBps + bucket.uploadBps,
      deviceIds: bucket.deviceIds,
      deviceCount: snapshot.capture?.routes.find((r) => r.routeLabel === bucket.routeLabel)?.deviceCount
        ?? bucket.deviceIds.size,
      sampleDomain: sampleDomainForRoute(bucket.routeLabel, snapshot),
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

  // Assign mineral blue-cyan classification colors; Direct / Default / collapsed flows stay slate.
  let colorCursor = 0;
  const routeColorById = new Map<string, WatershedFlowColorKey>();
  for (const route of routes) {
    const colorKey: WatershedFlowColorKey = isNeutralDefaultRoute(route)
      ? "slate"
      : FLOW_COLOR_KEYS[colorCursor++ % FLOW_COLOR_KEYS.length]!;
    route.colorKey = colorKey;
    routeColorById.set(route.id, colorKey);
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

  // Order devices by traffic-weighted barycenter of their connected routes to minimize crossings.
  devices = sortDevicesByRouteBarycenter(devices, routes, ribbons);

  // Resolve exits and edges.
  const exitMap = new Map<string, WatershedExitNode>();
  for (const link of snapshot.wanLinks) {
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
            const source = routeSourceMap.get(shareKey(route.flowId, route.routeLabel));
            const resolved = resolveRouteExits(
              { flowId: route.flowId, routeLabel: route.routeLabel, exits: source?.exits },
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

  // Order connected exits by traffic-weighted incoming route barycenter; place unconnected exits at bottom.
  const routeIndex = new Map(routes.map((route, idx) => [route.id, idx]));
  const routeBps = new Map(routes.map((route) => [route.id, Math.max(1, route.totalBps)]));
  const exitIncoming = new Map<string, Array<{ idx: number; weight: number }>>();
  for (const edge of exitEdges) {
    const idx = routeIndex.get(edge.routeId);
    if (idx === undefined) continue;
    const list = exitIncoming.get(edge.exitId) ?? [];
    list.push({ idx, weight: routeBps.get(edge.routeId) ?? 1 });
    exitIncoming.set(edge.exitId, list);
  }

  const connectedExits: WatershedExitNode[] = [];
  const alertUnconnectedExits: WatershedExitNode[] = [];
  const idleExits: WatershedExitNode[] = [];

  for (const exit of exitMap.values()) {
    if (exitIncoming.has(exit.id)) {
      connectedExits.push(exit);
    } else if (exit.state === "offline" || exit.state === "degraded") {
      alertUnconnectedExits.push(exit);
    } else {
      idleExits.push(exit);
    }
  }

  connectedExits.sort((a, b) => {
    const incA = exitIncoming.get(a.id) ?? [];
    const incB = exitIncoming.get(b.id) ?? [];
    const weightA = incA.reduce((s, v) => s + v.weight, 0);
    const weightB = incB.reduce((s, v) => s + v.weight, 0);
    const meanA = weightA > 0 ? incA.reduce((s, v) => s + v.idx * v.weight, 0) / weightA : 0;
    const meanB = weightB > 0 ? incB.reduce((s, v) => s + v.idx * v.weight, 0) / weightB : 0;
    if (Math.abs(meanA - meanB) > 1e-9) return meanA - meanB;
    return 0;
  });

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

  const exits = [...connectedExits, ...alertUnconnectedExits, ...foldedIdleExits];
  const isOnboardingSingleRoute = snapshot.needsInitialSetup && routes.length <= 1;

  return {
    mode,
    isOnboardingSingleRoute,
    devices,
    routes,
    exits,
    ribbons,
    exitEdges,
    totalFlowBps,
    totalFlowDownloadBps,
    totalFlowUploadBps,
  };
}

const MIN_DIAGRAM_H = 176;
const DEVICE_ROW_H = 44;
const DEVICE_GAP = 4;
const DEVICE_BAR_MIN = 4;
const DEVICE_BAR_MAX = 34;

const ROUTE_ROW_H = 52;
const ROUTE_GAP = 2;
const ROUTE_RAIL_MIN = 6;
const ROUTE_RAIL_MULTI_MAX = 44;
const ROUTE_RAIL_SINGLE_MAX = 88;

const EXIT_ROW_H = 52;
const EXIT_GAP = 4;

const RIBBON_MIN_H = 2.4;
const RIBBON_SEAM = 0.8;

function layoutColumnWithTargets(
  items: Array<{ id: string; h: number; targetCenter: number }>,
  gap: number,
  totalHeight: number,
): Map<string, PositionedSlot> {
  const result = new Map<string, PositionedSlot>();
  const first = items[0];
  if (!first) return result;
  const placed = items.map((item) => ({
    ...item,
    y: item.targetCenter - item.h / 2,
  }));

  // Top-down collision avoidance
  const head = placed[0]!;
  head.y = Math.max(0, Math.min(totalHeight - head.h, head.y));
  for (let i = 1; i < placed.length; i++) {
    const prev = placed[i - 1]!;
    const curr = placed[i]!;
    curr.y = Math.max(curr.y, prev.y + prev.h + gap);
  }

  // Bottom-up pull back inside totalHeight
  const tail = placed[placed.length - 1]!;
  if (tail.y + tail.h > totalHeight) {
    tail.y = totalHeight - tail.h;
    for (let i = placed.length - 2; i >= 0; i--) {
      const next = placed[i + 1]!;
      const curr = placed[i]!;
      curr.y = Math.min(curr.y, next.y - gap - curr.h);
    }
  }

  // Final safety clamp if rounding caused negative head.y
  if (head.y < 0) {
    head.y = 0;
    for (let i = 1; i < placed.length; i++) {
      const prev = placed[i - 1]!;
      const curr = placed[i]!;
      curr.y = Math.max(curr.y, prev.y + prev.h + gap);
    }
  }

  for (const item of placed) {
    const y = Math.round(item.y * 10) / 10;
    result.set(item.id, { id: item.id, y, h: item.h, centerY: y + item.h / 2 });
  }
  return result;
}

function exitStrokeWidth(routeBps: number, maxRouteBps: number, isFallback: boolean): { strokeWidth: number; isDashed: boolean } {
  if (routeBps <= 0) return { strokeWidth: 1, isDashed: true };
  if (isFallback) return { strokeWidth: 1.5, isDashed: true };
  if (maxRouteBps <= 0) return { strokeWidth: 1.5, isDashed: false };
  const logVal = Math.log10(Math.max(1, routeBps));
  const logMax = Math.log10(Math.max(10, maxRouteBps));
  const logMin = Math.max(0, logMax - 3);
  const t = Math.max(0, Math.min(1, (logVal - logMin) / Math.max(1, logMax - logMin)));
  return { strokeWidth: Math.round((1.5 + t * 2.0) * 10) / 10, isDashed: false };
}

export function computeWatershedGeometry(model: WatershedModel): WatershedGeometry {
  const deviceSlots = new Map<string, PositionedSlot>();
  const routeSlots = new Map<string, PositionedSlot>();
  const exitSlots = new Map<string, PositionedSlot>();
  const deviceBarHeights = new Map<string, number>();
  const routeRailHeights = new Map<string, number>();

  if (model.mode !== "active") {
    const exitsTotal = model.exits.length * EXIT_ROW_H + Math.max(0, model.exits.length - 1) * EXIT_GAP;
    const routesTotal = model.routes.length * ROUTE_ROW_H + Math.max(0, model.routes.length - 1) * ROUTE_GAP;
    const height = Math.max(MIN_DIAGRAM_H, exitsTotal, routesTotal);

    let ey = (height - exitsTotal) / 2;
    for (const exit of model.exits) {
      exitSlots.set(exit.id, { id: exit.id, y: ey, h: EXIT_ROW_H, centerY: ey + EXIT_ROW_H / 2 });
      ey += EXIT_ROW_H + EXIT_GAP;
    }
    let ry = (height - routesTotal) / 2;
    for (const route of model.routes) {
      routeSlots.set(route.id, { id: route.id, y: ry, h: ROUTE_ROW_H, centerY: ry + ROUTE_ROW_H / 2 });
      routeRailHeights.set(route.id, 16);
      ry += ROUTE_ROW_H + ROUTE_GAP;
    }

    const exitLines: PositionedExitLine[] = model.exitEdges.flatMap((edge) => {
      const src = routeSlots.get(edge.routeId);
      const dst = exitSlots.get(edge.exitId);
      return src && dst ? [{ edge, srcY: src.centerY, dstY: dst.centerY, strokeWidth: 1, isDashed: true }] : [];
    });

    return { height, deviceSlots, routeSlots, exitSlots, deviceBarHeights, routeRailHeights, ribbons: [], exitLines };
  }

  const devTotal = model.devices.length * DEVICE_ROW_H + Math.max(0, model.devices.length - 1) * DEVICE_GAP;
  const routeTotal = model.routes.length * ROUTE_ROW_H + Math.max(0, model.routes.length - 1) * ROUTE_GAP;
  const exitTotal = model.exits.length * EXIT_ROW_H + Math.max(0, model.exits.length - 1) * EXIT_GAP;
  const height = Math.max(MIN_DIAGRAM_H, devTotal, routeTotal, exitTotal);

  const routeOrder = new Map(model.routes.map((r, i) => [r.id, i]));
  const deviceOrder = new Map(model.devices.map((d, i) => [d.id, i]));
  const routeBpsById = new Map(model.routes.map((r) => [r.id, r.totalBps]));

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

  // Choose a single px/bps scale so ribbon bands match both device 3px bars and flow 6px rails.
  const maxDeviceBps = Math.max(1, ...model.devices.map((d) => d.totalBps));
  const maxRouteBps = Math.max(1, ...model.routes.map((r) => r.totalBps));
  const maxRouteRailH = model.routes.length === 1
    ? Math.min(ROUTE_RAIL_SINGLE_MAX, height - 32)
    : ROUTE_RAIL_MULTI_MAX;
  const pxPerBps = Math.min(DEVICE_BAR_MAX / maxDeviceBps, maxRouteRailH / maxRouteBps);

  const thicknessByRibbon = new Map<string, number>();
  for (const r of model.ribbons) {
    const t = Math.max(RIBBON_MIN_H, r.totalBps * pxPerBps);
    thicknessByRibbon.set(r.id, Math.round(t * 10) / 10);
  }

  // Devices stack cleanly centered vertically inside diagram height, every row fixed 44px.
  let dy = (height - devTotal) / 2;
  for (const d of model.devices) {
    const y = Math.round(dy * 10) / 10;
    deviceSlots.set(d.id, { id: d.id, y, h: DEVICE_ROW_H, centerY: y + DEVICE_ROW_H / 2 });
    dy += DEVICE_ROW_H + DEVICE_GAP;
  }

  // Routes stack cleanly at fixed 52px rows, aligned toward traffic-weighted feeding devices.
  const routeTargets = model.routes.map((route) => {
    if (model.routes.length === 1) {
      return { id: route.id, h: ROUTE_ROW_H, targetCenter: height / 2 };
    }
    const incoming = ribbonsByRoute.get(route.id) ?? [];
    let weighted = 0;
    let weightSum = 0;
    for (const r of incoming) {
      const slot = deviceSlots.get(r.deviceId);
      if (!slot) continue;
      weighted += slot.centerY * r.totalBps;
      weightSum += r.totalBps;
    }
    return {
      id: route.id,
      h: ROUTE_ROW_H,
      targetCenter: weightSum > 0 ? weighted / weightSum : height / 2,
    };
  });
  const placedRoutes = layoutColumnWithTargets(routeTargets, ROUTE_GAP, height);
  for (const [k, v] of placedRoutes) routeSlots.set(k, v);

  // Exits stack at unified 52px rows; connected exits align to incoming routes, unconnected sit snugly below.
  let lastBottom = 0;
  const exitTargets = model.exits.map((exit) => {
    const incomingEdges = model.exitEdges.filter((edge) => edge.exitId === exit.id);
    let weighted = 0;
    let weightSum = 0;
    for (const edge of incomingEdges) {
      const center = routeSlots.get(edge.routeId)?.centerY;
      if (center === undefined) continue;
      const w = Math.max(1, routeBpsById.get(edge.routeId) ?? 1);
      weighted += center * w;
      weightSum += w;
    }
    const targetCenter = weightSum > 0
      ? weighted / weightSum
      : lastBottom > 0
        ? Math.min(height - EXIT_ROW_H / 2, lastBottom + EXIT_GAP + EXIT_ROW_H / 2)
        : height / 2;
    lastBottom = Math.max(lastBottom, targetCenter + EXIT_ROW_H / 2);
    return { id: exit.id, h: EXIT_ROW_H, targetCenter };
  });
  const placedExits = layoutColumnWithTargets(exitTargets, EXIT_GAP, height);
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
    if (route.totalBps <= 0 || list.length === 0) {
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
    const rBps = routeBpsById.get(edge.routeId) ?? 0;
    const { strokeWidth, isDashed } = exitStrokeWidth(rBps, maxRouteBps, edge.isFallbackDefault);
    return [{ edge, srcY: src.centerY, dstY: dst.centerY, strokeWidth, isDashed }];
  });

  return {
    height: Math.ceil(height),
    deviceSlots,
    routeSlots,
    exitSlots,
    deviceBarHeights,
    routeRailHeights,
    ribbons: positionedRibbons,
    exitLines,
  };
}
