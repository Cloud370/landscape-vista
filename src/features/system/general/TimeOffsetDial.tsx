import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { FormError } from "@/components/ui/input";
import { Tooltip } from "@/components/ui/tooltip";
import {
  normalizeEpochMs,
  timeSyncBadgeTone,
  type TimeSyncStatus,
} from "@/lib/domain/system-config-forms";
import { cn } from "@/lib/utils";
import {
  computeTimeOffsetScale,
  decomposeCompactDuration,
  formatOffsetRange,
  formatOffsetTick,
  formatSyncTimestamp,
  resolveOffsetNeedleTone,
  type OffsetTone,
} from "./telemetry-models";

const DIAL_LEFT_X = 18;
const DIAL_RIGHT_X = 302;
const DIAL_WIDTH = DIAL_RIGHT_X - DIAL_LEFT_X;
const DIAL_CENTER_X = DIAL_LEFT_X + DIAL_WIDTH / 2;
const DIAL_AXIS_Y = 22;
const DIAL_TICK_COUNT = 20;

const TONE_CSS_VAR: Record<OffsetTone, string> = {
  healthy: "var(--vista-healthy)",
  warn: "var(--vista-warn)",
  danger: "var(--vista-danger)",
  accent: "var(--vista-accent)",
  neutral: "var(--vista-text-tertiary)",
};

const TONE_TEXT_CLASS: Record<OffsetTone, string> = {
  healthy: "text-ink",
  warn: "text-warn",
  danger: "text-danger",
  accent: "text-accent",
  neutral: "text-muted",
};

function hasDistinctActionDetail(status: TimeSyncStatus): boolean {
  if (status.sync_stage === "disabled") return false;
  if (status.sync_stage === "startup" && status.last_action === "startup") return false;
  if (status.sync_stage === "fallback" && status.last_action === "fallback_system") return false;
  return true;
}

export function formatCompactDuration(t: TFunction, seconds: number | null | undefined): string | null {
  const parts = decomposeCompactDuration(seconds);
  if (!parts) return null;
  switch (parts.unit) {
    case "s":
      return t("general.time.durationSeconds", { count: parts.primary });
    case "m":
      return t("general.time.durationMinutes", { count: parts.primary });
    case "h":
      return t("general.time.durationHours", { count: parts.primary });
    case "hm":
      return t("general.time.durationHoursMinutes", { hours: parts.primary, minutes: parts.secondary });
    case "d":
      return t("general.time.durationDays", { count: parts.primary });
  }
}

