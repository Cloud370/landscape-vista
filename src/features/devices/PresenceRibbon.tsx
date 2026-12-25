import { useState } from "react";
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
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  if (!presence.known || presence.totalCount === 0) {
    if (variant === "compact") {
      return (
        <Tooltip content={t("devices.presence.unknownTooltip")}>
          <span
            data-slot="presence-ribbon"
            data-state="unknown"
            className={cn("inline-flex items-center gap-1.5 text-xs text-hint", className)}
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
        <span>{t("devices.presence.unknown")}</span>
        <span className="text-[0.6875rem]">{t("devices.presence.unknownTooltip")}</span>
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
          className={cn("inline-flex items-center gap-2", className)}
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

  const hoveredActive = hoveredIdx !== null ? slots[hoveredIdx] : undefined;
  const readout =
    hoveredIdx !== null && hoveredActive !== undefined
      ? t(hoveredActive ? "devices.presence.slotActive" : "devices.presence.slotInactive", {
          index: hoveredIdx + 1,
          total: totalCount,
        })
      : t("devices.presence.activeRatio", {
          active: activeCount,
          total: totalCount,
        });

  return (
    <div
      data-slot="presence-ribbon"
      data-state="known"
      className={cn("space-y-1.5", className)}
    >
      <div
        role="img"
        aria-label={ariaLabel}
        onMouseLeave={() => setHoveredIdx(null)}
        className="grid h-7 grid-flow-col items-end gap-1 rounded-control border border-hairline bg-surface-subtle/50 px-2 py-1.5"
      >
        {slots.map((active, idx) => {
          const isHovered = hoveredIdx === idx;
          return (
            <span
              key={idx}
              onMouseEnter={() => setHoveredIdx(idx)}
              className={cn(
                "block w-full rounded-[2px] transition-opacity",
                active ? "h-full bg-healthy/75" : "h-1 bg-hairline",
                hoveredIdx !== null && !isHovered && "opacity-45",
              )}
            />
          );
        })}
      </div>
      <div className="flex items-center justify-between gap-2 text-[0.6875rem] text-hint tabular-nums">
        <span>{t("devices.presence.oldest")}</span>
        <span className="font-medium text-muted">{readout}</span>
        <span>{t("devices.presence.latest")}</span>
      </div>
    </div>
  );
}
