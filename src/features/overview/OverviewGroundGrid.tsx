import { AlertTriangle, ArrowRight, ChevronRight, CircleAlert, Thermometer } from "lucide-react";
import { Link, useNavigate } from "react-router";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { MeterBar, meterColors } from "@/components/ui/meter-bar";
import { Tooltip } from "@/components/ui/tooltip";
import { useRouterSystem } from "@/features/system/useRouterSystemQuery";
import type { OverviewSnapshot } from "@/lib/domain/overview";
import { dnsBreakdown } from "@/lib/domain/telemetry";
import { cn, formatLatency, formatNumber } from "@/lib/utils";
import { CoreLoad } from "./CoreLoad";

const CARD_SURFACE = "flex min-w-0 flex-col gap-3 rounded-card border border-hairline bg-surface p-4 shadow-card tabular-nums";

function formatBytes(bytes: number) {
  if (bytes < 1024 ** 3) return `${Math.round(bytes / 1024 ** 2)} MiB`;
  return `${Number((bytes / 1024 ** 3).toFixed(2))} GiB`;
}

function formatSharePct(value: number, total: number): string {
  if (total <= 0 || value <= 0) return "0%";
  const pct = (value * 100) / total;
  if (pct < 1) return "<1%";
  return `${Math.round(pct)}%`;
}

