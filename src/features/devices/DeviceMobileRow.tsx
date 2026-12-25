import { ChevronRight } from "lucide-react";
import { useTranslation } from "react-i18next";
import { RateStack } from "@/components/ui/cells/rate-stack";
import { IconTile } from "@/components/ui/icon-tile";
import { StatusDot } from "@/components/ui/status-dot";
import { cn } from "@/lib/utils";
import { formatDeviceLastActive, IpSourceBadge } from "./DeviceCells";
import { DeviceIcon } from "./DeviceIcon";
import type { DeviceRowView } from "./devices-model";

export function DeviceMobileRow({
  row,
  nowMs,
  onOpen,
}: {
  row: DeviceRowView;
  nowMs: number;
  onOpen: (row: DeviceRowView) => void;
}) {
  const { t } = useTranslation();
  const lastActive = formatDeviceLastActive(t, row.lastActive, row.online, nowMs);

  return (
    <button
      type="button"
      data-row-id={row.id}
      onClick={() => onOpen(row)}
      className="flex min-h-[2.75rem] w-full cursor-pointer items-center gap-2.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-accent"
    >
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

      <div className="min-w-0 flex-1 space-y-0.5">
        <div className="flex min-w-0 items-center justify-between gap-2">
          <span
            className={cn(
              "min-w-0 truncate text-[0.8125rem] leading-tight font-medium",
              row.identityKind === "unnamed" ? "text-muted" : "text-ink",
            )}
          >
            {row.identityKind === "unnamed"
              ? t("devices.identity.unnamed")
              : row.primaryName}
          </span>
          <div className="shrink-0">
            {row.rateState === "active" ? (
              <RateStack
                download={row.downloadBps}
                upload={row.uploadBps}
                unitMode="bps"
                layout="inline"
              />
            ) : row.rateState === "silent" ? (
              <span className="text-xs text-hint">{t("devices.rate.silent")}</span>
            ) : (
              <span className="text-xs text-hint tabular-nums">{lastActive}</span>
            )}
          </div>
        </div>

        <div className="flex min-w-0 items-center justify-between gap-2 text-[0.6875rem] leading-tight text-hint">
          <div className="flex min-w-0 items-center gap-1.5 font-mono">
            {row.ipv4 ? (
              <span
                className={cn(
                  "shrink-0",
                  row.identityKind === "unnamed" ? "font-semibold text-ink" : "text-muted",
                )}
              >
                {row.ipv4}
              </span>
            ) : row.macTail ? (
              <span className="shrink-0">{row.macTail}</span>
            ) : null}
            <IpSourceBadge row={row} nowMs={nowMs} compact />
            {row.identityKind === "registered-mismatch" && row.observedHostname ? (
              <span className="truncate text-hint">{row.observedHostname}</span>
            ) : row.identityKind === "hostname-only" ? (
              <span className="truncate font-sans text-muted">
                {t("devices.identity.unregistered")}
              </span>
            ) : null}
          </div>
          {row.interfaceLabel ? (
            <span className="max-w-[5.5rem] shrink-0 truncate font-sans text-hint">
              {row.interfaceLabel}
            </span>
          ) : null}
        </div>
      </div>

      <ChevronRight className="size-4 shrink-0 text-hint" strokeWidth={1.7} aria-hidden="true" />
    </button>
  );
}
