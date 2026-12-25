import { Activity, AlertTriangle, Cpu, MemoryStick, Thermometer } from "lucide-react";
import { useTranslation } from "react-i18next";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { MeterBar } from "@/components/ui/meter-bar";
import { CoreLoad } from "./CoreLoad";
import { Card } from "@/components/ui/card";
import type { OperationalKpis, RouterVitals } from "@/lib/domain/overview";
import { cn, formatNumber, formatUptime } from "@/lib/utils";
import { Sparkline } from "./Sparkline";

function formatBytes(bytes: number) {
  if (bytes < 1024 ** 3) return `${Math.round(bytes / 1024 ** 2)} MiB`;
  return `${Number((bytes / 1024 ** 3).toFixed(2))} GiB`;
}

function UsageTrend({
  value,
  samples,
  color,
  elevated,
}: {
  value: number;
  samples?: number[];
  color: string;
  elevated: boolean;
}) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-1 items-center gap-4 @min-[38rem]/performance:h-12 @min-[38rem]/performance:flex-none">
      <div className="min-w-16">
        <strong className="flex items-baseline text-2xl leading-none font-semibold tracking-tight">
          {value}<span className="ml-0.5 text-sm">%</span>
          {elevated ? (
            <AlertTriangle className="ml-1 size-3.5 self-center text-warn" aria-label={t("overview.highUsage")} />
          ) : null}
        </strong>
        {samples?.length ? (
          <p className="mt-1 text-[0.6875rem] text-muted">
            {t("overview.peakUsage", { peak: Math.max(...samples) })}
          </p>
        ) : null}
      </div>
      {samples?.length ? (
        <div className="relative min-h-10 flex-1 self-stretch">
          <Sparkline points={samples} className={cn("absolute inset-0 my-auto size-full max-h-24", color)} />
        </div>
      ) : null}
    </div>
  );
}

