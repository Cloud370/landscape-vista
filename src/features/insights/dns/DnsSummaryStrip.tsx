import { useMemo, useState } from "react";
import { AlertTriangle, ChevronDown, ChevronRight, ChevronUp, RefreshCw, ScrollText, ShieldBan } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { SegmentedControl, type SegmentedOption } from "@/components/ui/segmented-control";
import type { DnsOutcome, DnsSummaryData } from "@/lib/api/insights-meta";
import { normalizeIp } from "@/lib/domain/flow-identity";
import { useMediaQuery } from "@/lib/hooks/useMediaQuery";
import { cn, formatLatency, formatNumber } from "@/lib/utils";
import { DnsLatencyPanel } from "./DnsLatencyPanel";
import { DnsResolutionRiver } from "./DnsResolutionRiver";
import {
  DNS_WINDOWS,
  formatDnsCacheHitRate,
  SLOW_QUERY_THRESHOLD_MS,
  type DnsPresetId,
  type DnsWindowKey,
} from "./model";
import type { DnsLatencyBucket, DnsMinutePoint } from "./stage-model";

interface DnsSummaryStripProps {
  summary: DnsSummaryData | null;
  liveMinutes: readonly DnsMinutePoint[] | null;
  liveLatencyBuckets: readonly DnsLatencyBucket[] | null;
  window: DnsWindowKey;
  historyAvailable: boolean;
  activePreset: DnsPresetId;
  activeStatusToken?: DnsOutcome;
  activeDomainFilter?: string;
  activeClientFilter?: string;
  deviceByIp: ReadonlyMap<string, string>;
  isLoading: boolean;
  isUnavailable: boolean;
  isFetching: boolean;
  isError: boolean;
  onWindowChange: (next: DnsWindowKey) => void;
  onSelectPreset: (next: DnsPresetId) => void;
  onSelectToken: (key: string, value: string) => void;
  onRefresh: () => void;
}

