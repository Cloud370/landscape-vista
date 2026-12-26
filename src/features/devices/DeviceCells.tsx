import { ledgerText } from "@/components/ui/table";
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
            className={`${ledgerText.name} flex min-w-0 cursor-pointer items-center text-left leading-tight transition-colors hover:text-accent focus-visible:outline-2 focus-visible:outline-accent`}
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

  const ip = row.ipv4 ?? row.ipv6Addrs[0]?.ip;
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <div data-slot="device-network-tracks" className="grid min-w-0 grid-cols-[minmax(0,8.75rem)_minmax(0,1fr)] items-center gap-2">
        {ip ? (
          <CopyChip value={ip} copyLabel={t("collection.copyValue", { value: ip })}
            copiedLabel={t("collection.copied")} layout="track" />
        ) : (
          <span className="font-mono text-xs text-hint">{t("devices.modal.facts.none")}</span>
        )}
        <div className="min-w-0 justify-self-start">
          <IpSourceBadge row={row} nowMs={nowMs} />
        </div>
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

export function DeviceRateCell({ row }: { row: DeviceRowView }) {
  const { t } = useTranslation();
  const label = row.rateState === "unavailable" ? t("devices.modal.facts.none")
    : t(row.rateState === "silent" ? "devices.rate.silent" : "devices.rate.idle");
  const explanation = row.rateState === "silent" ? t("devices.rate.silentTooltip")
    : row.rateState === "unavailable" ? t("devices.rate.unavailableTooltip") : undefined;

  return (
    <div data-slot="device-live-rate" className="inline-flex flex-col items-end gap-0.5">
      {row.rateState === "active" ? (
        <RateStack download={row.downloadBps} upload={row.uploadBps} unitMode="bps" />
      ) : explanation ? (
        <Tooltip content={explanation}><span className="text-xs text-hint">{label}</span></Tooltip>
      ) : <span className="text-xs text-hint">{label}</span>}
      <span className="min-h-4 text-right text-[0.6875rem] whitespace-nowrap text-hint tabular-nums">
        {row.activeConnections !== null && t("devices.rate.connections", { count: formatNumber(row.activeConnections) })}
      </span>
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
  const { activeCount, totalCount } = row.presence;
  const responseRate = totalCount > 0 ? activeCount / totalCount : 0;
  const label = row.online
    ? t(totalCount >= 12 && responseRate >= 22 / 24 ? "devices.presence.stable"
      : totalCount >= 12 && responseRate >= 0.5 ? "devices.presence.intermittent" : "devices.lastActive.onlineNow")
    : formatDeviceLastActive(t, row.lastActive, false, nowMs);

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
export function DeviceActivityTrailCell({ row, nowMs }: { row: DeviceRowView; nowMs: number }) {
  return (
    <div data-slot="device-activity-trail" className="flex items-center justify-end gap-2.5">
      <DeviceLastActiveReadout row={row} nowMs={nowMs} />
      <PresenceRibbon presence={row.presence} />
    </div>
  );
}
