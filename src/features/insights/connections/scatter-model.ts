import { FLOW_COLOR_CSS } from "../../../lib/domain/flow-identity.ts";
import type { LiveConnectionRow } from "./model.ts";

export const SCATTER_HIGH_BPS_THRESHOLD = 1_000_000; // 1 Mbps
export const SCATTER_LONG_DURATION_MS = 5 * 60_000; // 5 min

const MIN_DURATION_MS = 1_000; // 1s floor on log1p X axis
const DEFAULT_MAX_DURATION_MS = 2 * 3_600_000; // 2h default X ceiling
const MIN_BPS = 1_000; // 1 Kbps floor on log1p Y axis
const DEFAULT_MAX_BPS = 100_000_000; // 100 Mbps default Y ceiling
const ZERO_BAND_BIN_COUNT = 24;

export type ScatterRegionId = "short-high" | "long-high" | "short-low" | "long-low" | "zero";
export type ScatterProtoShape = "circle" | "square" | "triangle" | "diamond";
export type MobileDurationBucketId = "lt1m" | "1m-5m" | "5m-30m" | "30m-2h" | "gt2h";

interface ScatterTick {
  value: number;
  norm: number;
  label: string;
}

interface ScatterFlowShare {
  flowId: number;
  label: string;
  color: string;
  count: number;
}

interface ScatterProtoBreakdown {
  tcp: number;
  udp: number;
  icmp: number;
  other: number;
}

export interface ScatterCluster {
  id: string;
  x: number;
  y: number;
  xNorm: number;
  yNorm: number;
  radius: number;
  count: number;
  isCluster: boolean;
  shape: ScatterProtoShape;
  color: string;
  mixedFlow: boolean;
  isDefaultOnly: boolean;
  region: Exclude<ScatterRegionId, "zero">;
  rowIds: readonly string[];
  primaryRow: LiveConnectionRow;
  totalBpsSum: number;
  maxBps: number;
  minDurationMs: number;
  maxDurationMs: number;
  protoBreakdown: ScatterProtoBreakdown;
  flowBreakdown: readonly ScatterFlowShare[];
}

export interface ZeroRateDensityBin {
  index: number;
  x0Norm: number;
  x1Norm: number;
  centerNorm: number;
  count: number;
  density: number;
  minDurationMs: number;
  maxDurationMs: number;
  rowIds: readonly string[];
  primaryRow: LiveConnectionRow;
  color: string;
  mixedFlow: boolean;
}

interface MobileDurationBucket {
  id: MobileDurationBucketId;
  count: number;
  positiveCount: number;
  zeroCount: number;
  sharePct: number;
}

interface ConnectionsScatterModel {
  clusters: readonly ScatterCluster[];
  zeroBins: readonly ZeroRateDensityBin[];
  positiveCount: number;
  zeroRateCount: number;
  quadrantCounts: Readonly<Record<ScatterRegionId, number>>;
  xTicks: readonly ScatterTick[];
  yTicks: readonly ScatterTick[];
  thresholdXNorm: number;
  thresholdYNorm: number;
  maxDurationMs: number;
  maxBps: number;
  durationBuckets: readonly MobileDurationBucket[];
}

const X_TICK_CANDIDATES: readonly { value: number; label: string }[] = [
  { value: 10_000, label: "10s" },
  { value: 60_000, label: "1m" },
  { value: 300_000, label: "5m" },
  { value: 1_800_000, label: "30m" },
  { value: 7_200_000, label: "2h" },
  { value: 43_200_000, label: "12h" },
  { value: 86_400_000, label: "24h" },
];

const Y_TICK_CANDIDATES: readonly { value: number; label: string }[] = [
  { value: 10_000, label: "10K" },
  { value: 100_000, label: "100K" },
  { value: 1_000_000, label: "1M" },
  { value: 10_000_000, label: "10M" },
  { value: 100_000_000, label: "100M" },
  { value: 1_000_000_000, label: "1G" },
];

const MOBILE_DURATION_BUCKET_IDS: readonly MobileDurationBucketId[] = [
  "lt1m",
  "1m-5m",
  "5m-30m",
  "30m-2h",
  "gt2h",
];

export function protoShape(l4Proto: number): ScatterProtoShape {
  if (l4Proto === 6) return "circle";
  if (l4Proto === 17) return "square";
  if (l4Proto === 1 || l4Proto === 58) return "triangle";
  return "diamond";
}

