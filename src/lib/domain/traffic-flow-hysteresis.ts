import type { OverviewSnapshot, RouteExitTarget } from "./overview.ts";
import { NOISE_FLOOR_BPS } from "./overview-smoothing.ts";
import {
  centerOutwardOrder,
  resolveRouteExits,
  type WatershedExitKind,
  type WatershedRibbon,
  type WatershedRouteNode,
} from "./watershed.ts";

const LIVE_ROUTE_REORDER_INTERVAL_MS = 30_000;
const LIVE_ROUTE_REORDER_RATIO = 1.5;
const LIVE_ROUTE_REORDER_CONFIRM_SAMPLES = 2;

interface StabilizableRoute {
  key: string;
  flowId?: number;
  isDefault: boolean;
  isUnattributed: boolean;
  metricValue: number;
}

interface LiveRouteHysteresisInput<R extends StabilizableRoute> {
  allRoutesRaw: readonly R[];
  descendingRoutes: readonly R[];
  routeMap: ReadonlyMap<string, R>;
  maxRouteRows: number;
  atMs: number;
  directionChanged: boolean;
  sameSnapshotOnlyDirectionChanged: boolean;
  prevPinnedRouteKeys: readonly string[];
  prevCenterAnchorRouteKey: string | null;
  prevRouteChallengerKey: string | null;
  prevRouteChallengerStreak: number;
  prevLastRouteOrderAtMs: number | null;
  compareDescending: (a: R, b: R) => number;
}

interface LiveRouteHysteresisOutput {
  pinnedRouteKeys: string[];
  centerAnchorRouteKey: string | null;
  routeChallengerKey: string | null;
  routeChallengerStreak: number;
  lastRouteOrderAtMs: number;
}

/**
 * Applies strong hysteresis (30s cooldown + 1.5x dominance + 2 confirmations) to the
 * visible live route set BEFORE center-outward ordering so >6 flows never flip slots every 5s.
 */
export function stabilizeLiveVisibleRoutes<R extends StabilizableRoute>(
  input: LiveRouteHysteresisInput<R>,
): LiveRouteHysteresisOutput {
  const {
    allRoutesRaw,
    descendingRoutes,
    routeMap,
    maxRouteRows,
    atMs,
    directionChanged,
    sameSnapshotOnlyDirectionChanged,
    prevPinnedRouteKeys,
    prevCenterAnchorRouteKey,
    prevRouteChallengerKey,
    prevRouteChallengerStreak,
    prevLastRouteOrderAtMs,
    compareDescending,
  } = input;

  const topCandidate = descendingRoutes[0] ?? null;
  const hasRouteOverflow = allRoutesRaw.length > maxRouteRows;
  const visibleLimit = hasRouteOverflow ? maxRouteRows - 1 : allRoutesRaw.length;

  if (prevLastRouteOrderAtMs === null || directionChanged || prevPinnedRouteKeys.length === 0) {
    const initialVisible = descendingRoutes.slice(0, visibleLimit);
    return {
      pinnedRouteKeys: centerOutwardOrder(initialVisible).map((r) => r.key),
      centerAnchorRouteKey: initialVisible[0]?.key ?? null,
      routeChallengerKey: null,
      routeChallengerStreak: 0,
      lastRouteOrderAtMs: atMs,
    };
  }

  const presentKeys = new Set(allRoutesRaw.map((r) => r.key));
  const survivingVisible = prevPinnedRouteKeys.filter((k) => presentKeys.has(k));

  if (survivingVisible.length !== visibleLimit) {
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
      .filter((item): item is R => Boolean(item))
      .sort(compareDescending);
    return {
      pinnedRouteKeys: centerOutwardOrder(selected).map((r) => r.key),
      centerAnchorRouteKey: selected[0]?.key ?? null,
      routeChallengerKey: null,
      routeChallengerStreak: 0,
      lastRouteOrderAtMs: atMs,
    };
  }

  const visibleSet = new Set(survivingVisible);
  const anchorKey = prevCenterAnchorRouteKey && visibleSet.has(prevCenterAnchorRouteKey)
    ? prevCenterAnchorRouteKey
    : (topCandidate?.key ?? null);
  const anchorMetric = anchorKey ? (routeMap.get(anchorKey)?.metricValue ?? 0) : 0;
  const topMetric = topCandidate?.metricValue ?? 0;
  const elapsed = atMs - prevLastRouteOrderAtMs;

  const hasCenterChallenger = Boolean(
    topCandidate
    && anchorKey
    && topCandidate.key !== anchorKey
    && topMetric >= NOISE_FLOOR_BPS
    && topMetric > Math.max(anchorMetric, NOISE_FLOOR_BPS) * LIVE_ROUTE_REORDER_RATIO,
  );

  let overflowChallenger: R | null = null;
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
    const streak = prevRouteChallengerKey === challengerKey ? prevRouteChallengerStreak + 1 : 1;
    if (streak >= LIVE_ROUTE_REORDER_CONFIRM_SAMPLES) {
      const nextVisible = descendingRoutes.slice(0, visibleLimit);
      return {
        pinnedRouteKeys: centerOutwardOrder(nextVisible).map((r) => r.key),
        centerAnchorRouteKey: nextVisible[0]?.key ?? null,
        routeChallengerKey: null,
        routeChallengerStreak: 0,
        lastRouteOrderAtMs: atMs,
      };
    }
    return {
      pinnedRouteKeys: survivingVisible,
      centerAnchorRouteKey: anchorKey,
      routeChallengerKey: challengerKey,
      routeChallengerStreak: streak,
      lastRouteOrderAtMs: prevLastRouteOrderAtMs,
    };
  }

  return {
    pinnedRouteKeys: survivingVisible,
    centerAnchorRouteKey: anchorKey,
    routeChallengerKey: null,
    routeChallengerStreak: 0,
    lastRouteOrderAtMs: prevLastRouteOrderAtMs,
  };
}

