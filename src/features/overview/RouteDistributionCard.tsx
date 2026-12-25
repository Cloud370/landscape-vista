import { useTranslation } from "react-i18next";
import { Card, CardHeader } from "@/components/ui/card";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { summarizeRouteDistribution, type OverviewSnapshot } from "@/lib/domain/overview";
import { formatBitRateInline } from "@/lib/utils";
import { TrafficShareBar } from "./TrafficSummary";

export function RouteDistributionCard({ data, onTrace }: {
  data: OverviewSnapshot;
  onTrace: (domain: string, flowId?: number) => void;
}) {
  const { t } = useTranslation();
  const { capture } = data;
  const routeDistribution = summarizeRouteDistribution(data);

  return (
    <Card padding="none" className="overflow-hidden">
      <CardHeader>
        <h2 className="text-sm font-semibold text-ink">
          <GuideHoverCard topic="flow" tip={capture ? t("overview.capture.flowTip") : undefined} facts={[
            { label: t("overview.routeDist.routes"), value: data.kpis.activeFlowsCount ?? "--" },
            { label: t("overview.routeDist.rules"), value: data.kpis.matchedRulesCount ?? "--" },
            { label: t("overview.routeDist.topRoute"), value: routeDistribution[0]?.routeLabel ?? "--" },
            { label: t("overview.routeDist.scope"), value: t(capture ? "overview.capture.flowScope" : "overview.routeDist.scopeValue") },
          ]}>{t("overview.routeDist.title")}</GuideHoverCard>
        </h2>
        <span className="text-right text-xs text-muted tabular-nums">
          {t(capture ? "overview.capture.flows" : "overview.routeDist.activeFlows", { count: data.kpis.activeFlowsCount ?? "--", rules: data.kpis.matchedRulesCount ?? "--" })}
        </span>
      </CardHeader>
      {routeDistribution.length === 0 ? (
        <p className="py-8 text-center text-xs text-muted">
          {t(data.kpis.tcpConnections === null ? "overview.noMetrics" : "overview.routeDist.empty")}
        </p>
      ) : (
        <div className="divide-y divide-hairline">
          {routeDistribution.map((route) => (
            <button
              key={route.flowId ?? route.routeLabel}
              type="button"
              disabled={!!capture}
              onClick={() => onTrace(route.sampleDomain, route.flowId)}
              className="flex w-full cursor-pointer flex-col gap-1.5 px-4 py-2 text-left transition-colors enabled:hover:bg-surface-subtle/60 disabled:cursor-default @min-[65rem]/workspace:tall:py-3"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <span className="truncate text-[0.8125rem] font-medium text-ink">
                    {route.routeLabel}
                  </span>
                  <span className="shrink-0 text-xs text-muted">
                    {t("overview.routeDist.devicesCount", { count: route.deviceCount })}
                  </span>
                </div>
                <div className="flex shrink-0 items-center gap-2 font-mono text-xs tabular-nums">
                  <span className="font-medium text-ink">
                    {formatBitRateInline(route.totalBps)}
                  </span>
                  <span className="w-[4ch] text-right text-muted">{route.sharePct}%</span>
                </div>
              </div>
              <TrafficShareBar share={route} />
            </button>
          ))}
        </div>
      )}
      {capture ? (
        <dl className="space-y-2 border-t border-hairline px-4 py-3 text-xs text-muted">
          {(["netns", "interfaces", "blocked", "dnsRules"] as const).map((kind) => (
            <div key={kind} className="flex justify-between gap-3">
              <dt>{t(`overview.capture.${kind}`)}</dt>
              <dd className="font-mono font-medium text-ink">{capture[kind]}</dd>
            </div>
          ))}
        </dl>
      ) : null}
    </Card>
  );
}
