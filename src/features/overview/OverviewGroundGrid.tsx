import { AlertTriangle, ChevronRight, CircleAlert, Thermometer } from "lucide-react";
import { useNavigate } from "react-router";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { MeterBar, meterColors } from "@/components/ui/meter-bar";
import { Tooltip } from "@/components/ui/tooltip";
import { useRouterSystem } from "@/features/system/useRouterSystemQuery";
import type { OverviewSnapshot } from "@/lib/domain/overview";
import { dnsBreakdown } from "@/lib/domain/telemetry";
import { cn, formatLatency, formatNumber, formatUptime } from "@/lib/utils";
import { CoreLoad } from "./CoreLoad";

const CARD_SURFACE = "flex min-w-0 flex-col gap-2.5 rounded-card border border-hairline bg-surface p-3.5 shadow-card tabular-nums";

function formatBytes(bytes: number) {
  if (bytes < 1024 ** 3) return `${Math.round(bytes / 1024 ** 2)} MiB`;
  return `${Number((bytes / 1024 ** 3).toFixed(2))} GiB`;
}

export function RouterStatusCard({ data, className }: { data: OverviewSnapshot; className?: string }) {
  const { t } = useTranslation();
  const system = useRouterSystem();
  const { vitals, kpis } = data;
  const { cpuPct, memoryPct, hardware, temperatureC, uptimeHours } = vitals;
  const highCpu = cpuPct >= 80;
  const highMem = memoryPct !== null && memoryPct >= 85;
  const highTemp = temperatureC !== null && temperatureC >= 75;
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

  const uptimeText = formatUptime(t, uptimeHours);
  const hardwareSummary = [
    hardware.cpuModel.trim() || null,
    hardware.coreUsagePct.length > 0 ? t("overview.coreCount", { count: hardware.coreUsagePct.length }) : null,
    system.info?.kernel ? system.info.kernel : null,
    system.version ? `Landscape ${system.version}` : null,
    uptimeText,
  ].filter(Boolean).join(" · ");

  return (
    <section className={cn(CARD_SURFACE, className)}>
      <div className="space-y-3">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="text-[0.875rem] font-semibold text-ink">{t("overview.routerHardware")}</h2>
          <span className="text-xs text-hint">{uptimeText}</span>
        </div>

        {/* CPU & Memory */}
        <div className="grid grid-cols-2 gap-4">
          <div className="min-w-0 space-y-1.5">
            <div className="flex items-center justify-between gap-1 text-xs text-muted">
              <span className="truncate font-medium">
                {hardware.coreUsagePct.length === 1 ? (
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

      {/* Load average & active connections */}
      <dl className="divide-y divide-hairline border-t border-hairline text-xs">
        <div className="flex items-baseline justify-between gap-2 py-2">
          <dt className="text-muted">
            <GuideHoverCard
              topic="load"
              facts={[
                { label: t("overview.cores"), value: hardware.coreUsagePct.length },
                ...hardware.loadAverage.map((value, i) => ({
                  label: t("overview.loadMinutes", { minutes: [1, 5, 15][i] }),
                  value: value.toFixed(2),
                })),
              ]}
            >
              {t("overview.loadAverage")}
            </GuideHoverCard>
          </dt>
          <dd className="font-medium text-ink">
            {hardware.loadAverage.map((n) => n.toFixed(2)).join(" / ")}
          </dd>
        </div>
        <div className="space-y-1.5 pt-2">
          <div className="flex items-baseline justify-between gap-2">
            <dt className="text-muted">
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
            </dt>
            <dd className="font-semibold text-ink">{formatNumber(totalConnections)}</dd>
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
      </dl>

      {/* Single-line real hardware summary footer */}
      {hardwareSummary ? (
        <div className="mt-auto border-t border-hairline pt-2">
          <Tooltip content={hardwareSummary}>
            <p className="truncate text-xs text-hint">{hardwareSummary}</p>
          </Tooltip>
        </div>
      ) : null}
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
  const blockRate = dns && dns.queries > 0 ? `${Math.round((dns.blocked * 100) / dns.queries)}%` : "--";
  const isDegraded = status === "degraded";
  const isOffline = status === "offline";
  const p95Degraded = Boolean(dns && isDegraded && dns.p95Ms >= 200);
  const counts = dns ? dnsBreakdown(dns) : null;
  const slices = counts ? ([
    { label: t("overview.dnsSummary.cached"), value: counts.hits, tone: "cache" },
    { label: t("overview.dnsSummary.misses"), value: counts.misses, tone: "dnsMiss" },
    { label: t("overview.dnsSummary.filtered"), value: counts.filtered, tone: "dnsFilter" },
    { label: t("overview.dnsSummary.blocked"), value: counts.blocked, tone: "dnsBlock" },
    ...(counts.errors ? [{ label: t("overview.dnsSummary.failures"), value: counts.errors, tone: "dnsError" as const }] : []),
  ] as const) : [];

  const limit = dns ? Math.max(50, dns.p99Ms, dns.p95Ms) : 50;
  const low = dns ? (dns.p50Ms / limit) * 100 : 0;
  const high = dns ? (dns.p95Ms / limit) * 100 : 0;
  const fmtDnsLatency = (ms: number) => (dns && dns.effective ? formatLatency(ms) : "--");

  return (
    <section className={cn(CARD_SURFACE, className)}>
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-[0.875rem] font-semibold text-ink">
          <GuideHoverCard
            topic="dns"
            facts={dns ? [
              { label: t("overview.dnsSummary.total"), value: formatNumber(dns.queries) },
              { label: t("overview.dnsSummary.effective"), value: formatNumber(dns.effective) },
              { label: t("overview.dnsSummary.hits"), value: formatNumber(dns.cacheHits) },
              { label: t("overview.dnsSummary.cacheHitRate"), value: cacheRate },
              { label: t("overview.dnsSummary.blockRate"), value: blockRate },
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
          {/* Top 3 metrics: Total Queries / Cache Hit Rate / Block Rate */}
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
              <p className="truncate text-xs text-muted">{t("overview.dnsSummary.blockRate")}</p>
              <p className="mt-1 text-lg leading-none font-semibold text-ink">{blockRate}</p>
            </div>
          </div>

          <GuideHoverCard
            variant="region"
            topic="filters"
            facts={[
              { label: t("overview.dnsSummary.filtered"), value: formatNumber(dns.filtered) },
              { label: t("overview.dnsSummary.blocked"), value: formatNumber(dns.blocked) },
              { label: t("overview.dnsSummary.nonexistent"), value: formatNumber(dns.nxDomain) },
              { label: t("overview.dnsSummary.errors"), value: formatNumber(dns.errors) },
            ]}
          >
            <MeterBar segments={slices} gap="hairline" size="md" />
            <span className="mt-2 flex flex-wrap justify-between gap-x-2 gap-y-1">
              {slices.map(({ label, value, tone }) => (
                <span key={label} className="grid gap-0.5">
                  <span className="flex items-center gap-1 text-xs text-hint">
                    <span className={cn("size-2 shrink-0 rounded-full", meterColors[tone])} />
                    {label}
                  </span>
                  <span className="text-xs font-medium text-ink">{formatNumber(value)}</span>
                </span>
              ))}
            </span>
          </GuideHoverCard>

          <div className="border-t border-hairline pt-2.5">
            <GuideHoverCard
              variant="region"
              topic="percentile"
              tip={t("guide.percentile.tip", { limit: formatLatency(limit) })}
              facts={[
                { label: t("overview.dnsSummary.average"), value: fmtDnsLatency(dns.averageMs) },
                ...([50, 95, 99] as const).map((percentile) => ({
                  label: t("overview.dnsSummary.percentile", { percentile }),
                  value: fmtDnsLatency(dns[`p${percentile}Ms`]),
                })),
              ]}
            >
              <span className="flex items-center gap-2 text-xs text-hint">
                <span>{t("overview.dnsSummary.percentile", { percentile: 50 })}</span>
                <span className="font-medium text-ink">{fmtDnsLatency(dns.p50Ms)}</span>
                <span aria-hidden="true" className="relative mx-1 h-1.5 flex-1 rounded-full bg-surface-subtle">
                  {dns.effective > 0 && Number.isFinite(low) && Number.isFinite(high) ? (
                    <>
                      <span
                        className={cn("absolute inset-y-0 rounded-full", p95Degraded ? "bg-warn/65" : "bg-accent/35")}
                        style={{ left: `${low}%`, width: `${high - low}%` }}
                      />
                      <span
                        className={cn("absolute top-1/2 size-1.5 -translate-1/2 rounded-full", p95Degraded ? "bg-warn/85" : "bg-accent/80")}
                        style={{ left: `${low}%` }}
                      />
                      <span
                        className={cn("absolute top-1/2 size-2 -translate-1/2 rounded-full", p95Degraded ? "bg-warn" : "bg-accent")}
                        style={{ left: `${high}%` }}
                      />
                    </>
                  ) : null}
                </span>
                <span>{t("overview.dnsSummary.percentile", { percentile: 95 })}</span>
                <span className={cn("font-medium", p95Degraded ? "text-warn" : "text-ink")}>
                  {fmtDnsLatency(dns.p95Ms)}
                </span>
              </span>
            </GuideHoverCard>
          </div>
        </div>
      ) : (
        <p className="flex-1 py-4 text-xs text-muted">{t("overview.noMetrics")}</p>
      )}

      <div className="mt-auto flex items-center justify-between gap-2 border-t border-hairline pt-2 text-xs text-hint">
        <span>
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
