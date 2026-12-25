import { CircleDashed, Clock, Pin } from "lucide-react";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { CopyChip } from "@/components/ui/cells/copy-chip";
import { RateStack } from "@/components/ui/cells/rate-stack";
import { TruncateMiddle } from "@/components/ui/cells/truncate-middle";
import { IconTile } from "@/components/ui/icon-tile";
import { StatusDot } from "@/components/ui/status-dot";
import { Tooltip } from "@/components/ui/tooltip";
import { cn, formatNumber } from "@/lib/utils";
import { DeviceIcon } from "./DeviceIcon";
import {
  formatLeaseDuration,
  formatRelativeTime,
  type DeviceRowView,
} from "./devices-model";

function formatLeaseRemainingLabel(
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

export function formatDeviceLastActive(
  t: TFunction,
  lastActive: number | null,
  online: boolean,
  nowMs: number,
): string {
  if (online && lastActive && nowMs - lastActive < 60_000) {
    return t("devices.lastActive.onlineNow");
  }
  const rel = formatRelativeTime(lastActive, nowMs);
  switch (rel.unit) {
    case "never":
      return t("devices.lastActive.never");
    case "justNow":
      return t("devices.lastActive.justNow");
    case "minutes":
      return t("devices.lastActive.minutesAgo", { count: rel.count });
    case "hours":
      return t("devices.lastActive.hoursAgo", { count: rel.count });
    case "days":
      return t("devices.lastActive.daysAgo", { count: rel.count });
  }
}

export function IpSourceBadge({
  row,
  compact = false,
}: {
  row: DeviceRowView;
  compact?: boolean;
}) {
  const { t, i18n } = useTranslation();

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
          <Pin className="size-2.5 shrink-0" strokeWidth={2} aria-hidden="true" />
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
          <Clock className="size-2.5 shrink-0 text-hint" strokeWidth={1.9} aria-hidden="true" />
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
        <CircleDashed className="size-2.5 shrink-0" strokeWidth={1.9} aria-hidden="true" />
        {!compact ? <span>{t("devices.source.arp")}</span> : null}
      </span>
    </Tooltip>
  );
}

