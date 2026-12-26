import { useMemo, type FormEvent } from "react";
import { ChevronRight, MapPin, RefreshCw, Search, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { FormError, Input } from "@/components/ui/input";
import { SegmentedControl, type SegmentedOption } from "@/components/ui/segmented-control";
import { StatusDot } from "@/components/ui/status-dot";
import { Tooltip } from "@/components/ui/tooltip";
import { cn, formatNumber } from "@/lib/utils";
import {
  classifyProbeInput,
  type ActiveProbeLookup,
  type GeoProbeMode,
  type GeoStageSummary,
} from "./geo-workbench-model";

const QUICK_PROBE_SAMPLES = [
  "video.example.com",
  "198.51.100.42",
  "2001:db8::42",
] as const;

interface GeoStageProps {
  summary: GeoStageSummary;
  probeInput: string;
  probeMode: GeoProbeMode;
  probePending: boolean;
  probeError: string | null;
  activeLookup: ActiveProbeLookup | null;
  refreshingSites: boolean;
  refreshingIps: boolean;
  onProbeInputChange: (next: string) => void;
  onProbeModeChange: (next: GeoProbeMode) => void;
  onProbeSubmit: (overrideQuery?: string, overrideMode?: GeoProbeMode) => void;
  onClearProbe: () => void;
  onRefreshAllSites: () => void;
  onRefreshAllIps: () => void;
  onSelectHit: (target: { kind: "site" | "ip"; name: string; key: string }) => void;
}

export function GeoStage({
  summary,
  probeInput,
  probeMode,
  probePending,
  probeError,
  activeLookup,
  refreshingSites,
  refreshingIps,
  onProbeInputChange,
  onProbeModeChange,
  onProbeSubmit,
  onClearProbe,
  onRefreshAllSites,
  onRefreshAllIps,
  onSelectHit,
}: GeoStageProps) {
  const { t } = useTranslation();

  const modeOptions = useMemo<SegmentedOption<GeoProbeMode>[]>(
    () => [
      { value: "auto", label: t("geo.probe.modes.auto") },
      { value: "domain", label: t("geo.probe.modes.domain") },
      { value: "ip", label: t("geo.probe.modes.ip") },
    ],
    [t],
  );

  const liveClassification = useMemo(
    () => classifyProbeInput(probeInput, probeMode),
    [probeInput, probeMode],
  );

  const placeholder =
    probeMode === "domain"
      ? t("geo.probe.placeholderDomain")
      : probeMode === "ip"
        ? t("geo.probe.placeholderIp")
        : t("geo.probe.placeholder");

  const guideFacts = useMemo(
    () => [
      {
        label: t("geo.stage.activeSources"),
        value: `${summary.enabledSources} / ${summary.totalSources}`,
      },
      {
        label: t("geo.stage.siteKeys"),
        value:
          summary.siteKeysCount === null
            ? t("geo.stage.cacheUnavailable")
            : formatNumber(summary.siteKeysCount),
      },
      {
        label: t("geo.stage.ipKeys"),
        value:
          summary.ipKeysCount === null
            ? t("geo.stage.cacheUnavailable")
            : formatNumber(summary.ipKeysCount),
      },
      {
        label: t("geo.stage.activeTasks"),
        value:
          summary.activeTaskCount === null
            ? t("geo.stage.tasksUnavailable")
            : summary.tasksPartiallyUnavailable
              ? `${formatNumber(summary.activeTaskCount)}+ (${t("geo.stage.tasksPartial")})`
              : formatNumber(summary.activeTaskCount),
      },
    ],
    [summary, t],
  );

  const handleFormSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    onProbeSubmit();
  };

  const matchedSourceCount = useMemo(() => {
    if (!activeLookup) return 0;
    const names = new Set<string>();
    for (const hit of activeLookup.hits) names.add(hit.name);
    return names.size;
  }, [activeLookup]);

  return (
    <div data-slot="geo-stage" className="min-w-0 border-b border-hairline">
      {/* Top Hero Row: Display KPI anchors + global refresh actions */}
      <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-3 border-b border-hairline px-4 py-3 sm:px-5 lg:px-6">
        <div className="flex min-w-0 flex-wrap items-center gap-x-5 gap-y-2.5 tabular-nums">
          {/* Title + Guide trigger */}
          <h1 className="flex items-center gap-2 text-sm font-semibold tracking-tight text-ink">
            <MapPin className="size-4 shrink-0 text-accent" strokeWidth={1.75} aria-hidden="true" />
            <GuideHoverCard topic="geoRulesets" facts={guideFacts}>
              {t("geo.title")}
            </GuideHoverCard>
          </h1>

          {/* 1. Active Sources Hero */}
          <div className="flex items-baseline gap-1.5">
            <strong
              data-slot="geo-metric-sources"
              className="font-mono text-[1.75rem] leading-none font-semibold tracking-tight text-ink sm:text-[2rem]"
            >
              {summary.enabledSources}
            </strong>
            <div className="flex flex-col text-[0.6875rem] leading-tight">
              <span className="font-medium text-muted">
                {t("geo.stage.ofTotal", { total: summary.totalSources })}
              </span>
              <span className="text-hint">{t("geo.stage.activeSources")}</span>
            </div>
          </div>

          <span aria-hidden="true" className="hidden h-7 w-px bg-hairline sm:block" />

          {/* 2. GeoSite Keys Cached (honest null -> unknown) */}
          <div data-slot="geo-metric-site-keys" className="flex items-baseline gap-1.5">
            <strong
              className={cn(
                "font-mono text-lg leading-none font-semibold",
                summary.siteKeysCount === null ? "text-hint" : "text-accent",
              )}
            >
              {summary.siteKeysCount === null ? "--" : formatNumber(summary.siteKeysCount)}
            </strong>
            <div className="flex flex-col text-[0.6875rem] leading-tight">
              <span className="font-medium text-muted">{t("geo.stage.siteKeys")}</span>
              {summary.siteKeysCount === null ? (
                <span className="text-warn">{t("geo.stage.cacheUnavailable")}</span>
              ) : null}
            </div>
          </div>

          <span aria-hidden="true" className="hidden h-7 w-px bg-hairline sm:block" />

          {/* 3. GeoIP Keys Cached (honest null -> unknown) */}
          <div data-slot="geo-metric-ip-keys" className="flex items-baseline gap-1.5">
            <strong
              className={cn(
                "font-mono text-lg leading-none font-semibold",
                summary.ipKeysCount === null ? "text-hint" : "text-upload",
              )}
            >
              {summary.ipKeysCount === null ? "--" : formatNumber(summary.ipKeysCount)}
            </strong>
            <div className="flex flex-col text-[0.6875rem] leading-tight">
              <span className="font-medium text-muted">{t("geo.stage.ipKeys")}</span>
              {summary.ipKeysCount === null ? (
                <span className="text-warn">{t("geo.stage.cacheUnavailable")}</span>
              ) : null}
            </div>
          </div>

          <span aria-hidden="true" className="hidden h-7 w-px bg-hairline sm:block" />

          {/* 4. Active Sync Tasks */}
          <div data-slot="geo-metric-tasks" className="flex items-center gap-2">
            {summary.activeTaskCount !== null && summary.activeTaskCount > 0 ? (
              <StatusDot tone="download" size="md" />
            ) : null}
            <div className="flex items-baseline gap-1.5">
              <strong
                className={cn(
                  "font-mono text-lg leading-none font-semibold",
                  summary.activeTaskCount === null
                    ? "text-hint"
                    : summary.activeTaskCount > 0
                      ? "text-download"
                      : "text-ink",
                )}
              >
                {summary.activeTaskCount === null
                  ? "--"
                  : `${formatNumber(summary.activeTaskCount)}${summary.tasksPartiallyUnavailable ? "+" : ""}`}
              </strong>
              <div className="flex flex-col text-[0.6875rem] leading-tight">
                <span className="font-medium text-muted">{t("geo.stage.activeTasks")}</span>
                {summary.activeTaskCount === null ? (
                  <span className="text-hint">{t("geo.stage.tasksUnavailable")}</span>
                ) : summary.tasksPartiallyUnavailable ? (
                  <span className="text-warn">{t("geo.stage.tasksPartial")}</span>
                ) : null}
              </div>
            </div>
          </div>
        </div>

        {/* Quick Global Refresh Actions */}
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="secondary"
            size="xs"
            data-action="refresh-all-geosite"
            disabled={refreshingSites}
            onClick={onRefreshAllSites}
          >
            <RefreshCw
              className={cn("size-3.5", refreshingSites && "motion-safe:animate-spin")}
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <span>{refreshingSites ? t("geo.stage.refreshing") : t("geo.stage.refreshAllSite")}</span>
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="xs"
            data-action="refresh-all-geoip"
            disabled={refreshingIps}
            onClick={onRefreshAllIps}
          >
            <RefreshCw
              className={cn("size-3.5", refreshingIps && "motion-safe:animate-spin")}
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <span>{refreshingIps ? t("geo.stage.refreshing") : t("geo.stage.refreshAllIp")}</span>
          </Button>
        </div>
      </div>

      {/* Live Unified ProbeBar */}
      <div
        data-slot="geo-probe-bar"
        className="bg-surface-subtle/35 px-4 py-3 sm:px-5 lg:px-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <span className="text-xs font-semibold text-ink">{t("geo.probe.title")}</span>
            <span className="text-[0.6875rem] text-hint">{t("geo.probe.readOnlyHint")}</span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Quick RFC-safe sample triggers */}
            <div className="hidden items-center gap-1 lg:flex">
              <span className="text-[0.6875rem] text-hint">{t("geo.probe.samplesLabel")}</span>
              {QUICK_PROBE_SAMPLES.map((sample) => (
                <button
                  key={sample}
                  type="button"
                  onClick={() => {
                    onProbeInputChange(sample);
                    onProbeSubmit(sample, "auto");
                  }}
                  className="cursor-pointer rounded-badge border border-hairline bg-surface px-1.5 py-0.5 font-mono text-[0.6875rem] text-muted transition-colors hover:border-accent/40 hover:text-ink focus-visible:outline-2 focus-visible:outline-accent"
                >
                  {sample}
                </button>
              ))}
            </div>

            <SegmentedControl
              options={modeOptions}
              value={probeMode}
              onChange={onProbeModeChange}
              ariaLabel={t("geo.probe.modeLabel")}
              size="xs"
            />
          </div>
        </div>

        <form onSubmit={handleFormSubmit} className="mt-2.5 flex flex-col gap-2 sm:flex-row sm:items-center">
          <Input
            id="geo-probe-input"
            aria-label={t("geo.probe.title")}
            aria-invalid={probeError ? "true" : undefined}
            value={probeInput}
            placeholder={placeholder}
            onChange={(event) => onProbeInputChange(event.currentTarget.value)}
            className="flex-1"
            leading={<Search className="size-4 shrink-0 text-hint" strokeWidth={1.7} aria-hidden="true" />}
            trailing={
              <div className="flex shrink-0 items-center gap-1">
                {probeMode === "auto" && liveClassification.detectedKind ? (
                  <span
                    className={cn(
                      "rounded-badge border px-1.5 py-0.5 text-[0.6875rem] font-medium whitespace-nowrap",
                      liveClassification.detectedKind === "ip"
                        ? "border-upload/30 bg-upload/10 text-upload"
                        : "border-accent/25 bg-accent-soft text-accent",
                    )}
                  >
                    {liveClassification.detectedKind === "ip"
                      ? t("geo.probe.detectedIp")
                      : t("geo.probe.detectedDomain")}
                  </span>
                ) : null}
                {probeInput.length > 0 || activeLookup ? (
                  <button
                    type="button"
                    aria-label={t("geo.probe.clear")}
                    onClick={onClearProbe}
                    className="grid size-6 shrink-0 cursor-pointer place-items-center rounded-badge text-hint transition-colors hover:bg-surface-subtle hover:text-ink focus-visible:outline-2 focus-visible:outline-accent"
                  >
                    <X className="size-3.5" aria-hidden="true" />
                  </button>
                ) : null}
              </div>
            }
          />
          <Button
            type="submit"
            variant="primary"
            size="lg"
            data-action="geo-probe-submit"
            disabled={probePending}
          >
            {probePending ? t("geo.probe.testing") : t("geo.probe.submit")}
          </Button>
        </form>

        {probeError ? (
          <div className="mt-2">
            <FormError>{probeError}</FormError>
          </div>
        ) : null}

        {/* Probe Lookup Results Strip */}
        {activeLookup ? (
          <div data-slot="geo-probe-results" className="mt-2.5 space-y-2 border-t border-hairline/70 pt-2.5">
            {activeLookup.hits.length === 0 ? (
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
                <span role="status">
                  {t("geo.probe.noMatch", {
                    kind: t(activeLookup.kind === "site" ? "geo.kind.site" : "geo.kind.ip"),
                    query: activeLookup.query,
                  })}
                </span>
                <Button type="button" variant="ghost" size="xs" onClick={onClearProbe}>
                  {t("geo.probe.clearHighlight")}
                </Button>
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span role="status" className="font-medium text-ink tabular-nums">
                    {t("geo.probe.matchSummary", {
                      hits: activeLookup.hits.length,
                      sources: matchedSourceCount,
                    })}
                  </span>
                  <Button type="button" variant="ghost" size="xs" onClick={onClearProbe}>
                    {t("geo.probe.clearHighlight")}
                  </Button>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {activeLookup.kind === "site"
                    ? activeLookup.hits.map((hit) => {
                        const previewMatches = hit.matches.slice(0, 2);
                        const extraCount = Math.max(0, hit.matches.length - previewMatches.length);
                        return (
                          <Tooltip
                            key={`site:${hit.name}:${hit.key}`}
                            content={t("geo.probe.chipTooltip", { source: hit.name, key: hit.key })}
                          >
                            <button
                              type="button"
                              data-slot="geo-hit-chip"
                              onClick={() => onSelectHit({ kind: "site", name: hit.name, key: hit.key })}
                              className="inline-flex max-w-full cursor-pointer flex-wrap items-center gap-1.5 rounded-control border border-accent/35 bg-surface px-2.5 py-1 text-left text-xs transition-colors hover:border-accent hover:bg-accent-soft/45 focus-visible:outline-2 focus-visible:outline-accent"
                            >
                              <span className="size-1.5 shrink-0 rounded-full bg-accent" aria-hidden="true" />
                              <span className="font-mono text-muted">{hit.name}</span>
                              <span className="text-hint" aria-hidden="true">·</span>
                              <span className="font-mono font-semibold text-accent">{hit.key}</span>
                              {previewMatches.map((match, idx) => (
                                <span
                                  key={`${match.matchType}:${match.value}:${idx}`}
                                  className="inline-flex items-center gap-1 rounded-badge bg-surface-subtle px-1.5 py-0.5 font-mono text-[0.6875rem] text-ink"
                                >
                                  <span className="text-hint">
                                    {t(`geo.matchTypes.${match.matchType}`)}
                                  </span>
                                  <span className="max-w-[12rem] truncate">{match.value}</span>
                                  {match.attributes.slice(0, 2).map((attr) => (
                                    <span key={attr} className="text-cache">
                                      {`@${attr}`}
                                    </span>
                                  ))}
                                </span>
                              ))}
                              {extraCount > 0 ? (
                                <span className="font-mono text-[0.6875rem] text-hint">
                                  {t("geo.probe.matchMore", { count: extraCount })}
                                </span>
                              ) : null}
                              <ChevronRight className="size-3 shrink-0 text-hint" aria-hidden="true" />
                            </button>
                          </Tooltip>
                        );
                      })
                    : activeLookup.hits.map((hit) => {
                        const previewCidrs = hit.matches.slice(0, 2);
                        const extraCount = Math.max(0, hit.matches.length - previewCidrs.length);
                        return (
                          <Tooltip
                            key={`ip:${hit.name}:${hit.key}`}
                            content={t("geo.probe.chipTooltip", { source: hit.name, key: hit.key })}
                          >
                            <button
                              type="button"
                              data-slot="geo-hit-chip"
                              onClick={() => onSelectHit({ kind: "ip", name: hit.name, key: hit.key })}
                              className="inline-flex max-w-full cursor-pointer flex-wrap items-center gap-1.5 rounded-control border border-upload/35 bg-surface px-2.5 py-1 text-left text-xs transition-colors hover:border-upload hover:bg-upload/10 focus-visible:outline-2 focus-visible:outline-accent"
                            >
                              <span className="size-1.5 shrink-0 rounded-full bg-upload" aria-hidden="true" />
                              <span className="font-mono text-muted">{hit.name}</span>
                              <span className="text-hint" aria-hidden="true">·</span>
                              <span className="font-mono font-semibold text-upload">{hit.key}</span>
                              {previewCidrs.map((cidr) => (
                                <span
                                  key={cidr}
                                  className="rounded-badge bg-surface-subtle px-1.5 py-0.5 font-mono text-[0.6875rem] text-ink"
                                >
                                  {cidr}
                                </span>
                              ))}
                              {extraCount > 0 ? (
                                <span className="font-mono text-[0.6875rem] text-hint">
                                  {t("geo.probe.matchMore", { count: extraCount })}
                                </span>
                              ) : null}
                              <ChevronRight className="size-3 shrink-0 text-hint" aria-hidden="true" />
                            </button>
                          </Tooltip>
                        );
                      })}
                </div>
              </>
            )}
          </div>
        ) : null}
      </div>
    </div>
  );
}
