import type { OverviewSnapshot, RouteTraffic, TopDeviceSummary } from "./overview";

export const EMA_ALPHA = 0.35;
export const NOISE_FLOOR_BPS = 1_000;
export const TOP_DEVICES_LIMIT = 5;
export const TOP_DEVICES_ENTRY_RATIO = 1.2;
export const TOP_DEVICES_CONFIRM_SAMPLES = 2;
export const TOP_DEVICES_REORDER_INTERVAL_MS = 15_000;
export const DEVICE_HISTORY_LIMIT = 24;
export const UNIT_DOWNGRADE_RATIO = 0.9;
export const Y_AXIS_DROP_RATIO = 0.4;
export const Y_AXIS_DROP_CONFIRM_SAMPLES = 12;

export type RateUnit = "bps" | "Kbps" | "Mbps" | "Gbps";

export interface StableBitRate {
  value: string;
  unit: RateUnit | "";
}

const RATE_UNITS: readonly RateUnit[] = ["bps", "Kbps", "Mbps", "Gbps"];
const RATE_BASES: readonly number[] = [1, 1_000, 1_000_000, 1_000_000_000];

/**
 * Exponential moving average step. First frame adopts `raw` directly without ramping from zero.
 */
export function emaStep(
  raw: number | null,
  prev: number | null | undefined,
  alpha = EMA_ALPHA,
): number | null {
  if (raw === null || !Number.isFinite(raw)) return null;
  if (prev === null || prev === undefined || !Number.isFinite(prev)) return raw;
  return alpha * raw + (1 - alpha) * prev;
}

/**
 * Unit hysteresis: upgrades at 1.0x of the next tier, downgrades only below 0.9x of the current tier.
 */
export function selectRateUnit(
  bps: number | null,
  prevUnit?: RateUnit | "" | null,
): RateUnit | "" {
  if (bps === null || !Number.isFinite(bps) || bps < 0) return "";
  let idx = prevUnit ? RATE_UNITS.indexOf(prevUnit) : -1;
  if (idx < 0) {
    if (bps >= 1_000_000_000) return "Gbps";
    if (bps >= 1_000_000) return "Mbps";
    if (bps >= 1_000) return "Kbps";
    return "bps";
  }
  while (idx < RATE_UNITS.length - 1 && bps >= RATE_BASES[idx + 1]!) {
    idx++;
  }
  while (idx > 0 && bps < RATE_BASES[idx]! * UNIT_DOWNGRADE_RATIO) {
    idx--;
  }
  return RATE_UNITS[idx]!;
}

export function formatBitRateWithUnit(bps: number | null, unit: RateUnit | ""): StableBitRate {
  if (bps === null || !Number.isFinite(bps) || bps < 0 || !unit) {
    return { value: "--", unit: "" };
  }
  switch (unit) {
    case "Gbps":
      return { value: (bps / 1_000_000_000).toFixed(2), unit };
    case "Mbps": {
      const mbps = bps / 1_000_000;
      return { value: mbps < 1 ? mbps.toFixed(2) : mbps.toFixed(1), unit };
    }
    case "Kbps": {
      const kbps = bps / 1_000;
      const value = kbps >= 100 ? kbps.toFixed(0) : kbps >= 10 ? kbps.toFixed(1) : kbps.toFixed(2);
      return { value, unit };
    }
    case "bps":
      return { value: Math.round(bps).toString(), unit };
  }
}

export function formatStableBitRate(
  bps: number | null,
  prevUnit?: RateUnit | "" | null,
): StableBitRate {
  const unit = selectRateUnit(bps, prevUnit);
  return formatBitRateWithUnit(bps, unit);
}

/**
 * Generates clean evenly-spaced tick values covering `[0, max(maxVal, minCeiling)]`.
 */
export function niceScaleTicks(maxVal: number, steps = 4, minCeiling = 1): number[] {
  const safeMax = Math.max(Number.isFinite(maxVal) ? maxVal : 0, minCeiling);
  const rawStep = safeMax / steps;
  const mag = 10 ** Math.floor(Math.log10(rawStep));
  const norm = rawStep / mag;
  const nice = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10;
  const step = nice * mag;
  return Array.from({ length: steps + 1 }, (_, i) => Number((i * step).toPrecision(6)));
}

