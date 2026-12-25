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

export interface WatershedDeviceNode {
  id: string;
  entryId: string | null;
  device: TopDeviceSummary | null;
  kind: DeviceKind | "other";
  name: string;
  otherCount?: number;
  downloadBps: number;
  uploadBps: number;
  totalBps: number;
}

export interface WatershedRouteNode {
  id: string;
  flowId?: number;
  routeLabel: string;
  downloadBps: number;
  uploadBps: number;
  totalBps: number;
  deviceCount: number;
  sampleDomain: string;
  exitIds: string[];
}

export type WatershedExitKind = "wan" | "container" | "default";

export interface WatershedExitNode {
  id: string;
  kind: WatershedExitKind;
  name: string;
  wanLink?: WanLinkSummary;
  containerName?: string;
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
  dlSrcY1: number;
  dlDstY1: number;
  thickness: number;
}

interface PositionedExitLine {
  edge: WatershedExitEdge;
  srcY: number;
  dstY: number;
}

interface WatershedGeometry {
  height: number;
  deviceSlots: Map<string, PositionedSlot>;
  routeSlots: Map<string, PositionedSlot>;
  exitSlots: Map<string, PositionedSlot>;
  ribbons: PositionedRibbon[];
  exitLines: PositionedExitLine[];
}