function SymmetricOffsetScaleSvg({
  offsetMs,
  stepThresholdMs,
  tone,
  enabled,
  compact,
  ariaLabel,
}: {
  offsetMs: number | null | undefined;
  stepThresholdMs?: number | null;
  tone: OffsetTone;
  enabled: boolean;
  compact: boolean;
  ariaLabel: string;
}) {
  const scale = computeTimeOffsetScale(offsetMs, stepThresholdMs);
  const needleTone = resolveOffsetNeedleTone(tone, scale);
  const needleColor = TONE_CSS_VAR[needleTone];
  const needleX = DIAL_LEFT_X + (scale.positionPct / 100) * DIAL_WIDTH;
  const bandHalfW = (scale.nominalBandHalfPct / 100) * DIAL_WIDTH;
  const showBand = enabled && scale.nominalBandHalfPct >= 3 && needleTone !== "danger";

  const labelTicks = compact
    ? [
        { x: DIAL_LEFT_X, value: scale.majorTicksMs[0], anchor: "start" as const, isZero: false },
        { x: DIAL_CENTER_X, value: 0, anchor: "middle" as const, isZero: true },
        { x: DIAL_RIGHT_X, value: scale.majorTicksMs[4], anchor: "end" as const, isZero: false },
      ]
    : [
        { x: DIAL_LEFT_X, value: scale.majorTicksMs[0], anchor: "start" as const, isZero: false },
        {
          x: DIAL_LEFT_X + DIAL_WIDTH * 0.25,
          value: scale.majorTicksMs[1],
          anchor: "middle" as const,
          isZero: false,
        },
        { x: DIAL_CENTER_X, value: 0, anchor: "middle" as const, isZero: true },
        {
          x: DIAL_LEFT_X + DIAL_WIDTH * 0.75,
          value: scale.majorTicksMs[3],
          anchor: "middle" as const,
          isZero: false,
        },
        { x: DIAL_RIGHT_X, value: scale.majorTicksMs[4], anchor: "end" as const, isZero: false },
      ];

  return (
    <svg
      viewBox="0 0 320 50"
      role="img"
      aria-label={ariaLabel}
      className="block h-auto w-full select-none overflow-visible"
    >
      {/* Nominal ±10ms calm precision band around zero */}
      {showBand ? (
        <rect
          x={DIAL_CENTER_X - bandHalfW}
          y={DIAL_AXIS_Y - 6}
          width={bandHalfW * 2}
          height={12}
          rx={3}
          fill="var(--vista-healthy)"
          fillOpacity={0.11}
        />
      ) : null}

      {/* Graduated precision ticks */}
      {Array.from({ length: DIAL_TICK_COUNT + 1 }, (_, index) => {
        const x = DIAL_LEFT_X + (index / DIAL_TICK_COUNT) * DIAL_WIDTH;
        const isZero = index === DIAL_TICK_COUNT / 2;
        const isMajor = index % 5 === 0;
        const y1 = isZero ? 9 : isMajor ? 14 : 18;
        const y2 = isZero ? 34 : isMajor ? 29 : 25;
        return (
          <line
            key={index}
            x1={x}
            y1={y1}
            x2={x}
            y2={y2}
            stroke={isZero ? "var(--vista-text-secondary)" : "var(--vista-hairline)"}
            strokeWidth={isZero ? 1.3 : isMajor ? 1.1 : 0.9}
            strokeOpacity={isZero ? 0.85 : isMajor ? 1 : 0.8}
          />
        );
      })}

      {/* Horizontal datum rail */}
      <line
        x1={DIAL_LEFT_X}
        y1={DIAL_AXIS_Y}
        x2={DIAL_RIGHT_X}
        y2={DIAL_AXIS_Y}
        stroke="var(--vista-hairline)"
        strokeWidth={1.25}
      />

      {/* Displacement bar & diamond indicator needle */}
      {scale.hasReading ? (
        <>
          <line
            x1={DIAL_CENTER_X}
            y1={DIAL_AXIS_Y}
            x2={needleX}
            y2={DIAL_AXIS_Y}
            stroke={needleColor}
            strokeWidth={3}
            strokeLinecap="round"
          />
          <line
            x1={needleX}
            y1={8}
            x2={needleX}
            y2={35}
            stroke={needleColor}
            strokeOpacity={0.35}
            strokeWidth={1}
          />
          <polygon
            points={`${needleX},${DIAL_AXIS_Y - 6} ${needleX + 5.5},${DIAL_AXIS_Y} ${needleX},${DIAL_AXIS_Y + 6} ${needleX - 5.5},${DIAL_AXIS_Y}`}
            fill={needleColor}
            stroke="var(--vista-surface)"
            strokeWidth={1.5}
          />
        </>
      ) : (
        <polygon
          points={`${DIAL_CENTER_X},${DIAL_AXIS_Y - 5} ${DIAL_CENTER_X + 4.5},${DIAL_AXIS_Y} ${DIAL_CENTER_X},${DIAL_AXIS_Y + 5} ${DIAL_CENTER_X - 4.5},${DIAL_AXIS_Y}`}
          fill="var(--vista-surface)"
          stroke="var(--vista-text-tertiary)"
          strokeWidth={1.25}
        />
      )}

      {/* Symmetric numeric scale ticks */}
      {labelTicks.map((tick) => (
        <text
          key={tick.x}
          x={tick.x}
          y={46}
          textAnchor={tick.anchor}
          fontFamily="var(--font-mono)"
          fontSize={compact ? 10 : 9.5}
          fontWeight={tick.isZero ? 600 : 400}
          fill={tick.isZero ? "var(--vista-text-secondary)" : "var(--vista-text-tertiary)"}
        >
          {formatOffsetTick(tick.value)}
        </text>
      ))}
    </svg>
  );
}