export interface YAxisHysteresisState {
  ceiling: number;
  lowStreak: number;
}

export function stepYAxisHysteresis(
  prev: YAxisHysteresisState | null,
  dataMax: number,
  options?: {
    steps?: number;
    minCeiling?: number;
    dropRatio?: number;
    dropConfirmSamples?: number;
  },
): { state: YAxisHysteresisState; ticks: number[]; ceiling: number } {
  const steps = options?.steps ?? 4;
  const minCeiling = options?.minCeiling ?? 1;
  const dropRatio = options?.dropRatio ?? Y_AXIS_DROP_RATIO;
  const dropConfirmSamples = options?.dropConfirmSamples ?? Y_AXIS_DROP_CONFIRM_SAMPLES;
  const safeMax = Number.isFinite(dataMax) && dataMax > 0 ? dataMax : 0;

  const buildTicks = (ceiling: number) =>
    Array.from({ length: steps + 1 }, (_, i) => Number(((ceiling / steps) * i).toPrecision(6)));

  if (!prev) {
    const ticks = niceScaleTicks(safeMax, steps, minCeiling);
    const ceiling = ticks[ticks.length - 1] ?? minCeiling;
    return { state: { ceiling, lowStreak: 0 }, ticks, ceiling };
  }

  if (safeMax > prev.ceiling) {
    const ticks = niceScaleTicks(safeMax, steps, minCeiling);
    const ceiling = ticks[ticks.length - 1] ?? minCeiling;
    return { state: { ceiling, lowStreak: 0 }, ticks, ceiling };
  }

  if (safeMax < prev.ceiling * dropRatio) {
    const nextStreak = prev.lowStreak + 1;
    if (nextStreak >= dropConfirmSamples) {
      const candidateTicks = niceScaleTicks(safeMax, steps, minCeiling);
      const candidateCeiling = candidateTicks[candidateTicks.length - 1] ?? minCeiling;
      if (candidateCeiling < prev.ceiling) {
        return { state: { ceiling: candidateCeiling, lowStreak: 0 }, ticks: candidateTicks, ceiling: candidateCeiling };
      }
      return { state: { ceiling: prev.ceiling, lowStreak: 0 }, ticks: buildTicks(prev.ceiling), ceiling: prev.ceiling };
    }
    return { state: { ceiling: prev.ceiling, lowStreak: nextStreak }, ticks: buildTicks(prev.ceiling), ceiling: prev.ceiling };
  }

  return { state: { ceiling: prev.ceiling, lowStreak: 0 }, ticks: buildTicks(prev.ceiling), ceiling: prev.ceiling };
}

type LinkFlowTier = 0 | 1 | 2 | 3;

interface LinkFlowStyle {
  tier: LinkFlowTier;
  durationSec: number | null;
  strokeWidth: 1.5 | 2.5 | 3.5;
  animated: boolean;
}

/**
 * Discrete 4-tier speed + 3-tier stroke width mapping for topology link animation.
 */
export function classifyLinkFlowTier(bps: number | null): LinkFlowStyle {
  if (bps === null || !Number.isFinite(bps) || bps < NOISE_FLOOR_BPS) {
    return { tier: 0, durationSec: null, strokeWidth: 1.5, animated: false };
  }
  if (bps < 1_000_000) {
    return { tier: 1, durationSec: 4, strokeWidth: 1.5, animated: true };
  }
  if (bps <= 50_000_000) {
    return { tier: 2, durationSec: 2.2, strokeWidth: 2.5, animated: true };
  }
  return { tier: 3, durationSec: 1.4, strokeWidth: 3.5, animated: true };
}

interface TrackedDevice {
  device: TopDeviceSummary;
  rawDownloadBps: number;
  rawUploadBps: number;
  smoothedDownloadBps: number;
  smoothedUploadBps: number;
  historyBps: number[];
}

export interface SmoothedTopDevice {
  device: TopDeviceSummary;
  rawDownloadBps: number;
  rawUploadBps: number;
  smoothedDownloadBps: number;
  smoothedUploadBps: number;
  smoothedTotalBps: number;
  historyBps: readonly number[];
}

