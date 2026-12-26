import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import { useTranslation } from "react-i18next";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { Tooltip } from "@/components/ui/tooltip";
import type { DnsOutcome, DnsSummaryData } from "@/lib/api/insights-meta";
import { cn, formatNumber } from "@/lib/utils";
import { formatDnsSharePct, type DnsPresetId } from "./model";
import {
  buildDnsMinutePulses,
  buildDnsRiverModel,
  type DnsMinutePoint,
  type DnsRiverBranchKey,
} from "./stage-model";

interface DnsResolutionRiverProps {
  summary: DnsSummaryData;
  minutes: readonly DnsMinutePoint[] | null;
  isLive5m: boolean;
  activePreset: DnsPresetId;
  activeStatusToken?: DnsOutcome;
  onSelectPreset: (preset: DnsPresetId) => void;
  onSelectStatusToken: (status: DnsOutcome) => void;
}

const SVG_W = 190;
const SVG_H = 196;

function formatMinuteLabel(ms: number, locale: string): string {
  if (!Number.isFinite(ms) || ms <= 0) return "--";
  return new Date(ms).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit", hour12: false });
}

export function DnsResolutionRiver({
  summary,
  minutes,
  isLive5m,
  activePreset,
  activeStatusToken,
  onSelectPreset,
  onSelectStatusToken,
}: DnsResolutionRiverProps) {
  const { t, i18n } = useTranslation();
  const [hoveredBranch, setHoveredBranch] = useState<DnsRiverBranchKey | null>(null);
  const [uncachedMenuOpen, setUncachedMenuOpen] = useState(false);
  const menuContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!uncachedMenuOpen) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (!menuContainerRef.current?.contains(event.target as Node)) {
        setUncachedMenuOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setUncachedMenuOpen(false);
    };
    window.addEventListener("pointerdown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("pointerdown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [uncachedMenuOpen]);

  const river = useMemo(
    () => buildDnsRiverModel(summary, { width: SVG_W, height: SVG_H }),
    [summary],
  );
  const pulses = useMemo(
    () => (isLive5m ? buildDnsMinutePulses(minutes) : []),
    [isLive5m, minutes],
  );

  const isBranchActive = (key: DnsRiverBranchKey): boolean => {
    if (key === "cached") return activePreset === "hit";
    if (key === "filtered") return activePreset === "filter";
    if (key === "blocked") return activePreset === "block";
    if (key === "failures") return activePreset === "error";
    return (
      activePreset === "all"
      && (activeStatusToken === "normal" || activeStatusToken === "local" || activeStatusToken === "nxdomain")
    );
  };

  const handleBranchClick = (key: DnsRiverBranchKey) => {
    if (key === "uncached") {
      setUncachedMenuOpen((prev) => !prev);
      return;
    }
    setUncachedMenuOpen(false);
    const map: Record<Exclude<DnsRiverBranchKey, "uncached">, DnsPresetId> = {
      cached: "hit",
      filtered: "filter",
      blocked: "block",
      failures: "error",
    };
    const target = map[key];
    onSelectPreset(activePreset === target ? "all" : target);
  };

  return (
    <div
      data-slot="dns-resolution-river"
      className="flex min-w-0 flex-col justify-between rounded-control border border-hairline bg-surface-subtle/25 p-3 tabular-nums"
    >
      <div className="mb-2 flex items-baseline justify-between gap-2 text-xs">
        <span className="font-medium text-ink">
          <GuideHoverCard
            topic="filters"
            facts={[
              { label: t("overview.dnsSummary.filtered"), value: formatNumber(summary.filtered) },
              { label: t("overview.dnsSummary.blocked"), value: formatNumber(summary.blocked) },
              { label: t("overview.dnsSummary.failures"), value: formatNumber(summary.errors) },
            ]}
          >
            {t("dnsLogs.stage.riverTitle")}
          </GuideHoverCard>
        </span>
        <span className="text-[0.6875rem] text-hint">{t("dnsLogs.stage.riverHint")}</span>
      </div>

      {/* 3-column Watershed-family layout: 5m Pulses | SVG Bezier River | 5 Interactive Branches */}
      <div
        className="grid grid-cols-[4rem_minmax(2rem,1fr)_13.25rem] grid-rows-[100%] items-stretch sm:grid-cols-[5.5rem_minmax(4.5rem,1fr)_14.5rem]"
        style={{ height: SVG_H }}
      >
        {/* Left: 5 discrete 1-minute pulse micro-bars (no redundant total query echo already shown in Hero) */}
        <div className="flex h-full flex-col justify-between pr-2">
          <div className="pt-1 text-[0.6875rem] leading-snug text-hint">
            {t("dnsLogs.summary.effectiveQueries", { count: formatNumber(summary.effective) })}
          </div>

          {isLive5m && pulses.length > 0 ? (
            <div data-slot="dns-minute-pulses" className="space-y-1 pb-1">
              <p className="text-[0.625rem] whitespace-nowrap text-muted">{t("dnsLogs.stage.minutePulseLabel")}</p>
              <div className="flex h-11 items-end gap-1 rounded-badge border border-hairline/80 bg-surface px-1.5 py-1">
                {pulses.map((pulse) => {
                  const timeLabel = formatMinuteLabel(pulse.startMs, i18n.language);
                  const tip = t("dnsLogs.stage.minutePulseTooltip", {
                    time: timeLabel,
                    queries: formatNumber(pulse.queries),
                    hits: formatNumber(pulse.hits),
                    errors: formatNumber(pulse.errors),
                  });
                  return (
                    <Tooltip key={pulse.startMs} content={tip}>
                      <div
                        tabIndex={0}
                        className="flex h-full flex-1 cursor-default flex-col justify-end outline-accent focus-visible:outline-2"
                      >
                        <div
                          className="relative flex w-full flex-col justify-end overflow-hidden rounded-t-[2px] bg-dns-miss/65"
                          style={{ height: `${pulse.heightPct}%` }}
                        >
                          {pulse.errors > 0 ? (
                            <span
                              aria-hidden="true"
                              className="min-h-[2px] w-full shrink-0 bg-danger"
                              style={{ height: `${Math.round(pulse.errorRatio * 100)}%` }}
                            />
                          ) : null}
                          <span
                            aria-hidden="true"
                            className="w-full flex-1 bg-cache/70"
                            style={{ opacity: 0.45 + pulse.hitRatio * 0.55 }}
                          />
                        </div>
                      </div>
                    </Tooltip>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="pb-1 text-[0.6875rem] text-hint">
              {t("dnsLogs.stage.windowAggregateNote")}
            </div>
          )}
        </div>

        {/* Center: Pure SVG 5-branch Bezier Flow with proportional ribbon + 1.5px honest guide stroke */}
        <div className="relative h-full">
          {/* Left vertical trunk bar */}
          <span
            aria-hidden="true"
            className="pointer-events-none absolute left-0 w-[4px] rounded-full bg-ink/20"
            style={{ top: river.trunkY0, height: Math.max(4, river.trunkY1 - river.trunkY0) }}
          />

          <svg
            viewBox={`0 0 ${SVG_W} ${SVG_H}`}
            height={SVG_H}
            preserveAspectRatio="none"
            style={{ height: SVG_H }}
            className="block w-full overflow-visible"
            aria-hidden="true"
          >
            <defs>
              {river.branches.map((branch) => (
                <linearGradient
                  key={`grad-${branch.key}`}
                  id={`vista-dns-river-${branch.key}`}
                  x1="0"
                  y1="0"
                  x2="1"
                  y2="0"
                >
                  <stop offset="0%" stopColor={branch.cssColor} stopOpacity={0.28} />
                  <stop offset="45%" stopColor={branch.cssColor} stopOpacity={0.62} />
                  <stop offset="100%" stopColor={branch.cssColor} stopOpacity={0.85} />
                </linearGradient>
              ))}
            </defs>

            {river.branches.map((branch) => {
              const active = isBranchActive(branch.key);
              const hovered = hoveredBranch === branch.key;
              const dimmed = hoveredBranch !== null && !hovered;

              return (
                <g
                  key={branch.key}
                  className="cursor-pointer transition-opacity duration-150"
                  opacity={dimmed ? 0.2 : 1}
                  onMouseEnter={() => setHoveredBranch(branch.key)}
                  onMouseLeave={() => setHoveredBranch(null)}
                  onClick={() => handleBranchClick(branch.key)}
                >
                  {/* Strictly proportional Bezier ribbon */}
                  {branch.ribbonPath ? (
                    <path
                      d={branch.ribbonPath}
                      fill={`url(#vista-dns-river-${branch.key})`}
                      fillOpacity={hovered || active ? 0.62 : 0.34}
                    />
                  ) : null}

                  {/* Honest 1.5px semantic guide stroke so tiny non-zero streams (e.g. 5 / 37,805) remain crystal clear */}
                  <path
                    d={branch.guidePath}
                    fill="none"
                    stroke={branch.hasGuideStroke ? branch.cssColor : "var(--vista-hairline)"}
                    strokeWidth={branch.hasGuideStroke ? (hovered || active ? 2 : 1.5) : 1}
                    strokeOpacity={
                      branch.hasGuideStroke
                        ? hovered || active
                          ? 0.98
                          : 0.78
                        : 0.5
                    }
                    strokeDasharray={branch.hasGuideStroke ? undefined : "3 3"}
                    vectorEffect="non-scaling-stroke"
                  />
                </g>
              );
            })}
          </svg>
        </div>

        {/* Right: 5 Interactive Outcome Target Rows */}
        <div className="relative flex h-full flex-col justify-between pl-2">
          {river.branches.map((branch) => {
            const active = isBranchActive(branch.key);
            const hovered = hoveredBranch === branch.key;
            const dimmed = hoveredBranch !== null && !hovered;
            const isZero = branch.value === 0;
            const isUncached = branch.key === "uncached";
            const isFailure = branch.key === "failures";

            return (
              <div
                key={branch.key}
                ref={isUncached ? menuContainerRef : undefined}
                className="relative flex items-center"
                style={{ height: river.rowHeight }}
              >
                <button
                  type="button"
                  data-river-branch={branch.key}
                  aria-pressed={active}
                  aria-expanded={isUncached ? uncachedMenuOpen : undefined}
                  onMouseEnter={() => setHoveredBranch(branch.key)}
                  onMouseLeave={() => setHoveredBranch(null)}
                  onFocus={() => setHoveredBranch(branch.key)}
                  onBlur={() => setHoveredBranch(null)}
                  onClick={() => handleBranchClick(branch.key)}
                  className={cn(
                    "flex h-8 w-full cursor-pointer items-center justify-between gap-1.5 rounded-control border px-2 text-left text-xs transition-all focus-visible:outline-2 focus-visible:outline-accent",
                    active
                      ? "border-accent/40 bg-accent-soft"
                      : hovered
                        ? "border-hairline bg-surface"
                        : "border-transparent bg-transparent hover:bg-surface/80",
                    dimmed && "opacity-35",
                  )}
                >
                  <span className="flex min-w-0 items-center gap-1.5">
                    <span
                      aria-hidden="true"
                      className="size-2 shrink-0 rounded-full"
                      style={{
                        backgroundColor: isZero ? "var(--vista-hairline)" : branch.cssColor,
                      }}
                    />
                    <span
                      className={cn(
                        "truncate font-medium",
                        isZero
                          ? "text-hint"
                          : isFailure
                            ? "text-danger"
                            : "text-ink",
                      )}
                    >
                      {t(`dnsLogs.stage.branches.${branch.key}`)}
                    </span>
                    {isUncached ? (
                      <ChevronDown
                        className={cn(
                          "size-3 shrink-0 text-hint transition-transform",
                          uncachedMenuOpen && "rotate-180",
                        )}
                        strokeWidth={1.8}
                        aria-hidden="true"
                      />
                    ) : null}
                  </span>

                  <span className="flex shrink-0 items-baseline gap-1 font-mono text-[0.71875rem]">
                    <strong
                      className={cn(
                        "font-semibold",
                        isZero ? "font-normal text-hint" : isFailure ? "text-danger" : "text-ink",
                      )}
                    >
                      {formatNumber(branch.value)}
                    </strong>
                    <span className={cn("w-7 text-right text-[0.65625rem]", isFailure && !isZero ? "text-danger/80" : "text-hint")}>
                      {formatDnsSharePct(branch.value, summary.queries)}
                    </span>
                  </span>
                </button>

                {/* Honest breakdown popover for "Uncached" (never falsely equated to single status=normal) */}
                {isUncached && uncachedMenuOpen ? (
                  <div
                    data-slot="dns-uncached-menu"
                    role="menu"
                    className="glass-surface absolute top-full right-0 z-30 mt-1 w-48 rounded-control border border-hairline p-1 shadow-float"
                  >
                    <p className="px-2 py-1 text-[0.65625rem] text-hint">
                      {t("dnsLogs.stage.uncachedMenuTitle")}
                    </p>
                    {(
                      [
                        { status: "normal" as const, label: t("dnsLogs.outcomes.normal"), count: null },
                        { status: "local" as const, label: t("dnsLogs.outcomes.local"), count: null },
                        { status: "nxdomain" as const, label: t("dnsLogs.outcomes.nxdomain"), count: summary.nxDomain },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.status}
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setUncachedMenuOpen(false);
                          onSelectStatusToken(opt.status);
                        }}
                        className={cn(
                          "flex w-full cursor-pointer items-center justify-between gap-2 rounded-badge px-2 py-1.5 text-left text-xs transition-colors hover:bg-surface-subtle focus-visible:outline-2 focus-visible:outline-accent",
                          activeStatusToken === opt.status ? "bg-accent-soft font-medium text-accent" : "text-ink",
                        )}
                      >
                        <span>{opt.label}</span>
                        {opt.count !== null ? (
                          <span className="font-mono text-[0.6875rem] text-hint">{formatNumber(opt.count)}</span>
                        ) : null}
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
