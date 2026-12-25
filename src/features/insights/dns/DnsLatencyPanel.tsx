import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { Tooltip } from "@/components/ui/tooltip";
import type { DnsSummaryData } from "@/lib/api/insights-meta";
import { cn, formatLatency, formatNumber } from "@/lib/utils";
import { formatDnsSharePct, type DnsPresetId } from "./model";
import {
  buildLatencyRuler,
  normalizeLatencyBuckets,
  type DnsLatencyBucket,
  type LatencyRulerModel,
} from "./stage-model";

interface DnsLatencyPanelProps {
  summary: DnsSummaryData;
  latencyBuckets: readonly DnsLatencyBucket[] | null;
  isLive5m: boolean;
  activePreset: DnsPresetId;
  onSelectSlowPreset: () => void;
  onSelectDomain: (domain: string) => void;
}

function ContinuousLogRuler({
  ruler,
  t,
}: {
  ruler: LatencyRulerModel;
  t: ReturnType<typeof useTranslation>["t"];
}) {
  return (
    <div data-slot="dns-latency-ruler" className="space-y-1.5">
      <div className="flex items-center justify-between gap-2 text-[0.6875rem] text-hint">
        <span>{t("dnsLogs.stage.rulerTitle")}</span>
        <span className="inline-flex items-center gap-2">
          <span className="inline-flex items-center gap-1">
            <span aria-hidden="true" className="inline-block size-1.5 rotate-45 bg-accent" />
            <span>{t("dnsLogs.stage.avgShort")}</span>
          </span>
          <span>{t("dnsLogs.stage.logScaleTag")}</span>
        </span>
      </div>

      {/* Continuous log1p(ms) track with independent needle + diamond markers */}
      <div className={cn("relative", ruler.crowded ? "pt-2 pb-3" : "pt-5 pb-5")}>
        {/* Hairline baseline track */}
        <div className="relative h-1.5 w-full rounded-full bg-surface-subtle">
          {/* P50 -> P95 interquartile span highlight */}
          {(() => {
            const p50 = ruler.markers.find((m) => m.ids.includes("p50"));
            const p95 = ruler.markers.find((m) => m.ids.includes("p95"));
            if (!p50 || !p95 || p95.norm <= p50.norm) return null;
            return (
              <span
                aria-hidden="true"
                className={cn(
                  "absolute inset-y-0 rounded-full",
                  p95.elevated ? "bg-warn/45" : "bg-latency/45",
                )}
                style={{
                  left: `${p50.norm * 100}%`,
                  width: `${Math.max(1.5, (p95.norm - p50.norm) * 100)}%`,
                }}
              />
            );
          })()}

          {/* Tick marks */}
          {ruler.ticks.map((tick) => (
            <span
              key={tick.ms}
              aria-hidden="true"
              className="absolute top-1/2 h-2.5 w-px -translate-y-1/2 bg-hairline"
              style={{ left: `${tick.norm * 100}%` }}
            />
          ))}

          {/* Percentile needles + Avg diamond */}
          {ruler.markers.map((marker) => {
            const pct = marker.norm * 100;
            const clampTransform =
              pct < 10 ? "translateX(0%)" : pct > 90 ? "translateX(-100%)" : "translateX(-50%)";
            const labelPrefix = marker.ids
              .map((id) => (id === "avg" ? t("dnsLogs.stage.avgShort") : id.toUpperCase()))
              .join("/");
            const labelText = `${labelPrefix} ${formatLatency(marker.ms)}`;

            return (
              <div
                key={marker.ids.join("-")}
                className="absolute top-1/2 -translate-y-1/2"
                style={{ left: `${pct}%` }}
              >
                {marker.shape === "diamond" ? (
                  <span
                    aria-hidden="true"
                    className="block size-2 -translate-x-1/2 rotate-45 border border-surface bg-accent"
                  />
                ) : (
                  <span
                    aria-hidden="true"
                    className={cn(
                      "block h-3.5 w-[2px] -translate-x-1/2 rounded-full",
                      marker.elevated ? "bg-warn" : marker.ids.includes("p50") ? "bg-ink" : "bg-latency",
                    )}
                  />
                )}

                {!ruler.crowded ? (
                  <span
                    className={cn(
                      "absolute left-0 font-mono text-[0.625rem] leading-none whitespace-nowrap",
                      marker.lane === 0 ? "-top-4" : "top-4",
                      marker.elevated
                        ? "font-semibold text-warn"
                        : marker.shape === "diamond"
                          ? "font-medium text-accent"
                          : "text-muted",
                    )}
                    style={{ transform: clampTransform }}
                  >
                    {labelText}
                  </span>
                ) : null}
              </div>
            );
          })}
        </div>

        {/* Bottom reference tick labels (only show when no lane-1 marker sits directly on top) */}
        <div className="pointer-events-none relative mt-2 h-3">
          {ruler.ticks.map((tick) => {
            const hasLowerLabelCollision =
              !ruler.crowded
              && ruler.markers.some((m) => m.lane === 1 && Math.abs(m.norm - tick.norm) < 0.14);
            if (hasLowerLabelCollision) return null;
            const pct = tick.norm * 100;
            const align = pct < 6 ? "translateX(0%)" : pct > 94 ? "translateX(-100%)" : "translateX(-50%)";
            return (
              <span
                key={`lbl-${tick.ms}`}
                className="absolute top-0 font-mono text-[0.59375rem] leading-none text-hint/85"
                style={{ left: `${pct}%`, transform: align }}
              >
                {tick.label}
              </span>
            );
          })}
        </div>

        {/* Compact non-overlapping readout legend when multiple percentiles pack closely */}
        {ruler.crowded && ruler.markers.length > 0 ? (
          <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 font-mono text-[0.625rem] text-muted">
            {ruler.markers.map((marker) => {
              const prefix = marker.ids
                .map((id) => (id === "avg" ? t("dnsLogs.stage.avgShort") : id.toUpperCase()))
                .join("/");
              return (
                <span
                  key={`leg-${marker.ids.join("-")}`}
                  className={cn(
                    marker.elevated
                      ? "font-semibold text-warn"
                      : marker.shape === "diamond"
                        ? "font-medium text-accent"
                        : "text-muted",
                  )}
                >
                  {`${prefix} ${formatLatency(marker.ms)}`}
                </span>
              );
            })}
          </div>
        ) : null}
      </div>
    </div>
  );
}