interface TopDevicesHysteresisResult {
  items: SmoothedTopDevice[];
  idleDeviceCount: number;
  activeDeviceCount: number;
}

interface TopDevicesHysteresisState {
  tracked: ReadonlyMap<string, TrackedDevice>;
  slotIds: readonly string[];
  challengerStreaks: ReadonlyMap<string, number>;
  lastReorderAtMs: number | null;
}

export function createTopDevicesHysteresisState(): TopDevicesHysteresisState {
  return {
    tracked: new Map(),
    slotIds: [],
    challengerStreaks: new Map(),
    lastReorderAtMs: null,
  };
}

export function stepTopDevicesHysteresis(
  prev: TopDevicesHysteresisState,
  devices: readonly TopDeviceSummary[],
  atMs: number,
  options?: {
    totalOnlineDevices?: number;
    maxItems?: number;
    noiseFloorBps?: number;
    entryRatio?: number;
    entryConfirmSamples?: number;
    reorderIntervalMs?: number;
    historyLimit?: number;
    alpha?: number;
  },
): { state: TopDevicesHysteresisState; result: TopDevicesHysteresisResult } {
  const maxItems = options?.maxItems ?? TOP_DEVICES_LIMIT;
  const noiseFloorBps = options?.noiseFloorBps ?? NOISE_FLOOR_BPS;
  const entryRatio = options?.entryRatio ?? TOP_DEVICES_ENTRY_RATIO;
  const entryConfirmSamples = options?.entryConfirmSamples ?? TOP_DEVICES_CONFIRM_SAMPLES;
  const reorderIntervalMs = options?.reorderIntervalMs ?? TOP_DEVICES_REORDER_INTERVAL_MS;
  const historyLimit = options?.historyLimit ?? DEVICE_HISTORY_LIMIT;
  const alpha = options?.alpha ?? EMA_ALPHA;

  const nextTracked = new Map<string, TrackedDevice>();
  const seenIds = new Set<string>();

  for (const device of devices) {
    seenIds.add(device.entryId);
    const prior = prev.tracked.get(device.entryId);
    const smoothedDownloadBps = emaStep(device.downloadBps, prior?.smoothedDownloadBps, alpha) ?? 0;
    const smoothedUploadBps = emaStep(device.uploadBps, prior?.smoothedUploadBps, alpha) ?? 0;
    const total = smoothedDownloadBps + smoothedUploadBps;
    const historyBps = [...(prior?.historyBps ?? []), total].slice(-historyLimit);
    nextTracked.set(device.entryId, {
      device,
      rawDownloadBps: device.downloadBps,
      rawUploadBps: device.uploadBps,
      smoothedDownloadBps,
      smoothedUploadBps,
      historyBps,
    });
  }

  // Smoothly decay previously seen devices that briefly drop out of the active connection snapshot.
  for (const [id, prior] of prev.tracked) {
    if (seenIds.has(id) || !prior.device.online) continue;
    const smoothedDownloadBps = emaStep(0, prior.smoothedDownloadBps, alpha) ?? 0;
    const smoothedUploadBps = emaStep(0, prior.smoothedUploadBps, alpha) ?? 0;
    const total = smoothedDownloadBps + smoothedUploadBps;
    if (total < 1) continue;
    const historyBps = [...prior.historyBps, total].slice(-historyLimit);
    nextTracked.set(id, {
      device: { ...prior.device, downloadBps: 0, uploadBps: 0 },
      rawDownloadBps: 0,
      rawUploadBps: 0,
      smoothedDownloadBps,
      smoothedUploadBps,
      historyBps,
    });
  }

  const totalOf = (id: string) => {
    const entry = nextTracked.get(id);
    return entry ? entry.smoothedDownloadBps + entry.smoothedUploadBps : 0;
  };

  const eligibleIds: string[] = [];
  let belowThresholdCount = 0;
  for (const [id, entry] of nextTracked) {
    if (!entry.device.online) continue;
    const total = entry.smoothedDownloadBps + entry.smoothedUploadBps;
    if (total >= noiseFloorBps) {
      eligibleIds.push(id);
    } else if (seenIds.has(id)) {
      belowThresholdCount++;
    }
  }
  const eligibleSet = new Set(eligibleIds);
  const sortedEligible = [...eligibleIds].sort((a, b) => totalOf(b) - totalOf(a) || a.localeCompare(b));

  const nextStreaks = new Map<string, number>();
  let nextSlotIds: string[];
  let nextReorderAtMs = prev.lastReorderAtMs;

  if (prev.lastReorderAtMs === null) {
    nextSlotIds = sortedEligible.slice(0, maxItems);
    nextReorderAtMs = atMs;
  } else {
    // Keep incumbents that remain eligible.
    nextSlotIds = prev.slotIds.filter((id) => eligibleSet.has(id));
    const slotSet = new Set(nextSlotIds);

    // Fill any open slots below maxItems directly.
    if (nextSlotIds.length < maxItems) {
      for (const id of sortedEligible) {
        if (slotSet.has(id)) continue;
        nextSlotIds.push(id);
        slotSet.add(id);
        if (nextSlotIds.length >= maxItems) break;
      }
    }

    // Apply entry hysteresis when the board is full.
    if (nextSlotIds.length >= maxItems) {
      const qualified: string[] = [];
      const fifthId = nextSlotIds[maxItems - 1]!;
      const fifthRate = totalOf(fifthId);

      for (const id of sortedEligible) {
        if (slotSet.has(id)) continue;
        if (totalOf(id) > fifthRate * entryRatio) {
          const streak = (prev.challengerStreaks.get(id) ?? 0) + 1;
          nextStreaks.set(id, streak);
          if (streak >= entryConfirmSamples) {
            qualified.push(id);
          }
        }
      }

      for (const challengerId of qualified) {
        // Find the weakest incumbent currently in the board (preferring slot index maxItems - 1).
        let replaceIdx = maxItems - 1;
        let weakestRate = totalOf(nextSlotIds[replaceIdx]!);
        for (let i = 0; i < nextSlotIds.length; i++) {
          const r = totalOf(nextSlotIds[i]!);
          if (r < weakestRate) {
            weakestRate = r;
            replaceIdx = i;
          }
        }
        if (totalOf(challengerId) > weakestRate * entryRatio) {
          const evicted = nextSlotIds[replaceIdx]!;
          slotSet.delete(evicted);
          nextSlotIds[replaceIdx] = challengerId;
          slotSet.add(challengerId);
          nextStreaks.delete(challengerId);
        }
      }
    }

    // Reorder the board only when at least reorderIntervalMs has elapsed.
    if (atMs - prev.lastReorderAtMs >= reorderIntervalMs) {
      nextSlotIds.sort((a, b) => totalOf(b) - totalOf(a) || a.localeCompare(b));
      nextReorderAtMs = atMs;
    }
  }

  const items: SmoothedTopDevice[] = nextSlotIds
    .map((id) => nextTracked.get(id))
    .filter((entry): entry is TrackedDevice => Boolean(entry))
    .map((entry) => ({
      device: entry.device,
      rawDownloadBps: entry.rawDownloadBps,
      rawUploadBps: entry.rawUploadBps,
      smoothedDownloadBps: entry.smoothedDownloadBps,
      smoothedUploadBps: entry.smoothedUploadBps,
      smoothedTotalBps: entry.smoothedDownloadBps + entry.smoothedUploadBps,
      historyBps: entry.historyBps,
    }));

  const activeDeviceCount = eligibleIds.length;
  const idleDeviceCount = options?.totalOnlineDevices !== undefined
    ? Math.max(belowThresholdCount, options.totalOnlineDevices - activeDeviceCount)
    : belowThresholdCount;

  return {
    state: {
      tracked: nextTracked,
      slotIds: nextSlotIds,
      challengerStreaks: nextStreaks,
      lastReorderAtMs: nextReorderAtMs,
    },
    result: {
      items,
      idleDeviceCount,
      activeDeviceCount,
    },
  };
}

