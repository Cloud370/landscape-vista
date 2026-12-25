import { useMemo, useState } from "react";
import { AlertTriangle, ArrowDown, ArrowUp, ChevronRight, CircleAlert, Thermometer } from "lucide-react";
import { useNavigate } from "react-router";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { MeterBar, meterColors } from "@/components/ui/meter-bar";
import { SegmentedControl, type SegmentedOption } from "@/components/ui/segmented-control";
import { isIssueEvent, type OverviewSnapshot } from "@/lib/domain/overview";
import { dnsBreakdown } from "@/lib/domain/telemetry";
import { cn, formatBitRateInline, formatLatency, formatNumber, formatUptime } from "@/lib/utils";
import { CoreLoad } from "./CoreLoad";

type EventFilterKey = "all" | "issues";

const CARD_SURFACE = "flex min-w-0 flex-col gap-2.5 rounded-card border border-hairline bg-surface p-3.5 shadow-card tabular-nums";

function formatBytes(bytes: number) {
  if (bytes < 1024 ** 3) return `${Math.round(bytes / 1024 ** 2)} MiB`;
  return `${Number((bytes / 1024 ** 3).toFixed(2))} GiB`;
}

export function RouterStatusCard({ data, className }: { data: OverviewSnapshot; className?: string }) {
  const { t } = useTranslation();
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

  return (
    <section className={cn(CARD_SURFACE, "justify-between", className)}>
      <div className="space-y-3">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="text-[0.875rem] font-semibold text-ink">{t("overview.routerVitals")}</h2>
          <span className="text-xs text-hint">{formatUptime(t, uptimeHours)}</span>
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

        {/* Multi-core compact column */}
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
    </section>
  );
}

export function LocalNetworkCard({ lan }: { lan: OverviewSnapshot["lan"] }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const namedPortCount = lan.ports.filter((port) => port.ifaceName).length;

  return (
    <section className={CARD_SURFACE}>
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-[0.875rem] font-semibold text-ink">
          <GuideHoverCard
            topic="lan"
            facts={[
              { label: t("overview.lan.ports"), value: namedPortCount },
              { label: t("overview.lan.active"), value: lan.online },
              { label: t("overview.lan.discovered"), value: lan.discovered },
              { label: t("overview.lan.boundLabel"), value: lan.bound },
            ]}
          >
            {t("overview.lan.title")}
          </GuideHoverCard>
        </h2>
        <span className="text-xs text-hint">
          {t("overview.lan.ports")} · {namedPortCount}
        </span>
      </div>

      {/* Hero KPI pair matching DNS & Router Status visual cadence */}
      <div className="grid grid-cols-2 gap-4">
        <div>
          <p className="text-xs text-muted">{t("overview.lan.active")}</p>
          <p className="mt-0.5 flex items-baseline gap-1 leading-none">
            <strong className="text-lg font-semibold text-ink">{formatNumber(lan.online)}</strong>
            <span className="text-xs font-normal text-hint">/ {formatNumber(lan.discovered)}</span>
          </p>
        </div>
        <div>
          <p className="text-xs text-muted">{t("overview.lan.boundLabel")}</p>
          <p className="mt-0.5 text-lg leading-none font-semibold text-ink">{formatNumber(lan.bound)}</p>
        </div>
      </div>

      {/* Per-port compact instrument rows with inline occupancy meter */}
      <ul className="flex-1 divide-y divide-hairline border-t border-hairline">
        {lan.ports.map((port) => {
          const pct = port.discovered > 0 ? Math.round((port.online / port.discovered) * 100) : 0;
          return (
            <li key={port.ifaceName ?? "?"} className="flex items-center justify-between gap-3 py-2 first:pt-2">
              <div className="min-w-0 flex-1 space-y-0.5">
                <div className="flex min-w-0 items-center gap-1.5 text-xs">
                  <span className="truncate font-mono text-[0.8125rem] font-medium text-ink">
                    {port.ifaceName ?? t("overview.lan.unknown")}
                  </span>
                  <span className="shrink-0 rounded-badge bg-surface-subtle px-1.5 py-0.5 text-[0.6875rem] leading-none text-muted">
                    {port.dhcp === "running"
                      ? t("overview.lan.dhcp")
                      : t("overview.lan.dhcpState", {
                        state: t(port.dhcp === "unknown" ? "status.unknownService" : `status.${port.dhcp}`),
                      })}
                  </span>
                </div>
                {port.downloadBps === null || port.uploadBps === null ? (
                  <p className="text-xs text-hint">{t("overview.lan.noRates")}</p>
                ) : (
                  <div className="flex items-center gap-2.5 text-xs text-muted">
                    <span className="inline-flex items-center gap-0.5">
                      <ArrowDown className="size-3 text-download" strokeWidth={2} aria-label={t("overview.download")} />
                      <span className="font-medium text-ink">{formatBitRateInline(port.downloadBps)}</span>
                    </span>
                    <span className="inline-flex items-center gap-0.5">
                      <ArrowUp className="size-3 text-upload" strokeWidth={2} aria-label={t("overview.upload")} />
                      <span className="font-medium text-ink">{formatBitRateInline(port.uploadBps)}</span>
                    </span>
                  </div>
                )}
              </div>

              <div className="w-16 shrink-0 space-y-1 text-right">
                <p className="text-xs leading-none">
                  <strong className="font-semibold text-ink">{port.online}</strong>
                  <span className="text-hint">/{port.discovered}</span>
                </p>
                <MeterBar size="sm" tone="cpu" percent={pct} />
              </div>
            </li>
          );
        })}
      </ul>

      <div className="flex items-center justify-between gap-2 border-t border-hairline pt-2 text-xs text-hint">
        <span>{t("overview.lan.discovered")} · {formatNumber(lan.discovered)}</span>
        <Button variant="ghost" size="xs" onClick={() => navigate("/devices")}>
          {t("overview.viewAllDevices")}
          <ChevronRight className="size-3.5" />
        </Button>
      </div>
    </section>
  );
}

