import { AlertTriangle, Clock3 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { DeviceArtwork } from "@/components/icons/DeviceArtwork";
import { MeterBar } from "@/components/ui/meter-bar";
import { Tooltip } from "@/components/ui/tooltip";
import { isVitalsElevated, type RouterVitals } from "@/lib/domain/overview";
import { cn, formatUptime } from "@/lib/utils";

export function SidebarVitalsCard({ vitals }: { vitals: RouterVitals }) {
  const { t } = useTranslation();
  const vitalsHot = isVitalsElevated(vitals);

  return (
    <div className="p-3">
      <div className="space-y-3 rounded-card border border-hairline bg-surface p-3 shadow-card">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-1.5">
            <DeviceArtwork kind="router" className="h-4 w-4 shrink-0" />
            <span className="truncate text-xs font-semibold text-ink">
              {t("overview.routerVitals")}
            </span>
            {vitalsHot ? (
              <AlertTriangle className="size-3.5 text-warn" aria-label={t("overview.vitalsHigh")} />
            ) : null}
          </div>
          <Tooltip
            content={t("sidebar.dnsStatusTooltip", {
              status: t(vitals.dnsStatus === "unknown" ? "status.unknownService" : `status.${vitals.dnsStatus}`),
            })}
          >
            <span className="inline-flex cursor-default items-center gap-1.5 font-mono text-[0.6875rem] text-muted tabular-nums">
              <span
                aria-hidden="true"
                className={cn(
                  "h-1.5 w-1.5 rounded-full",
                  vitals.dnsStatus === "online" ? "bg-healthy" :
                    vitals.dnsStatus === "degraded" ? "bg-warn" :
                    vitals.dnsStatus === "offline" ? "bg-danger" : "bg-muted",
                )}
              />
              <span>{t("overview.dnsLabel")}</span>
            </span>
          </Tooltip>
        </div>

        <div className="space-y-2">
          <div>
            <div className="flex items-center justify-between text-xs tabular-nums">
              <span className="text-muted">{t("overview.cpu")}</span>
              <span className="font-mono font-medium text-ink">
                {vitals.cpuPct}%
              </span>
            </div>
            <MeterBar className="mt-1 w-full" tone="cpu" percent={vitals.cpuPct} />
          </div>

          <div>
            <div className="flex items-center justify-between text-xs tabular-nums">
              <span className="text-muted">{t("overview.memory")}</span>
              <span className="font-mono font-medium text-ink">
                {vitals.memoryPct !== null ? `${vitals.memoryPct}%` : "--"}
              </span>
            </div>
            <MeterBar className="mt-1 w-full" tone="memory" percent={vitals.memoryPct ?? 0} />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-1 border-t border-hairline pt-2 text-xs text-muted tabular-nums">
          {vitals.temperatureC !== null ? (
            <span>
              {t("overview.temp")}{" "}
              <strong className="text-ink">
                {vitals.temperatureC}°C
              </strong>
            </span>
          ) : (
            <Clock3 className="size-3.5 shrink-0" strokeWidth={1.6} />
          )}
          <span className="whitespace-nowrap">{formatUptime(t, vitals.uptimeHours)}</span>
        </div>
      </div>
    </div>
  );
}