export function RouterStatusCard({ data, className }: { data: OverviewSnapshot; className?: string }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const system = useRouterSystem();
  const { vitals, kpis } = data;
  const { cpuPct, memoryPct, hardware, temperatureC } = vitals;
  const highCpu = cpuPct >= 80;
  const highMem = memoryPct !== null && memoryPct >= 85;
  const highTemp = temperatureC !== null && temperatureC >= 75;
  const coreCount = hardware.coreUsagePct.length;
  const [load1 = 0, load5 = 0, load15 = 0] = hardware.loadAverage;
  const loadBusy = coreCount > 0 && load1 >= coreCount;
  const other = kpis.otherConnections ?? 0;
  const totalConnections = kpis.tcpConnections === null || kpis.udpConnections === null
    ? null
    : kpis.tcpConnections + kpis.udpConnections + other;
  const swap = hardware.totalSwapBytes > 0
    ? `${formatBytes(hardware.usedSwapBytes)} / ${formatBytes(hardware.totalSwapBytes)}`
    : t("status.disabled");
  const connectionSegments = kpis.tcpConnections !== null && kpis.udpConnections !== null
    ? [
      { tone: "tcp" as const, value: kpis.tcpConnections },
      { tone: "udp" as const, value: kpis.udpConnections },
      ...(other > 0 ? [{ tone: "other" as const, value: other }] : []),
    ]
    : null;

  const kernelLabel = system.info?.kernel?.trim() || null;
  const footerMeta = [kernelLabel, t("overview.swapShort", { value: swap })].filter(Boolean).join(" · ");

  return (
    <section className={cn(CARD_SURFACE, className)}>
      <div className="space-y-3">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="text-[0.875rem] font-semibold text-ink">{t("overview.routerHardware")}</h2>
          {coreCount > 0 ? (
            <span className="text-xs text-hint">{t("overview.coreCount", { count: coreCount })}</span>
          ) : null}
        </div>

        {/* CPU & Memory */}
        <div className="grid grid-cols-2 gap-4">
          <div className="min-w-0 space-y-1.5">
            <div className="flex items-center justify-between gap-1 text-xs text-muted">
              <span className="truncate font-medium">
                {coreCount === 1 ? (
                  <GuideHoverCard
                    topic="cores"
                    facts={[{ label: t("overview.core", { index: 0 }), value: `${cpuPct}%` }]}
                  >
                    {t("overview.cpu")}
                  </GuideHoverCard>
                ) : t("overview.cpu")}
              </span>
              {temperatureC !== null ? (
                <span className={cn("inline-flex shrink-0 items-center gap-0.5 text-xs", highTemp ? "font-medium text-warn" : "text-hint")}>
                  <Thermometer className="size-3" strokeWidth={1.7} aria-hidden="true" />
                  {temperatureC}°C
                </span>
              ) : null}
            </div>
            <div className="flex items-baseline gap-1.5">
              <strong
                className={cn(
                  "leading-none font-semibold tracking-tight",
                  highCpu ? "text-2xl text-warn" : "text-xl text-ink",
                )}
              >
                {cpuPct}%
              </strong>
              {highCpu ? (
                <AlertTriangle className="size-4 shrink-0 self-center text-warn" aria-label={t("overview.highUsage")} />
              ) : null}
            </div>
            <MeterBar size="md" tone={highCpu ? "hot" : "cpu"} percent={cpuPct} />
          </div>

          <div className="min-w-0 space-y-1.5">
            <div className="flex items-center justify-between gap-1 text-xs text-muted">
              <span className="truncate font-medium">
                <GuideHoverCard
                  topic="memory"
                  facts={[
                    { label: t("overview.memoryUsed"), value: formatBytes(hardware.usedMemoryBytes) },
                    { label: t("overview.unusedMemory"), value: formatBytes(hardware.totalMemoryBytes - hardware.usedMemoryBytes) },
                    { label: t("overview.swap"), value: swap },
                  ]}
                >
                  {t("overview.memory")}
                </GuideHoverCard>
              </span>
              <span className="shrink-0 text-xs text-hint">
                {formatBytes(hardware.usedMemoryBytes)}
              </span>
            </div>
            <div className="flex items-baseline gap-1.5">
              <strong
                className={cn(
                  "leading-none font-semibold tracking-tight",
                  highMem ? "text-2xl text-warn" : "text-xl text-ink",
                )}
              >
                {memoryPct !== null ? `${memoryPct}%` : "--"}
              </strong>
              {highMem ? (
                <AlertTriangle className="size-4 shrink-0 self-center text-warn" aria-label={t("overview.highUsage")} />
              ) : null}
            </div>
            <MeterBar size="md" tone={highMem ? "hot" : "memory"} percent={memoryPct ?? 0} />
          </div>
        </div>

        {/* Multi-core compact bars (<=8 cores) or 14x14 heatmap (>8 cores) */}
        <CoreLoad hardware={hardware} />
      </div>

      {/* Load average with core-count ratio */}
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 border-t border-hairline pt-2.5 text-xs">
        <span className="text-muted">
          <GuideHoverCard
            topic="load"
            facts={[
              { label: t("overview.cores"), value: coreCount },
              ...hardware.loadAverage.map((value, i) => ({
                label: t("overview.loadMinutes", { minutes: [1, 5, 15][i] }),
                value: value.toFixed(2),
              })),
            ]}
          >
            {t("overview.loadAverageShort")}
          </GuideHoverCard>
        </span>
        <div className="flex flex-wrap items-baseline justify-end gap-x-2 gap-y-0.5">
          <span className="inline-flex items-baseline gap-1">
            <strong className={cn("font-semibold", loadBusy ? "text-warn" : "text-ink")}>
              {load1.toFixed(2)}
            </strong>
            {coreCount > 0 ? (
              <span className="text-hint">{t("overview.loadCoreRatio", { count: coreCount })}</span>
            ) : null}
          </span>
          <span className="text-[0.6875rem] text-hint">
            {t("overview.loadWindowsShort", { m5: load5.toFixed(2), m15: load15.toFixed(2) })}
          </span>
        </div>
      </div>

      {/* Active connections */}
      <div className="space-y-1.5 border-t border-hairline pt-2.5 text-xs">
        <div className="flex items-baseline justify-between gap-2">
          <span className="text-muted">
            <GuideHoverCard
              topic="connections"
              facts={[
                { label: t("overview.tcp"), value: formatNumber(kpis.tcpConnections) },
                { label: t("overview.udp"), value: formatNumber(kpis.udpConnections) },
                ...(other ? [{ label: t("overview.other"), value: formatNumber(other) }] : []),
              ]}
            >
              {t("overview.kpi.connections")}
            </GuideHoverCard>
          </span>
          <span className="font-semibold text-ink">{formatNumber(totalConnections)}</span>
        </div>
        {connectionSegments && totalConnections && totalConnections > 0 ? (
          <MeterBar segments={connectionSegments} gap="hairline" size="sm" />
        ) : null}
        {kpis.tcpConnections !== null && kpis.udpConnections !== null ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-hint">
            <span className="inline-flex items-center gap-1.5">
              <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-tcp" />
              <span>{t("overview.tcp")}</span>
              <span className="font-medium text-ink">{formatNumber(kpis.tcpConnections)}</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-udp" />
              <span>{t("overview.udp")}</span>
              <span className="font-medium text-ink">{formatNumber(kpis.udpConnections)}</span>
            </span>
            {other > 0 ? (
              <span className="inline-flex items-center gap-1.5">
                <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-muted/35" />
                <span>{t("overview.other")}</span>
                <span className="font-medium text-ink">{formatNumber(other)}</span>
              </span>
            ) : null}
          </div>
        ) : null}
      </div>

      <div className="mt-auto flex h-9 shrink-0 items-center justify-between gap-2 border-t border-hairline pt-2.5 text-xs text-hint">
        <Tooltip content={footerMeta}>
          <span className="min-w-0 truncate font-mono">{footerMeta}</span>
        </Tooltip>
        <Button variant="ghost" size="xs" onClick={() => navigate("/insights/memory")}>
          {t("overview.openMemory")}
          <ChevronRight className="size-3.5" />
        </Button>
      </div>
    </section>
  );
}

