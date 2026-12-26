import { useMemo, type FormEvent } from "react";
import { ChevronRight, Search, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { FormError, Input } from "@/components/ui/input";
import { SegmentedControl, type SegmentedOption } from "@/components/ui/segmented-control";
import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import {
  classifyProbeInput,
  type ActiveProbeLookup,
  type GeoProbeMode,
} from "./geo-workbench-model";

const QUICK_PROBE_SAMPLES = [
  "video.example.com",
  "198.51.100.42",
  "2001:db8::42",
] as const;

interface GeoLookupPanelProps {
  probeInput: string;
  probeMode: GeoProbeMode;
  probePending: boolean;
  probeError: string | null;
  activeLookup: ActiveProbeLookup | null;
  onProbeInputChange: (next: string) => void;
  onProbeModeChange: (next: GeoProbeMode) => void;
  onProbeSubmit: (overrideQuery?: string, overrideMode?: GeoProbeMode) => void;
  onClearProbe: () => void;
  onSelectHit: (target: { kind: "site" | "ip"; name: string; key: string }) => void;
}

export function GeoLookupPanel({
  probeInput,
  probeMode,
  probePending,
  probeError,
  activeLookup,
  onProbeInputChange,
  onProbeModeChange,
  onProbeSubmit,
  onClearProbe,
  onSelectHit,
}: GeoLookupPanelProps) {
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
    <section aria-label={t("geo.probe.title")} data-slot="geo-probe-bar"
      className="min-w-0 border-b border-hairline bg-surface-subtle/35 px-3 py-2.5 sm:px-4">
      <div className="mb-2 text-xs font-medium text-ink">
        <GuideHoverCard
          topic="geoKeyProbe"
          facts={[
            { label: t("geo.probe.modeLabel"), value: t(`geo.probe.modes.${probeMode}`) },
            ...(activeLookup ? [{ label: t("geo.probe.title"), value: `${activeLookup.hits.length}` }] : []),
          ]}
        >
          {t("geo.probe.title")}
        </GuideHoverCard>
      </div>
    <form onSubmit={handleFormSubmit} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 lg:grid-cols-[auto_minmax(0,1fr)_auto]">
      <div className="col-span-full min-w-0 lg:col-span-1">
        <Tooltip content={t("geo.probe.readOnlyHint")}>
          <label htmlFor="geo-probe-input" className="sr-only">
            {t("geo.probe.title")}
          </label>
        </Tooltip>
        <SegmentedControl
          variant="field"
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
                  "hidden rounded-badge border px-1.5 py-0.5 text-[0.6875rem] font-medium whitespace-nowrap sm:inline",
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

    <div className="mt-1.5 flex flex-wrap items-center gap-2">
      <details className="min-w-0">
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
    </div>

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
                          <span className="max-w-full font-mono text-muted [overflow-wrap:anywhere]">{hit.name}</span>
                          <span className="text-hint" aria-hidden="true">·</span>
                          <span className="max-w-full font-mono font-semibold [overflow-wrap:anywhere] text-accent">{hit.key}</span>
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
                          <span className="max-w-full font-mono text-muted [overflow-wrap:anywhere]">{hit.name}</span>
                          <span className="text-hint" aria-hidden="true">·</span>
                          <span className="max-w-full font-mono font-semibold [overflow-wrap:anywhere] text-upload">{hit.key}</span>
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
    </section>
  );
}