export function TimeOffsetDial({
  status,
  isPending,
  isError,
  stepThresholdMs,
  routerTimeZone,
  variant = "inline",
}: {
  status?: TimeSyncStatus;
  isPending: boolean;
  isError: boolean;
  stepThresholdMs?: number | null;
  routerTimeZone?: string | null;
  variant?: "inline" | "rail";
}) {
  const { t, i18n } = useTranslation();

  if (isPending && !status) {
    return (
      <div
        className={cn(
          "text-xs text-muted",
          variant === "inline" && "border-b border-hairline bg-surface-subtle/45 px-4 py-3.5 sm:px-5",
        )}
      >
        {t("about.loading")}
      </div>
    );
  }

  if (isError || !status) {
    return (
      <div
        className={cn(
          "text-xs text-muted",
          variant === "inline" && "border-b border-hairline bg-surface-subtle/45 px-4 py-3.5 sm:px-5",
        )}
      >
        {t("general.time.statusUnavailable")}
      </div>
    );
  }

  const badgeTone = timeSyncBadgeTone(status);
  const scale = computeTimeOffsetScale(status.last_offset_ms, stepThresholdMs);
  const needleTone = resolveOffsetNeedleTone(badgeTone, scale);
  const lastSyncMs = normalizeEpochMs(status.last_success_at);
  const lastSyncIso = lastSyncMs ? new Date(lastSyncMs).toISOString() : null;
  const lastSyncFormatted = formatSyncTimestamp(lastSyncMs, i18n.language, routerTimeZone);
  const nextAttemptText =
    status.enabled && status.next_attempt_in_secs != null
      ? formatCompactDuration(t, status.next_attempt_in_secs)
      : null;
  const delayText =
    status.last_delay_ms != null
      ? t("general.time.delayValue", { delay: status.last_delay_ms.toFixed(1) })
      : t("about.notReported");
  const rangeText = t("general.time.scaleRange", {
    range: formatOffsetRange(scale.halfRangeMs),
  });
  const dialAriaLabel = scale.hasReading
    ? t("general.time.dialAriaReading", {
        value: scale.displayUnit ? `${scale.displayValue} ${scale.displayUnit}` : scale.displayValue,
        range: rangeText,
      })
    : t("general.time.dialAriaEmpty");

  if (variant === "rail") {
    return (
      <div data-slot="time-offset-dial-rail" className="space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-baseline gap-1">
              <span
                className={cn(
                  "text-[1.75rem] leading-none font-semibold tracking-[-0.025em] tabular-nums",
                  TONE_TEXT_CLASS[needleTone],
                )}
              >
                {scale.displayValue}
              </span>
              {scale.displayUnit ? (
                <span className="text-xs font-medium text-muted">{scale.displayUnit}</span>
              ) : null}
            </div>
            <p className="mt-1 text-[11px] text-hint tabular-nums">
              {t("general.time.rttSummary", { delay: delayText })}
            </p>
          </div>
          <Badge variant={badgeTone} dot>
            {t(`general.time.stage.${status.sync_stage}`)}
          </Badge>
        </div>

        <div className="space-y-1">
          <SymmetricOffsetScaleSvg
            offsetMs={status.last_offset_ms}
            stepThresholdMs={stepThresholdMs}
            tone={badgeTone}
            enabled={status.enabled}
            compact
            ariaLabel={dialAriaLabel}
          />
          <div className="flex items-center justify-between gap-2 text-[11px] text-hint">
            <span>{t("general.time.dialCaption")}</span>
            <span className="font-mono tabular-nums">{rangeText}</span>
          </div>
        </div>

        <dl className="grid grid-cols-2 gap-x-3 gap-y-2 border-t border-hairline pt-2.5 text-xs">
          <div className="min-w-0 space-y-0.5">
            <dt className="text-[11px] text-hint">{t("general.time.statusLastSync")}</dt>
            <dd className="font-mono text-xs font-medium text-ink tabular-nums">
              {lastSyncFormatted && lastSyncIso ? (
                <time dateTime={lastSyncIso}>{lastSyncFormatted}</time>
              ) : (
                t("about.notReported")
              )}
            </dd>
          </div>
          <div className="min-w-0 space-y-0.5">
            <dt className="text-[11px] text-hint">{t("general.time.statusNextAttempt")}</dt>
            <dd className="font-mono text-xs font-medium text-ink tabular-nums">
              {nextAttemptText ?? t("about.notReported")}
            </dd>
          </div>
          <div className="col-span-2 min-w-0 space-y-0.5">
            <dt className="text-[11px] text-hint">{t("general.time.statusServer")}</dt>
            <dd className="min-w-0">
              {status.last_server ? (
                <Tooltip content={status.last_server}>
                  <span className="block truncate font-mono text-[11px] font-medium text-ink">
                    {status.last_server}
                  </span>
                </Tooltip>
              ) : (
                <span className="font-mono text-[11px] font-medium text-muted">
                  {t("about.notReported")}
                </span>
              )}
            </dd>
          </div>
        </dl>

        {status.last_error ? <FormError>{status.last_error}</FormError> : null}
      </div>
    );
  }

  return (
    <div
      data-slot="time-sync-status"
      className="space-y-3 border-b border-hairline bg-surface-subtle/45 px-4 py-3.5 sm:px-5 sm:py-4"
    >
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant={badgeTone} dot>
          {t(`general.time.stage.${status.sync_stage}`)}
        </Badge>
        {hasDistinctActionDetail(status) ? (
          <span data-slot="time-sync-action" className="text-xs text-muted">
            {t(`general.time.action.${status.last_action}`)}
          </span>
        ) : null}
        <span className="ml-auto flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-hint tabular-nums">
          {nextAttemptText ? (
            <span>
              {t("general.time.nextAttemptInline", { duration: nextAttemptText })}
            </span>
          ) : null}
          <span className="font-mono text-[11px]">{rangeText}</span>
        </span>
      </div>

      <div className="grid min-w-0 gap-4 @min-[42rem]/general-main:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] @min-[42rem]/general-main:items-center">
        {/* Precision Zero-Centered Offset Dial */}
        <div className="min-w-0 space-y-2">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div className="flex items-baseline gap-1.5">
              <span
                className={cn(
                  "text-[1.75rem] leading-none font-semibold tracking-[-0.025em] tabular-nums",
                  TONE_TEXT_CLASS[needleTone],
                )}
              >
                {scale.displayValue}
              </span>
              {scale.displayUnit ? (
                <span className="text-xs font-medium text-muted">{scale.displayUnit}</span>
              ) : null}
            </div>
            <span className="text-xs text-muted">
              {t("general.time.dialCaption")}
            </span>
          </div>

          <SymmetricOffsetScaleSvg
            offsetMs={status.last_offset_ms}
            stepThresholdMs={stepThresholdMs}
            tone={badgeTone}
            enabled={status.enabled}
            compact={false}
            ariaLabel={dialAriaLabel}
          />
        </div>

        {/* Structured Real Telemetry Facts */}
        <dl className="grid min-w-0 grid-cols-2 gap-x-4 gap-y-2.5 text-xs @min-[42rem]/general-main:border-l @min-[42rem]/general-main:border-hairline @min-[42rem]/general-main:pl-4">
          <div className="min-w-0 space-y-0.5">
            <dt className="text-muted">{t("general.time.statusSource")}</dt>
            <dd className="font-medium text-ink">
              {t(`general.time.source.${status.current_source}`)}
            </dd>
          </div>
          <div className="min-w-0 space-y-0.5">
            <dt className="text-muted">{t("general.time.statusDelay")}</dt>
            <dd className="font-mono text-xs font-medium text-ink tabular-nums">
              {delayText}
            </dd>
          </div>
          <div className="min-w-0 space-y-0.5">
            <dt className="text-muted">{t("general.time.statusLastSync")}</dt>
            <dd className="font-mono text-xs font-medium text-ink tabular-nums">
              {lastSyncFormatted && lastSyncIso ? (
                <time dateTime={lastSyncIso}>{lastSyncFormatted}</time>
              ) : (
                t("about.notReported")
              )}
            </dd>
          </div>
          <div className="min-w-0 space-y-0.5">
            <dt className="text-muted">{t("general.time.statusServer")}</dt>
            <dd className="min-w-0">
              {status.last_server ? (
                <Tooltip content={status.last_server}>
                  <span className="block truncate font-mono text-[11px] font-medium text-ink">
                    {status.last_server}
                  </span>
                </Tooltip>
              ) : (
                <span className="font-mono text-[11px] font-medium text-muted">
                  {t("about.notReported")}
                </span>
              )}
            </dd>
          </div>
        </dl>
      </div>

      {status.last_error ? <FormError>{status.last_error}</FormError> : null}
    </div>
  );
}