export function DnsCard({ dns, status, className }: {
  dns: OverviewSnapshot["kpis"]["dns"];
  status: OverviewSnapshot["vitals"]["dnsStatus"];
  className?: string;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const cacheRate = dns?.cacheHitPct == null ? "--" : `${dns.cacheHitPct}%`;
  const isDegraded = status === "degraded";
  const isOffline = status === "offline";
  const hasErrors = Boolean(dns && dns.errors > 0);
  const p95Elevated = Boolean(dns && dns.effective > 0 && dns.p95Ms >= 300);
  const counts = dns ? dnsBreakdown(dns) : null;
  const rawSlices = counts ? [
    { key: "cache", label: t("overview.dnsSummary.cached"), value: counts.hits, tone: "cache" as const, isError: false },
    { key: "miss", label: t("overview.dnsSummary.misses"), value: counts.misses, tone: "dnsMiss" as const, isError: false },
    { key: "filter", label: t("overview.dnsSummary.filtered"), value: counts.filtered, tone: "dnsFilter" as const, isError: false },
    { key: "block", label: t("overview.dnsSummary.blocked"), value: counts.blocked, tone: "dnsBlock" as const, isError: false },
    ...(counts.errors > 0
      ? [{ key: "error", label: t("overview.dnsSummary.failures"), value: counts.errors, tone: "dnsError" as const, isError: true }]
      : []),
  ] : [];
  const slices = [...rawSlices].sort((a, b) => b.value - a.value);
  const totalQueries = dns?.queries ?? 0;
  const fmtDnsLatency = (ms: number) => (dns && dns.effective ? formatLatency(ms) : "--");

  return (
    <section className={cn(CARD_SURFACE, className)}>
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-[0.875rem] font-semibold text-ink">
          <GuideHoverCard
            topic="dns"
            facts={dns ? [
              { label: t("overview.dnsSummary.window"), value: t("overview.dnsSummary.minutes", { count: dns.windowSeconds / 60 }) },
              { label: t("overview.dnsSummary.total"), value: formatNumber(dns.queries) },
              { label: t("overview.dnsSummary.effective"), value: formatNumber(dns.effective) },
              { label: t("overview.dnsSummary.hits"), value: formatNumber(dns.cacheHits) },
              { label: t("overview.dnsSummary.cacheHitRate"), value: cacheRate },
              { label: t("overview.dnsSummary.failures"), value: formatNumber(dns.errors) },
            ] : []}
          >
            {t("overview.dnsSummary.title")}
          </GuideHoverCard>
        </h2>
        {isOffline ? (
          <Badge variant="danger" size="sm">
            <CircleAlert className="size-3" strokeWidth={1.8} aria-hidden="true" />
            {t("status.offline")}
          </Badge>
        ) : isDegraded ? (
          <Badge variant="warn" size="sm">
            <AlertTriangle className="size-3" strokeWidth={1.8} aria-hidden="true" />
            {t("status.degraded")}
          </Badge>
        ) : status === "online" ? (
          <Badge variant="healthy" size="sm" dot>
            {t("status.online")}
          </Badge>
        ) : (
          <span className="text-xs text-hint">
            {t(status === "unknown" ? "status.unknownService" : `status.${status}`)}
          </span>
        )}
      </div>

      {dns ? (
        <div className="flex flex-1 flex-col gap-3">
          {/* Top 3 metrics: Total Queries / Cache Hit Rate / Failures */}
          <div className="grid grid-cols-3 gap-3">
            <div className="min-w-0">
              <p className="truncate text-xs text-muted">{t("overview.dnsSummary.total")}</p>
              <p className="mt-1 text-lg leading-none font-semibold text-ink">{formatNumber(dns.queries)}</p>
            </div>
            <div className="min-w-0">
              <p className="truncate text-xs text-muted">{t("overview.dnsSummary.cacheHitRate")}</p>
              <p className="mt-1 text-lg leading-none font-semibold text-ink">{cacheRate}</p>
            </div>
            <div className="min-w-0">
              <p className="truncate text-xs text-muted">{t("overview.dnsSummary.failures")}</p>
              <p
                className={cn(
                  "mt-1 inline-flex items-center gap-1 text-lg leading-none font-semibold",
                  hasErrors ? "text-danger" : "text-muted",
                )}
              >
                {hasErrors ? (
                  <CircleAlert className="size-3.5 shrink-0" strokeWidth={1.9} aria-hidden="true" />
                ) : null}
                <span>{formatNumber(dns.errors)}</span>
              </p>
            </div>
          </div>

          {/* Query outcomes stacked bar + descending 2-column legend */}
          <div className="space-y-2">
            <div className="text-xs text-muted">
              <GuideHoverCard
                topic="filters"
                facts={[
                  { label: t("overview.dnsSummary.filtered"), value: formatNumber(dns.filtered) },
                  { label: t("overview.dnsSummary.blocked"), value: formatNumber(dns.blocked) },
                  { label: t("overview.dnsSummary.nonexistent"), value: formatNumber(dns.nxDomain) },
                  { label: t("overview.dnsSummary.errors"), value: formatNumber(dns.errors) },
                ]}
              >
                {t("overview.dnsSummary.outcomesTitle", { minutes: dns.windowSeconds / 60 })}
              </GuideHoverCard>
            </div>

            <MeterBar segments={slices} gap="hairline" size="md" />

            <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 pt-0.5 text-xs">
              {slices.map(({ key, label, value, tone, isError }) => (
                <div key={key} className="flex min-w-0 items-center justify-between gap-1.5">
                  <span
                    className={cn(
                      "inline-flex min-w-0 items-center gap-1.5",
                      isError ? "font-medium text-danger" : "text-muted",
                    )}
                  >
                    <span className={cn("size-2 shrink-0 rounded-full", meterColors[tone])} />
                    <span className="truncate">{label}</span>
                  </span>
                  <span
                    className={cn(
                      "shrink-0 whitespace-nowrap tabular-nums",
                      isError ? "font-semibold text-danger" : "font-medium text-ink",
                    )}
                  >
                    {formatNumber(value)}
                    <span className={cn("ml-1 font-normal", isError ? "text-danger/80" : "text-hint")}>
                      · {formatSharePct(value, totalQueries)}
                    </span>
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Concise P50 / P95 latency summary row */}
          <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1 border-t border-hairline pt-2.5 text-xs">
            <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
              <span className="shrink-0 text-muted">
                <GuideHoverCard
                  topic="percentile"
                  facts={[
                    { label: t("overview.dnsSummary.average"), value: fmtDnsLatency(dns.averageMs) },
                    ...([50, 95, 99] as const).map((percentile) => ({
                      label: t("overview.dnsSummary.percentile", { percentile }),
                      value: fmtDnsLatency(dns[`p${percentile}Ms`]),
                    })),
                  ]}
                >
                  {t("overview.dnsSummary.latencyTitle")}
                </GuideHoverCard>
              </span>
              <span className="inline-flex flex-wrap items-baseline gap-x-1.5 text-hint">
                <span>
                  {t("overview.dnsSummary.latencyTypical")}{" "}
                  <strong className="font-medium text-ink">{fmtDnsLatency(dns.p50Ms)}</strong>
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  {t("overview.dnsSummary.latencySlowest")}{" "}
                  <strong className={cn("font-medium", p95Elevated ? "font-semibold text-warn" : "text-ink")}>
                    {fmtDnsLatency(dns.p95Ms)}
                  </strong>
                </span>
              </span>
            </div>

            <Link
              to="/insights/dns"
              className="inline-flex shrink-0 items-center gap-0.5 font-medium text-muted transition-colors hover:text-accent focus-visible:outline-2 focus-visible:outline-accent"
            >
              <span>{t("overview.dnsSummary.viewLogs")}</span>
              <ArrowRight className="size-3 shrink-0" strokeWidth={1.8} aria-hidden="true" />
            </Link>
          </div>
        </div>
      ) : (
        <p className="flex-1 py-4 text-xs text-muted">{t("overview.noMetrics")}</p>
      )}

      <div className="mt-auto flex h-9 shrink-0 items-center justify-between gap-2 border-t border-hairline pt-2.5 text-xs text-hint">
        <span className="truncate">
          {dns ? (
            <>
              {t("overview.sampleWindow", { minutes: dns.windowSeconds / 60 })} ·{" "}
              {t("overview.dnsSummary.qps", { count: Math.round(dns.qps * 10) / 10 })}
            </>
          ) : null}
        </span>
        <Button variant="ghost" size="xs" onClick={() => navigate("/network/dns")}>
          {t("overview.dnsSummary.openDnsRouting")}
          <ChevronRight className="size-3.5" />
        </Button>
      </div>
    </section>
  );
}