export function PerformanceCard({ vitals, kpis }: { vitals: RouterVitals; kpis: OperationalKpis }) {
  const { t } = useTranslation();
  const { cpuPct, memoryPct, hardware, temperatureC, history, uptimeHours } = vitals;
  const other = kpis.otherConnections ?? 0;
  const total = kpis.tcpConnections === null || kpis.udpConnections === null
    ? null : kpis.tcpConnections + kpis.udpConnections + other;
  const highCpu = cpuPct >= 80;
  const highMemory = memoryPct !== null && memoryPct >= 85;
  const swap = hardware.totalSwapBytes > 0
    ? `${formatBytes(hardware.usedSwapBytes)} / ${formatBytes(hardware.totalSwapBytes)}`
    : t("status.disabled");

  return (
    <Card padding="none" className="@container/performance flex min-w-0 flex-col tabular-nums">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline px-4 py-3 @min-[38rem]/performance:py-2 @min-[38rem]/performance:short:hidden">
        <h2 className="text-sm font-semibold">{t("overview.performance")}</h2>
        <div className="flex items-center gap-3 text-xs text-muted">
          <span className="md:hidden">
            {formatUptime(t, uptimeHours)}
          </span>
          {history ? <span>{t("overview.loadMinutes", { minutes: history.minutes ?? 15 })}</span> : null}
        </div>
      </div>

      <div className="flex flex-1 flex-col divide-y divide-hairline @min-[38rem]/performance:grid @min-[38rem]/performance:grid-cols-2 @min-[38rem]/performance:divide-y-0">
        <div className="flex flex-auto flex-col justify-center gap-2.5 px-4 py-3 @min-[38rem]/performance:gap-2 @min-[38rem]/performance:py-2.5 @min-[38rem]/performance:border-r @min-[38rem]/performance:border-hairline">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 flex-1 items-center gap-1.5 text-[0.8125rem] font-medium">
              <Cpu className="size-4 shrink-0 text-muted" strokeWidth={1.6} />
              {hardware.coreUsagePct.length === 1 ? (
                <GuideHoverCard topic="cores" facts={[
                  { label: t("overview.core", { index: 0 }), value: `${cpuPct}%` },
                ]}>{t("overview.cpu")}</GuideHoverCard>
              ) : t("overview.cpu")}
              {hardware ? <span className="ml-1 truncate text-xs text-muted">{hardware.cpuModel}</span> : null}
            </div>
            {temperatureC !== null ? (
              <span className={cn("flex items-center gap-1 text-xs", temperatureC >= 75 ? "text-warn" : "text-muted")}>
                <Thermometer className="size-3.5" strokeWidth={1.6} />
                {temperatureC} °C
              </span>
            ) : null}
          </div>
          <UsageTrend
            value={cpuPct}
            samples={history?.cpuPct}
            color="text-cpu"
            elevated={highCpu}
          />
          {hardware ? (
            <>
              <CoreLoad hardware={hardware} />
              <div className="flex flex-wrap items-center justify-between gap-1 text-xs">
                <span className="text-muted">
                  <GuideHoverCard topic="load" facts={[
                    { label: t("overview.cores"), value: hardware.coreUsagePct.length },
                    ...hardware.loadAverage.map((value, i) => ({
                      label: t("overview.loadMinutes", { minutes: [1, 5, 15][i] }), value: value.toFixed(2),
                    })),
                  ]}>{t("overview.loadAverage")}</GuideHoverCard>
                </span>
                <span className="font-mono">{hardware.loadAverage.map((n) => n.toFixed(2)).join(" / ")}</span>
              </div>
            </>
          ) : null}
        </div>

        <div className="flex flex-auto flex-col justify-center gap-2.5 px-4 py-3 @min-[38rem]/performance:justify-between @min-[38rem]/performance:gap-2 @min-[38rem]/performance:py-2.5">
          <div className="flex items-center justify-between gap-2 text-xs text-muted">
            <span className="flex items-center gap-1.5 text-[0.8125rem] font-medium text-ink">
              <MemoryStick className="size-4 text-muted" strokeWidth={1.6} />
              <GuideHoverCard topic="memory" facts={[
                { label: t("overview.memoryUsed"), value: formatBytes(hardware.usedMemoryBytes) },
                { label: t("overview.unusedMemory"), value: formatBytes(hardware.totalMemoryBytes - hardware.usedMemoryBytes) },
                { label: t("overview.swap"), value: swap },
              ]}>{t("overview.memory")}</GuideHoverCard>
            </span>
            {hardware ? (
              <span className="font-mono">{formatBytes(hardware.usedMemoryBytes)} / {formatBytes(hardware.totalMemoryBytes)}</span>
            ) : null}
          </div>
          {memoryPct !== null ? <UsageTrend
            value={memoryPct}
            samples={history?.memoryPct}
            color="text-memory"
            elevated={highMemory}
          /> : <span className="text-muted">{t("status.unknownService")}</span>}
          {hardware ? (
            <div className="hidden items-center justify-between gap-2 text-xs @min-[38rem]/performance:flex">
              <span className="text-muted">{t("overview.unusedMemory")}</span>
              <span className="font-mono">{formatBytes(hardware.totalMemoryBytes - hardware.usedMemoryBytes)}</span>
            </div>
          ) : null}
          {hardware ? (
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="text-muted">{t("overview.swap")}</span>
              <span className={hardware.totalSwapBytes ? "font-mono" : "text-muted"}>{swap}</span>
            </div>
          ) : null}
        </div>
      </div>

      <div className="space-y-2 border-t border-hairline px-4 py-2.5 @min-[38rem]/performance:flex @min-[38rem]/performance:py-1.5 @min-[38rem]/performance:items-center @min-[38rem]/performance:gap-6 @min-[38rem]/performance:space-y-0">
        <div className="flex items-center justify-between gap-3">
          <span className="flex items-center gap-1.5 text-[0.8125rem] font-medium">
            <Activity className="size-4 text-muted" strokeWidth={1.6} />
            <GuideHoverCard topic="connections" facts={[
              { label: t("overview.tcp"), value: formatNumber(kpis.tcpConnections) },
              { label: t("overview.udp"), value: formatNumber(kpis.udpConnections) },
              ...(other ? [{ label: t("overview.other"), value: formatNumber(other) }] : []),
            ]}>{t("overview.kpi.connections")}</GuideHoverCard>
          </span>
          <span className="text-base font-semibold">{formatNumber(total)}</span>
        </div>
        <div className="flex-1 @min-[38rem]/performance:flex @min-[38rem]/performance:items-center @min-[38rem]/performance:gap-3">
          <MeterBar className="flex-1" gap="sm" segments={kpis.tcpConnections === null || kpis.udpConnections === null ? [] : [
            { tone: "tcp", value: kpis.tcpConnections },
            { tone: "udp", value: kpis.udpConnections },
            { tone: "other", value: other },
          ]} />
          <div className="mt-1.5 flex justify-between gap-3 font-mono text-[0.6875rem] text-muted @min-[38rem]/performance:mt-0">
            <span>{t("overview.tcpCount", { value: formatNumber(kpis.tcpConnections) })}</span>
            <span>{t("overview.udpCount", { value: formatNumber(kpis.udpConnections) })}</span>
            {other ? <span>{t("overview.other")} {formatNumber(other)}</span> : null}
          </div>
        </div>
      </div>
    </Card>
  );
}
