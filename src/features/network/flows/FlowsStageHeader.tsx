import { useState } from "react";
import { GitBranch, Plus, RefreshCw, RotateCcw } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { MetricValue } from "@/components/ui/metric-value";
import { RowActionMenu } from "@/components/ui/row-action-menu";
import { cn, formatNumber } from "@/lib/utils";
import type { FlowsWorkbenchSummary } from "./flows-workbench-model";

interface FlowsStageHeaderProps {
  summary: FlowsWorkbenchSummary;
  isFetching: boolean;
  resettingCache: boolean;
  onRefresh: () => void;
  onResetCache: () => void;
  onCreateFlow: () => void;
  onCreateDstRule: () => void;
}

export function FlowsStageHeader({
  summary, isFetching, resettingCache, onRefresh, onResetCache, onCreateFlow, onCreateDstRule,
}: FlowsStageHeaderProps) {
  const { t } = useTranslation();
  const [confirmReset, setConfirmReset] = useState(false);
  const metrics = [
    { label: t("networkFlows.kpi.activeFlows"), value: summary.totalCustomFlows, detail: t("networkFlows.kpi.flowBreakdown", {
      forwarding: summary.routedFlows, blocked: summary.blockedFlows, disabled: summary.disabledFlows,
    }) },
    { label: t("networkFlows.kpi.dstRules"), value: summary.enabledDstRules,
      detail: t("networkFlows.kpi.ofTotal", { total: summary.totalDstRules }) },
    { label: t("networkFlows.kpi.activeShapers"), value: summary.activeShapers,
      detail: t("networkFlows.kpi.ofTotal", { total: summary.configuredShapers }) },
    { label: t("networkFlows.kpi.configuredExits"), value: summary.configuredExitsTotal,
      detail: t("networkFlows.kpi.exitsBreakdown", { wan: summary.wanExitsCount, netns: summary.netnsExitsCount }) },
  ];
  return (
    <div data-slot="flows-stage-header" className="border-b border-hairline px-4 py-3 sm:px-5 lg:px-6">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h1 className="flex items-center gap-2 text-sm font-semibold text-ink">
          <GitBranch className="size-4 shrink-0 text-accent" aria-hidden="true" />
          <GuideHoverCard topic="flowSwimlanes" facts={[]}>{t("networkFlows.title")}</GuideHoverCard>
        </h1>
        <div className="flex flex-wrap items-center gap-1.5">
          <Button type="button" variant="primary" size="xs" data-action="create-flow" onClick={onCreateFlow}>
            <Plus className="size-3.5" aria-hidden="true" />{t("networkFlows.actions.newFlow")}
          </Button>
          <Button type="button" variant="ghost" size="icon-sm" data-action="refresh-flows"
            aria-label={t("networkFlows.refresh")} disabled={isFetching} onClick={onRefresh}>
            <RefreshCw className={cn("size-3.5", isFetching && "motion-safe:animate-spin")} aria-hidden="true" />
          </Button>
          <RowActionMenu label={t("networkFlows.actions.more")} items={[
            { id: "add-dst-rule", icon: Plus, label: t("networkFlows.actions.newDstRule"), onSelect: onCreateDstRule },
            { id: "reset-route-cache", icon: RotateCcw, label: t("networkFlows.actions.resetCache"),
              disabled: resettingCache, onSelect: () => setConfirmReset(true) },
          ]} />
        </div>
      </div>
      <dl className="grid grid-cols-4 gap-x-2 sm:gap-x-3">
        {metrics.map(({ label, value, detail }) => (
          <div key={label} className="min-w-0">
            <dt className="min-h-8 text-xs leading-4 text-muted sm:min-h-0">{label}</dt>
            <dd className="mt-0.5">
              <MetricValue value={formatNumber(value)} size="2xl" weight="semibold" />
              <span className="block text-[0.6875rem] text-muted">{detail}</span>
            </dd>
          </div>
        ))}
      </dl>
      <ConfirmDialog open={confirmReset} onOpenChange={setConfirmReset}
        title={t("networkFlows.actions.resetCacheTitle")} description={t("networkFlows.actions.resetCacheDesc")}
        confirmLabel={t("networkFlows.actions.resetCacheConfirm")} onConfirm={onResetCache} />
    </div>
  );
}
