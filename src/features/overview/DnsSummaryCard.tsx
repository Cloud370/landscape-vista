import { ChevronRight } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import { Button } from "@/components/ui/button";
import { Card, CardFooter, CardHeader } from "@/components/ui/card";
import { MeterBar, meterColors } from "@/components/ui/meter-bar";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import type { OperationalKpis, RouterVitals } from "@/lib/domain/overview";
import { dnsBreakdown } from "@/lib/domain/telemetry";
import { cn, formatLatency, formatNumber } from "@/lib/utils";

type DnsMetrics = NonNullable<OperationalKpis["dns"]>;

function QueryComposition({ dns }: { dns: DnsMetrics }) {
  const { t } = useTranslation();
  const counts = dnsBreakdown(dns);
  const slices = [
    { label: t("overview.dnsSummary.cached"), value: counts.hits, tone: "cache" },
    { label: t("overview.dnsSummary.misses"), value: counts.misses, tone: "dnsMiss" },
    { label: t("overview.dnsSummary.filtered"), value: counts.filtered, tone: "dnsFilter" },
    { label: t("overview.dnsSummary.blocked"), value: counts.blocked, tone: "dnsBlock" },
    ...(counts.errors ? [{ label: t("overview.dnsSummary.failures"), value: counts.errors, tone: "dnsError" as const }] : []),
  ] as const;
  return (
    <GuideHoverCard variant="region" topic="filters" facts={[
      { label: t("overview.dnsSummary.filtered"), value: formatNumber(dns.filtered) },
      { label: t("overview.dnsSummary.blocked"), value: formatNumber(dns.blocked) },
      { label: t("overview.dnsSummary.nonexistent"), value: formatNumber(dns.nxDomain) },
      { label: t("overview.dnsSummary.errors"), value: formatNumber(dns.errors) },
    ]}>
      <MeterBar segments={slices} gap="hairline" size="lg" />
      <span className="mt-2.5 flex justify-between gap-1">
        {slices.map(({ label, value, tone }) => (
          <span key={label} className="grid gap-0.5">
            <span className="flex items-center gap-1.5 text-[0.6875rem] text-muted">
              <span className={cn("size-1.5 shrink-0 rounded-full", meterColors[tone])} />
              {label}
            </span>
            <span className="text-[0.8125rem] font-medium text-ink">{formatNumber(value)}</span>
          </span>
        ))}
      </span>
    </GuideHoverCard>
  );
}

function ResponseTimes({ dns, degraded }: { dns: DnsMetrics; degraded: boolean }) {
  const { t } = useTranslation();
  const latency = (ms: number) => dns.effective ? formatLatency(ms) : "--";
  // A small minimum keeps near-instant replies close to the origin.
  const limit = Math.max(50, dns.p99Ms, dns.p95Ms);
  const low = dns.p50Ms / limit * 100;
  const high = dns.p95Ms / limit * 100;
  return (
    <GuideHoverCard variant="region" topic="percentile" tip={t("guide.percentile.tip", { limit: formatLatency(limit) })} facts={[
      { label: t("overview.dnsSummary.average"), value: latency(dns.averageMs) },
      ...([50, 95, 99] as const).map((percentile) => ({
        label: t("overview.dnsSummary.percentile", { percentile }), value: latency(dns[`p${percentile}Ms`]),
      })),
    ]}>
      <span className="flex items-center gap-2.5 text-[0.6875rem] text-muted">
        <span>{t("overview.dnsSummary.percentile", { percentile: 50 })}</span>
        <span className="-ml-1 text-xs font-medium text-ink">{latency(dns.p50Ms)}</span>
        <span aria-hidden="true" className="relative mx-1 h-1 flex-1 rounded-full bg-surface-subtle">
          {dns.effective > 0 && Number.isFinite(low) && Number.isFinite(high) ? (
            <>
              <span className="absolute inset-y-0 rounded-full bg-latency/65" style={{ left: `${low}%`, width: `${high - low}%` }} />
              <span className="absolute top-1/2 size-1.5 -translate-1/2 rounded-full bg-latency" style={{ left: `${low}%` }} />
              <span className={cn("absolute top-1/2 size-2 -translate-1/2 rounded-full border border-surface",
                degraded ? "bg-warn" : "bg-latency")} style={{ left: `${high}%` }} />
            </>
          ) : null}
        </span>
        <span>{t("overview.dnsSummary.percentile", { percentile: 95 })}</span>
        <span className={cn("-ml-1 text-xs font-medium", degraded ? "text-warn" : "text-ink")}>{latency(dns.p95Ms)}</span>
      </span>
    </GuideHoverCard>
  );
}

export function DnsSummaryCard({ dns, status }: { dns: DnsMetrics | null; status: RouterVitals["dnsStatus"] }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const cacheRate = dns?.cacheHitPct == null ? "--" : `${dns.cacheHitPct}%`;

  return (
    <Card padding="none" className="flex min-w-0 flex-col tabular-nums">
      <CardHeader>
        <h2 className="text-sm font-semibold">{t("overview.dnsSummary.title")}</h2>
        <span className="inline-flex items-center gap-1.5 text-xs text-muted">
          <span className={cn("size-1.5 rounded-full", status === "online" ? "bg-healthy" :
            status === "degraded" ? "bg-warn" : status === "offline" ? "bg-danger" : "bg-muted")} />
          {t(status === "unknown" ? "status.unknownService" : `status.${status}`)}
        </span>
      </CardHeader>
      {dns ? <div className="flex flex-1 flex-col justify-evenly gap-2.5 px-4 py-3 text-xs text-muted">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <span className="flex items-baseline gap-1.5">
            {t("overview.dnsSummary.total")}
            <strong className="text-base leading-none font-semibold text-ink">{formatNumber(dns.queries)}</strong>
          </span>
          <span className="flex items-baseline gap-1.5">
            <GuideHoverCard topic="dns" facts={[
              { label: t("overview.dnsSummary.total"), value: formatNumber(dns.queries) },
              { label: t("overview.dnsSummary.effective"), value: formatNumber(dns.effective) },
              { label: t("overview.dnsSummary.hits"), value: formatNumber(dns.cacheHits) },
              { label: t("overview.dnsSummary.cacheHitRate"), value: cacheRate },
            ]}>{t("overview.dnsSummary.cacheHitRate")}</GuideHoverCard>
            <strong className="text-base leading-none font-semibold text-ink">{cacheRate}</strong>
          </span>
        </div>
        <QueryComposition dns={dns} />
        <div className="border-t border-hairline pt-2.5">
          <ResponseTimes dns={dns} degraded={status === "degraded" && dns.p95Ms >= 200} />
        </div>
      </div> : <p className="flex-1 py-8 text-center text-xs text-muted">{t("overview.noMetrics")}</p>}
      <CardFooter>
        <span>{dns ? <>
          {t("overview.sampleWindow", { minutes: dns.windowSeconds / 60 })} · {t("overview.dnsSummary.qps", { count: Math.round(dns.qps * 10) / 10 })}
        </> : null}</span>
        <Button variant="ghost" size="xs" onClick={() => navigate("/network/dns")}>
          {t("overview.dnsSummary.openDnsRouting")}<ChevronRight className="size-3.5" />
        </Button>
      </CardFooter>
    </Card>
  );
}