export interface SmoothedFlowItem {
  key: string;
  route: RouteTraffic;
  rawDownloadBps: number;
  rawUploadBps: number;
  smoothedDownloadBps: number;
  smoothedUploadBps: number;
  smoothedTotalBps: number;
  sharePct: number;
  isIdle: boolean;
}

type FlowRatesMap = ReadonlyMap<string, { downloadBps: number; uploadBps: number }>;

export function flowStableKey(route: Pick<RouteTraffic, "flowId" | "routeLabel" | "isUnattributed">): string {
  if (route.isUnattributed) return "unattributed";
  return route.flowId !== undefined ? `flow:${route.flowId}` : `label:${route.routeLabel}`;
}

export function stepFlowsSmoothing(
  prevRates: FlowRatesMap,
  routes: readonly RouteTraffic[],
  alpha = EMA_ALPHA,
  noiseFloorBps = NOISE_FLOOR_BPS,
): { rates: Map<string, { downloadBps: number; uploadBps: number }>; items: SmoothedFlowItem[] } {
  // When live data degrades to or recovers from unattributed srcIpStats fallback, reset prior
  // per-flow EMA entries so attributed flows never decay alongside the unattributed total.
  const prevHadUnattributed = prevRates.has("unattributed");
  const currentHasUnattributed = routes.some((route) => Boolean(route.isUnattributed));
  const effectivePrevRates = currentHasUnattributed !== prevHadUnattributed
    ? new Map<string, { downloadBps: number; uploadBps: number }>()
    : prevRates;

  const nextRates = new Map<string, { downloadBps: number; uploadBps: number }>();
  const staged = routes.map((route) => {
    const key = flowStableKey(route);
    const prior = effectivePrevRates.get(key);
    const smoothedDownloadBps = emaStep(route.downloadBps, prior?.downloadBps, alpha) ?? 0;
    const smoothedUploadBps = emaStep(route.uploadBps, prior?.uploadBps, alpha) ?? 0;
    nextRates.set(key, { downloadBps: smoothedDownloadBps, uploadBps: smoothedUploadBps });
    const smoothedTotalBps = smoothedDownloadBps + smoothedUploadBps;
    return {
      key,
      route,
      rawDownloadBps: route.downloadBps,
      rawUploadBps: route.uploadBps,
      smoothedDownloadBps,
      smoothedUploadBps,
      smoothedTotalBps,
      isIdle: smoothedTotalBps < noiseFloorBps,
    };
  });

  const totalBps = staged.reduce((sum, item) => sum + (item.isIdle ? 0 : item.smoothedTotalBps), 0);
  const items: SmoothedFlowItem[] = staged.map((item) => ({
    ...item,
    sharePct: !item.isIdle && totalBps > 0 ? Math.round((item.smoothedTotalBps / totalBps) * 100) : 0,
  }));
  return { rates: nextRates, items };
}

