import { useTranslation } from "react-i18next";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { MeterBar } from "@/components/ui/meter-bar";
import type { RouterVitals } from "@/lib/domain/overview";
import { cn, formatNumber } from "@/lib/utils";

function heatCellClass(value: number): string {
  if (value >= 85) return "bg-warn";
  if (value >= 65) return "bg-cpu";
  if (value >= 40) return "bg-cpu/75";
  if (value >= 20) return "bg-cpu/45";
  if (value >= 10) return "bg-cpu/25";
  return "bg-hairline/80";
}

export function CoreLoad({ hardware }: { hardware: RouterVitals["hardware"] }) {
  const { t } = useTranslation();
  const { coreUsagePct: values, coreFrequencyMHz } = hardware;

  const cores = values.map((value, index) => ({
    index,
    value,
    hot: value >= 85,
  }));
  const busiest = [...cores].sort((a, b) => b.value - a.value).slice(0, 4);
  const peak = busiest[0];
  if (!peak || cores.length < 2) return null;

  const barCols = Math.min(4, cores.length);
  const heatCols = cores.length > 32
    ? Math.ceil(cores.length / 4)
    : cores.length > 16
      ? Math.ceil(cores.length / 2)
      : cores.length;

  return (
    <GuideHoverCard variant="region" topic="cores" facts={busiest.map(({ index, value }) => {
      const mhz = coreFrequencyMHz?.[index];
      return {
        label: t("overview.core", { index }),
        value: mhz ? t("overview.coreReading", { value, mhz: formatNumber(mhz) }) : `${value}%`,
      };
    })}>
      {cores.length <= 8 ? (
        <span
          className="grid gap-x-2.5 gap-y-2 tabular-nums"
          style={{ gridTemplateColumns: `repeat(${barCols}, minmax(0, 1fr))` }}
        >
          {cores.map(({ index, value, hot }) => (
            <span className="space-y-1" key={index}>
              <span className="flex items-center justify-between gap-1 text-xs">
                <span className="text-hint">{t("overview.core", { index })}</span>
                <span className={cn("font-medium", hot ? "text-warn" : "text-ink")}>{value}%</span>
              </span>
              <MeterBar size="sm" tone={hot ? "hot" : "core"} percent={value} />
            </span>
          ))}
        </span>
      ) : (
        <span className="grid gap-2 tabular-nums">
          <span className="flex items-baseline justify-between gap-2 text-xs text-hint">
            <span>{t("overview.coreCount", { count: cores.length })}</span>
            <span>
              {t("overview.busiestCore", { index: peak.index })}{" "}
              <strong className={cn("ml-1 font-semibold", peak.hot ? "text-warn" : "text-ink")}>
                {peak.value}%
              </strong>
            </span>
          </span>
          <span
            aria-hidden="true"
            className="grid w-full gap-1.5"
            style={{
              gridTemplateColumns: cores.length > 32
                ? `repeat(${heatCols}, minmax(0, 1fr))`
                : `repeat(${heatCols}, minmax(0, 14px))`,
            }}
          >
            {cores.map(({ index, value, hot }) => {
              const isPeak = index === peak.index;
              return (
                <span
                  key={index}
                  className={cn(
                    "aspect-square rounded-[3px] transition-colors",
                    cores.length <= 32 ? "size-3.5" : "w-full",
                    heatCellClass(value),
                    isPeak && (hot
                      ? "ring-2 ring-warn ring-offset-1 ring-offset-surface"
                      : "ring-2 ring-cpu ring-offset-1 ring-offset-surface"),
                  )}
                />
              );
            })}
          </span>
        </span>
      )}
    </GuideHoverCard>
  );
}
