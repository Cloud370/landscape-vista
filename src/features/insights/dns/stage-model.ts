import type { DnsSummaryData } from "../../../lib/api/insights-meta.ts";

export interface DnsMinutePoint {
  start_ms: number;
  queries: number;
  hits: number;
  blocks: number;
  errors: number;
}

export interface DnsLatencyBucket {
  upperMs: number | null;
  count: number;
}

export type DnsRiverBranchKey = "cached" | "uncached" | "filtered" | "blocked" | "failures";
type DnsRiverTone = "cache" | "dnsMiss" | "dnsFilter" | "dnsBlock" | "dnsError";

interface DnsRiverBranch {
  key: DnsRiverBranchKey;
  tone: DnsRiverTone;
  cssColor: string;
  value: number;
  sharePct: number;
  srcY0: number;
  srcY1: number;
  dstCenterY: number;
  ribbonThickness: number;
  hasGuideStroke: boolean;
  ribbonPath: string | null;
  guidePath: string;
}

interface DnsRiverModel {
  totalQueries: number;
  trunkY0: number;
  trunkY1: number;
  rowHeight: number;
  height: number;
  branches: readonly DnsRiverBranch[];
}

interface DnsMinutePulse {
  startMs: number;
  queries: number;
  hits: number;
  blocks: number;
  errors: number;
  heightPct: number;
  hitRatio: number;
  errorRatio: number;
}

interface NormalizedLatencyBucket {
  key: string;
  lowerMs: number | null;
  upperMs: number | null;
  isTail: boolean;
  isSlow: boolean;
  label: string;
  count: number;
  sharePct: number;
  heightPct: number;
}

interface LatencyRulerTick {
  ms: number;
  norm: number;
  label: string;
}

type LatencyRulerMarkerId = "p50" | "avg" | "p95" | "p99" | "max";

interface LatencyRulerMarker {
  id: LatencyRulerMarkerId;
  ids: readonly LatencyRulerMarkerId[];
  ms: number;
  norm: number;
  shape: "needle" | "diamond";
  lane: 0 | 1;
  elevated: boolean;
}

export interface LatencyRulerModel {
  hasSamples: boolean;
  crowded: boolean;
  domainMaxMs: number;
  ticks: readonly LatencyRulerTick[];
  markers: readonly LatencyRulerMarker[];
}

const RIVER_SPECS: readonly { key: DnsRiverBranchKey; tone: DnsRiverTone; cssColor: string }[] = [
  { key: "cached", tone: "cache", cssColor: "var(--vista-cache)" },
  { key: "uncached", tone: "dnsMiss", cssColor: "var(--vista-dns-miss)" },
  { key: "filtered", tone: "dnsFilter", cssColor: "var(--vista-dns-filter)" },
  { key: "blocked", tone: "dnsBlock", cssColor: "var(--vista-dns-block)" },
  { key: "failures", tone: "dnsError", cssColor: "var(--vista-danger)" },
];

function bezierRibbonPath(
  width: number,
  sy0: number,
  sy1: number,
  dy0: number,
  dy1: number,
): string {
  const cx1 = width * 0.44;
  const cx2 = width * 0.56;
  return [
    `M 0 ${sy0.toFixed(2)}`,
    `C ${cx1.toFixed(2)} ${sy0.toFixed(2)}, ${cx2.toFixed(2)} ${dy0.toFixed(2)}, ${width.toFixed(2)} ${dy0.toFixed(2)}`,
    `L ${width.toFixed(2)} ${dy1.toFixed(2)}`,
    `C ${cx2.toFixed(2)} ${dy1.toFixed(2)}, ${cx1.toFixed(2)} ${sy1.toFixed(2)}, 0 ${sy1.toFixed(2)}`,
    "Z",
  ].join(" ");
}

function bezierGuidePath(width: number, sy: number, dy: number): string {
  const cx1 = width * 0.44;
  const cx2 = width * 0.56;
  return `M 0 ${sy.toFixed(2)} C ${cx1.toFixed(2)} ${sy.toFixed(2)}, ${cx2.toFixed(2)} ${dy.toFixed(2)}, ${width.toFixed(2)} ${dy.toFixed(2)}`;
}