export function DnsSummaryStrip({
  summary,
  liveMinutes,
  liveLatencyBuckets,
  window,
  historyAvailable,
  activePreset,
  activeStatusToken,
  activeDomainFilter,
  activeClientFilter,
  deviceByIp,
  isLoading,
  isUnavailable,
  isFetching,
  isError,
  onWindowChange,
  onSelectPreset,
  onSelectToken,
  onRefresh,
}: DnsSummaryStripProps) {
  const { t } = useTranslation();
  const isDesktop = useMediaQuery("(min-width: 768px)");
  const constrained = useMediaQuery("(max-width: 767px), (max-height: 800px)");
  const [chartsExpanded, setChartsExpanded] = useState<boolean | null>(null);
  const showCharts = chartsExpanded ?? !constrained;
  const [mobileStageTab, setMobileStageTab] = useState<"river" | "latency">("river");
  const [quickTab, setQuickTab] = useState<"domains" | "clients">("domains");

  const windowOptions = useMemo<SegmentedOption<DnsWindowKey>[]>(
    () =>
      DNS_WINDOWS.map((key) => ({
        value: key,
        label: t(`dnsLogs.windows.${key}`),
        disabled: key !== "5m" && !historyAvailable,
      })),
    [historyAvailable, t],
  );

  const mobileStageOptions = useMemo<SegmentedOption<"river" | "latency">[]>(
    () => [
      { value: "river", label: t("dnsLogs.stage.mobileTabRiver") },
      { value: "latency", label: t("dnsLogs.stage.mobileTabLatency") },
    ],
    [t],
  );

  const quickTabOptions = useMemo<SegmentedOption<"domains" | "clients">[]>(
    () => [
      { value: "domains", label: t("dnsLogs.stage.topDomainsTab") },
      { value: "clients", label: t("dnsLogs.stage.topClientsTab") },
    ],
    [t],
  );

  const isLive5m = window === "5m";
  const cacheRate = formatDnsCacheHitRate(summary);
  const fmtLatency = (ms: number | undefined) =>
    summary && summary.effective > 0 && ms !== undefined ? formatLatency(ms) : "--";
  const p95Elevated = Boolean(summary && summary.effective > 0 && summary.p95Ms >= SLOW_QUERY_THRESHOLD_MS);

  const topDomains = (summary?.domains ?? []).slice(0, 5);
  const topClients = (summary?.clients ?? []).slice(0, 5);
  const hasQuickItems = topDomains.length > 0 || topClients.length > 0;

  return (
    <div data-slot="dns-summary-strip" className="@container/dns-summary px-4 py-2.5 sm:px-5 lg:px-6">
      {/* Hero Top Bar: Display-grade total queries + cache hit rate (effective denom) + P95 + clickable anomaly pills */}
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3 lg:items-center">
        <div className="flex min-w-0 flex-wrap items-center gap-x-5 gap-y-2.5">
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

          {showCharts && summary && !isLoading && !isUnavailable && !isError ? (
            <div className="flex flex-wrap items-baseline gap-x-4 gap-y-2 tabular-nums">
              {/* Total queries display figure */}
              <div className="flex items-baseline gap-2">
                <strong className="font-mono text-2xl leading-none font-semibold tracking-tight text-ink">
                  {formatNumber(summary.queries)}
                </strong>
                <span className="text-[0.6875rem] text-muted">{t("dnsLogs.summary.totalQueries")}</span>
              </div>

              <span aria-hidden="true" className="hidden h-7 w-px self-center bg-hairline sm:block" />

              {/* Cache hit rate with explicit effective-query denominator */}
              <div className="flex items-baseline gap-1.5">
                <strong className="font-mono text-2xl leading-none font-semibold tracking-tight text-cache">
                  {cacheRate}
                </strong>
                <div className="flex flex-col text-[0.6875rem] leading-tight">
                  <span className="font-medium text-muted">{t("dnsLogs.summary.cacheHitRate")}</span>
                  <span className="text-hint">
                    {t("dnsLogs.summary.effectiveDenom", { count: formatNumber(summary.effective) })}
                  </span>
                </div>
              </div>

              <span aria-hidden="true" className="hidden h-7 w-px self-center bg-hairline sm:block" />

              {/* P95 latency readout */}
              <div className="flex items-baseline gap-1.5">
                <span className="text-xs text-hint">{t("dnsLogs.summary.p95Short")}</span>
                <strong
                  className={cn(
                    "font-mono text-2xl leading-none font-semibold tracking-tight",
                    p95Elevated ? "text-warn" : "text-ink",
                  )}
                >
                  {fmtLatency(summary.p95Ms)}
                </strong>
              </div>

              {/* Independent clickable anomaly badges (solves 5/37,805 sub-pixel visibility completely) */}
              {summary.errors > 0 || summary.blocked > 0 || summary.filtered > 0 ? (
                <div className="flex flex-wrap items-center gap-1.5">
                  {summary.errors > 0 ? (
                    <button
                      type="button"
                      data-action="filter-dns-errors"
                      aria-pressed={activePreset === "error"}
                      onClick={() => onSelectPreset(activePreset === "error" ? "all" : "error")}
                      className={cn(
                        "inline-flex h-6 shrink-0 cursor-pointer items-center gap-1 rounded-badge border px-2 text-xs font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-accent",
                        activePreset === "error"
                          ? "border-danger bg-danger text-on-accent"
                          : "border-danger/30 bg-danger-soft text-danger hover:border-danger/55",
                      )}
                    >
                      <AlertTriangle className="size-3 shrink-0" strokeWidth={2} aria-hidden="true" />
                      <span>{t("dnsLogs.summary.errorPill", { count: formatNumber(summary.errors) })}</span>
                      <ChevronRight className="size-3 shrink-0 opacity-75" strokeWidth={2} aria-hidden="true" />
                    </button>
                  ) : null}

                  {summary.blocked > 0 ? (
                    <button
                      type="button"
                      data-action="filter-dns-blocked"
                      aria-pressed={activePreset === "block"}
                      onClick={() => onSelectPreset(activePreset === "block" ? "all" : "block")}
                      className={cn(
                        "inline-flex h-6 shrink-0 cursor-pointer items-center gap-1 rounded-badge border px-2 text-xs font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-accent",
                        activePreset === "block"
                          ? "border-dns-block bg-dns-block text-on-accent"
                          : "border-dns-block/30 bg-dns-block/10 text-dns-block hover:border-dns-block/55",
                      )}
                    >
                      <ShieldBan className="size-3 shrink-0" strokeWidth={1.9} aria-hidden="true" />
                      <span>{t("dnsLogs.summary.blockedLabel", { count: formatNumber(summary.blocked) })}</span>
                    </button>
                  ) : null}

                  {summary.filtered > 0 ? (
                    <button
                      type="button"
                      data-action="filter-dns-filtered"
                      aria-pressed={activePreset === "filter"}
                      onClick={() => onSelectPreset(activePreset === "filter" ? "all" : "filter")}
                      className={cn(
                        "inline-flex h-6 shrink-0 cursor-pointer items-center gap-1 rounded-badge border px-2 text-xs font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-accent",
                        activePreset === "filter"
                          ? "border-warn bg-warn text-on-accent"
                          : "border-warn/30 bg-warn-soft text-warn hover:border-warn/55",
                      )}
                    >
                      <span>{t("dnsLogs.summary.filteredPill", { count: formatNumber(summary.filtered) })}</span>
                    </button>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : null}
        </div>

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
          {summary && !isUnavailable && !isError ? (
            <Button
              type="button"
              variant="secondary"
              size="xs"
              aria-expanded={showCharts}
              aria-controls="dns-summary-charts"
              onClick={() => setChartsExpanded(!showCharts)}
            >
              {showCharts ? <ChevronUp aria-hidden="true" /> : <ChevronDown aria-hidden="true" />}
              {t(showCharts ? "dnsLogs.stage.hideCharts" : "dnsLogs.stage.showCharts")}
            </Button>
          ) : null}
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
        <div id="dns-summary-charts" hidden={!showCharts}>
          {showCharts ? (
            <div className="mt-3.5 space-y-2.5">
              {/* Dual-Column Ace Stage: 7:5 ratio on desktop (River | Latency); clean tab switch on mobile */}
              {isDesktop ? (
                <div
                  data-slot="dns-dual-stage"
                  className="grid grid-cols-1 gap-3 @min-[49rem]/dns-summary:grid-cols-12"
                >
                  <div className="min-w-0 @min-[49rem]/dns-summary:col-span-7">
                    <DnsResolutionRiver
                      summary={summary}
                      minutes={liveMinutes}
                      isLive5m={isLive5m}
                      activePreset={activePreset}
                      activeStatusToken={activeStatusToken}
                      onSelectPreset={onSelectPreset}
                      onSelectStatusToken={(status) => onSelectToken("status", status)}
                    />
                  </div>
                  <div className="min-w-0 @min-[49rem]/dns-summary:col-span-5">
                    <DnsLatencyPanel
                      summary={summary}
                      latencyBuckets={liveLatencyBuckets}
                      isLive5m={isLive5m}
                      activePreset={activePreset}
                      onSelectSlowPreset={() => onSelectPreset(activePreset === "slow" ? "all" : "slow")}
                      onSelectDomain={(domain) => onSelectToken("domain", domain)}
                    />
                  </div>
                </div>
              ) : (
                <div data-slot="dns-dual-stage" className="space-y-2.5">
                  <SegmentedControl
                    options={mobileStageOptions}
                    value={mobileStageTab}
                    onChange={setMobileStageTab}
                    ariaLabel={t("dnsLogs.stage.mobileSwitchLabel")}
                  />
                  {mobileStageTab === "river" ? (
                    <DnsResolutionRiver
                      summary={summary}
                      minutes={liveMinutes}
                      isLive5m={isLive5m}
                      activePreset={activePreset}
                      activeStatusToken={activeStatusToken}
                      onSelectPreset={onSelectPreset}
                      onSelectStatusToken={(status) => onSelectToken("status", status)}
                    />
                  ) : (
                    <DnsLatencyPanel
                      summary={summary}
                      latencyBuckets={liveLatencyBuckets}
                      isLive5m={isLive5m}
                      activePreset={activePreset}
                      onSelectSlowPreset={() => onSelectPreset(activePreset === "slow" ? "all" : "slow")}
                      onSelectDomain={(domain) => onSelectToken("domain", domain)}
                    />
                  )}
                </div>
              )}

              {/* Compact Hot Domains / Active Clients quick cross-filter bar */}
              {hasQuickItems ? (
                <div
                  data-slot="dns-quick-cross-bar"
                  className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-hairline bg-surface-subtle/35 px-2.5 py-1.5 text-xs tabular-nums"
                >
                  <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
                    <SegmentedControl
                      options={quickTabOptions}
                      value={quickTab}
                      onChange={setQuickTab}
                      ariaLabel={t("dnsLogs.stage.quickCrossLabel")}
                    />

                    {quickTab === "domains"
                      ? topDomains.map((item) => {
                          const active = activeDomainFilter?.toLowerCase() === item.name.toLowerCase();
                          return (
                            <button
                              key={item.name}
                              type="button"
                              aria-pressed={active}
                              onClick={() => onSelectToken("domain", item.name)}
                              className={cn(
                                "inline-flex max-w-[13rem] cursor-pointer items-center gap-1.5 rounded-badge border px-2 py-0.5 text-[0.71875rem] transition-colors focus-visible:outline-2 focus-visible:outline-accent",
                                active
                                  ? "border-accent/40 bg-accent-soft font-medium text-accent"
                                  : "border-hairline bg-surface text-ink hover:border-muted/40",
                              )}
                            >
                              <span className="truncate font-mono">{item.name}</span>
                              <span className="shrink-0 font-mono text-[0.65625rem] text-hint">
                                {formatNumber(item.count)}
                              </span>
                            </button>
                          );
                        })
                      : topClients.map((item) => {
                          const active = activeClientFilter === item.name;
                          const devName = deviceByIp.get(normalizeIp(item.name));
                          return (
                            <button
                              key={item.name}
                              type="button"
                              aria-pressed={active}
                              onClick={() => onSelectToken("src", item.name)}
                              className={cn(
                                "inline-flex max-w-[13rem] cursor-pointer items-center gap-1.5 rounded-badge border px-2 py-0.5 text-[0.71875rem] transition-colors focus-visible:outline-2 focus-visible:outline-accent",
                                active
                                  ? "border-accent/40 bg-accent-soft font-medium text-accent"
                                  : "border-hairline bg-surface text-ink hover:border-muted/40",
                              )}
                            >
                              <span className={cn("truncate", !devName && "font-mono")}>
                                {devName ?? item.name}
                              </span>
                              <span className="shrink-0 font-mono text-[0.65625rem] text-hint">
                                {formatNumber(item.count)}
                              </span>
                            </button>
                          );
                        })}
                  </div>

                  <span className="hidden shrink-0 text-[0.6875rem] text-hint xl:inline">
                    {t("dnsLogs.stage.quickScopeNote")}
                  </span>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