export function DnsCard({ dns, status }: {
  dns: OverviewSnapshot["kpis"]["dns"];
  status: OverviewSnapshot["vitals"]["dnsStatus"];
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const cacheRate = dns?.cacheHitPct == null ? "--" : `${dns.cacheHitPct}%`;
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
    <section className={CARD_SURFACE}>
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-[0.875rem] font-semibold text-ink">
          <GuideHoverCard
            topic="dns"
            facts={dns ? [
              { label: t("overview.dnsSummary.total"), value: formatNumber(dns.queries) },
              { label: t("overview.dnsSummary.effective"), value: formatNumber(dns.effective) },
              { label: t("overview.dnsSummary.hits"), value: formatNumber(dns.cacheHits) },
              { label: t("overview.dnsSummary.cacheHitRate"), value: cacheRate },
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
        <div className="flex flex-1 flex-col gap-2.5">
          <div className="grid grid-cols-2 gap-4">
            <div>
              <p className="text-xs text-muted">{t("overview.dnsSummary.total")}</p>
              <p className="mt-0.5 text-lg leading-none font-semibold text-ink">{formatNumber(dns.queries)}</p>
            </div>
            <div>
              <p className="text-xs text-muted">{t("overview.dnsSummary.cacheHitRate")}</p>
              <p className="mt-0.5 text-lg leading-none font-semibold text-ink">{cacheRate}</p>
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

          <div className="border-t border-hairline pt-2">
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

      <div className="flex items-center justify-between gap-2 border-t border-hairline pt-2 text-xs text-hint">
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

export function EventsCard({ data }: { data: OverviewSnapshot }) {
  const { t } = useTranslation();
  const { capture } = data;
  const [eventFilter, setEventFilter] = useState<EventFilterKey>("all");
  const eventFilterOptions: readonly SegmentedOption<EventFilterKey>[] = useMemo(
    () => [
      { value: "all", label: t("overview.eventsFilter.all") },
      { value: "issues", label: t("overview.eventsFilter.issues") },
    ],
    [t],
  );
  const events = data.events ?? [];
  const visibleEvents = !capture && eventFilter === "issues" ? events.filter(isIssueEvent) : events;

  return (
    <section className={CARD_SURFACE}>
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-[0.875rem] font-semibold text-ink">
          {t(capture ? "overview.capture.summary" : "overview.recentEvents")}
        </h2>
        {capture ? (
          <span className="text-xs text-hint">
            {t("overview.capture.origin", {
              version: capture.version,
              date: new Date(data.updatedAtIso).toLocaleDateString(),
            })}
          </span>
        ) : (
          <SegmentedControl
            options={eventFilterOptions}
            value={eventFilter}
            onChange={setEventFilter}
            ariaLabel={t("overview.eventsFilter.label")}
          />
        )}
      </div>

      {visibleEvents.length === 0 ? (
        <p className="flex-1 py-4 text-xs text-muted">
          {t(!data.events ? "overview.noEventData" : eventFilter === "issues" ? "overview.emptyIssues" : "overview.emptyEvents")}
        </p>
      ) : (
        <ol className="flex-1 divide-y divide-hairline">
          {visibleEvents.slice(0, 4).map((ev) => {
            const isWarn = ev.level === "warn";
            const isDanger = ev.level === "danger";
            return (
              <li key={ev.id} className="space-y-0.5 py-2 first:pt-0">
                <div className="flex items-start justify-between gap-2">
                  <p className={cn(
                    "flex min-w-0 items-center gap-1.5 text-[0.8125rem] font-medium",
                    isDanger ? "text-danger" : isWarn ? "text-warn" : "text-ink",
                  )}>
                    {isDanger ? (
                      <CircleAlert className="size-3.5 shrink-0" strokeWidth={1.8} aria-hidden="true" />
                    ) : isWarn ? (
                      <AlertTriangle className="size-3.5 shrink-0" strokeWidth={1.8} aria-hidden="true" />
                    ) : (
                      <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-accent" />
                    )}
                    <span className="min-w-0 [overflow-wrap:anywhere]">{t(ev.titleKey, ev.params)}</span>
                  </p>
                  <span className="shrink-0 text-xs text-hint">{ev.timeLabel}</span>
                </div>
                {ev.detailKey ? (
                  <p className="pl-3 text-xs text-muted">{t(ev.detailKey, ev.params)}</p>
                ) : null}
              </li>
            );
          })}
        </ol>
      )}

      {capture ? (
        <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 border-t border-hairline pt-2 text-xs text-hint">
          {(["netns", "interfaces", "blocked", "dnsRules"] as const).map((kind) => (
            <div key={kind} className="flex items-baseline justify-between gap-2">
              <dt>{t(`overview.capture.${kind}`)}</dt>
              <dd className="font-medium text-ink">{capture[kind]}</dd>
            </div>
          ))}
        </dl>
      ) : null}
    </section>
  );
}
