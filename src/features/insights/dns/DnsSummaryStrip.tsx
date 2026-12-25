import { useMemo } from "react";
import { CircleAlert, RefreshCw, ScrollText } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { MeterBar, meterColors } from "@/components/ui/meter-bar";
import { SegmentedControl, type SegmentedOption } from "@/components/ui/segmented-control";
import { Tooltip } from "@/components/ui/tooltip";
import type { DnsSummaryData } from "@/lib/api/insights-meta";
import { cn, formatLatency, formatNumber } from "@/lib/utils";
import {
  buildDnsCompositionSegments,
  DNS_WINDOWS,
  formatDnsCacheHitRate,
  formatDnsSharePct,
  type DnsWindowKey,
} from "./model";

interface DnsSummaryStripProps {
  summary: DnsSummaryData | null;
  window: DnsWindowKey;
  historyAvailable: boolean;
  isLoading: boolean;
  isUnavailable: boolean;
  isFetching: boolean;
  isError: boolean;
  onWindowChange: (next: DnsWindowKey) => void;
  onRefresh: () => void;
}

export function DnsSummaryStrip({
  summary,
  window,
  historyAvailable,
  isLoading,
  isUnavailable,
  isFetching,
  isError,
  onWindowChange,
  onRefresh,
}: DnsSummaryStripProps) {
  const { t } = useTranslation();

  const windowOptions = useMemo<SegmentedOption<DnsWindowKey>[]>(
    () =>
      DNS_WINDOWS.map((key) => ({
        value: key,
        label: t(`dnsLogs.windows.${key}`),
        disabled: key !== "5m" && !historyAvailable,
      })),
    [historyAvailable, t],
  );

  const segments = useMemo(() => buildDnsCompositionSegments(summary), [summary]);
  const cacheRate = formatDnsCacheHitRate(summary);
  const fmtLatency = (ms: number | undefined) =>
    summary && summary.effective > 0 && ms !== undefined ? formatLatency(ms) : "--";
  const hasErrors = Boolean(summary && summary.errors > 0);
  const p95Elevated = Boolean(summary && summary.effective > 0 && summary.p95Ms >= 200);

  return (
    <div data-slot="dns-summary-strip" className="px-4 py-3.5 sm:px-5 lg:px-6">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2.5">
        <h1 className="flex items-center gap-2 text-sm font-semibold tracking-tight text-ink">
          <ScrollText className="size-4 shrink-0 text-accent" strokeWidth={1.75} aria-hidden="true" />
          <GuideHoverCard
            topic="dnsLogStatus"
            facts={
              summary
                ? [
                    { label: t("dnsLogs.summary.totalQueries"), value: formatNumber(summary.queries) },
                    { label: t("dnsLogs.summary.cacheHitRate"), value: cacheRate },
                    { label: t("dnsLogs.summary.failures"), value: formatNumber(summary.errors) },
                  ]
                : []
            }
          >
            {t("dnsLogs.title")}
          </GuideHoverCard>
        </h1>

        <div className="flex flex-wrap items-center gap-2">
          <SegmentedControl
            options={windowOptions}
            value={window}
            onChange={onWindowChange}
            ariaLabel={t("dnsLogs.windowLabel")}
          />
          <Button
            type="button"
            variant="secondary"
            size="xs"
            data-action="refresh-dns"
            disabled={isFetching}
            onClick={onRefresh}
          >
            <RefreshCw
              className={`size-3.5 ${isFetching ? "motion-safe:animate-spin" : ""}`}
              strokeWidth={1.75}
              aria-hidden="true"
            />
            {t("dnsLogs.refresh")}
          </Button>
        </div>
      </div>

      {isLoading ? (
        <p className="py-5 text-xs text-muted">{t("common.loading")}</p>
      ) : isUnavailable ? (
        <p data-slot="dns-summary-unavailable" role="status" className="py-4 text-xs text-muted">
          {t("dnsLogs.summary.unavailable")}
        </p>
      ) : isError ? (
        <p className="py-4 text-xs text-muted">{t("dnsLogs.loadErrorDesc")}</p>
      ) : summary ? (
        <div className="mt-3.5 space-y-3 tabular-nums">
          <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
            <div className="min-w-0">
              <p className="truncate text-xs text-muted">{t("dnsLogs.summary.totalQueries")}</p>
              <div className="mt-1 flex items-baseline gap-2">
                <strong className="text-xl leading-none font-semibold tracking-tight text-ink">
                  {formatNumber(summary.queries)}
                </strong>
                <span className="truncate text-xs text-hint">
                  {t("dnsLogs.summary.effectiveQueries", { count: formatNumber(summary.effective) })}
                </span>
              </div>
            </div>

            <div className="min-w-0">
              <p className="truncate text-xs text-muted">{t("dnsLogs.summary.cacheHitRate")}</p>
              <div className="mt-1 flex items-baseline gap-2">
                <strong className="text-xl leading-none font-semibold tracking-tight text-ink">
                  {cacheRate}
                </strong>
                <span className="truncate text-xs text-hint">
                  {t("dnsLogs.summary.cacheHits", { count: formatNumber(summary.cacheHits) })}
                </span>
              </div>
            </div>

            <div className="min-w-0">
              <div className="truncate text-xs text-muted">
                <GuideHoverCard
                  topic="percentile"
                  facts={[
                    { label: t("overview.dnsSummary.average"), value: fmtLatency(summary.averageMs) },
                    { label: t("overview.dnsSummary.percentile", { percentile: 50 }), value: fmtLatency(summary.p50Ms) },
                    { label: t("overview.dnsSummary.percentile", { percentile: 95 }), value: fmtLatency(summary.p95Ms) },
                    { label: t("overview.dnsSummary.percentile", { percentile: 99 }), value: fmtLatency(summary.p99Ms) },
                  ]}
                >
                  {t("dnsLogs.summary.latency")}
                </GuideHoverCard>
              </div>
              <Tooltip
                content={t("dnsLogs.summary.latencyDetail", {
                  avg: fmtLatency(summary.averageMs),
                  p99: fmtLatency(summary.p99Ms),
                })}
              >
                <div tabIndex={0} className="mt-1 inline-flex items-baseline gap-1.5 outline-accent focus-visible:outline-2">
                  <strong className="text-xl leading-none font-semibold tracking-tight text-ink">
                    {fmtLatency(summary.p50Ms)}
                  </strong>
                  <span className="text-xs text-hint">/</span>
                  <span
                    className={cn(
                      "text-sm leading-none font-semibold",
                      p95Elevated ? "text-warn" : "text-muted",
                    )}
                  >
                    {fmtLatency(summary.p95Ms)}
                  </span>
                </div>
              </Tooltip>
            </div>

            <div className="min-w-0">
              <p className="truncate text-xs text-muted">{t("dnsLogs.summary.failuresAndBlocks")}</p>
              <div className="mt-1 flex items-baseline gap-2">
                <strong
                  className={cn(
                    "inline-flex items-center gap-1 text-xl leading-none font-semibold tracking-tight",
                    hasErrors ? "text-danger" : "text-ink",
                  )}
                >
                  {hasErrors ? (
                    <CircleAlert className="size-3.5 shrink-0" strokeWidth={1.9} aria-hidden="true" />
                  ) : null}
                  {formatNumber(summary.errors)}
                </strong>
                <span className="truncate text-xs text-hint">
                  {t("dnsLogs.summary.blockedLabel", { count: formatNumber(summary.blocked) })}
                </span>
              </div>
            </div>
          </div>

          {/* Composition MeterBar strictly obeying site-wide semantic color roles */}
          <div className="space-y-1.5 border-t border-hairline pt-2.5">
            <MeterBar segments={segments} gap="hairline" size="md" />
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
              {segments.map((seg) => (
                <span
                  key={seg.key}
                  className={cn(
                    "inline-flex items-center gap-1.5",
                    seg.isError ? "font-medium text-danger" : "text-muted",
                  )}
                >
                  <span className={cn("size-2 shrink-0 rounded-full", meterColors[seg.tone])} />
                  <span>{t(`dnsLogs.summary.${seg.key}`)}</span>
                  <span className={cn("font-medium", seg.isError ? "text-danger" : "text-ink")}>
                    {formatNumber(seg.value)}
                  </span>
                  <span className={seg.isError ? "text-danger/80" : "text-hint"}>
                    {formatDnsSharePct(seg.value, summary.queries)}
                  </span>
                </span>
              ))}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