export function DnsLatencyPanel({
  summary,
  latencyBuckets,
  isLive5m,
  activePreset,
  onSelectSlowPreset,
  onSelectDomain,
}: DnsLatencyPanelProps) {
  const { t } = useTranslation();
  const hasSamples = summary.effective > 0;

  const buckets = useMemo(
    () => (isLive5m ? normalizeLatencyBuckets(latencyBuckets) : []),
    [isLive5m, latencyBuckets],
  );

  const ruler = useMemo(
    () =>
      buildLatencyRuler({
        averageMs: summary.averageMs,
        p50Ms: summary.p50Ms,
        p95Ms: summary.p95Ms,
        p99Ms: summary.p99Ms,
        maxMs: summary.maxMs,
        includeMax: !isLive5m,
        hasSamples,
      }),
    [summary, isLive5m, hasSamples],
  );

  const slowestList = useMemo(() => {
    const items = (summary.slowest ?? []).slice(0, 4);
    const maxVal = items.reduce((max, item) => Math.max(max, item.value ?? 0), 0);
    return { items, maxVal };
  }, [summary.slowest]);

  const fmtMs = (ms: number) => (hasSamples ? formatLatency(ms) : "--");

  return (
    <div
      data-slot="dns-latency-panel"
      className="flex min-w-0 flex-col justify-between rounded-control border border-hairline bg-surface-subtle/25 p-3 tabular-nums"
    >
      <div className="mb-2 flex items-baseline justify-between gap-2 text-xs">
        <GuideHoverCard
          topic="percentile"
          facts={[
            { label: t("overview.dnsSummary.average"), value: fmtMs(summary.averageMs) },
            { label: t("overview.dnsSummary.percentile", { percentile: 50 }), value: fmtMs(summary.p50Ms) },
            { label: t("overview.dnsSummary.percentile", { percentile: 95 }), value: fmtMs(summary.p95Ms) },
            { label: t("overview.dnsSummary.percentile", { percentile: 99 }), value: fmtMs(summary.p99Ms) },
            ...(!isLive5m ? [{ label: t("dnsLogs.stage.maxLabel"), value: fmtMs(summary.maxMs) }] : []),
          ]}
        >
          <span className="font-medium text-ink">
            {t(isLive5m ? "dnsLogs.stage.latencyLiveTitle" : "dnsLogs.stage.latencyHistoryTitle")}
          </span>
        </GuideHoverCard>
        <div className="flex items-center gap-2">
          <span className="font-mono text-[0.6875rem] text-hint">
            {`P50 ${fmtMs(summary.p50Ms)} · P95 ${fmtMs(summary.p95Ms)}`}
          </span>
          {isLive5m && buckets.some((b) => b.isSlow && b.count > 0) ? (
            <button
              type="button"
              aria-pressed={activePreset === "slow"}
              onClick={onSelectSlowPreset}
              className={cn(
                "cursor-pointer rounded-badge border px-1.5 py-0.5 text-[0.65625rem] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-accent",
                activePreset === "slow"
                  ? "border-warn/45 bg-warn-soft text-warn"
                  : "border-hairline bg-surface text-muted hover:border-warn/35 hover:text-warn",
              )}
            >
              {t("dnsLogs.presets.slow")}
            </button>
          ) : null}
        </div>
      </div>

      {isLive5m && buckets.length > 0 ? (
        /* 5m Live mode: Top categorical API latency buckets + Bottom independent continuous log1p ruler */
        <div className="flex flex-1 flex-col justify-between gap-2.5">
          <div data-slot="dns-latency-buckets" className="grid grid-cols-5 items-end gap-2 pt-1">
            {buckets.map((bucket) => {
              const tip = `${bucket.label} · ${formatNumber(bucket.count)} (${formatDnsSharePct(bucket.count, summary.queries)})`;

              return (
                <Tooltip key={bucket.key} content={tip}>
                  <div className="flex w-full flex-col items-center gap-1 p-0.5">
                    <span
                      className={cn(
                        "font-mono text-[0.65625rem] leading-none",
                        bucket.count === 0
                          ? "text-hint/70"
                          : bucket.isSlow
                            ? "font-semibold text-warn"
                            : "text-muted",
                      )}
                    >
                      {formatNumber(bucket.count)}
                    </span>
                    <div className="flex h-[4.5rem] w-full items-end rounded-badge bg-surface-subtle/75 p-0.5">
                      {bucket.heightPct > 0 ? (
                        <span
                          className={cn(
                            "vista-smooth-bar block w-full rounded-[3px]",
                            bucket.isSlow
                              ? "bg-warn/85"
                              : bucket.upperMs !== null && bucket.upperMs <= 5
                                ? "bg-cache/80"
                                : "bg-latency/75",
                          )}
                          style={{ height: `${bucket.heightPct}%` }}
                        />
                      ) : null}
                    </div>
                    <span
                      className={cn(
                        "font-mono text-[0.65625rem] leading-none whitespace-nowrap",
                        bucket.isSlow && bucket.count > 0 ? "text-warn" : "text-hint",
                      )}
                    >
                      {bucket.label}
                    </span>
                  </div>
                </Tooltip>
              );
            })}
          </div>

          <div className="border-t border-hairline/80 pt-2">
            <ContinuousLogRuler ruler={ruler} t={t} />
          </div>
        </div>
      ) : (
        /* 1h / 6h / 24h Historical mode: shared-scale continuous ruler + slowest domains micro-bars */
        <div className="flex flex-1 flex-col justify-between gap-2.5">
          <ContinuousLogRuler ruler={ruler} t={t} />

          <div className="border-t border-hairline/80 pt-2">
            <div className="mb-1.5 flex items-center justify-between gap-2 text-[0.6875rem] text-hint">
              <span>{t("dnsLogs.stage.slowestDomainsTitle")}</span>
              <span>{t("dnsLogs.stage.clickToFilter")}</span>
            </div>
            {slowestList.items.length === 0 ? (
              <p className="py-2 text-xs text-hint">{t("dnsLogs.stage.noSlowestDomains")}</p>
            ) : (
              <ul data-slot="dns-slowest-domains" className="space-y-1">
                {slowestList.items.map((item) => {
                  const ms = item.value ?? 0;
                  const pct = slowestList.maxVal > 0 ? Math.max(8, Math.round((ms / slowestList.maxVal) * 100)) : 0;
                  return (
                    <li key={item.name}>
                      <button
                        type="button"
                        onClick={() => onSelectDomain(item.name)}
                        className="flex w-full cursor-pointer items-center gap-2 rounded-badge px-1.5 py-1 text-left text-xs transition-colors hover:bg-surface focus-visible:outline-2 focus-visible:outline-accent"
                      >
                        <span className="min-w-0 flex-1 truncate font-mono text-[0.71875rem] text-ink">
                          {item.name}
                        </span>
                        <span aria-hidden="true" className="h-1.5 w-16 shrink-0 overflow-hidden rounded-full bg-surface-subtle">
                          <span
                            className={cn(
                              "block h-full rounded-full",
                              ms >= 200 ? "bg-warn" : "bg-latency",
                            )}
                            style={{ width: `${pct}%` }}
                          />
                        </span>
                        <span
                          className={cn(
                            "w-12 shrink-0 text-right font-mono text-[0.6875rem]",
                            ms >= 200 ? "font-semibold text-warn" : "text-muted",
                          )}
                        >
                          {formatLatency(ms)}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