export function buildDnsRiverModel(
  summary: DnsSummaryData,
  options: { width?: number; height?: number } = {},
): DnsRiverModel {
  const width = Math.max(80, options.width ?? 220);
  const height = Math.max(150, options.height ?? 190);
  const rowCount = RIVER_SPECS.length;
  const rowHeight = height / rowCount;

  const rawValues: Record<DnsRiverBranchKey, number> = {
    cached: Math.max(0, summary.cacheHits),
    uncached: Math.max(0, summary.effective - summary.cacheHits),
    filtered: Math.max(0, summary.filtered),
    blocked: Math.max(0, summary.blocked),
    failures: Math.max(0, summary.errors),
  };

  const totalQueries = Math.max(0, summary.queries);
  const branchSum = Object.values(rawValues).reduce((sum, v) => sum + v, 0);
  const trunkHeight = Math.round(height * 0.68);
  const trunkY0 = (height - trunkHeight) / 2;
  const trunkY1 = trunkY0 + trunkHeight;

  let cursorY = trunkY0;
  const branches: DnsRiverBranch[] = RIVER_SPECS.map((spec, idx) => {
    const value = rawValues[spec.key];
    const dstCenterY = rowHeight * (idx + 0.5);
    const sharePct = totalQueries > 0 ? (value * 100) / totalQueries : 0;

    // Strictly proportional ribbon thickness (never distorted for tiny streams);
    // tiny non-zero streams stay unmistakably traceable via a 1.5px semantic guide stroke.
    const ribbonThickness = branchSum > 0 && value > 0 ? (value / branchSum) * trunkHeight : 0;
    const srcY0 = cursorY;
    const srcY1 = cursorY + ribbonThickness;
    cursorY = srcY1;

    const srcCenterY = ribbonThickness > 0
      ? (srcY0 + srcY1) / 2
      : trunkY0 + ((idx + 0.5) / rowCount) * trunkHeight;

    const dstRibbonHalf = Math.min(rowHeight * 0.38, ribbonThickness / 2);
    const ribbonPath =
      ribbonThickness > 0.05
        ? bezierRibbonPath(width, srcY0, srcY1, dstCenterY - dstRibbonHalf, dstCenterY + dstRibbonHalf)
        : null;

    return {
      key: spec.key,
      tone: spec.tone,
      cssColor: spec.cssColor,
      value,
      sharePct,
      srcY0,
      srcY1,
      dstCenterY,
      ribbonThickness,
      hasGuideStroke: value > 0,
      ribbonPath,
      guidePath: bezierGuidePath(width, srcCenterY, dstCenterY),
    };
  });

  return {
    totalQueries,
    trunkY0,
    trunkY1,
    rowHeight,
    height,
    branches,
  };
}

export function buildDnsMinutePulses(minutes: readonly DnsMinutePoint[] | null | undefined): DnsMinutePulse[] {
  if (!minutes || minutes.length === 0) return [];
  const sorted = [...minutes].sort((a, b) => a.start_ms - b.start_ms);
  const maxQueries = sorted.reduce((max, item) => Math.max(max, Math.max(0, item.queries)), 0);
  return sorted.map((item) => {
    const queries = Math.max(0, item.queries);
    const hits = Math.max(0, Math.min(queries, item.hits));
    const blocks = Math.max(0, item.blocks);
    const errors = Math.max(0, item.errors);
    const heightPct = maxQueries > 0 && queries > 0 ? Math.max(12, Math.round((queries / maxQueries) * 100)) : 0;
    return {
      startMs: item.start_ms,
      queries,
      hits,
      blocks,
      errors,
      heightPct,
      hitRatio: queries > 0 ? hits / queries : 0,
      errorRatio: queries > 0 ? Math.min(1, errors / queries) : 0,
    };
  });
}

export function normalizeLatencyBuckets(
  buckets: readonly DnsLatencyBucket[] | null | undefined,
): NormalizedLatencyBucket[] {
  if (!buckets || buckets.length === 0) return [];
  const sorted = [...buckets].sort((a, b) => {
    if (a.upperMs === null && b.upperMs === null) return 0;
    if (a.upperMs === null) return 1;
    if (b.upperMs === null) return -1;
    return a.upperMs - b.upperMs;
  });

  const total = sorted.reduce((sum, b) => sum + Math.max(0, b.count), 0);
  const maxCount = sorted.reduce((max, b) => Math.max(max, Math.max(0, b.count)), 0);

  let prevUpper: number | null = null;
  return sorted.map((bucket, idx) => {
    const count = Math.max(0, bucket.count);
    const isTail = bucket.upperMs === null;
    const lowerMs = prevUpper;
    const label = isTail
      ? prevUpper !== null
        ? `>${prevUpper}ms`
        : "tail"
      : `≤${bucket.upperMs}ms`;
    if (bucket.upperMs !== null) prevUpper = bucket.upperMs;

    const isSlow = isTail || (lowerMs !== null && lowerMs >= 200);
    // Guarantee non-zero buckets (especially the slow tail) stay visibly legible without falsifying zero buckets.
    const heightPct =
      count <= 0 || maxCount <= 0
        ? 0
        : Math.max(7, Math.round((count / maxCount) * 100));

    return {
      key: isTail ? `tail-${idx}` : `le-${bucket.upperMs}`,
      lowerMs,
      upperMs: bucket.upperMs,
      isTail,
      isSlow,
      label,
      count,
      sharePct: total > 0 ? (count * 100) / total : 0,
      heightPct,
    };
  });
}