interface SmoothedLinkRate {
  rawDownloadBps: number | null;
  rawUploadBps: number | null;
  smoothedDownloadBps: number | null;
  smoothedUploadBps: number | null;
  smoothedTotalBps: number | null;
  flowStyle: LinkFlowStyle;
}

export interface SmoothedOverviewView {
  totalDownloadBps: number | null;
  totalUploadBps: number | null;
  rawTotalDownloadBps: number | null;
  rawTotalUploadBps: number | null;
  totalDownloadFormatted: StableBitRate;
  totalUploadFormatted: StableBitRate;
  wanById: ReadonlyMap<string, SmoothedLinkRate>;
  lanByIface: ReadonlyMap<string, SmoothedLinkRate>;
  flows: readonly SmoothedFlowItem[];
  topDevices: TopDevicesHysteresisResult;
}

export interface OverviewSmootherState {
  resetKey: string | null;
  lastAtMs: number | null;
  lastSnapshot: OverviewSnapshot | null;
  totalDownloadBps: number | null;
  totalUploadBps: number | null;
  totalDownloadUnit: RateUnit | "";
  totalUploadUnit: RateUnit | "";
  wanRates: ReadonlyMap<string, { downloadBps: number | null; uploadBps: number | null }>;
  lanRates: ReadonlyMap<string, { downloadBps: number | null; uploadBps: number | null }>;
  flowRates: FlowRatesMap;
  topDevicesState: TopDevicesHysteresisState;
  view: SmoothedOverviewView | null;
}

