import { AlertTriangle, CircleAlert, Clock3 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { DeviceArtwork } from "@/components/icons/DeviceArtwork";
import { MeterBar } from "@/components/ui/meter-bar";
import { StatusDot } from "@/components/ui/status-dot";
import { Tooltip } from "@/components/ui/tooltip";
import { isVitalsElevated, type RouterVitals } from "@/lib/domain/overview";
import { cn, formatUptime } from "@/lib/utils";

export function SidebarVitalsCard({ vitals }: { vitals: RouterVitals }) {
  const { t } = useTranslation();
  const vitalsHot = isVitalsElevated(vitals);
  const highCpu = vitals.cpuPct >= 80;
  const highMem = vitals.memoryPct !== null && vitals.memoryPct >= 85;
  const dnsDegraded = vitals.dnsStatus === "degraded";
  const dnsOffline = vitals.dnsStatus === "offline";

  return (
    <div className="p-3">
      <div className="space-y-2.5 rounded-card border border-hairline/85 bg-surface p-3 shadow-card tabular-nums">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-1.5">
            <DeviceArtwork kind="router" className="h-4 w-4 shrink-0" />
            <span className="truncate text-xs font-semibold text-ink">
              {t("overview.routerVitals")}
            </span>
            {vitalsHot ? (
              <AlertTriangle className="size-3.5 shrink-0 text-warn" aria-label={t("overview.vitalsHigh")} />
            ) : null}
          </div>
          <Tooltip
            content={t("sidebar.dnsStatusTooltip", {
              status: t(vitals.dnsStatus === "unknown" ? "status.unknownService" : `status.${vitals.dnsStatus}`),
            })}
          >
            <span
              className={cn(
                "inline-flex cursor-default items-center gap-1 text-xs",
                dnsOffline ? "font-medium text-danger" : dnsDegraded ? "font-medium text-warn" : "text-hint",
              )}
            >
              {dnsOffline ? (
                <CircleAlert className="size-3 shrink-0" strokeWidth={1.8} aria-hidden="true" />
              ) : dnsDegraded ? (
                <AlertTriangle className="size-3 shrink-0" strokeWidth={1.8} aria-hidden="true" />
              ) : vitals.dnsStatus === "online" ? (
                <StatusDot tone="healthy" size="sm" />
              ) : null}
              <span>{t("overview.dnsLabel")}</span>
            </span>
          </Tooltip>
        </div>

        <div className="space-y-2">
          <div>
            <div className="flex items-center justify-between text-xs">
              <span className="text-muted">{t("overview.cpu")}</span>
              <span className={cn("font-medium", highCpu ? "text-warn" : "text-ink")}>
                {vitals.cpuPct}%
              </span>
            </div>
            <MeterBar className="mt-1 w-full" tone={highCpu ? "hot" : "cpu"} percent={vitals.cpuPct} />
          </div>

          <div>
            <div className="flex items-center justify-between text-xs">
              <span className="text-muted">{t("overview.memory")}</span>
              <span className={cn("font-medium", highMem ? "text-warn" : "text-ink")}>
                {vitals.memoryPct !== null ? `${vitals.memoryPct}%` : "--"}
              </span>
            </div>
            <MeterBar className="mt-1 w-full" tone={highMem ? "hot" : "memory"} percent={vitals.memoryPct ?? 0} />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-1 border-t border-hairline pt-2 text-xs text-hint">
          {vitals.temperatureC !== null ? (
            <span>
              {t("overview.temp")}{" "}
              <strong className={cn("font-medium", vitals.temperatureC >= 75 ? "text-warn" : "text-ink")}>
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
