import { CircleDashed, Clock, Lock } from "lucide-react";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { formatLeaseDuration, type DeviceRowView } from "./devices-model";
import { computeLeaseRemainingRatio } from "./devices-stage-model";

const RING_RADIUS = 4.2;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

export function formatLeaseRemainingLabel(
  t: TFunction,
  remainingMs: number | null,
): string | null {
  const parts = formatLeaseDuration(remainingMs);
  if (!parts) return null;
  if (parts.expired) return t("devices.source.leaseExpired");
  if (parts.days > 0) {
    return t("devices.source.leaseRemainingDays", { days: parts.days, hours: parts.hours });
  }
  if (parts.hours > 0) {
    return t("devices.source.leaseRemainingHours", { hours: parts.hours, minutes: parts.minutes });
  }
  if (parts.minutes > 0) {
    return t("devices.source.leaseRemainingMinutes", { minutes: parts.minutes });
  }
  return t("devices.source.leaseRemainingSoon");
}

/**
 * Pure graphical IPv4 source marker shared across stage device chips and directory rows:
 * - Static binding: crisp lock glyph
 * - DHCP lease: precision SVG remaining-lease arc ring (falls back to Clock when duration/time is missing)
 * - ARP only: dashed circle
 */
export function IpSourceGlyph({
  row,
  nowMs,
  className,
}: {
  row: DeviceRowView;
  nowMs: number;
  className?: string;
}) {
  if (row.ipSource === "none") return null;

  if (row.ipSource === "static") {
    return (
      <Lock
        className={cn("size-3 shrink-0 text-accent", className)}
        strokeWidth={2}
        aria-hidden="true"
      />
    );
  }

  if (row.ipSource === "lease") {
    const ratio = computeLeaseRemainingRatio(row.leaseLastRequestAt, row.leaseExpiresAt, nowMs);
    if (ratio === null) {
      return (
        <Clock
          className={cn("size-3 shrink-0 text-hint", className)}
          strokeWidth={1.9}
          aria-hidden="true"
        />
      );
    }

    const dashOffset = RING_CIRCUMFERENCE * (1 - ratio);
    const strokeVar = ratio <= 0.15 ? "var(--vista-warn)" : "var(--vista-upload)";

    return (
      <svg
        viewBox="0 0 12 12"
        className={cn("size-3 shrink-0", className)}
        aria-hidden="true"
      >
        <circle
          cx="6"
          cy="6"
          r={RING_RADIUS}
          fill="none"
          stroke="var(--vista-hairline)"
          strokeWidth="1.5"
        />
        {ratio > 0 ? (
          <circle
            cx="6"
            cy="6"
            r={RING_RADIUS}
            fill="none"
            stroke={strokeVar}
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeDasharray={RING_CIRCUMFERENCE}
            strokeDashoffset={dashOffset}
            transform="rotate(-90 6 6)"
          />
        ) : null}
      </svg>
    );
  }

  return (
    <CircleDashed
      className={cn("size-3 shrink-0 text-hint", className)}
      strokeWidth={1.9}
      aria-hidden="true"
    />
  );
}

export function IpSourceBadge({
  row,
  nowMs,
  compact = false,
}: {
  row: DeviceRowView;
  nowMs?: number;
  compact?: boolean;
}) {
  const { t, i18n } = useTranslation();
  const effectiveNow = nowMs ?? (row.leaseExpiresAt !== null && row.leaseRemainingMs !== null
    ? row.leaseExpiresAt - row.leaseRemainingMs
    : 0);

  if (row.ipSource === "none") return null;

  if (row.ipSource === "static") {
    const tooltip = row.online
      ? t("devices.source.staticTooltip")
      : t("devices.source.staticOfflineTooltip");
    return (
      <Tooltip content={tooltip}>
        <span
          data-slot="ip-source-badge"
          data-source="static"
          className="inline-flex shrink-0 items-center gap-1 rounded-badge border border-accent/25 bg-accent-soft px-1.5 py-0.5 text-[0.6875rem] leading-none font-medium whitespace-nowrap text-accent"
        >
          <IpSourceGlyph row={row} nowMs={effectiveNow} className="size-2.5" />
          {!compact ? <span>{t("devices.source.static")}</span> : null}
        </span>
      </Tooltip>
    );
  }

  if (row.ipSource === "lease") {
    const remaining = formatLeaseRemainingLabel(t, row.leaseRemainingMs);
    const expiresText = row.leaseExpiresAt
      ? new Date(row.leaseExpiresAt).toLocaleString(i18n.language, {
          month: "short",
          day: "numeric",
          hour: "2-digit",
          minute: "2-digit",
          hour12: false,
        })
      : null;
    const tooltip = expiresText
      ? t("devices.source.leaseTooltip", { expires: expiresText })
      : t("devices.source.leaseNoExpiryTooltip");

    return (
      <Tooltip content={tooltip}>
        <span
          data-slot="ip-source-badge"
          data-source="lease"
          className="inline-flex shrink-0 items-center gap-1 rounded-badge border border-hairline bg-surface-subtle px-1.5 py-0.5 text-[0.6875rem] leading-none font-medium whitespace-nowrap text-muted tabular-nums"
        >
          <IpSourceGlyph row={row} nowMs={effectiveNow} className="size-3" />
          {!compact ? <span>{remaining ?? t("devices.source.lease")}</span> : null}
        </span>
      </Tooltip>
    );
  }

  return (
    <Tooltip content={t("devices.source.arpTooltip")}>
      <span
        data-slot="ip-source-badge"
        data-source="arp"
        className="inline-flex shrink-0 items-center gap-1 rounded-badge border border-dashed border-hairline bg-transparent px-1.5 py-0.5 text-[0.6875rem] leading-none font-medium whitespace-nowrap text-hint"
      >
        <IpSourceGlyph row={row} nowMs={effectiveNow} className="size-2.5" />
        {!compact ? <span>{t("devices.source.arp")}</span> : null}
      </span>
    </Tooltip>
  );
}