export function createOverviewSmootherState(): OverviewSmootherState {
  return {
    resetKey: null,
    lastAtMs: null,
    lastSnapshot: null,
    totalDownloadBps: null,
    totalUploadBps: null,
    totalDownloadUnit: "",
    totalUploadUnit: "",
    wanRates: new Map(),
    lanRates: new Map(),
    flowRates: new Map(),
    topDevicesState: createTopDevicesHysteresisState(),
    view: null,
  };
}

function resolveSnapshotRoutes(snapshot: OverviewSnapshot): RouteTraffic[] {
  if (snapshot.capture?.routes?.length) return snapshot.capture.routes;
  if (snapshot.routes?.length) return snapshot.routes;
  // Derive stable routes from topDevices + tracePolicies in demo scenarios lacking snapshot.routes.
  const buckets = new Map<string, RouteTraffic>();
  const keyByLabel = new Map<string, string>();
  for (const policy of snapshot.tracePolicies) {
    if (policy.blocked || !policy.flowName) continue;
    const inferredFlowId = policy.flowId ?? (policy.flowName === "Direct" || policy.flowName === "Default" ? 0 : undefined);
    const key = flowStableKey({ flowId: inferredFlowId, routeLabel: policy.flowName });
    if (!buckets.has(key)) {
      buckets.set(key, {
        flowId: inferredFlowId,
        isDefault: inferredFlowId === 0,
        routeLabel: policy.flowName,
        deviceCount: 0,
        downloadBps: 0,
        uploadBps: 0,
        ...(policy.exits?.length ? { exits: policy.exits } : {}),
      });
      keyByLabel.set(policy.flowName, key);
    }
  }
  for (const device of snapshot.topDevices) {
    if (!device.online) continue;
    const shares = device.routeShares !== undefined
      ? (device.routeShares.length > 0
          ? device.routeShares
          : (device.downloadBps + device.uploadBps > 0
              ? [{ isUnattributed: true, routeLabel: "", downloadBps: device.downloadBps, uploadBps: device.uploadBps }]
              : []))
      : (device.downloadBps + device.uploadBps > 0
          ? (device.routeLabel.trim()
              ? [{ routeLabel: device.routeLabel, downloadBps: device.downloadBps, uploadBps: device.uploadBps }]
              : [{ isUnattributed: true, routeLabel: "", downloadBps: device.downloadBps, uploadBps: device.uploadBps }])
          : []);
    const seen = new Set<string>();
    for (const share of shares) {
      if (share.downloadBps + share.uploadBps <= 0) continue;
      const directKey = flowStableKey(share);
      const key = share.isUnattributed || share.flowId !== undefined
        ? directKey
        : (buckets.has(directKey) ? directKey : (keyByLabel.get(share.routeLabel) ?? directKey));
      const bucket = buckets.get(key) ?? {
        flowId: share.isUnattributed ? undefined : share.flowId,
        isDefault: !share.isUnattributed && share.flowId === 0,
        ...(share.isUnattributed ? { isUnattributed: true } : {}),
        routeLabel: share.isUnattributed ? "" : share.routeLabel,
        deviceCount: 0,
        downloadBps: 0,
        uploadBps: 0,
      };
      if (!share.isUnattributed && bucket.flowId === undefined && share.flowId !== undefined) {
        bucket.flowId = share.flowId;
        bucket.isDefault = share.flowId === 0;
      }
      if (!seen.has(key)) {
        bucket.deviceCount++;
        seen.add(key);
      }
      bucket.downloadBps += share.downloadBps;
      bucket.uploadBps += share.uploadBps;
      buckets.set(key, bucket);
      if (!share.isUnattributed && share.flowId === undefined && share.routeLabel && !keyByLabel.has(share.routeLabel)) {
        keyByLabel.set(share.routeLabel, key);
      }
    }
  }
  return Array.from(buckets.values()).sort((a, b) => (a.flowId ?? 0) - (b.flowId ?? 0));
}

