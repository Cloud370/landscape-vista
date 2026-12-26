import { useTranslation } from "react-i18next";
import { Sparkline } from "@/components/ui/sparkline";
import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import type { DevicePresenceSummary } from "./devices-model";
import { pairScanRates } from "./devices-stage-model";

interface PresenceRibbonProps {
  presence: DevicePresenceSummary;
  variant?: "compact" | "expanded";
  className?: string;
}

export function PresenceRibbon({
  presence,
  variant = "compact",
  className,
}: PresenceRibbonProps) {
  const { t, i18n } = useTranslation();
  const { slots, activeCount, totalCount } = presence;
  const known = presence.known && totalCount > 0;
  const ariaLabel = t("devices.presence.ariaLabel", { active: activeCount, total: totalCount });

  if (variant === "compact") {
    const label = known ? t("devices.presence.summaryTooltip", {
      active: activeCount, total: totalCount,
      percent: new Intl.NumberFormat(i18n.language, { style: "percent" }).format(activeCount / totalCount),
    }) : t("devices.presence.unknownTooltip");

    return (
      <Tooltip content={label}>
        <span data-slot="presence-ribbon" data-state={known ? "known" : "unknown"}
          role="img" aria-label={label} className={cn("inline-flex shrink-0", className)}>
          <Sparkline points={known ? pairScanRates(slots.map(Number)) : []}
            variant="bars" className={known ? undefined : "opacity-45"} />
        </span>
      </Tooltip>
    );
  }

  if (!known) {
    return (
      <div data-slot="presence-ribbon" data-state="unknown"
        className={cn("rounded-control border border-dashed border-hairline bg-surface-subtle/40 px-3 py-2 text-xs text-hint", className)}>
        {t("devices.presence.unknownTooltip")}
      </div>
    );
  }

  return (
    <div data-slot="presence-ribbon" data-state="known" className={cn("space-y-1.5", className)}>
      <div
        role="img"
        aria-label={ariaLabel}
        className="grid h-7 grid-flow-col auto-cols-fr rounded-control border border-hairline bg-surface-subtle/50 px-1.5 py-1.5"
      >
        {slots.map((active, index) => (
          <Tooltip key={index} content={t(active ? "devices.presence.slotActive" : "devices.presence.slotInactive", {
            index: index + 1, total: totalCount,
          })}>
            <span data-presence-slot={index + 1} className="group flex h-full min-w-0 items-end px-px">
              <span className={cn("w-full rounded-t-sm group-hover:bg-accent", active ? "h-full bg-healthy/75" : "h-1 bg-hairline")} />
            </span>
          </Tooltip>
        ))}
      </div>
      <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 text-[0.6875rem] text-hint tabular-nums">
        <span>{t("devices.presence.oldest")}</span>
        <span className="truncate text-center font-medium text-muted">
          {t("devices.presence.activeRatio", { active: activeCount, total: totalCount })}
        </span>
        <span>{t("devices.presence.latest")}</span>
      </div>
    </div>
  );
}