const RULER_CEILINGS = [250, 500, 1000, 2000, 5000, 10000] as const;
const RULER_TICK_CANDIDATES = [0, 5, 20, 50, 200, 500, 1000, 2000, 5000] as const;

export function positionOnLogRuler(ms: number, domainMaxMs: number): number {
  const safeMs = Number.isFinite(ms) && ms > 0 ? ms : 0;
  const safeMax = Math.max(10, domainMaxMs);
  const norm = Math.log1p(safeMs) / Math.log1p(safeMax);
  return Math.max(0, Math.min(1, norm));
}

export function buildLatencyRuler(input: {
  averageMs: number;
  p50Ms: number;
  p95Ms: number;
  p99Ms: number;
  maxMs?: number;
  includeMax?: boolean;
  hasSamples: boolean;
}): LatencyRulerModel {
  if (!input.hasSamples) {
    return {
      hasSamples: false,
      crowded: false,
      domainMaxMs: 250,
      ticks: [
        { ms: 0, norm: 0, label: "0" },
        { ms: 5, norm: positionOnLogRuler(5, 250), label: "5ms" },
        { ms: 20, norm: positionOnLogRuler(20, 250), label: "20ms" },
        { ms: 50, norm: positionOnLogRuler(50, 250), label: "50ms" },
        { ms: 200, norm: positionOnLogRuler(200, 250), label: "200ms" },
      ],
      markers: [],
    };
  }

  const maxObserved = Math.max(
    input.p50Ms,
    input.averageMs,
    input.p95Ms,
    input.p99Ms,
    input.includeMax && input.maxMs != null ? input.maxMs : 0,
  );
  const desiredMax = Math.max(250, maxObserved * 1.12);
  const domainMaxMs =
    RULER_CEILINGS.find((cap) => cap >= desiredMax) ?? Math.ceil(desiredMax / 1000) * 1000;

  const ticks: LatencyRulerTick[] = [];
  for (const ms of RULER_TICK_CANDIDATES) {
    if (ms > domainMaxMs * 1.01) continue;
    const norm = positionOnLogRuler(ms, domainMaxMs);
    if (ticks.length > 0 && norm - ticks[ticks.length - 1]!.norm < 0.12) continue;
    ticks.push({
      ms,
      norm,
      label: ms === 0 ? "0" : ms >= 1000 ? `${ms / 1000}s` : `${ms}ms`,
    });
  }

  const rawMarkers: { id: LatencyRulerMarkerId; ms: number }[] = [
    { id: "p50", ms: Math.max(0, input.p50Ms) },
    { id: "avg", ms: Math.max(0, input.averageMs) },
    { id: "p95", ms: Math.max(0, input.p95Ms) },
    { id: "p99", ms: Math.max(0, input.p99Ms) },
  ];
  if (input.includeMax && input.maxMs != null && Number.isFinite(input.maxMs)) {
    rawMarkers.push({ id: "max", ms: Math.max(0, input.maxMs) });
  }

  // Merge markers that share the exact same rounded millisecond position so labels never collide.
  const grouped = new Map<number, { ids: LatencyRulerMarkerId[]; ms: number }>();
  for (const item of rawMarkers) {
    const key = Math.round(item.ms * 10) / 10;
    const existing = grouped.get(key);
    if (existing) {
      existing.ids.push(item.id);
    } else {
      grouped.set(key, { ids: [item.id], ms: item.ms });
    }
  }

  const positioned = [...grouped.values()]
    .map((group) => ({
      id: group.ids[0]!,
      ids: group.ids,
      ms: group.ms,
      norm: positionOnLogRuler(group.ms, domainMaxMs),
      shape: (group.ids.length === 1 && group.ids[0] === "avg" ? "diamond" : "needle") as "needle" | "diamond",
      elevated: group.ids.some((id) => id === "p95" || id === "p99" || id === "max") && group.ms >= 200,
    }))
    .sort((a, b) => a.norm - b.norm);

  // Detect severe crowding (>= 3 distinct marker positions packed within 0.24 normalized width).
  let crowded = false;
  for (let i = 0; i + 2 < positioned.length; i++) {
    if (positioned[i + 2]!.norm - positioned[i]!.norm < 0.24) {
      crowded = true;
      break;
    }
  }

  // Alternate top/bottom label lanes when adjacent markers fall close on the log scale.
  const markers: LatencyRulerMarker[] = [];
  let prevNorm = -1;
  let prevLane: 0 | 1 = 0;
  for (const item of positioned) {
    const tooClose = prevNorm >= 0 && item.norm - prevNorm < 0.14;
    const lane: 0 | 1 = tooClose ? (prevLane === 0 ? 1 : 0) : 0;
    markers.push({ ...item, lane });
    prevNorm = item.norm;
    prevLane = lane;
  }

  return {
    hasSamples: true,
    crowded,
    domainMaxMs,
    ticks,
    markers,
  };
}
