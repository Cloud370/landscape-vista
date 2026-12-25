export type OffsetTone = "healthy" | "warn" | "danger" | "accent" | "neutral";

interface TimeOffsetScaleModel {
  readonly hasReading: boolean;
  readonly offsetMs: number | null;
  readonly halfRangeMs: number;
  readonly expanded: boolean;
  /** Signed normalized position in [-1, 1]; 0 when no reading. */
  readonly normalized: number;
  /** SVG ruler horizontal percent in [0, 100]; 50 is dead-center zero. */
  readonly positionPct: number;
  readonly direction: "ahead" | "behind" | "zero" | "none";
  /** Symmetric major tick values in ms: [-R, -R/2, 0, +R/2, +R]. */
  readonly majorTicksMs: readonly [number, number, number, number, number];
  /** Half-width of the nominal low-jitter band around zero (percentage of full ruler width). */
  readonly nominalBandHalfPct: number;
  readonly exceedsStepThreshold: boolean;
  readonly displayValue: string;
  readonly displayUnit: "ms" | "s" | null;
}

export interface RetentionLaneInput {
  readonly id: string;
  readonly group: "connect" | "dns";
  readonly days: number | null | undefined;
  readonly active: boolean;
  readonly memoryOnly: boolean;
}

export interface RetentionRulerTick {
  readonly days: number;
  /** Projected horizontal percent in [0, 100]. */
  readonly positionPct: number;
}

export interface RetentionRulerLane {
  readonly id: string;
  readonly group: "connect" | "dns";
  readonly days: number;
  readonly ratio: number;
  readonly widthPct: number;
  readonly active: boolean;
  readonly memoryOnly: boolean;
}

interface RetentionRulerModel {
  readonly axisMaxDays: number;
  readonly maxConfiguredDays: number;
  readonly ticks: readonly RetentionRulerTick[];
  readonly lanes: readonly RetentionRulerLane[];
}

const MINUS_SIGN = "\u2212";
const BASE_OFFSET_HALF_RANGE_MS = 50;
const OFFSET_SCALE_STEPS_MS = [50, 100, 250, 500, 1000, 2500, 5000, 10_000] as const;
const RETENTION_DEFAULT_AXIS_DAYS = 30;
const RETENTION_MIN_AXIS_DAYS = 7;
const RETENTION_TICK_CANDIDATES = [0, 1, 7, 30, 90, 180, 365, 730, 1095] as const;

function sanitizeFinite(value: number | null | undefined): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function sanitizeNonNegativeInt(value: number | null | undefined): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return 0;
  return Math.trunc(value);
}

/**
 * Pick an honest symmetric half-range (in ms) for the zero-centered NTP offset dial.
 * Keeps ±50ms as the calm baseline and expands cleanly in readable industrial steps
 * whenever a real offset exceeds the baseline.
 */
export function selectOffsetHalfRangeMs(absOffsetMs: number): number {
  if (!Number.isFinite(absOffsetMs) || absOffsetMs <= BASE_OFFSET_HALF_RANGE_MS) {
    return BASE_OFFSET_HALF_RANGE_MS;
  }
  for (const step of OFFSET_SCALE_STEPS_MS) {
    if (absOffsetMs <= step) return step;
  }
  const magnitude = Math.pow(10, Math.floor(Math.log10(absOffsetMs)));
  const normalized = absOffsetMs / magnitude;
  if (normalized <= 2) return 2 * magnitude;
  if (normalized <= 5) return 5 * magnitude;
  return 10 * magnitude;
}

/**
 * Format a signed NTP offset with typographic minus (`−`) and clean unit scaling
 * for very large drifts (>= 10,000 ms).
 */
export function formatSignedOffset(offsetMs: number | null | undefined): {
  value: string;
  unit: "ms" | "s" | null;
} {
  const safe = sanitizeFinite(offsetMs);
  if (safe === null) return { value: "--", unit: null };
  const abs = Math.abs(safe);
  if (abs < 0.05) {
    return { value: "0.0", unit: "ms" };
  }
  const sign = safe < 0 ? MINUS_SIGN : "+";
  if (abs >= 10_000) {
    return { value: `${sign}${(abs / 1000).toFixed(2)}`, unit: "s" };
  }
  if (abs >= 1000) {
    return { value: `${sign}${Math.round(abs)}`, unit: "ms" };
  }
  return { value: `${sign}${abs.toFixed(1)}`, unit: "ms" };
}