function shareKey(flowId: number | undefined, routeLabel: string) {
  return flowId !== undefined ? `flow:${flowId}` : `label:${routeLabel}`;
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
  options: { maxDevices?: number } = {},
): WatershedModel {
  const maxDevices = options.maxDevices ?? 6;
  const activeDevices = snapshot.topDevices
    .filter((device) => device.online && device.downloadBps + device.uploadBps > 0)
    .sort((a, b) => (b.downloadBps + b.uploadBps) - (a.downloadBps + a.uploadBps));

  const wanById = new Map(snapshot.wanLinks.map((link) => [link.id, link]));
  const wanIds = new Set(wanById.keys());

  const routeSourceMap = new Map<string, RouteTraffic>();
  for (const route of snapshot.capture?.routes ?? snapshot.routes ?? []) {
    routeSourceMap.set(shareKey(route.flowId, route.routeLabel), route);
  }

  const devices: WatershedDeviceNode[] = [];
  const ribbons: WatershedRibbon[] = [];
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
      });
    }
  };

  const visibleDevices = activeDevices.slice(0, maxDevices);
  const overflowDevices = activeDevices.slice(maxDevices);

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
      downloadBps: dl,
      uploadBps: ul,
      totalBps: dl + ul,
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
      otherCount,
      downloadBps: otherDownloadBps,
      uploadBps: otherUploadBps,
      totalBps: otherDownloadBps + otherUploadBps,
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

  // Build route list; in zero/metricsOff mode, surface configured policy routes quietly (with 0 bps).
  let routes: WatershedRouteNode[] = Array.from(routeBuckets.values())
    .map((bucket) => ({
      id: bucket.id,
      flowId: bucket.flowId,
      routeLabel: bucket.routeLabel,
      downloadBps: bucket.downloadBps,
      uploadBps: bucket.uploadBps,
      totalBps: bucket.downloadBps + bucket.uploadBps,
      deviceCount: snapshot.capture?.routes.find((r) => r.routeLabel === bucket.routeLabel)?.deviceCount
        ?? bucket.deviceIds.size,
      sampleDomain: sampleDomainForRoute(bucket.routeLabel, snapshot),
      exitIds: [],
    }))
    .sort((a, b) => b.totalBps - a.totalBps);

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
      });
    }
    routes = configured;
  }

  // Resolve exits and edges
  const exitMap = new Map<string, WatershedExitNode>();
  for (const link of snapshot.wanLinks) {
    exitMap.set(`wan:${link.id}`, {
      id: `wan:${link.id}`,
      kind: "wan",
      name: link.name,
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
    const source = routeSourceMap.get(shareKey(route.flowId, route.routeLabel));
    const resolved = resolveRouteExits(
      { flowId: route.flowId, routeLabel: route.routeLabel, exits: source?.exits },
      snapshot,
      wanIds,
    );
    for (const target of resolved.targets) {
      if (!exitMap.has(target.id)) {
        if (target.kind === "container") {
          exitMap.set(target.id, {
            id: target.id,
            kind: "container",
            name: target.containerName ?? target.id,
            containerName: target.containerName,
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
        isFallbackDefault: resolved.fallback,
      });
    }
  }

  // Order exits by incoming route barycenter to minimize line crossings.
  // Unconnected WAN links follow cleanly in original order.
  const routeIndex = new Map(routes.map((route, idx) => [route.id, idx]));
  const exitIncoming = new Map<string, number[]>();
  for (const edge of exitEdges) {
    const idx = routeIndex.get(edge.routeId);
    if (idx === undefined) continue;
    const list = exitIncoming.get(edge.exitId) ?? [];
    list.push(idx);
    exitIncoming.set(edge.exitId, list);
  }
  const exits = Array.from(exitMap.values()).sort((a, b) => {
    const incA = exitIncoming.get(a.id);
    const incB = exitIncoming.get(b.id);
    const connectedA = Boolean(incA?.length);
    const connectedB = Boolean(incB?.length);
    if (connectedA !== connectedB) return connectedA ? -1 : 1;
    if (connectedA && connectedB) {
      const meanA = incA!.reduce((s, v) => s + v, 0) / incA!.length;
      const meanB = incB!.reduce((s, v) => s + v, 0) / incB!.length;
      if (meanA !== meanB) return meanA - meanB;
    }
    return 0;
  });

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

const DEVICE_MIN_H = 38;
const DEVICE_GAP = 4;
const ROUTE_MIN_H = 40;
const ROUTE_GAP = 7;
const WAN_EXIT_H = 50;
const COMPACT_EXIT_H = 34;
const EXIT_GAP = 6;
const RIBBON_MIN_H = 3.2;
const RIBBON_SEAM = 1;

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

export function computeWatershedGeometry(model: WatershedModel): WatershedGeometry {
  const deviceSlots = new Map<string, PositionedSlot>();
  const routeSlots = new Map<string, PositionedSlot>();
  const exitSlots = new Map<string, PositionedSlot>();

  if (model.mode !== "active") {
    const exitHeights = model.exits.map((exit) => ({
      id: exit.id,
      h: exit.kind === "wan" ? WAN_EXIT_H : COMPACT_EXIT_H,
    }));
    const routeHeights = model.routes.map((route) => ({ id: route.id, h: ROUTE_MIN_H }));
    const exitsTotal = exitHeights.reduce((s, item) => s + item.h, 0) + Math.max(0, exitHeights.length - 1) * EXIT_GAP;
    const routesTotal = routeHeights.reduce((s, item) => s + item.h, 0) + Math.max(0, routeHeights.length - 1) * ROUTE_GAP;
    const height = Math.max(120, exitsTotal, routesTotal);

    let y = (height - exitsTotal) / 2;
    for (const item of exitHeights) {
      exitSlots.set(item.id, { id: item.id, y, h: item.h, centerY: y + item.h / 2 });
      y += item.h + EXIT_GAP;
    }
    let ry = (height - routesTotal) / 2;
    for (const item of routeHeights) {
      routeSlots.set(item.id, { id: item.id, y: ry, h: item.h, centerY: ry + item.h / 2 });
      ry += item.h + ROUTE_GAP;
    }

    const exitLines: PositionedExitLine[] = model.exitEdges.flatMap((edge) => {
      const src = routeSlots.get(edge.routeId);
      const dst = exitSlots.get(edge.exitId);
      return src && dst ? [{ edge, srcY: src.centerY, dstY: dst.centerY }] : [];
    });

    return { height, deviceSlots, routeSlots, exitSlots, ribbons: [], exitLines };
  }

  // Scale ribbon thicknesses proportionally with a legible floor for tiny non-zero flows.
  const ribbonBudget = model.routes.length <= 1 ? 68 : Math.min(114, Math.max(76, model.routes.length * 28));
  const thicknessByRibbon = new Map<string, number>();
  const smallFloorTotal = model.ribbons.reduce((sum, r) => {
    const natural = (r.totalBps / model.totalFlowBps) * ribbonBudget;
    return natural < RIBBON_MIN_H ? sum + RIBBON_MIN_H : sum;
  }, 0);
  const largeBps = model.ribbons.reduce((sum, r) => {
    const natural = (r.totalBps / model.totalFlowBps) * ribbonBudget;
    return natural >= RIBBON_MIN_H ? sum + r.totalBps : sum;
  }, 0);
  const largeBudget = Math.max(24, ribbonBudget - smallFloorTotal);

  for (const r of model.ribbons) {
    const natural = (r.totalBps / model.totalFlowBps) * ribbonBudget;
    const h = natural < RIBBON_MIN_H
      ? RIBBON_MIN_H
      : Math.max(RIBBON_MIN_H, (r.totalBps / largeBps) * largeBudget);
    thicknessByRibbon.set(r.id, Math.round(h * 10) / 10);
  }

  const routeOrder = new Map(model.routes.map((r, i) => [r.id, i]));
  const deviceOrder = new Map(model.devices.map((d, i) => [d.id, i]));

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

  const stackHeight = (list: WatershedRibbon[] | undefined) => {
    if (!list?.length) return 0;
    return list.reduce((s, r) => s + (thicknessByRibbon.get(r.id) ?? RIBBON_MIN_H), 0)
      + Math.max(0, list.length - 1) * RIBBON_SEAM;
  };

  const deviceHeights = model.devices.map((d) => ({
    id: d.id,
    h: Math.max(DEVICE_MIN_H, Math.ceil(stackHeight(ribbonsByDevice.get(d.id)) + 10)),
  }));
  const routeHeights = model.routes.map((r) => ({
    id: r.id,
    h: Math.max(ROUTE_MIN_H, Math.ceil(stackHeight(ribbonsByRoute.get(r.id)) + 10)),
  }));
  const exitHeights = model.exits.map((e) => ({
    id: e.id,
    h: e.kind === "wan" ? WAN_EXIT_H : COMPACT_EXIT_H,
  }));

  const devTotal = deviceHeights.reduce((s, x) => s + x.h, 0) + Math.max(0, deviceHeights.length - 1) * DEVICE_GAP;
  const routeTotal = routeHeights.reduce((s, x) => s + x.h, 0) + Math.max(0, routeHeights.length - 1) * ROUTE_GAP;
  const exitTotal = exitHeights.reduce((s, x) => s + x.h, 0) + Math.max(0, exitHeights.length - 1) * EXIT_GAP;
  const height = Math.max(devTotal, routeTotal, exitTotal, 132);

  // Devices stack smoothly centered vertically inside height
  let dy = (height - devTotal) / 2;
  for (const item of deviceHeights) {
    const y = Math.round(dy * 10) / 10;
    deviceSlots.set(item.id, { id: item.id, y, h: item.h, centerY: y + item.h / 2 });
    dy += item.h + DEVICE_GAP;
  }

  // Routes align toward the traffic-weighted average center of their feeding devices
  const routeTargets = routeHeights.map((item) => {
    const incoming = ribbonsByRoute.get(item.id) ?? [];
    let weighted = 0;
    let weightSum = 0;
    for (const r of incoming) {
      const slot = deviceSlots.get(r.deviceId);
      if (!slot) continue;
      weighted += slot.centerY * r.totalBps;
      weightSum += r.totalBps;
    }
    return {
      ...item,
      targetCenter: weightSum > 0 ? weighted / weightSum : height / 2,
    };
  });
  const placedRoutes = layoutColumnWithTargets(routeTargets, ROUTE_GAP, height);
  for (const [k, v] of placedRoutes) routeSlots.set(k, v);

  // Exits align toward the average center of their connected routes;
  // unconnected WANs stack cleanly just below connected exits rather than dropping into a gap.
  let lastTarget = 0;
  const exitTargets = exitHeights.map((item) => {
    const incomingEdges = model.exitEdges.filter((edge) => edge.exitId === item.id);
    const centers = incomingEdges
      .map((edge) => routeSlots.get(edge.routeId)?.centerY)
      .filter((v): v is number => v !== undefined);
    const targetCenter = centers.length
      ? centers.reduce((s, v) => s + v, 0) / centers.length
      : lastTarget > 0
        ? Math.min(height - item.h / 2, lastTarget + item.h / 2 + EXIT_GAP * 2)
        : Math.min(height - item.h / 2, height / 2);
    lastTarget = targetCenter + item.h / 2;
    return { ...item, targetCenter };
  });
  const placedExits = layoutColumnWithTargets(exitTargets, EXIT_GAP, height);
  for (const [k, v] of placedExits) exitSlots.set(k, v);

  // Anchor ribbon endpoints cleanly centered within each device slot and route slot
  const srcSpans = new Map<string, { y0: number; y1: number }>();
  for (const [deviceId, list] of ribbonsByDevice) {
    const slot = deviceSlots.get(deviceId);
    if (!slot) continue;
    let cursor = slot.centerY - stackHeight(list) / 2;
    for (const r of list) {
      const h = thicknessByRibbon.get(r.id) ?? RIBBON_MIN_H;
      srcSpans.set(r.id, { y0: cursor, y1: cursor + h });
      cursor += h + RIBBON_SEAM;
    }
  }

  const dstSpans = new Map<string, { y0: number; y1: number }>();
  for (const [routeId, list] of ribbonsByRoute) {
    const slot = routeSlots.get(routeId);
    if (!slot) continue;
    let cursor = slot.centerY - stackHeight(list) / 2;
    for (const r of list) {
      const h = thicknessByRibbon.get(r.id) ?? RIBBON_MIN_H;
      dstSpans.set(r.id, { y0: cursor, y1: cursor + h });
      cursor += h + RIBBON_SEAM;
    }
  }

  const positionedRibbons: PositionedRibbon[] = model.ribbons.flatMap((ribbon) => {
    const src = srcSpans.get(ribbon.id);
    const dst = dstSpans.get(ribbon.id);
    if (!src || !dst) return [];
    const thickness = src.y1 - src.y0;
    const dlRatio = ribbon.totalBps > 0 ? ribbon.downloadBps / ribbon.totalBps : 1;
    let dlH = thickness * dlRatio;
    if (ribbon.downloadBps > 0 && ribbon.uploadBps > 0) {
      const minBand = Math.min(1.4, thickness * 0.35);
      dlH = Math.max(minBand, Math.min(thickness - minBand, dlH));
    } else if (ribbon.downloadBps <= 0) {
      dlH = 0;
    } else {
      dlH = thickness;
    }
    return [{
      ribbon,
      srcY0: src.y0,
      srcY1: src.y1,
      dstY0: dst.y0,
      dstY1: dst.y1,
      dlSrcY1: src.y0 + dlH,
      dlDstY1: dst.y0 + dlH,
      thickness,
    }];
  });

  const exitLines: PositionedExitLine[] = model.exitEdges.flatMap((edge) => {
    const src = routeSlots.get(edge.routeId);
    const dst = exitSlots.get(edge.exitId);
    return src && dst ? [{ edge, srcY: src.centerY, dstY: dst.centerY }] : [];
  });

  return {
    height: Math.ceil(height),
    deviceSlots,
    routeSlots,
    exitSlots,
    ribbons: positionedRibbons,
    exitLines,
  };
}
