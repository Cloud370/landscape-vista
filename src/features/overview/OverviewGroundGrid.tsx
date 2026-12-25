import { useMemo, useState } from "react";
import { AlertTriangle, ArrowDown, ArrowUp, ChevronRight, CircleAlert, Thermometer } from "lucide-react";
import { useNavigate } from "react-router";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { MeterBar, meterColors } from "@/components/ui/meter-bar";
import { SegmentedControl, type SegmentedOption } from "@/components/ui/segmented-control";
import { isIssueEvent, type OverviewSnapshot } from "@/lib/domain/overview";
import { dnsBreakdown } from "@/lib/domain/telemetry";
import { cn, formatBitRateInline, formatLatency, formatNumber, formatUptime } from "@/lib/utils";
import { CoreLoad } from "./CoreLoad";

type EventFilterKey = "all" | "issues";

function formatBytes(bytes: number) {
  if (bytes < 1024 ** 3) return `${Math.round(bytes / 1024 ** 2)} MiB`;
  return `${Number((bytes / 1024 ** 3).toFixed(2))} GiB`;
}

function RouterStatusColumn({ data }: { data: OverviewSnapshot }) {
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

  return (
    <section className="flex min-w-0 flex-col gap-3.5 tabular-nums">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-[0.875rem] font-semibold text-ink">{t("overview.routerVitals")}</h2>
        <span className="text-xs text-hint">{formatUptime(t, uptimeHours)}</span>
      </div>

      {/* CPU & Memory: quiet ink normally, enlarged amber + icon when elevated */}
      <div className="grid grid-cols-2 gap-5">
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
                "leading-none font-medium tracking-tight",
                highCpu ? "text-[1.75rem] tracking-[-0.02em] text-warn" : "text-lg text-ink",
              )}
            >
              {cpuPct}%
            </strong>
            {highCpu ? (
              <AlertTriangle className="size-4 shrink-0 self-center text-warn" aria-label={t("overview.highUsage")} />
            ) : null}
          </div>
          <MeterBar size="sm" tone={highCpu ? "hot" : "cpu"} percent={cpuPct} />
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
                "leading-none font-medium tracking-tight",
                highMem ? "text-[1.75rem] tracking-[-0.02em] text-warn" : "text-lg text-ink",
              )}
            >
              {memoryPct !== null ? `${memoryPct}%` : "--"}
            </strong>
            {highMem ? (
              <AlertTriangle className="size-4 shrink-0 self-center text-warn" aria-label={t("overview.highUsage")} />
            ) : null}
          </div>
          <MeterBar size="sm" tone={highMem ? "hot" : "memory"} percent={memoryPct ?? 0} />
        </div>
      </div>

      {/* Multi-core compact column */}
      <CoreLoad hardware={hardware} />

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
        <div className="flex items-baseline justify-between gap-2 py-2">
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
          <dd className="text-right font-medium text-ink">
            {formatNumber(totalConnections)}
            {kpis.tcpConnections !== null && kpis.udpConnections !== null ? (
              <span className="ml-1.5 font-normal text-hint">
                {t("overview.tcpCount", { value: formatNumber(kpis.tcpConnections) })} · {t("overview.udpCount", { value: formatNumber(kpis.udpConnections) })}
              </span>
            ) : null}
          </dd>
        </div>
      </dl>
    </section>
  );
}

function LocalNetworkColumn({ lan }: { lan: OverviewSnapshot["lan"] }) {
  const { t } = useTranslation();
  const navigate = useNavigate();

  return (
    <section className="flex min-w-0 flex-col gap-3 tabular-nums">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-[0.875rem] font-semibold text-ink">
          <GuideHoverCard
            topic="lan"
            facts={[
              { label: t("overview.lan.ports"), value: lan.ports.filter((port) => port.ifaceName).length },
              { label: t("overview.lan.active"), value: lan.online },
              { label: t("overview.lan.discovered"), value: lan.discovered },
              { label: t("overview.lan.boundLabel"), value: lan.bound },
            ]}
          >
            {t("overview.lan.title")}
          </GuideHoverCard>
        </h2>
        <span className="text-xs text-hint">
          {t("overview.lan.online", { online: lan.online, total: lan.discovered })}
        </span>
      </div>

      <ul className="flex-1 divide-y divide-hairline">
        {lan.ports.map((port) => (
          <li key={port.ifaceName ?? "?"} className="space-y-1 py-2.5 first:pt-0">
            <div className="flex items-baseline justify-between gap-2 text-xs">
              <div className="flex min-w-0 items-baseline gap-2">
                <span className="font-mono text-[0.8125rem] font-medium text-ink">
                  {port.ifaceName ?? t("overview.lan.unknown")}
                </span>
                <span className="text-hint">
                  {port.dhcp === "running"
                    ? t("overview.lan.dhcp")
                    : t("overview.lan.dhcpState", {
                      state: t(port.dhcp === "unknown" ? "status.unknownService" : `status.${port.dhcp}`),
                    })}
                </span>
              </div>
              <span className="shrink-0 text-muted">
                {t("overview.lan.counts", { online: port.online, total: port.discovered })}
              </span>
            </div>
            {port.downloadBps === null || port.uploadBps === null ? (
              <p className="text-xs text-hint">{t("overview.lan.noRates")}</p>
            ) : (
              <div className="flex items-center gap-3 text-xs text-muted">
                <span className="inline-flex items-center gap-1">
                  <ArrowDown className="size-3 text-download" strokeWidth={1.9} aria-label={t("overview.download")} />
                  <span className="text-ink">{formatBitRateInline(port.downloadBps)}</span>
                </span>
                <span className="inline-flex items-center gap-1">
                  <ArrowUp className="size-3 text-upload" strokeWidth={1.9} aria-label={t("overview.upload")} />
                  <span className="text-ink">{formatBitRateInline(port.uploadBps)}</span>
                </span>
              </div>
            )}
          </li>
        ))}
      </ul>

      <div className="flex items-center justify-between gap-2 border-t border-hairline pt-2.5 text-xs text-hint">
        <span>{t("overview.lan.bound", { count: lan.bound })}</span>
        <Button variant="ghost" size="xs" onClick={() => navigate("/devices")}>
          {t("overview.viewAllDevices")}
          <ChevronRight className="size-3.5" />
        </Button>
      </div>
    </section>
  );
}

