import { AlertTriangle, ChevronRight, CircleAlert, Clock3 } from "lucide-react";
import { Link } from "react-router";
import { useTranslation } from "react-i18next";
import { DeviceArtwork } from "@/components/icons/DeviceArtwork";
import { MeterBar } from "@/components/ui/meter-bar";
import { TrafficPair } from "@/components/ui/metric-value";
import { StatusDot } from "@/components/ui/status-dot";
import { Tooltip } from "@/components/ui/tooltip";
import type {
  SidebarIdentitySummary,
  SidebarPulseSummary,
} from "@/features/overview/useOverviewQuery";
import type { RouterVitals } from "@/lib/domain/overview";
import { cn, formatUptime } from "@/lib/utils";

function SidebarDnsIndicator({ status }: { status: RouterVitals["dnsStatus"] }) {
  const { t } = useTranslation();
  const dnsDegraded = status === "degraded";
  const dnsOffline = status === "offline";
  const dnsRunning = status === "online" || status === "running";

  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1 text-xs",
        dnsOffline ? "font-medium text-danger" : dnsDegraded ? "font-medium text-warn" : "text-hint",
      )}
    >
      {dnsOffline ? (
        <CircleAlert className="size-3 shrink-0" strokeWidth={1.8} aria-hidden="true" />
      ) : dnsDegraded ? (
        <AlertTriangle className="size-3 shrink-0" strokeWidth={1.8} aria-hidden="true" />
      ) : dnsRunning ? (
        <StatusDot tone="healthy" size="sm" />
      ) : null}
      <span>{t("overview.dnsLabel")}</span>
      <ChevronRight
        className="size-3 text-hint transition-transform group-hover:translate-x-0.5 group-hover:text-ink"
        aria-hidden="true"
      />
    </span>
  );
}

/**
 * Shown on `/` (Overview): compact router identity card without duplicating
 * the CPU/Memory meters already rendered in the main hardware card.
 */
export function SidebarIdentityCard({
  identity,
  version,
}: {
  identity: SidebarIdentitySummary;
  version?: string | null;
}) {
  const { t } = useTranslation();
  const linkHint = t("sidebar.vitalsToMemory");
  const versionLine = version ? `Landscape ${version}` : t("about.product");
  const hardwareLine = [
    identity.cpuModel.trim() || null,
    identity.coreCount > 0 ? t("overview.coreCount", { count: identity.coreCount }) : null,
  ].filter(Boolean).join(" · ");

  return (
    <div className="p-3">
      <Tooltip content={linkHint}>
        <Link
          to="/insights/memory"
          aria-label={linkHint}
          data-slot="sidebar-router-card"
          data-mode="identity"
          className="group block space-y-2 rounded-card border border-hairline/85 bg-surface p-3 shadow-card tabular-nums transition-colors hover:border-accent/40 hover:bg-surface-subtle/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/35"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-1.5">
              <DeviceArtwork kind="router" className="h-4 w-4 shrink-0" />
              <span className="truncate text-xs font-semibold text-ink">
                {t("sidebar.routerIdentity")}
              </span>
              {identity.isElevated ? (
                <AlertTriangle className="size-3.5 shrink-0 text-warn" aria-label={t("overview.vitalsHigh")} />
              ) : null}
            </div>
            <SidebarDnsIndicator status={identity.dnsStatus} />
          </div>

          <div className="space-y-0.5">
            <p className="truncate font-mono text-xs font-medium text-ink">
              {versionLine}
            </p>
            {hardwareLine ? (
              <p className="truncate text-[0.6875rem] text-muted">
                {hardwareLine}
              </p>
            ) : null}
          </div>

          <div className="flex items-center justify-between gap-1.5 border-t border-hairline pt-2 text-xs text-hint">
            <Clock3 className="size-3.5 shrink-0" strokeWidth={1.6} aria-hidden="true" />
            <span className="truncate">{formatUptime(t, identity.uptimeHours)}</span>
          </div>
        </Link>
      </Tooltip>
    </div>
  );
}

/**
 * Shown on all non-home sub-pages: live router pulse with compact CPU/memory bars,
 * live total throughput, and uptime, linking directly back to Overview.
 */
export function SidebarPulseCard({ pulse }: { pulse: SidebarPulseSummary }) {
  const { t } = useTranslation();
  const linkHint = t("sidebar.vitalsToOverview");
  const highCpu = pulse.cpuPct >= 80;
  const highMem = pulse.memoryPct !== null && pulse.memoryPct >= 85;
  const hasRates = pulse.totalDownloadBps !== null || pulse.totalUploadBps !== null;

  return (
    <div className="p-3">
      <Tooltip content={linkHint}>
        <Link
          to="/"
          aria-label={linkHint}
          data-slot="sidebar-router-card"
          data-mode="pulse"
          className="group block space-y-2 rounded-card border border-hairline/85 bg-surface p-3 shadow-card tabular-nums transition-colors hover:border-accent/40 hover:bg-surface-subtle/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/35"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-1.5">
              <DeviceArtwork kind="router" className="h-4 w-4 shrink-0" />
              <span className="truncate text-xs font-semibold text-ink">
                {t("sidebar.livePulse")}
              </span>
              {pulse.isElevated ? (
                <AlertTriangle className="size-3.5 shrink-0 text-warn" aria-label={t("overview.vitalsHigh")} />
              ) : null}
            </div>
            <SidebarDnsIndicator status={pulse.dnsStatus} />
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div className="min-w-0">
              <div className="flex items-center justify-between text-[0.6875rem]">
                <span className="text-muted">{t("overview.cpu")}</span>
                <span className={cn("font-medium", highCpu ? "text-warn" : "text-ink")}>
                  {pulse.cpuPct}%
                </span>
              </div>
              <MeterBar size="sm" className="mt-1 w-full" tone={highCpu ? "hot" : "cpu"} percent={pulse.cpuPct} />
            </div>

            <div className="min-w-0">
              <div className="flex items-center justify-between text-[0.6875rem]">
                <span className="text-muted">{t("overview.memory")}</span>
                <span className={cn("font-medium", highMem ? "text-warn" : "text-ink")}>
                  {pulse.memoryPct !== null ? `${pulse.memoryPct}%` : "--"}
                </span>
              </div>
              <MeterBar size="sm" className="mt-1 w-full" tone={highMem ? "hot" : "memory"} percent={pulse.memoryPct ?? 0} />
            </div>
          </div>

          {hasRates ? (
            <div className="pt-0.5">
              <TrafficPair
                download={pulse.totalDownloadBps}
                upload={pulse.totalUploadBps}
              />
            </div>
          ) : null}

          <div className="flex flex-wrap items-center justify-between gap-1 border-t border-hairline pt-2 text-xs text-hint">
            {pulse.temperatureC !== null ? (
              <span>
                {t("overview.temp")}{" "}
                <strong className={cn("font-medium", pulse.temperatureC >= 75 ? "text-warn" : "text-ink")}>
                  {pulse.temperatureC}°C
                </strong>
              </span>
            ) : (
              <Clock3 className="size-3.5 shrink-0" strokeWidth={1.6} aria-hidden="true" />
            )}
            <span className="whitespace-nowrap">{formatUptime(t, pulse.uptimeHours)}</span>
          </div>
        </Link>
      </Tooltip>
    </div>
  );
}
