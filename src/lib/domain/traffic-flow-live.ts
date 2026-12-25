import { isBareIpAddress, isDefaultFlow, normalizeIp } from "./flow-identity.ts";
import {
  sampleDomainForRoute,
  type DeviceRouteShare,
  type OverviewSnapshot,
  type RouteExitTarget,
  type RouteTraffic,
  type TopDeviceSummary,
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
  buildExitsForRoutes,
  buildFlowCatalog,
  collectWanIps,
  resolveExitCandidates,
} from "./traffic-flow-catalog.ts";
import {
  foldOverflowRoutes,
  stabilizeLiveVisibleRoutes,
  type CollapsedExitTarget,
  type FoldableRouteBucket,
} from "./traffic-flow-hysteresis.ts";
import {
  selectMetricValue,
  type TrafficAttributionRow,
  type TrafficFlowView,
} from "./traffic-flow-types.ts";
import {
  assignStableRouteColors,
  resolveRouteExits,
  sortDevicesByRouteBarycenter,
  stripLanSuffix,
  type TrafficDirection,
  type TrafficSourceKind,
  type WatershedDeviceNode,
  type WatershedModel,
  type WatershedRibbon,
  type WatershedRouteNode,
} from "./watershed.ts";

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

function classifyLiveSourceKind(
  device: TopDeviceSummary,
  wanIps: ReadonlySet<string>,
): TrafficSourceKind {
  const ipCandidates = [device.ip, device.ipv6].filter((v): v is string => Boolean(v));
  for (const ip of ipCandidates) {
    if (wanIps.has(normalizeIp(ip))) return "router";
  }
  const cleanName = stripLanSuffix(device.name);
  if (wanIps.has(normalizeIp(cleanName))) return "router";
  // Live topDevices are already matched against online LAN devices in mapLiveOverview;
  // never misclassify an unnamed LAN device lacking optional MAC/iface fields as external.
  return "lan";
}