export function stepOverviewSmoothing(
  prev: OverviewSmootherState,
  snapshot: OverviewSnapshot,
  options?: { resetKey?: string | null; alpha?: number },
): { state: OverviewSmootherState; view: SmoothedOverviewView } {
  const resetKey = options?.resetKey ?? null;
  const alpha = options?.alpha ?? EMA_ALPHA;
  const parsedAt = Date.parse(snapshot.updatedAtIso);
  const atMs = Number.isFinite(parsedAt) ? parsedAt : Date.now();

  // Idempotent on re-renders with the exact same snapshot & resetKey.
  if (prev.lastSnapshot === snapshot && prev.resetKey === resetKey && prev.view) {
    return { state: prev, view: prev.view };
  }

  const base = (prev.resetKey !== resetKey || (prev.lastAtMs !== null && atMs < prev.lastAtMs))
    ? createOverviewSmootherState()
    : prev;

  const totalDownloadBps = emaStep(snapshot.totalDownloadBps, base.totalDownloadBps, alpha);
  const totalUploadBps = emaStep(snapshot.totalUploadBps, base.totalUploadBps, alpha);
  const totalDownloadFormatted = formatStableBitRate(totalDownloadBps, base.totalDownloadUnit);
  const totalUploadFormatted = formatStableBitRate(totalUploadBps, base.totalUploadUnit);

  const nextWanRates = new Map<string, { downloadBps: number | null; uploadBps: number | null }>();
  const wanById = new Map<string, SmoothedLinkRate>();
  for (const wan of snapshot.wanLinks) {
    const prior = base.wanRates.get(wan.id);
    const dl = emaStep(wan.downloadBps, prior?.downloadBps, alpha);
    const ul = emaStep(wan.uploadBps, prior?.uploadBps, alpha);
    nextWanRates.set(wan.id, { downloadBps: dl, uploadBps: ul });
    const total = dl === null && ul === null ? null : (dl ?? 0) + (ul ?? 0);
    wanById.set(wan.id, {
      rawDownloadBps: wan.downloadBps,
      rawUploadBps: wan.uploadBps,
      smoothedDownloadBps: dl,
      smoothedUploadBps: ul,
      smoothedTotalBps: total,
      flowStyle: classifyLinkFlowTier(total),
    });
  }

  const nextLanRates = new Map<string, { downloadBps: number | null; uploadBps: number | null }>();
  const lanByIface = new Map<string, SmoothedLinkRate>();
  for (const port of snapshot.lan.ports) {
    if (!port.ifaceName) continue;
    const prior = base.lanRates.get(port.ifaceName);
    const dl = emaStep(port.downloadBps, prior?.downloadBps, alpha);
    const ul = emaStep(port.uploadBps, prior?.uploadBps, alpha);
    nextLanRates.set(port.ifaceName, { downloadBps: dl, uploadBps: ul });
    const total = dl === null && ul === null ? null : (dl ?? 0) + (ul ?? 0);
    lanByIface.set(port.ifaceName, {
      rawDownloadBps: port.downloadBps,
      rawUploadBps: port.uploadBps,
      smoothedDownloadBps: dl,
      smoothedUploadBps: ul,
      smoothedTotalBps: total,
      flowStyle: classifyLinkFlowTier(total),
    });
  }

  const routes = resolveSnapshotRoutes(snapshot);
  const flowsStep = stepFlowsSmoothing(base.flowRates, routes, alpha);

  const devicesStep = stepTopDevicesHysteresis(
    base.topDevicesState,
    snapshot.topDevices,
    atMs,
    { totalOnlineDevices: snapshot.lan.online, alpha },
  );

  const view: SmoothedOverviewView = {
    totalDownloadBps,
    totalUploadBps,
    rawTotalDownloadBps: snapshot.totalDownloadBps,
    rawTotalUploadBps: snapshot.totalUploadBps,
    totalDownloadFormatted,
    totalUploadFormatted,
    wanById,
    lanByIface,
    flows: flowsStep.items,
    topDevices: devicesStep.result,
  };

  const state: OverviewSmootherState = {
    resetKey,
    lastAtMs: atMs,
    lastSnapshot: snapshot,
    totalDownloadBps,
    totalUploadBps,
    totalDownloadUnit: totalDownloadFormatted.unit,
    totalUploadUnit: totalUploadFormatted.unit,
    wanRates: nextWanRates,
    lanRates: nextLanRates,
    flowRates: flowsStep.rates,
    topDevicesState: devicesStep.state,
    view,
  };

  return { state, view };
}