export function classifyScatterRegion(
  row: Pick<LiveConnectionRow, "totalBps" | "durationMs">,
): ScatterRegionId {
  if (row.totalBps <= 0) return "zero";
  const isHigh = row.totalBps >= SCATTER_HIGH_BPS_THRESHOLD;
  const isLong = row.durationMs >= SCATTER_LONG_DURATION_MS;
  if (isHigh && !isLong) return "short-high";
  if (isHigh && isLong) return "long-high";
  if (!isHigh && !isLong) return "short-low";
  return "long-low";
}

export function matchesScatterRegion(
  row: Pick<LiveConnectionRow, "totalBps" | "durationMs">,
  region: ScatterRegionId,
): boolean {
  return classifyScatterRegion(row) === region;
}

export function classifyDurationBucket(durationMs: number): MobileDurationBucketId {
  const safe = Math.max(0, durationMs);
  if (safe < 60_000) return "lt1m";
  if (safe < 300_000) return "1m-5m";
  if (safe < 1_800_000) return "5m-30m";
  if (safe < 7_200_000) return "30m-2h";
  return "gt2h";
}

export function matchesDurationBucket(
  row: Pick<LiveConnectionRow, "durationMs">,
  bucket: MobileDurationBucketId,
): boolean {
  return classifyDurationBucket(row.durationMs) === bucket;
}

export function projectLogCoord(value: number, minVal: number, maxVal: number): number {
  const safe = Number.isFinite(value) && value > 0 ? value : 0;
  const lo = Math.log1p(minVal);
  const hi = Math.log1p(Math.max(minVal + 1, maxVal));
  if (hi <= lo) return 0;
  const norm = (Math.log1p(safe) - lo) / (hi - lo);
  return Math.max(0, Math.min(1, norm));
}

function selectSpacedTicks(
  candidates: readonly { value: number; label: string }[],
  minVal: number,
  maxVal: number,
  minSpacingNorm: number,
): ScatterTick[] {
  const out: ScatterTick[] = [];
  for (const item of candidates) {
    if (item.value > maxVal * 1.02) continue;
    const norm = projectLogCoord(item.value, minVal, maxVal);
    if (out.length > 0 && norm - out[out.length - 1]!.norm < minSpacingNorm) continue;
    out.push({ value: item.value, norm, label: item.label });
  }
  return out;
}