export interface FoldableRouteBucket {
  id: string;
  flowId?: number;
  isDefault?: boolean;
  isUnattributed?: boolean;
  blocked?: boolean;
  routeLabel: string;
  download: number;
  upload: number;
  metricValue: number;
  connectCount?: number;
  deviceKeys: ReadonlySet<string>;
  sampleDomain: string;
  exits?: RouteExitTarget[];
}

export type CollapsedExitTarget = {
  kind: WatershedExitKind;
  id: string;
  containerName?: string;
  wanId?: string;
  fallback: boolean;
};

/**
 * Folds overflow route buckets into a single slate `route:other` node, re-aggregates
 * incoming ribbons, and collects deduplicated candidate exits for the collapsed bucket.
 */
export function foldOverflowRoutes(params: {
  kept: readonly FoldableRouteBucket[];
  overflow: readonly FoldableRouteBucket[];
  ribbons: readonly WatershedRibbon[];
  snapshot: OverviewSnapshot;
  wanIds: Set<string>;
  includeConnectCount?: boolean;
}): {
  routes: WatershedRouteNode[];
  ribbons: WatershedRibbon[];
  collapsedRouteIds: Set<string>;
  collapsedExitTemplates: Map<string, CollapsedExitTarget[]>;
} {
  const otherRouteId = "route:other";
  const collapsedRouteIds = new Set<string>();
  const collapsedExitTemplates = new Map<string, CollapsedExitTarget[]>();
  const otherDeviceKeys = new Set<string>();
  let otherDl = 0;
  let otherUl = 0;
  let otherMetric = 0;
  let otherConns = 0;
  const otherTargets: CollapsedExitTarget[] = [];
  const seenExitIds = new Set<string>();

  for (const item of params.overflow) {
    collapsedRouteIds.add(item.id);
    otherDl += item.download;
    otherUl += item.upload;
    otherMetric += item.metricValue;
    otherConns += item.connectCount ?? 0;
    for (const dk of item.deviceKeys) otherDeviceKeys.add(dk);
    const resolved = resolveRouteExits(
      {
        flowId: item.flowId,
        isDefault: item.isDefault,
        isUnattributed: item.isUnattributed,
        blocked: item.blocked,
        routeLabel: item.routeLabel,
        exits: item.exits,
      },
      params.snapshot,
      params.wanIds,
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
  for (const r of params.ribbons) {
    const targetRouteId = collapsedRouteIds.has(r.routeId) ? otherRouteId : r.routeId;
    const key = `${r.deviceId}->${targetRouteId}`;
    const existing = mergedRibbons.get(key);
    if (existing) {
      existing.downloadBps += r.downloadBps;
      existing.uploadBps += r.uploadBps;
      existing.totalBps += r.totalBps;
      existing.metricValue = (existing.metricValue ?? 0) + (r.metricValue ?? r.totalBps);
      if (params.includeConnectCount) {
        existing.connectCount = (existing.connectCount ?? 0) + (r.connectCount ?? 0);
      }
    } else {
      mergedRibbons.set(key, { ...r, id: key, routeId: targetRouteId });
    }
  }

  const routes: WatershedRouteNode[] = [
    ...params.kept.map((item): WatershedRouteNode => ({
      id: item.id,
      flowId: item.flowId,
      isDefault: item.isDefault,
      isUnattributed: item.isUnattributed,
      ...(item.blocked ? { blocked: true } : {}),
      routeLabel: item.routeLabel,
      downloadBps: item.download,
      uploadBps: item.upload,
      totalBps: item.download + item.upload,
      metricValue: item.metricValue,
      ...(params.includeConnectCount ? { connectCount: item.connectCount ?? 0 } : {}),
      deviceCount: item.deviceKeys.size,
      sampleDomain: item.sampleDomain,
      exitIds: [],
      colorKey: "slate",
    })),
    {
      id: otherRouteId,
      routeLabel: "",
      isOtherRoutes: true,
      otherRoutesCount: params.overflow.length,
      downloadBps: otherDl,
      uploadBps: otherUl,
      totalBps: otherDl + otherUl,
      metricValue: otherMetric,
      ...(params.includeConnectCount ? { connectCount: otherConns } : {}),
      deviceCount: otherDeviceKeys.size,
      sampleDomain: "",
      exitIds: [],
      colorKey: "slate",
    },
  ];

  return {
    routes,
    ribbons: Array.from(mergedRibbons.values()),
    collapsedRouteIds,
    collapsedExitTemplates,
  };
}