/** Format a symmetric axis tick value in compact industrial form (e.g. `−50`, `0`, `+50`, `+2.5s`). */
export function formatOffsetTick(ms: number): string {
  if (ms === 0) return "0";
  const sign = ms < 0 ? MINUS_SIGN : "+";
  const abs = Math.abs(ms);
  if (abs >= 1000) {
    const secs = abs / 1000;
    const formatted = Number.isInteger(secs) ? String(secs) : secs.toFixed(1);
    return `${sign}${formatted}s`;
  }
  return `${sign}${abs}`;
}

/** Format the symmetric full range label cleanly without duplicate units (e.g. `±50 ms`, `±2.5 s`). */
export function formatOffsetRange(halfRangeMs: number): string {
  const abs = Math.abs(halfRangeMs);
  if (abs >= 1000) {
    const secs = abs / 1000;
    const formatted = Number.isInteger(secs) ? String(secs) : secs.toFixed(1);
    return `±${formatted} s`;
  }
  return `±${abs} ms`;
}

/**
 * Compute normalized geometry for the zero-centered NTP offset dial.
 * Zero is strictly centered at 50%; negative offsets sit left, positive sit right.
 */
export function computeTimeOffsetScale(
  offsetMs: number | null | undefined,
  stepThresholdMs?: number | null,
): TimeOffsetScaleModel {
  const safeOffset = sanitizeFinite(offsetMs);
  const safeThreshold = sanitizeFinite(stepThresholdMs);

  if (safeOffset === null) {
    const half = BASE_OFFSET_HALF_RANGE_MS;
    return {
      hasReading: false,
      offsetMs: null,
      halfRangeMs: half,
      expanded: false,
      normalized: 0,
      positionPct: 50,
      direction: "none",
      majorTicksMs: [-half, -half / 2, 0, half / 2, half],
      nominalBandHalfPct: (10 / half) * 50,
      exceedsStepThreshold: false,
      displayValue: "--",
      displayUnit: null,
    };
  }

  const abs = Math.abs(safeOffset);
  const halfRangeMs = selectOffsetHalfRangeMs(abs);
  const rawNorm = safeOffset / halfRangeMs;
  const normalized = Math.max(-1, Math.min(1, rawNorm));
  const positionPct = 50 + normalized * 50;
  const direction = abs < 0.05 ? "zero" : safeOffset > 0 ? "ahead" : "behind";
  const formatted = formatSignedOffset(safeOffset);
  // Highlight the quiet ±10ms precision band around zero when visible on the active scale.
  const nominalBandHalfPct = Math.min(20, (10 / halfRangeMs) * 50);
  const exceedsStepThreshold = safeThreshold !== null && safeThreshold > 0 && abs >= safeThreshold;

  return {
    hasReading: true,
    offsetMs: safeOffset,
    halfRangeMs,
    expanded: halfRangeMs > BASE_OFFSET_HALF_RANGE_MS,
    normalized,
    positionPct,
    direction,
    majorTicksMs: [-halfRangeMs, -halfRangeMs / 2, 0, halfRangeMs / 2, halfRangeMs],
    nominalBandHalfPct,
    exceedsStepThreshold,
    displayValue: formatted.value,
    displayUnit: formatted.unit,
  };
}

/** Resolve the semantic tone for the dial needle and readout without coloring normal drift red. */
export function resolveOffsetNeedleTone(
  badgeTone: OffsetTone,
  scale: Pick<TimeOffsetScaleModel, "hasReading" | "exceedsStepThreshold">,
): OffsetTone {
  if (!scale.hasReading || badgeTone === "neutral") return "neutral";
  if (badgeTone === "danger") return "danger";
  if (badgeTone === "warn" || scale.exceedsStepThreshold) return "warn";
  return badgeTone;
}

/**
 * Project retention days onto [0, 1] using a smooth log1p ruler so both 1-day
 * high-frequency buckets and 30..365-day long horizons remain legible and align
 * accurately with the graduated ruler ticks.
 */
export function projectRetentionRatio(days: number, axisMaxDays: number): number {
  const safeDays = sanitizeNonNegativeInt(days);
  if (safeDays <= 0 || !Number.isFinite(axisMaxDays) || axisMaxDays <= 0) return 0;
  const clamped = Math.min(safeDays, axisMaxDays);
  const ratio = Math.log1p(clamped) / Math.log1p(axisMaxDays);
  return Math.max(0, Math.min(1, ratio));
}