export function buildConnectionsScatterModel(
  rows: readonly LiveConnectionRow[],
  options: { width: number; height: number; cellPx?: number },
): ConnectionsScatterModel {
  const plotW = Math.max(120, options.width);
  const plotH = Math.max(60, options.height);
  const cellPx = Math.max(6, options.cellPx ?? 12);

  let maxObservedDuration = DEFAULT_MAX_DURATION_MS;
  let maxObservedBps = DEFAULT_MAX_BPS;
  const positiveRows: LiveConnectionRow[] = [];
  const zeroRows: LiveConnectionRow[] = [];

  const quadrantCounts: Record<ScatterRegionId, number> = {
    "short-high": 0,
    "long-high": 0,
    "short-low": 0,
    "long-low": 0,
    zero: 0,
  };

  const bucketStats = new Map<MobileDurationBucketId, { count: number; positive: number; zero: number }>();
  for (const id of MOBILE_DURATION_BUCKET_IDS) {
    bucketStats.set(id, { count: 0, positive: 0, zero: 0 });
  }

  for (const row of rows) {
    if (row.durationMs > maxObservedDuration) maxObservedDuration = row.durationMs;
    const region = classifyScatterRegion(row);
    quadrantCounts[region] += 1;

    const bId = classifyDurationBucket(row.durationMs);
    const bStat = bucketStats.get(bId)!;
    bStat.count += 1;

    if (row.totalBps > 0) {
      bStat.positive += 1;
      positiveRows.push(row);
      if (row.totalBps > maxObservedBps) maxObservedBps = row.totalBps;
    } else {
      bStat.zero += 1;
      zeroRows.push(row);
    }
  }

  const thresholdXNorm = projectLogCoord(SCATTER_LONG_DURATION_MS, MIN_DURATION_MS, maxObservedDuration);
  const thresholdYNorm = projectLogCoord(SCATTER_HIGH_BPS_THRESHOLD, MIN_BPS, maxObservedBps);

  // Pixel-grid aggregation for positive-rate connections so 600+ rows stay smooth and readable.
  const grid = new Map<
    string,
    {
      rows: LiveConnectionRow[];
      sumX: number;
      sumY: number;
      sumXNorm: number;
      sumYNorm: number;
    }
  >();

  for (const row of positiveRows) {
    const xNorm = projectLogCoord(row.durationMs, MIN_DURATION_MS, maxObservedDuration);
    const yNorm = projectLogCoord(row.totalBps, MIN_BPS, maxObservedBps);
    const px = xNorm * plotW;
    const py = (1 - yNorm) * plotH;
    const gx = Math.floor(px / cellPx);
    const gy = Math.floor(py / cellPx);
    const region = classifyScatterRegion(row);
    const key = `${region}:${gx}:${gy}`;
    let cell = grid.get(key);
    if (!cell) {
      cell = { rows: [], sumX: 0, sumY: 0, sumXNorm: 0, sumYNorm: 0 };
      grid.set(key, cell);
    }
    cell.rows.push(row);
    cell.sumX += px;
    cell.sumY += py;
    cell.sumXNorm += xNorm;
    cell.sumYNorm += yNorm;
  }

  const clusters: ScatterCluster[] = [];
  for (const [key, cell] of grid.entries()) {
    const count = cell.rows.length;
    const avgX = Math.max(5, Math.min(plotW - 5, cell.sumX / count));
    const avgY = Math.max(5, Math.min(plotH - 5, cell.sumY / count));
    const avgXNorm = cell.sumXNorm / count;
    const avgYNorm = cell.sumYNorm / count;

    let primaryRow = cell.rows[0]!;
    let totalBpsSum = 0;
    let minDurationMs = primaryRow.durationMs;
    let maxDurationMs = primaryRow.durationMs;
    const protoBreakdown: ScatterProtoBreakdown = { tcp: 0, udp: 0, icmp: 0, other: 0 };
    const shapes = new Set<ScatterProtoShape>();
    const flowMap = new Map<number, ScatterFlowShare>();
    const rowIds: string[] = [];

    for (const row of cell.rows) {
      rowIds.push(row.id);
      totalBpsSum += row.totalBps;
      if (row.totalBps > primaryRow.totalBps) primaryRow = row;
      if (row.durationMs < minDurationMs) minDurationMs = row.durationMs;
      if (row.durationMs > maxDurationMs) maxDurationMs = row.durationMs;

      const shape = protoShape(row.l4Proto);
      shapes.add(shape);
      if (row.l4Proto === 6) protoBreakdown.tcp += 1;
      else if (row.l4Proto === 17) protoBreakdown.udp += 1;
      else if (row.l4Proto === 1 || row.l4Proto === 58) protoBreakdown.icmp += 1;
      else protoBreakdown.other += 1;

      const existingFlow = flowMap.get(row.flowId);
      if (existingFlow) {
        existingFlow.count += 1;
      } else {
        flowMap.set(row.flowId, {
          flowId: row.flowId,
          label: row.flowLabel,
          color: row.flowColor,
          count: 1,
        });
      }
    }

    const flowBreakdown = [...flowMap.values()].sort((a, b) => b.count - a.count || a.flowId - b.flowId);
    const mixedFlow = flowBreakdown.length > 1;
    const isDefaultOnly = flowBreakdown.length === 1 && flowBreakdown[0]!.flowId === 0;
    const color = mixedFlow ? FLOW_COLOR_CSS.slate : (flowBreakdown[0]?.color ?? FLOW_COLOR_CSS.slate);
    const shape: ScatterProtoShape = shapes.size === 1 ? [...shapes][0]! : "circle";
    const radius = count === 1 ? 3.2 : Math.min(11, 3.4 + Math.sqrt(count) * 1.45);
    const region = classifyScatterRegion(primaryRow) as Exclude<ScatterRegionId, "zero">;

    clusters.push({
      id: key,
      x: avgX,
      y: avgY,
      xNorm: avgXNorm,
      yNorm: avgYNorm,
      radius,
      count,
      isCluster: count > 1,
      shape,
      color,
      mixedFlow,
      isDefaultOnly,
      region,
      rowIds,
      primaryRow,
      totalBpsSum,
      maxBps: primaryRow.totalBps,
      minDurationMs,
      maxDurationMs,
      protoBreakdown,
      flowBreakdown,
    });
  }

  // Draw quiet default-flow points first, then policy flows, then high-throughput points on top.
  clusters.sort((a, b) => {
    if (a.isDefaultOnly !== b.isDefaultOnly) return a.isDefaultOnly ? -1 : 1;
    return a.maxBps - b.maxBps;
  });

  // Bin zero-rate connections across the same log1p(durationMs) X axis for the bottom density band.
  const rawZeroBins: LiveConnectionRow[][] = Array.from({ length: ZERO_BAND_BIN_COUNT }, () => []);
  for (const row of zeroRows) {
    const xNorm = projectLogCoord(row.durationMs, MIN_DURATION_MS, maxObservedDuration);
    const binIdx = Math.min(ZERO_BAND_BIN_COUNT - 1, Math.floor(xNorm * ZERO_BAND_BIN_COUNT));
    rawZeroBins[binIdx]!.push(row);
  }
  const maxZeroBinCount = rawZeroBins.reduce((max, list) => Math.max(max, list.length), 0);
  const zeroBins: ZeroRateDensityBin[] = [];
  for (let idx = 0; idx < ZERO_BAND_BIN_COUNT; idx++) {
    const list = rawZeroBins[idx]!;
    if (list.length === 0) continue;
    let minDurationMs = list[0]!.durationMs;
    let maxDurationMs = list[0]!.durationMs;
    const flowIds = new Set<number>();
    const rowIds: string[] = [];
    for (const row of list) {
      rowIds.push(row.id);
      flowIds.add(row.flowId);
      if (row.durationMs < minDurationMs) minDurationMs = row.durationMs;
      if (row.durationMs > maxDurationMs) maxDurationMs = row.durationMs;
    }
    const mixedFlow = flowIds.size > 1;
    const x0Norm = idx / ZERO_BAND_BIN_COUNT;
    const x1Norm = (idx + 1) / ZERO_BAND_BIN_COUNT;
    zeroBins.push({
      index: idx,
      x0Norm,
      x1Norm,
      centerNorm: (x0Norm + x1Norm) / 2,
      count: list.length,
      density: maxZeroBinCount > 0 ? list.length / maxZeroBinCount : 0,
      minDurationMs,
      maxDurationMs,
      rowIds,
      primaryRow: list[0]!,
      color: mixedFlow ? FLOW_COLOR_CSS.slate : list[0]!.flowColor,
      mixedFlow,
    });
  }

  const totalCount = rows.length;
  const durationBuckets: MobileDurationBucket[] = MOBILE_DURATION_BUCKET_IDS.map((id) => {
    const stat = bucketStats.get(id)!;
    return {
      id,
      count: stat.count,
      positiveCount: stat.positive,
      zeroCount: stat.zero,
      sharePct: totalCount > 0 ? Math.round((stat.count * 100) / totalCount) : 0,
    };
  });

  return {
    clusters,
    zeroBins,
    positiveCount: positiveRows.length,
    zeroRateCount: zeroRows.length,
    quadrantCounts,
    xTicks: selectSpacedTicks(X_TICK_CANDIDATES, MIN_DURATION_MS, maxObservedDuration, 0.09),
    yTicks: selectSpacedTicks(Y_TICK_CANDIDATES, MIN_BPS, maxObservedBps, 0.14),
    thresholdXNorm,
    thresholdYNorm,
    maxDurationMs: maxObservedDuration,
    maxBps: maxObservedBps,
    durationBuckets,
  };
}

export function findNearestScatterCluster(
  clusters: readonly ScatterCluster[],
  px: number,
  py: number,
  hitPadding = 8,
): ScatterCluster | null {
  let best: ScatterCluster | null = null;
  let bestScore = Number.POSITIVE_INFINITY;
  for (const cluster of clusters) {
    const dx = cluster.x - px;
    const dy = cluster.y - py;
    const dist = Math.hypot(dx, dy);
    const maxDist = cluster.radius + hitPadding;
    if (dist <= maxDist) {
      // Slightly prefer direct hits inside a cluster radius over merely adjacent points.
      const score = dist <= cluster.radius ? dist * 0.5 : dist;
      if (score < bestScore) {
        bestScore = score;
        best = cluster;
      }
    }
  }
  return best;
}
