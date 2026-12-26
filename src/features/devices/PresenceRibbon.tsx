import { useTranslation } from "react-i18next";
import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import type { DevicePresenceSummary } from "./devices-model";

interface PresenceRibbonProps {
  presence: DevicePresenceSummary;
  variant?: "compact" | "expanded";
  className?: string;
}

const UNKNOWN_SLOT_COUNT = 24;

export function PresenceRibbon({
  presence,
  variant = "compact",
  className,
}: PresenceRibbonProps) {
  const { t } = useTranslation();

  if (!presence.known || presence.totalCount === 0) {
    if (variant === "compact") {
      return (
        <Tooltip content={t("devices.presence.unknownTooltip")}>
          <span
            data-slot="presence-ribbon"
            data-state="unknown"
            className={cn("inline-flex w-30 justify-start text-xs text-hint", className)}
          >
            <svg
              viewBox="0 0 96 12"
              className="h-3 w-[5.25rem] shrink-0"
              aria-hidden="true"
            >
              {Array.from({ length: UNKNOWN_SLOT_COUNT }, (_, idx) => (
                <rect
                  key={idx}
                  x={idx * 4 + 0.5}
                  y={8}
                  width={2.5}
                  height={2}
                  rx={0.75}
                  fill="var(--vista-hairline)"
                  fillOpacity={0.65}
                />
              ))}
            </svg>
          </span>
        </Tooltip>
      );
    }

    return (
      <div
        data-slot="presence-ribbon"
        data-state="unknown"
        className={cn(
          "flex items-center justify-between gap-3 rounded-control border border-dashed border-hairline bg-surface-subtle/40 px-3 py-2 text-xs text-hint",
          className,
        )}
      >
        <span>{t("devices.presence.unknownTooltip")}</span>
      </div>
    );
  }

  const { slots, activeCount, totalCount } = presence;
  const ariaLabel = t("devices.presence.ariaLabel", {
    active: activeCount,
    total: totalCount,
  });

  if (variant === "compact") {
    const slotPitch = 96 / totalCount;
    const barWidth = Math.max(1.8, slotPitch - 1.25);

    return (
      <Tooltip
        content={t("devices.presence.summaryTooltip", {
          active: activeCount,
          total: totalCount,
        })}
      >
        <span
          data-slot="presence-ribbon"
          data-state="known"
          role="img"
          aria-label={ariaLabel}
          className={cn("inline-flex w-30 items-center gap-2", className)}
        >
          <svg
            viewBox="0 0 96 12"
            className="h-3 w-[5.25rem] shrink-0"
            aria-hidden="true"
          >
            {slots.map((active, idx) => (
              <rect
                key={idx}
                x={idx * slotPitch + 0.4}
                y={active ? 1.5 : 8.5}
                width={barWidth}
                height={active ? 9 : 2}
                rx={0.9}
                fill={active ? "var(--vista-healthy)" : "var(--vista-hairline)"}
                fillOpacity={active ? 0.62 : 0.85}
              />
            ))}
          </svg>
          <span className="w-7 text-right text-[0.6875rem] text-hint tabular-nums">
            {activeCount}/{totalCount}
          </span>
        </span>
      </Tooltip>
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
