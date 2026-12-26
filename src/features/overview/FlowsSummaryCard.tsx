import { useMemo } from "react";
import { ArrowRight, Ban } from "lucide-react";
import { useNavigate } from "react-router";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { MetricValue } from "@/components/ui/metric-value";
import { Tooltip } from "@/components/ui/tooltip";
import { FLOW_COLOR_CSS, isDefaultFlow } from "@/lib/domain/flow-identity";
import { sampleDomainForRoute, type OverviewSnapshot } from "@/lib/domain/overview";
import type { SmoothedFlowItem } from "@/lib/domain/overview-smoothing";
import { formatContainerDisplayNames } from "@/lib/domain/watershed";
import { cn, formatBitRateInline, formatCompactBitRate } from "@/lib/utils";
import { buildFlowColorMap, formatFlowLabel } from "./useOverviewMotion";

const MAX_FLOW_ROWS = 8;

interface FlowsSummaryCardProps {
  data: OverviewSnapshot;
  flows: readonly SmoothedFlowItem[];
  onTraceRoute: (domain: string, flowId?: number) => void;
  className?: string;
}

export function FlowsSummaryCard({
  data,
  flows,
  onTraceRoute,
  className,
}: FlowsSummaryCardProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();

  const wanById = useMemo(
    () => new Map(data.wanLinks.map((link) => [link.id, link.name])),
    [data.wanLinks],
  );
  const primaryWanName = useMemo(
    () => data.wanLinks.find((link) => link.role === "primary")?.name
      ?? data.wanLinks.find((link) => link.state !== "unconfigured")?.name
      ?? null,
    [data.wanLinks],
  );

  const containerNames = useMemo(() => {
    const names: string[] = [];
    for (const item of flows) {
      for (const exit of item.route.exits ?? []) {
        if (exit.kind === "netns") names.push(exit.id);
      }
    }
    return formatContainerDisplayNames(names, 16);
  }, [flows]);

  const colorByKey = useMemo(
    () => buildFlowColorMap(flows.map((item) => item.route)),
    [flows],
  );

  const hasOverflow = flows.length > MAX_FLOW_ROWS;
  const visibleFlows = hasOverflow ? flows.slice(0, MAX_FLOW_ROWS - 1) : flows;
  const overflowFlows = hasOverflow ? flows.slice(MAX_FLOW_ROWS - 1) : [];
  const overflowTotalBps = overflowFlows.reduce((sum, item) => sum + item.smoothedTotalBps, 0);
  const overflowSharePct = overflowFlows.reduce((sum, item) => sum + item.sharePct, 0);
  const overflowIdle = overflowFlows.every((item) => item.isIdle);

  const maxFlowBps = Math.max(
    ...visibleFlows.map((f) => (f.isIdle ? 0 : f.smoothedTotalBps)),
    overflowIdle ? 0 : overflowTotalBps,
    1,
  );

  const resolveExitLabel = (item: SmoothedFlowItem) => {
    if (item.route.blocked) {
      const blocked = t("overview.flows.blockedExit");
      return { short: blocked, full: blocked, blocked: true };
    }
    if (item.route.isUnattributed) {
      const unknown = t("overview.flows.exitUnknown");
      return { short: unknown, full: unknown, blocked: false };
    }
    const exits = item.route.exits ?? [];
    if (exits.length === 0) {
      const fallback = isDefaultFlow(item.route)
        ? (primaryWanName ?? t("overview.watershed.defaultExit"))
        : t("overview.watershed.defaultExit");
      return { short: fallback, full: fallback, blocked: false };
    }
    const formatOne = (exit: (typeof exits)[number]) =>
      exit.kind === "interface"
        ? { short: wanById.get(exit.id) ?? exit.id, full: wanById.get(exit.id) ?? exit.id }
        : { short: containerNames.get(exit.id) ?? exit.id, full: exit.id };
    const mapped = exits.map(formatOne);
    if (mapped.length === 1) return { ...mapped[0]!, blocked: false };
    return {
      short: t("insights.traffic.table.multiExit", {
        primary: mapped[0]!.short,
        count: mapped.length,
      }),
      full: mapped.map((m) => m.full).join(" / "),
      blocked: false,
    };
  };

  const topActiveFlow = visibleFlows.find((item) => !item.isIdle) ?? visibleFlows[0] ?? null;
  const topFlowExit = topActiveFlow ? resolveExitLabel(topActiveFlow) : null;

  return (
    <section
      className={cn(
        "flex min-w-0 flex-col rounded-card border border-hairline bg-surface p-4 shadow-card tabular-nums",
        className,
      )}
    >
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-[0.875rem] font-semibold text-ink">
          <GuideHoverCard
            topic="flow"
            facts={[
              { label: t("overview.routeDist.routes"), value: flows.length },
              ...(data.kpis.matchedRulesCount !== null
                ? [{ label: t("overview.routeDist.rules"), value: data.kpis.matchedRulesCount }]
                : []),
              ...(topActiveFlow && topFlowExit
                ? [{
                    label: t("overview.routeDist.topRoute"),
                    kind: "path" as const,
                    chips: [
                      { text: formatFlowLabel(t, topActiveFlow.route) },
                      { text: topFlowExit.short, tone: topFlowExit.blocked ? "warn" as const : "accent" as const },
                    ] as const,
                  }]
                : []),
            ]}
          >
            {t("overview.flows.title")}
          </GuideHoverCard>
        </h2>
        <span className="text-xs text-hint">
          {t("overview.flows.count", { count: flows.length })}
        </span>
      </div>

      {flows.length === 0 ? (
        <p className="flex-1 py-6 text-xs text-muted">{t("overview.routeDist.empty")}</p>
      ) : (
        <ul className="mt-2 min-h-[252px] flex-1 divide-y divide-hairline">
          {visibleFlows.map((item) => {
            const label = formatFlowLabel(t, item.route);
            const color = colorByKey.get(item.key) ?? FLOW_COLOR_CSS.slate;
            const exit = resolveExitLabel(item);
            const barPct = item.isIdle ? 0 : Math.max(6, Math.round((item.smoothedTotalBps / maxFlowBps) * 100));
            const compactRate = formatCompactBitRate(item.smoothedTotalBps);
            const sampleDomain = item.route.isUnattributed ? "" : sampleDomainForRoute(item.route.routeLabel, data);
            const canTrace = !data.capture && !item.route.isUnattributed;
            const tooltip = `${label} · ↓ ${formatBitRateInline(item.rawDownloadBps)} · ↑ ${formatBitRateInline(item.rawUploadBps)} · ${exit.full}`;

            return (
              <li key={item.key}>
                <Tooltip content={tooltip}>
                  <button
                    type="button"
                    disabled={!canTrace}
                    onClick={() => onTraceRoute(sampleDomain, item.route.flowId)}
                    className={cn(
                      "flex h-[36px] w-full items-center gap-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/35",
                      canTrace ? "cursor-pointer rounded-[6px] px-1.5 hover:bg-surface-subtle" : "cursor-default px-1.5",
                    )}
                  >
                    <span
                      aria-hidden="true"
                      className="h-4 w-1.5 shrink-0 rounded-full"
                      style={{ backgroundColor: color, opacity: item.isIdle ? 0.45 : 1 }}
                    />

                    <span className={cn("min-w-0 flex-1 truncate text-[0.8125rem] font-medium", item.isIdle ? "text-muted" : "text-ink")}>
                      {label}
                    </span>

                    <span aria-hidden="true" className="hidden h-1 w-[48px] shrink-0 overflow-hidden rounded-full bg-ink/10 sm:block @min-[82rem]/workspace:w-[64px]">
                      <span
                        className="vista-smooth-bar block h-full rounded-full"
                        style={{ width: `${barPct}%`, backgroundColor: color }}
                      />
                    </span>

                    <span className="w-[4.5rem] shrink-0 text-right text-xs">
                      {item.isIdle ? (
                        <span className="text-hint">{t("overview.watershed.idleFlow")}</span>
                      ) : (
                        <MetricValue value={compactRate.value} unit={compactRate.unit} />
                      )}
                    </span>

                    <span
                      className={cn(
                        "inline-flex min-w-[5.25rem] max-w-[7.5rem] shrink-0 items-center justify-end gap-1 text-xs",
                        exit.blocked ? "font-medium text-muted" : "font-mono text-muted",
                      )}
                    >
                      {exit.blocked ? (
                        <Ban className="size-3 shrink-0 text-muted" strokeWidth={1.75} aria-hidden="true" />
                      ) : (
                        <ArrowRight className="size-3 shrink-0 text-hint" strokeWidth={1.7} aria-hidden="true" />
                      )}
                      <span className="truncate">{exit.short}</span>
                    </span>
                  </button>
                </Tooltip>
              </li>
            );
          })}

          {hasOverflow ? (
            <li className="flex h-[36px] items-center gap-2 px-1.5">
              <span
                aria-hidden="true"
                className="h-4 w-1.5 shrink-0 rounded-full"
                style={{ backgroundColor: "var(--vista-flow-slate)", opacity: overflowIdle ? 0.45 : 1 }}
              />
              <span className="min-w-0 flex-1 truncate text-[0.8125rem] font-medium text-muted">
                {t("overview.flows.otherCount", { count: overflowFlows.length })}
              </span>
              <span aria-hidden="true" className="hidden h-1 w-[48px] shrink-0 overflow-hidden rounded-full bg-ink/10 sm:block @min-[82rem]/workspace:w-[64px]">
                <span
                  className="vista-smooth-bar block h-full rounded-full"
                  style={{
                    width: `${overflowIdle ? 0 : Math.max(6, overflowSharePct)}%`,
                    backgroundColor: "var(--vista-flow-slate)",
                  }}
                />
              </span>
              <span className="w-[4.5rem] shrink-0 text-right text-xs">
                {overflowIdle ? (
                  <span className="text-hint">{t("overview.watershed.idleFlow")}</span>
                ) : (
                  (() => {
                    const rate = formatCompactBitRate(overflowTotalBps);
                    return <MetricValue value={rate.value} unit={rate.unit} />;
                  })()
                )}
              </span>
              <span className="min-w-[5.25rem] shrink-0" aria-hidden="true" />
            </li>
          ) : null}
        </ul>
      )}

      <div className="mt-auto flex h-9 shrink-0 items-center justify-between gap-2 border-t border-hairline pt-2.5 text-xs text-hint">
        <span className="truncate">
          {data.kpis.matchedRulesCount !== null
            ? t("overview.flows.rulesMeta", { count: data.kpis.matchedRulesCount })
            : t("overview.flows.stableOrder")}
        </span>
        <Button variant="ghost" size="xs" onClick={() => navigate("/insights/traffic")}>
          {t("overview.flows.viewTrafficFlow")}
          <ArrowRight className="size-3.5" />
        </Button>
      </div>
    </section>
  );
}
