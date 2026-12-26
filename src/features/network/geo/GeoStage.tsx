import { useMemo, type FormEvent } from "react";
import { ChevronRight, MapPin, RefreshCw, Search, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { FormError, Input } from "@/components/ui/input";
import { RowActionMenu } from "@/components/ui/row-action-menu";
import { SegmentedControl, type SegmentedOption } from "@/components/ui/segmented-control";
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
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1.5 border-b border-hairline px-3 py-1.5 sm:px-5 @min-[44rem]/geo:grid-cols-[auto_minmax(0,1fr)_auto]">
        <h1 className="flex items-center gap-1.5 text-sm font-semibold tracking-tight text-ink">
          <MapPin className="size-3.5 shrink-0 text-accent" aria-hidden="true" />
          <GuideHoverCard topic="geoRulesets" facts={guideFacts}>{t("geo.title")}</GuideHoverCard>
        </h1>

        <div className="col-span-full row-start-2 grid min-w-0 grid-cols-4 divide-x divide-hairline tabular-nums @min-[44rem]/geo:col-span-1 @min-[44rem]/geo:row-start-1">
          <div className="grid min-w-0 gap-0.5 px-1.5 @min-[56rem]/geo:flex @min-[56rem]/geo:items-baseline @min-[56rem]/geo:gap-1.5">
            <span className="flex items-baseline gap-0.5">
              <strong data-slot="geo-metric-sources" className="font-mono text-2xl leading-none font-semibold tracking-tight">
                {summary.enabledSources}
              </strong>
              <span className="font-mono text-xs text-muted">{`/${summary.totalSources}`}</span>
            </span>
            <span className="text-xs leading-tight text-muted">{t("geo.stage.sourcesCompact")}</span>
          </div>

          {([
            { slot: "site-keys", value: summary.siteKeysCount, tone: "text-accent", label: "siteKeys" },
            { slot: "ip-keys", value: summary.ipKeysCount, tone: "text-upload", label: "ipKeys" },
            { slot: "tasks", value: summary.activeTaskCount, tone: "text-download", label: "syncsCompact" },
          ] as const).map(({ slot, value, tone, label }) => {
            const task = slot === "tasks";
            const partial = task && summary.tasksPartiallyUnavailable;
            const unavailable = t(task ? "geo.stage.tasksUnavailable" : "geo.stage.cacheUnavailable");
            const shown = value === null ? "--" : `${formatNumber(value)}${partial ? "+" : ""}`;
            return (
              <div key={slot} data-slot={`geo-metric-${slot}`}
                className="grid min-w-0 gap-0.5 px-1.5 @min-[56rem]/geo:flex @min-[56rem]/geo:items-baseline @min-[56rem]/geo:gap-1.5">
                <strong className={cn("font-mono text-2xl leading-none font-semibold tracking-tight", value === null ? "text-muted" : tone)}>
                  <span aria-hidden={value === null}>{shown}</span>
                  {value === null ? <span className="sr-only">{unavailable}</span> : null}
                  {partial ? <span className="sr-only">{t("geo.stage.tasksPartial")}</span> : null}
                </strong>
                <span className="text-xs leading-tight text-muted">{t(`geo.stage.${label}`)}</span>
              </div>
            );
          })}
        </div>

        <div className="col-start-2 row-start-1 @min-[44rem]/geo:col-start-3">
          <RowActionMenu
            label={t("geo.stage.refreshAll")}
            caption={t(refreshingSites || refreshingIps ? "geo.stage.refreshing" : "geo.stage.refreshAll")}
            icon={RefreshCw}
            items={[
              { id: "site", label: t("geo.stage.refreshAllSite"), disabled: refreshingSites, onSelect: onRefreshAllSites },
              { id: "ip", label: t("geo.stage.refreshAllIp"), disabled: refreshingIps, onSelect: onRefreshAllIps },
            ]}
          />
        </div>
      </div>

      {/* Live Unified ProbeBar */}
      <div
        data-slot="geo-probe-bar"
        className="bg-surface-subtle/35 px-3 py-2 sm:px-5 lg:px-6"
      >
        <form onSubmit={handleFormSubmit} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 sm:flex">
          <div className="col-span-full flex min-w-0 items-center justify-between gap-2">
            <Tooltip content={t("geo.probe.readOnlyHint")}>
              <label htmlFor="geo-probe-input" className="text-xs font-semibold text-ink sm:max-lg:sr-only">
                {t("geo.probe.title")}
              </label>
            </Tooltip>
            <SegmentedControl
              options={modeOptions}
              value={probeMode}
              onChange={onProbeModeChange}
              ariaLabel={t("geo.probe.modeLabel")}
            />
          </div>
          <Input
            id="geo-probe-input"
            aria-label={t("geo.probe.title")}
            aria-invalid={probeError ? "true" : undefined}
            value={probeInput}
            placeholder={placeholder}
            onChange={(event) => onProbeInputChange(event.currentTarget.value)}
            className="sm:flex-1"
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

        <details className="mt-1.5 min-w-0">
          <summary className="w-fit cursor-pointer text-xs font-medium text-muted hover:text-ink">
            {t("geo.probe.samplesLabel")}
          </summary>
          <div className="mt-1 flex flex-wrap items-center gap-1.5">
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
        </details>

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