export function DeviceIdentityCell({
  row,
  onOpen,
  onQuickName,
}: {
  row: DeviceRowView;
  onOpen: (row: DeviceRowView) => void;
  onQuickName: (row: DeviceRowView) => void;
}) {
  const { t } = useTranslation();
  const visibleTags = row.record.tags.slice(0, 2);
  const extraTags = row.record.tags.length - visibleTags.length;

  return (
    <div className="flex min-w-0 items-center gap-2.5">
      <div className="relative shrink-0">
        <IconTile size="sm" tone={row.bound ? "subtle" : "dashed"}>
          <DeviceIcon icon={row.record.binding?.icon} className="size-3.5" />
        </IconTile>
        <span className="absolute -right-0.5 -bottom-0.5 flex rounded-full bg-surface p-[1.5px]">
          <StatusDot
            tone={row.online ? "healthy" : "hint"}
            size="sm"
            label={t(row.online ? "status.online" : "status.offline")}
          />
        </span>
      </div>

      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <div className="flex min-w-0 items-center gap-1.5">
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              onOpen(row);
            }}
            className="flex min-w-0 cursor-pointer items-center text-left text-[0.8125rem] leading-tight transition-colors hover:text-accent focus-visible:outline-2 focus-visible:outline-accent"
          >
            {row.identityKind === "unnamed" ? (
              <span className="truncate font-medium text-muted">
                {t("devices.identity.unnamed")}
              </span>
            ) : row.identityKind === "hostname-only" ? (
              <TruncateMiddle
                value={row.observedHostname!}
                maxLen={24}
                tone="ink"
                className="font-medium"
              />
            ) : (
              <TruncateMiddle
                value={row.registeredName!}
                maxLen={24}
                tone="ink"
                className="font-medium"
              />
            )}
          </button>

          {visibleTags.map((tag) => (
            <span
              key={tag.id}
              className="hidden max-w-[6.5rem] shrink-0 items-center gap-1 rounded-badge bg-surface-subtle px-1.5 py-0.5 text-[0.6875rem] leading-none text-muted @min-[48rem]/dataview:inline-flex"
            >
              <span
                aria-hidden="true"
                className="size-1.5 shrink-0 rounded-full"
                style={{ backgroundColor: tag.color }}
              />
              <span className="truncate">{tag.name}</span>
            </span>
          ))}
          {extraTags > 0 ? (
            <span className="hidden shrink-0 text-[0.6875rem] text-hint @min-[48rem]/dataview:inline">
              {t("devices.identity.moreTags", { count: extraTags })}
            </span>
          ) : null}
        </div>

        <div className="flex min-w-0 items-center gap-1.5 text-[0.6875rem] leading-tight text-hint">
          {row.identityKind === "registered-mismatch" && row.observedHostname ? (
            <Tooltip
              content={t("devices.identity.hostnameTooltip", {
                hostname: row.observedHostname,
              })}
            >
              <span className="inline-flex min-w-0 items-center gap-1 font-mono text-muted">
                <span className="shrink-0 text-hint">
                  {t("devices.identity.hostnamePrefix")}:
                </span>
                <TruncateMiddle value={row.observedHostname} maxLen={22} mono tone="muted" />
              </span>
            </Tooltip>
          ) : row.identityKind === "hostname-only" ? (
            <button
              type="button"
              data-action="quick-name-device"
              onClick={(event) => {
                event.stopPropagation();
                onQuickName(row);
              }}
              className="cursor-pointer truncate text-left text-[0.6875rem] text-muted transition-colors hover:text-accent focus-visible:outline-2 focus-visible:outline-accent"
            >
              {t("devices.identity.unregisteredAction")}
            </button>
          ) : row.identityKind === "unnamed" ? (
            <div className="flex min-w-0 items-center gap-1.5 font-mono">
              {row.ipv4 ? (
                <span className="truncate font-semibold text-ink">{row.ipv4}</span>
              ) : row.ipv6Addrs[0] ? (
                <TruncateMiddle value={row.ipv6Addrs[0].ip} maxLen={20} mono tone="ink" className="font-semibold" />
              ) : null}
              {row.mac && row.macTail ? (
                <>
                  {row.ipv4 || row.ipv6Addrs[0] ? <span aria-hidden="true">·</span> : null}
                  <CopyChip
                    value={row.mac}
                    display={row.macTail}
                    copyLabel={t("devices.identity.macTailTooltip", { mac: row.mac })}
                    copiedLabel={t("collection.copied")}
                    className="-ml-0.5"
                  />
                </>
              ) : null}
            </div>
          ) : row.mac && row.macTail ? (
            <CopyChip
              value={row.mac}
              display={row.macTail}
              copyLabel={t("devices.identity.macTailTooltip", { mac: row.mac })}
              copiedLabel={t("collection.copied")}
              className="-ml-1"
            />
          ) : row.ipv4 ? (
            <span className="font-mono text-hint">{row.ipv4}</span>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export function DeviceIpv4Cell({ row }: { row: DeviceRowView }) {
  const { t } = useTranslation();

  if (!row.ipv4) {
    if (row.ipv6Addrs[0]) {
      return (
        <CopyChip
          value={row.ipv6Addrs[0].ip}
          display={row.ipv6Addrs[0].ip}
          copyLabel={t("collection.copyValue", { value: row.ipv6Addrs[0].ip })}
          copiedLabel={t("collection.copied")}
          size="sm"
          className="-ml-1 max-w-[11rem]"
        />
      );
    }
    return <span className="font-mono text-xs text-hint">{t("devices.modal.facts.none")}</span>;
  }

  return (
    <div className="flex min-w-0 items-center gap-1.5">
      {row.identityKind === "unnamed" ? (
        <span className="inline-flex min-w-0 items-center gap-0.5">
          <span className="truncate font-mono text-xs font-semibold text-ink">{row.ipv4}</span>
          <CopyChip
            value={row.ipv4}
            display=""
            copyLabel={t("collection.copyValue", { value: row.ipv4 })}
            copiedLabel={t("collection.copied")}
            size="xs"
            className="shrink-0"
          />
        </span>
      ) : (
        <CopyChip
          value={row.ipv4}
          copyLabel={t("collection.copyValue", { value: row.ipv4 })}
          copiedLabel={t("collection.copied")}
          size="sm"
          className="-ml-1"
        />
      )}
      <IpSourceBadge row={row} />
    </div>
  );
}

export function DeviceRateCell({ row }: { row: DeviceRowView }) {
  const { t } = useTranslation();

  if (row.rateState === "unavailable") {
    return (
      <Tooltip content={t("devices.rate.unavailableTooltip")}>
        <span className="text-xs text-hint tabular-nums">{t("devices.modal.facts.none")}</span>
      </Tooltip>
    );
  }

  if (row.rateState === "silent") {
    return (
      <Tooltip content={t("devices.rate.silentTooltip")}>
        <div className="inline-flex flex-col items-end gap-0.5">
          <RateStack
            download={0}
            upload={0}
            unitMode="bps"
            silent
            silentLabel={t("devices.rate.silent")}
          />
          {row.activeConnections !== null ? (
            <span className="text-[0.6875rem] text-hint tabular-nums">
              {t("devices.rate.connections", { count: formatNumber(row.activeConnections) })}
            </span>
          ) : null}
        </div>
      </Tooltip>
    );
  }

  if (row.rateState === "idle") {
    return <span className="text-xs text-hint">{t("devices.rate.idle")}</span>;
  }

  return (
    <div className="inline-flex flex-col items-end gap-0.5">
      <RateStack
        download={row.downloadBps}
        upload={row.uploadBps}
        unitMode="bps"
        layout="inline"
      />
      {row.activeConnections !== null && row.activeConnections > 0 ? (
        <span className="text-[0.6875rem] text-hint tabular-nums">
          {t("devices.rate.connections", { count: formatNumber(row.activeConnections) })}
        </span>
      ) : null}
    </div>
  );
}

export function DeviceLastActiveCell({
  row,
  nowMs,
}: {
  row: DeviceRowView;
  nowMs: number;
}) {
  const { t, i18n } = useTranslation();
  const label = formatDeviceLastActive(t, row.lastActive, row.online, nowMs);

  if (!row.lastActive) {
    return <span className="text-xs text-hint">{label}</span>;
  }

  const exact = new Date(row.lastActive).toLocaleString(i18n.language, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });

  return (
    <Tooltip content={t("devices.lastActive.exactTooltip", { time: exact })}>
      <span
        className={cn(
          "text-xs whitespace-nowrap tabular-nums",
          row.online ? "font-medium text-ink" : "text-muted",
        )}
      >
        {label}
      </span>
    </Tooltip>
  );
}
