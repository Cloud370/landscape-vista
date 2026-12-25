import { ChevronRight } from "lucide-react";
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
import { IpSourceBadge } from "./IpSourceGlyph";
import { PresenceRibbon } from "./PresenceRibbon";
import { formatRelativeTime, type DeviceRowView } from "./devices-model";
import { computeRateBarSegments } from "./devices-stage-model";

export { IpSourceBadge };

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
                maxLen={28}
                tone="ink"
                className="font-medium"
              />
            ) : (
              <TruncateMiddle
                value={row.registeredName!}
                maxLen={28}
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
                <TruncateMiddle value={row.observedHostname} maxLen={24} mono tone="muted" />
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
            <div className="flex min-w-0 items-center gap-1">
              {row.mac && row.macTail ? (
                <CopyChip
                  value={row.mac}
                  display={row.macTail}
                  copyLabel={t("devices.identity.macTailTooltip", { mac: row.mac })}
                  copiedLabel={t("collection.copied")}
                  className="-ml-1"
                />
              ) : null}
              {row.mac && row.macTail ? <span aria-hidden="true">·</span> : null}
              <button
                type="button"
                data-action="quick-name-device"
                onClick={(event) => {
                  event.stopPropagation();
                  onQuickName(row);
                }}
                className="cursor-pointer truncate text-left text-[0.6875rem] text-muted transition-colors hover:text-accent focus-visible:outline-2 focus-visible:outline-accent"
              >
                {t("devices.identity.nameItShort")}
              </button>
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

/**
 * Reading Zone 2: Network & IP Source.
 * Pairs IPv4 (with copy affordance) and graphical IP source badge above a compact subnet/interface sub-line.
 */
export function DeviceNetworkCell({
  row,
  nowMs,
}: {
  row: DeviceRowView;
  nowMs: number;
}) {
  const { t } = useTranslation();

  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <div className="flex min-w-0 items-center gap-1.5">
        {row.ipv4 ? (
          row.identityKind === "unnamed" ? (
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
          )
        ) : row.ipv6Addrs[0] ? (
          <CopyChip
            value={row.ipv6Addrs[0].ip}
            display={row.ipv6Addrs[0].ip}
            copyLabel={t("collection.copyValue", { value: row.ipv6Addrs[0].ip })}
            copiedLabel={t("collection.copied")}
            size="sm"
            className="-ml-1 max-w-[11rem]"
          />
        ) : (
          <span className="font-mono text-xs text-hint">{t("devices.modal.facts.none")}</span>
        )}
        <IpSourceBadge row={row} nowMs={nowMs} />
      </div>

      <div className="flex min-w-0 items-center gap-1 text-[0.6875rem] leading-tight text-hint">
        {row.interfaceLabel ? (
          <>
            <span className="truncate text-muted">{row.interfaceLabel}</span>
            {row.lanName && row.ifaceName && row.lanName !== row.ifaceName ? (
              <>
                <span aria-hidden="true">·</span>
                <span className="shrink-0 font-mono text-hint">{row.ifaceName}</span>
              </>
            ) : null}
          </>
        ) : (
          <span>{t("devices.facets.unassignedIface")}</span>
        )}
      </div>
    </div>
  );
}

/**
 * Reading Zone 3: Live Activity.
 * Combines a shared-scale Sapphire/Cyan dual-tone micro-bar with exact download/upload rates and active connections.
 */
export function DeviceRateCell({
  row,
  maxDeviceRateBps,
}: {
  row: DeviceRowView;
  maxDeviceRateBps: number;
}) {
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

  const segments = computeRateBarSegments(row.downloadBps, row.uploadBps, maxDeviceRateBps);

  return (
    <div className="inline-flex flex-col items-end gap-1">
      <RateStack
        download={row.downloadBps}
        upload={row.uploadBps}
        unitMode="bps"
        layout="inline"
      />
      <div className="flex items-center justify-end gap-2">
        <span
          aria-hidden="true"
          className="flex h-1.5 w-20 overflow-hidden rounded-full bg-surface-subtle @min-[68rem]/dataview:w-24"
        >
          {segments.downloadPct > 0 ? (
            <span
              className="vista-smooth-bar block h-full bg-download"
              style={{ width: `${segments.downloadPct}%` }}
            />
          ) : null}
          {segments.uploadPct > 0 ? (
            <span
              className="vista-smooth-bar block h-full bg-upload"
              style={{ width: `${segments.uploadPct}%` }}
            />
          ) : null}
        </span>
        {row.activeConnections !== null && row.activeConnections > 0 ? (
          <span className="min-w-[3.5rem] text-right text-[0.6875rem] whitespace-nowrap text-hint tabular-nums">
            {t("devices.rate.connections", { count: formatNumber(row.activeConnections) })}
          </span>
        ) : null}
      </div>
    </div>
  );
}

function DeviceLastActiveReadout({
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

/**
 * Reading Zone 4: Recent 24-Scan Presence & Last Active.
 */
export function DeviceActivityTrailCell({
  row,
  nowMs,
  onOpen,
}: {
  row: DeviceRowView;
  nowMs: number;
  onOpen: (row: DeviceRowView) => void;
}) {
  return (
    <div className="inline-flex items-center justify-end gap-2.5">
      <PresenceRibbon presence={row.presence} variant="compact" className="hidden @min-[54rem]/dataview:inline-flex" />
      <div className="inline-flex min-w-[4.5rem] items-center justify-end gap-1">
        <DeviceLastActiveReadout row={row} nowMs={nowMs} />
        <button
          type="button"
          aria-label={row.primaryName}
          onClick={(event) => {
            event.stopPropagation();
            onOpen(row);
          }}
          className="inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-control text-hint transition-colors hover:bg-surface-subtle hover:text-ink focus-visible:outline-2 focus-visible:outline-accent"
        >
          <ChevronRight className="size-3.5" strokeWidth={1.8} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
