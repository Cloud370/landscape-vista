import { useTranslation } from "react-i18next";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { MeterBar } from "@/components/ui/meter-bar";
import type { RouterVitals } from "@/lib/domain/overview";
import { cn, formatNumber } from "@/lib/utils";

export function CoreLoad({ hardware }: { hardware: RouterVitals["hardware"] }) {
  const { t } = useTranslation();
  const { coreUsagePct: values, coreFrequencyMHz } = hardware;

  const cores = values.map((value, index) => ({
    index, value, hot: value >= 85, fill: `${Math.min(100, Math.max(0, value))}%`,
  }));
  const busiest = [...cores].sort((a, b) => b.value - a.value).slice(0, 4);
  const peak = busiest[0];
  if (!peak || cores.length < 2) return null;
  const columns = cores.length > 32 ? Math.ceil(cores.length / 2) : cores.length;
  const grid = { gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` };

  return (
    <GuideHoverCard variant="region" topic="cores" facts={busiest.map(({ index, value }) => {
      const mhz = coreFrequencyMHz?.[index];
      return {
        label: t("overview.core", { index }),
        value: mhz ? t("overview.coreReading", { value, mhz: formatNumber(mhz) }) : `${value}%`,
      };
    })}>
      {cores.length <= 4 ? (
        <span className="grid gap-2 sm:gap-3" style={grid}>
          {cores.map(({ index, value, hot }) => (
            <span className="space-y-1.5" key={index}>
              <span className="flex items-center justify-between gap-1 text-[0.6875rem]">
                <span className="text-muted">{t("overview.core", { index })}</span>
                <span className={cn("font-mono", hot && "text-warn")}>{value}%</span>
              </span>
              <MeterBar size="sm" tone={hot ? "hot" : "core"} percent={value} />
            </span>
          ))}
        </span>
      ) : (
        <span className="grid gap-1.5">
          <span className="flex items-baseline justify-between gap-1 text-[0.6875rem] text-muted">
            <span>{t("overview.coreCount", { count: cores.length })}</span>
            <span>
              {t("overview.busiestCore", { index: peak.index })}{" "}
              <strong className={cn("ml-1 font-mono font-medium", peak.hot ? "text-warn" : "text-ink")}>{peak.value}%</strong>
            </span>
          </span>
          <span aria-hidden="true" className={cn(
            "@container/cores grid h-7 auto-rows-fr gap-y-0.5",
            columns > 16 ? "gap-x-0.5" : "gap-x-1",
          )} style={grid}>
            {cores.map(({ index, value, fill, hot }) => (
              <span key={index} className="flex min-w-0 items-center gap-1">
                <span className={cn("flex h-full flex-1 items-end overflow-hidden rounded-sm bg-surface-subtle",
                  cores.length <= 8 ? "mx-auto max-w-3 @min-[19rem]/cores:mx-0 @min-[19rem]/cores:max-w-2" : "mx-auto max-w-4")}>
                  <span className={cn("w-full rounded-sm", hot ? "bg-warn" : "bg-cpu/80")} style={{ height: fill }} />
                </span>
                {cores.length <= 8 ? (
                  <span className={cn("hidden text-[0.6875rem] @min-[19rem]/cores:inline", hot ? "font-medium text-warn" : "text-muted")}>{value}%</span>
                ) : null}
              </span>
            ))}
          </span>
        </span>
      )}
    </GuideHoverCard>
  );
}