function DnsColumn({ dns, status }: {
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
    <section className="flex min-w-0 flex-col gap-3 tabular-nums">
      <div className="flex items-baseline justify-between gap-2">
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
          <span className="inline-flex items-center gap-1 text-xs font-medium text-danger">
            <CircleAlert className="size-3.5" strokeWidth={1.8} aria-hidden="true" />
            {t("status.offline")}
          </span>
        ) : isDegraded ? (
          <span className="inline-flex items-center gap-1 text-xs font-medium text-warn">
            <AlertTriangle className="size-3.5" strokeWidth={1.8} aria-hidden="true" />
            {t("status.degraded")}
          </span>
        ) : (
          <span className="text-xs text-hint">
            {t(status === "unknown" ? "status.unknownService" : `status.${status}`)}
          </span>
        )}
      </div>

      {dns ? (
        <div className="flex flex-1 flex-col gap-3">
          <div className="grid grid-cols-2 gap-4">
            <div>
              <p className="text-xs text-muted">{t("overview.dnsSummary.total")}</p>
              <p className="mt-0.5 text-lg leading-none font-medium text-ink">{formatNumber(dns.queries)}</p>
            </div>
            <div>
              <p className="text-xs text-muted">{t("overview.dnsSummary.cacheHitRate")}</p>
              <p className="mt-0.5 text-lg leading-none font-medium text-ink">{cacheRate}</p>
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
                    <span className={cn("size-1.5 shrink-0 rounded-full", meterColors[tone])} />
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
                <span aria-hidden="true" className="relative mx-1 h-1 flex-1 rounded-full bg-ink/10">
                  {dns.effective > 0 && Number.isFinite(low) && Number.isFinite(high) ? (
                    <>
                      <span
                        className={cn("absolute inset-y-0 rounded-full", p95Degraded ? "bg-warn/70" : "bg-ink/45")}
                        style={{ left: `${low}%`, width: `${high - low}%` }}
                      />
                      <span
                        className="absolute top-1/2 size-1.5 -translate-1/2 rounded-full bg-ink/70"
                        style={{ left: `${low}%` }}
                      />
                      <span
                        className={cn("absolute top-1/2 size-2 -translate-1/2 rounded-full", p95Degraded ? "bg-warn" : "bg-ink")}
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
        <p className="flex-1 py-6 text-xs text-muted">{t("overview.noMetrics")}</p>
      )}

      <div className="flex items-center justify-between gap-2 border-t border-hairline pt-2.5 text-xs text-hint">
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

function EventsColumn({ data }: { data: OverviewSnapshot }) {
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
    <section className="flex min-w-0 flex-col gap-3 tabular-nums">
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
        <p className="flex-1 py-6 text-xs text-muted">
          {t(!data.events ? "overview.noEventData" : eventFilter === "issues" ? "overview.emptyIssues" : "overview.emptyEvents")}
        </p>
      ) : (
        <ol className="flex-1 divide-y divide-hairline">
          {visibleEvents.slice(0, 4).map((ev) => {
            const isWarn = ev.level === "warn";
            const isDanger = ev.level === "danger";
            return (
              <li key={ev.id} className="space-y-0.5 py-2.5 first:pt-0">
                <div className="flex items-start justify-between gap-2">
                  <p className={cn(
                    "flex min-w-0 items-center gap-1.5 text-[0.8125rem] font-medium",
                    isDanger ? "text-danger" : isWarn ? "text-warn" : "text-ink",
                  )}>
                    {isDanger ? (
                      <CircleAlert className="size-3.5 shrink-0" strokeWidth={1.8} aria-hidden="true" />
                    ) : isWarn ? (
                      <AlertTriangle className="size-3.5 shrink-0" strokeWidth={1.8} aria-hidden="true" />
                    ) : null}
                    <span className="min-w-0 [overflow-wrap:anywhere]">{t(ev.titleKey, ev.params)}</span>
                  </p>
                  <span className="shrink-0 text-xs text-hint">{ev.timeLabel}</span>
                </div>
                {ev.detailKey ? (
                  <p className="text-xs text-muted">{t(ev.detailKey, ev.params)}</p>
                ) : null}
              </li>
            );
          })}
        </ol>
      )}

      {capture ? (
        <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 border-t border-hairline pt-2.5 text-xs text-hint">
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

export function OverviewGroundGrid({ data }: { data: OverviewSnapshot }) {
  return (
    <div className="grid grid-cols-1 gap-x-9 gap-y-8 md:grid-cols-2 @min-[84rem]/workspace:grid-cols-4">
      <RouterStatusColumn data={data} />
      <LocalNetworkColumn lan={data.lan} />
      <DnsColumn dns={data.kpis.dns} status={data.vitals.dnsStatus} />
      <EventsColumn data={data} />
    </div>
  );
}