function mergeLiveExtraSources(extras: readonly TopDeviceSummary[]): TopDeviceSummary[] {
  if (extras.length <= 1) return [...extras];
  const byEntry = new Map<string, TopDeviceSummary>();
  for (const item of extras) {
    const existing = byEntry.get(item.entryId);
    if (!existing) {
      byEntry.set(item.entryId, {
        ...item,
        routeShares: item.routeShares ? item.routeShares.map((s) => ({ ...s })) : undefined,
      });
      continue;
    }

    const mergedShares = new Map<string, DeviceRouteShare>();
    const addShares = (dev: TopDeviceSummary) => {
      const list = dev.routeShares?.length
        ? dev.routeShares
        : [{
            isUnattributed: !dev.routeLabel,
            routeLabel: dev.routeLabel,
            downloadBps: dev.downloadBps,
            uploadBps: dev.uploadBps,
            ...(dev.connectCount !== undefined ? { connectCount: dev.connectCount } : {}),
          }];
      for (const s of list) {
        const key = s.isUnattributed
          ? "unattributed"
          : flowStableKey({ flowId: s.flowId, routeLabel: s.routeLabel });
        const cur = mergedShares.get(key);
        if (!cur) {
          mergedShares.set(key, { ...s });
        } else {
          cur.downloadBps += s.downloadBps;
          cur.uploadBps += s.uploadBps;
          if (cur.connectCount !== undefined || s.connectCount !== undefined) {
            cur.connectCount = (cur.connectCount ?? 0) + (s.connectCount ?? 0);
          }
        }
      }
    };
    addShares(existing);
    addShares(item);

    existing.downloadBps += item.downloadBps;
    existing.uploadBps += item.uploadBps;
    if (existing.connectCount !== undefined || item.connectCount !== undefined) {
      existing.connectCount = (existing.connectCount ?? 0) + (item.connectCount ?? 0);
    }
    if (!existing.ip && item.ip) existing.ip = item.ip;
    if (!existing.ipv6 && item.ipv6) existing.ipv6 = item.ipv6;
    existing.routeShares = Array.from(mergedShares.values());
  }
  return Array.from(byEntry.values());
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
    noiseFloorBps?: number;
  },
): { state: LiveTrafficSmootherState; view: TrafficFlowView } {
  const direction = options?.direction ?? "total";
  const resetKey = options?.resetKey ?? null;
  const alpha = options?.alpha ?? EMA_ALPHA;
  const maxDeviceRows = Math.max(2, options?.maxDevices ?? 6);
  const maxRouteRows = Math.max(2, options?.maxRoutes ?? 6);
  const maxIdleExits = Math.max(0, options?.maxIdleExits ?? 2);
  const noiseFloorBps = Math.max(0, options?.noiseFloorBps ?? NOISE_FLOOR_BPS);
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

  // 1. EMA smooth totals, WAN link live speeds, and per-(device, flow) shares.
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
      const hasCurrentAttributionMode = rawShares.length > 0;
      const currentIsUnattributed = rawShares.some((s) => Boolean(s.isUnattributed));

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
          // Attributed flow shares and unattributed srcIpStats fallback represent mutually
          // exclusive sources for the same traffic; drop the old mode immediately on switch
          // so totals are never double-counted across degradation or recovery.
          if (hasCurrentAttributionMode && Boolean(priorShare.isUnattributed) !== currentIsUnattributed) {
            continue;
          }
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

  // 2. Drive Top-Devices 1.2x / 15s hysteresis & <1 Kbps noise floor from the exact same smoothed shares.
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
        noiseFloorBps,
        alpha: 1,
      });

  const eligibleTotalCount = Array.from(nextDeviceShares.values()).filter((entry) => {
    let dl = 0;
    let ul = 0;
    for (const s of entry.shares.values()) {
      dl += s.downloadBps;
      ul += s.uploadBps;
    }
    return selectMetricValue(dl, ul, direction) >= noiseFloorBps;
  }).length;

  const hasSubFloorOrOverflow = nextDeviceShares.size > maxDeviceRows
    || eligibleTotalCount > maxDeviceRows
    || Array.from(nextDeviceShares.keys()).some((id) => !topStep.result.items.some((item) => item.device.entryId === id));
  const directLimit = hasSubFloorOrOverflow ? maxDeviceRows - 1 : maxDeviceRows;
  const visibleIds = topStep.result.items.slice(0, directLimit).map((item) => item.device.entryId);
  const visibleIdSet = new Set(visibleIds);

  // 3. Seed stable configured routes in ascending config order (default #0 first).
  const flowCatalog = buildFlowCatalog(snapshot);
  const wanIps = collectWanIps(snapshot);
  const seededRoutes = resolveStableLiveRoutes(snapshot);
  const configuredWans = snapshot.wanLinks.filter((link) => link.state !== "unconfigured");
  const wanIds = new Set(configuredWans.map((link) => link.id));

  interface RouteAccum {
    id: string;
    key: string;
    flowId?: number;
    isDefault: boolean;
    isUnattributed: boolean;
    blocked: boolean;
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
    blocked?: boolean;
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
        blocked: false,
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
    const labelKey = flowId === undefined && info.routeLabel ? keyByLabel.get(info.routeLabel) : undefined;
    const matchedKey = routeMap.has(directKey) ? directKey : (labelKey ?? directKey);
    const existing = routeMap.get(matchedKey);
    if (existing) return existing;

    const blocked = Boolean(!isDefault && (info.blocked || meta?.blocked));
    const created: RouteAccum = {
      id: `route:${matchedKey}`,
      key: matchedKey,
      flowId,
      isDefault,
      isUnattributed: false,
      blocked,
      routeLabel: cleanLabel,
      downloadBps: 0,
      uploadBps: 0,
      metricValue: 0,
      deviceIds: new Set<string>(),
      sampleDomain: meta?.sampleDomain ?? sampleDomainForRoute(info.routeLabel, snapshot),
      exits: blocked ? [] : (info.exits ?? meta?.exits),
    };
    routeMap.set(matchedKey, created);
    if (flowId === undefined) {
      if (info.routeLabel) keyByLabel.set(info.routeLabel, matchedKey);
      if (cleanLabel) keyByLabel.set(cleanLabel, matchedKey);
    }
    return created;
  };

  for (const r of seededRoutes) {
    ensureRouteAccum({ flowId: r.flowId, isDefault: r.isDefault, blocked: r.blocked, routeLabel: r.routeLabel, exits: r.exits });
  }

  // 4. Build visible devices, "other N" remainder, and ribbons for Watershed Sankey.
  const devices: WatershedDeviceNode[] = [];
  let ribbons: WatershedRibbon[] = [];
  const collapsedDeviceIds = new Set<string>();

  const attachDeviceShares = (
    deviceNodeId: string,
    tracked: TrackedLiveDeviceShares,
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
    if (metricValue < noiseFloorBps) continue;

    const id = `dev:${entryId}`;
    const sourceKind = classifyLiveSourceKind(tracked.device, wanIps);
    devices.push({
      id,
      entryId,
      device: sourceKind === "lan" ? { ...tracked.device, downloadBps: dl, uploadBps: ul } : null,
      sourceKind,
      kind: sourceKind === "router" ? "router" : tracked.device.kind,
      name: tracked.device.name,
      displayName: stripLanSuffix(tracked.device.name),
      downloadBps: dl,
      uploadBps: ul,
      totalBps: dl + ul,
      metricValue,
      primaryRouteId: null,
      colorKey: "slate",
    });
    attachDeviceShares(id, tracked);
  }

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
    if (metricVal < noiseFloorBps) subFloorCount++;
    remainderTracked.push(tracked);
    remainderDl += dl;
    remainderUl += ul;
  }

  const remainderMetric = selectMetricValue(remainderDl, remainderUl, direction);
  if (remainderTracked.length > 0 && remainderMetric >= noiseFloorBps) {
    const otherId = "dev:other";
    for (const tracked of remainderTracked) {
      collapsedDeviceIds.add(`dev:${tracked.device.entryId}`);
      attachDeviceShares(otherId, tracked);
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

  // 5. Apply strong live hysteresis (30s cooldown + 1.5x ratio + 2 confirmations) BEFORE center-outward ordering.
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
  const hasRouteOverflow = allRoutesRaw.length > maxRouteRows;

  const routeHysteresis = stabilizeLiveVisibleRoutes({
    allRoutesRaw,
    descendingRoutes,
    routeMap,
    maxRouteRows,
    atMs,
    directionChanged,
    sameSnapshotOnlyDirectionChanged,
    prevPinnedRouteKeys: base.pinnedRouteKeys,
    prevCenterAnchorRouteKey: base.centerAnchorRouteKey,
    prevRouteChallengerKey: base.routeChallengerKey,
    prevRouteChallengerStreak: base.routeChallengerStreak,
    prevLastRouteOrderAtMs: base.lastRouteOrderAtMs,
    compareDescending: compareRouteDescending,
  });

  const keptVisibleRoutes = routeHysteresis.pinnedRouteKeys
    .map((key) => routeMap.get(key))
    .filter((item): item is RouteAccum => Boolean(item));
  const keptVisibleKeySet = new Set(keptVisibleRoutes.map((r) => r.key));

  let collapsedRouteIds = new Set<string>();
  let collapsedExitTemplates = new Map<string, CollapsedExitTarget[]>();
  let routes: WatershedRouteNode[] = [];

  if (hasRouteOverflow) {
    const toFoldable = (item: RouteAccum): FoldableRouteBucket => ({
      id: item.id,
      flowId: item.flowId,
      isDefault: item.isDefault,
      isUnattributed: item.isUnattributed,
      blocked: item.blocked,
      routeLabel: item.routeLabel,
      download: item.downloadBps,
      upload: item.uploadBps,
      metricValue: item.metricValue,
      deviceKeys: item.deviceIds,
      sampleDomain: item.sampleDomain,
      exits: item.exits,
    });
    const folded = foldOverflowRoutes({
      kept: keptVisibleRoutes.map(toFoldable),
      overflow: descendingRoutes.filter((r) => !keptVisibleKeySet.has(r.key)).map(toFoldable),
      ribbons,
      snapshot,
      wanIds,
      includeConnectCount: false,
    });
    routes = folded.routes;
    ribbons = folded.ribbons;
    collapsedRouteIds = folded.collapsedRouteIds;
    collapsedExitTemplates = folded.collapsedExitTemplates;
  } else {
    routes = keptVisibleRoutes.map((item): WatershedRouteNode => ({
      id: item.id,
      flowId: item.flowId,
      isDefault: item.isDefault,
      isUnattributed: item.isUnattributed,
      ...(item.blocked ? { blocked: true } : {}),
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

  const { exits, exitEdges, exitById } = buildExitsForRoutes(
    routes,
    snapshot,
    flowCatalog,
    collapsedExitTemplates,
    maxIdleExits,
    { useTrafficWeight: false, wanRateOverrides: nextWanRates },
  );

  // Build attribution table rows directly from the CURRENT snapshot (decoupled from Sankey EMA
  // decay and visual noise-floor filtering) so low-rate recoveries (e.g. 64 bps across multiple
  // flows), transitions back to silent (0 bps + active conns), multi-flow silent devices, and
  // non-LAN live sources stay 100% honest without mutating Watershed Sankey routes.
  const attributionRows: TrafficAttributionRow[] = [];
  const emittedDeviceIds = new Set<string>();

  const emitDeviceAttribution = (
    dev: TopDeviceSummary,
    opts: { isSilent: boolean; explicitSourceKind?: TrafficSourceKind },
  ) => {
    const deviceId = `dev:${dev.entryId}`;
    const sourceKind = opts.explicitSourceKind ?? dev.sourceKind ?? classifyLiveSourceKind(dev, wanIps);
    const displayName = stripLanSuffix(dev.name);
    const activeOrSilentShares = dev.routeShares?.filter(
      (s) => s.downloadBps + s.uploadBps > 0 || (s.connectCount ?? 0) > 0,
    );
    const shares: DeviceRouteShare[] = opts.isSilent
      ? (activeOrSilentShares?.length
          ? activeOrSilentShares
          : [{
              isUnattributed: true,
              routeLabel: "",
              downloadBps: 0,
              uploadBps: 0,
              connectCount: dev.connectCount,
            }])
      : (activeOrSilentShares?.length ? activeOrSilentShares : normalizeLiveShares(dev));

    let emittedAny = false;
    for (const share of shares) {
      const dl = opts.isSilent ? 0 : Math.max(0, share.downloadBps);
      const ul = opts.isSilent ? 0 : Math.max(0, share.uploadBps);
      const metricValue = opts.isSilent ? 0 : selectMetricValue(dl, ul, direction);
      if (!opts.isSilent && metricValue <= 0 && !(share.connectCount && share.connectCount > 0)) continue;

      const isUnattributed = Boolean(share.isUnattributed);
      const isDefault = !isUnattributed && isDefaultFlow(share);
      const flowId = isUnattributed ? undefined : (share.flowId ?? (isDefault ? 0 : undefined));
      const meta = flowId !== undefined ? flowCatalog.get(flowId) : undefined;
      const routeLabel = isUnattributed
        ? ""
        : isDefault
          ? (meta?.routeLabel ?? "")
          : (meta?.routeLabel || share.routeLabel || (flowId !== undefined ? `#${flowId}` : ""));
      const routeKey = isUnattributed ? "unattributed" : flowStableKey({ flowId, routeLabel });
      const routeId = `route:${routeKey}`;
      const blocked = Boolean(!isUnattributed && !isDefault && meta?.blocked);
      const resolved = resolveRouteExits(
        { flowId, isDefault, isUnattributed, blocked, routeLabel, exits: meta?.exits },
        snapshot,
        wanIds,
      );
      const exitCandidates = resolveExitCandidates(resolved.targets, exitById);
      const primaryExit = exitCandidates[0];

      attributionRows.push({
        id: `${dev.entryId}::${routeKey}`,
        deviceId,
        device: sourceKind === "lan" ? dev : null,
        sourceKind,
        deviceKind: sourceKind === "router" ? "router" : dev.kind,
        deviceName: dev.name,
        deviceDisplayName: displayName,
        deviceIp: dev.ip ?? dev.ipv6,
        deviceUnnamed: sourceKind === "router" ? false : Boolean(dev.isUnnamed || isBareIpAddress(displayName)),
        routeId,
        flowId,
        isDefault,
        isUnattributed,
        ...(blocked ? { blocked: true } : {}),
        routeLabel,
        routeColorKey: routeColorById.get(routeId) ?? "slate",
        sampleDomain: meta?.sampleDomain ?? sampleDomainForRoute(routeLabel, snapshot),
        exitId: primaryExit?.id ?? null,
        exitKind: primaryExit?.kind ?? null,
        exitName: primaryExit?.name ?? "",
        exitDisplayName: primaryExit?.displayName ?? "",
        exitWanLink: primaryExit?.wanLink,
        exits: exitCandidates,
        download: dl,
        upload: ul,
        metricValue,
        sharePct: 0,
        connectCount:
          share.connectCount !== undefined
            ? share.connectCount
            : shares.length === 1
              ? (dev.connectCount ?? null)
              : null,
      });
      emittedAny = true;
    }
    if (emittedAny) emittedDeviceIds.add(deviceId);
  };

  for (const dev of snapshot.topDevices) {
    if (!dev.online || dev.downloadBps + dev.uploadBps <= 0) continue;
    emitDeviceAttribution(dev, { isSilent: false });
  }

  for (const silentDev of snapshot.liveSilentDevices ?? []) {
    if (!silentDev.online || !(silentDev.connectCount && silentDev.connectCount > 0)) continue;
    if (emittedDeviceIds.has(`dev:${silentDev.entryId}`)) continue;
    emitDeviceAttribution(silentDev, { isSilent: true });
  }

  for (const extra of mergeLiveExtraSources(snapshot.liveExtraSources ?? [])) {
    if (emittedDeviceIds.has(`dev:${extra.entryId}`)) continue;
    const isActiveExtra = extra.downloadBps + extra.uploadBps > 0;
    if (!isActiveExtra && !(extra.connectCount && extra.connectCount > 0)) continue;
    emitDeviceAttribution(extra, {
      isSilent: !isActiveExtra,
      explicitSourceKind: extra.sourceKind,
    });
  }

  const totalAttributionMetric = attributionRows.reduce((sum, row) => sum + row.metricValue, 0);
  for (const row of attributionRows) {
    row.sharePct = totalAttributionMetric > 0 ? Math.round((row.metricValue / totalAttributionMetric) * 100) : 0;
  }
  attributionRows.sort((a, b) => b.metricValue - a.metricValue || a.id.localeCompare(b.id));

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
    pinnedRouteKeys: routeHysteresis.pinnedRouteKeys,
    centerAnchorRouteKey: routeHysteresis.centerAnchorRouteKey,
    routeChallengerKey: routeHysteresis.routeChallengerKey,
    routeChallengerStreak: routeHysteresis.routeChallengerStreak,
    lastRouteOrderAtMs: routeHysteresis.lastRouteOrderAtMs,
    view,
  };

  return { state, view };
}