function selectRetentionAxisMax(maxConfiguredDays: number): number {
  if (maxConfiguredDays <= 0) return RETENTION_DEFAULT_AXIS_DAYS;
  if (maxConfiguredDays <= RETENTION_MIN_AXIS_DAYS) return RETENTION_MIN_AXIS_DAYS;
  return maxConfiguredDays;
}

function buildRetentionTicks(axisMaxDays: number, minGapPct: number): RetentionRulerTick[] {
  const rawTicks: RetentionRulerTick[] = [{ days: 0, positionPct: 0 }];
  for (const candidate of RETENTION_TICK_CANDIDATES) {
    if (candidate <= 0 || candidate >= axisMaxDays) continue;
    rawTicks.push({
      days: candidate,
      positionPct: projectRetentionRatio(candidate, axisMaxDays) * 100,
    });
  }
  rawTicks.push({ days: axisMaxDays, positionPct: 100 });

  // Thin intermediate ticks so adjacent labels stay cleanly separated on narrow rails.
  const kept: RetentionRulerTick[] = [rawTicks[0]!];
  const last = rawTicks[rawTicks.length - 1]!;
  for (let i = 1; i < rawTicks.length - 1; i++) {
    const tick = rawTicks[i]!;
    const prev = kept[kept.length - 1]!;
    if (tick.positionPct - prev.positionPct >= minGapPct && last.positionPct - tick.positionPct >= minGapPct) {
      kept.push(tick);
    }
  }
  kept.push(last);
  return kept;
}

export function computeRetentionRulerModel(
  inputs: readonly RetentionLaneInput[],
  options?: { minTickGapPct?: number },
): RetentionRulerModel {
  const sanitized = inputs.map((item) => ({
    ...item,
    days: sanitizeNonNegativeInt(item.days),
  }));
  const maxConfiguredDays = sanitized.reduce((max, item) => Math.max(max, item.days), 0);
  const axisMaxDays = selectRetentionAxisMax(maxConfiguredDays);
  const minTickGapPct = options?.minTickGapPct ?? 18;
  const ticks = buildRetentionTicks(axisMaxDays, minTickGapPct);

  const lanes: RetentionRulerLane[] = sanitized.map((item) => {
    const ratio = projectRetentionRatio(item.days, axisMaxDays);
    return {
      id: item.id,
      group: item.group,
      days: item.days,
      ratio,
      widthPct: ratio * 100,
      active: item.active,
      memoryOnly: item.memoryOnly,
    };
  });

  return {
    axisMaxDays,
    maxConfiguredDays,
    ticks,
    lanes,
  };
}

interface CompactDuration {
  readonly unit: "s" | "m" | "h" | "hm" | "d";
  readonly primary: number;
  readonly secondary?: number;
}

/** Decompose seconds into clean compact units for countdowns and interval hints. */
export function decomposeCompactDuration(seconds: number | null | undefined): CompactDuration | null {
  if (typeof seconds !== "number" || !Number.isFinite(seconds) || seconds < 0) return null;
  const total = Math.round(seconds);
  if (total < 60) return { unit: "s", primary: total };
  if (total < 3600) return { unit: "m", primary: Math.round(total / 60) };
  if (total < 86_400) {
    const hours = Math.floor(total / 3600);
    const remMins = Math.round((total % 3600) / 60);
    if (remMins === 0 || remMins === 60) {
      return { unit: "h", primary: remMins === 60 ? hours + 1 : hours };
    }
    return { unit: "hm", primary: hours, secondary: remMins };
  }
  return { unit: "d", primary: Math.round(total / 86_400) };
}

/**
 * Format an epoch millisecond timestamp as 24-hour HH:MM:SS, honoring the router's
 * configured IANA timezone when valid and falling back cleanly otherwise.
 */
export function formatSyncTimestamp(
  epochMs: number | null,
  locale: string,
  routerTimeZone?: string | null,
): string | null {
  if (epochMs === null || !Number.isFinite(epochMs)) return null;
  const date = new Date(epochMs);
  const tz = routerTimeZone?.trim();
  if (tz) {
    try {
      return new Intl.DateTimeFormat(locale, {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hour12: false,
        timeZone: tz,
      }).format(date);
    } catch {
      // Invalid or unrecognized IANA timezone string: fall back to browser locale formatting.
    }
  }
  return date.toLocaleTimeString(locale, { hour12: false });
}
