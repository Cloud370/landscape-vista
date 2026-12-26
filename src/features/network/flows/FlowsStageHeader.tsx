import {
  AlertTriangle,
  Ban,
  GitBranch,
  Plus,
  RefreshCw,
  RotateCcw,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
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
  summary,
  isFetching,
  resettingCache,
  onRefresh,
  onResetCache,
  onCreateFlow,
  onCreateDstRule,
}: FlowsStageHeaderProps) {
  const { t } = useTranslation();

  return (
    <div
      data-slot="flows-stage-header"
      className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3 border-b border-hairline px-4 py-3 sm:px-5 lg:items-center lg:px-6"
    >
      {/* Left: Title + Guide + Display-Scale Tabular Anchors */}
      <div className="flex min-w-0 flex-wrap items-center gap-x-5 gap-y-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <GitBranch className="size-4 shrink-0 text-accent" strokeWidth={1.75} aria-hidden="true" />
          <h1 className="text-sm font-semibold tracking-tight text-ink">
            <GuideHoverCard
              topic="flowSwimlanes"
              facts={[
                {
                  label: t("networkFlows.kpi.activeFlows"),
                  value: `${summary.routedFlows} / ${summary.totalCustomFlows}`,
                },
                {
                  label: t("networkFlows.kpi.dstRules"),
                  value: `${summary.enabledDstRules} / ${summary.totalDstRules}`,
                },
                {
                  label: t("networkFlows.kpi.activeShapers"),
                  value: `${summary.activeShapers} / ${summary.configuredShapers}`,
                },
              ]}
            >
              {t("networkFlows.title")}
            </GuideHoverCard>
          </h1>
        </div>

        {/* Display-scale tabular-nums KPI anchors */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 tabular-nums">
          <span aria-hidden="true" className="hidden h-7 w-px bg-hairline lg:block" />

          {/* Active Policy Flows */}
          <div className="flex items-baseline gap-1.5">
            <strong className="font-mono text-[1.625rem] leading-none font-semibold tracking-tight text-ink sm:text-[1.875rem]">
              {formatNumber(summary.routedFlows)}
            </strong>
            <span className="font-mono text-xs text-hint">
              {t("networkFlows.kpi.ofCustom", { total: formatNumber(summary.totalCustomFlows) })}
            </span>
            <span className="text-[0.6875rem] text-muted">{t("networkFlows.kpi.activeFlows")}</span>
          </div>

          <span aria-hidden="true" className="hidden h-6 w-px bg-hairline sm:block" />

          {/* Destination Rules */}
          <div className="flex items-baseline gap-1.5">
            <strong className="font-mono text-lg leading-none font-semibold text-ink">
              {formatNumber(summary.enabledDstRules)}
            </strong>
            <span className="font-mono text-xs text-hint">
              {t("networkFlows.kpi.ofTotal", { total: formatNumber(summary.totalDstRules) })}
            </span>
            <span className="text-[0.6875rem] text-muted">{t("networkFlows.kpi.dstRules")}</span>
          </div>

          <span aria-hidden="true" className="hidden h-6 w-px bg-hairline sm:block" />

          {/* Active CAKE Egress Shapers */}
          <div className="flex items-baseline gap-1.5">
            <strong className="font-mono text-lg leading-none font-semibold text-ink">
              {formatNumber(summary.activeShapers)}
            </strong>
            <span className="font-mono text-xs text-hint">
              {t("networkFlows.kpi.ofTotal", { total: formatNumber(summary.configuredShapers) })}
            </span>
            <span className="text-[0.6875rem] text-muted">{t("networkFlows.kpi.activeShapers")}</span>
          </div>

          <span aria-hidden="true" className="hidden h-6 w-px bg-hairline sm:block" />

          {/* Available Exits */}
          <div className="flex items-baseline gap-1.5">
            <strong className="font-mono text-lg leading-none font-semibold text-ink">
              {formatNumber(summary.availableExitsTotal)}
            </strong>
            <div className="flex flex-col text-[0.6875rem] leading-tight">
              <span className="text-muted">{t("networkFlows.kpi.availableExits")}</span>
              <span className="font-mono text-[0.625rem] text-hint">
                {t("networkFlows.kpi.exitsBreakdown", {
                  wan: summary.wanExitsCount,
                  netns: summary.netnsExitsCount,
                })}
              </span>
            </div>
          </div>

          {/* Honest lane state flags */}
          {summary.blockedFlows > 0 ? (
            <Badge variant="danger" size="sm">
              <Ban className="size-3 shrink-0" strokeWidth={2} aria-hidden="true" />
              <span>{t("networkFlows.kpi.blockedPill", { count: summary.blockedFlows })}</span>
            </Badge>
          ) : null}

          {summary.disabledFlows > 0 ? (
            <Badge variant="neutral" size="sm">
              <span>{t("networkFlows.kpi.disabledPill", { count: summary.disabledFlows })}</span>
            </Badge>
          ) : null}

          {summary.orphanLanes > 0 ? (
            <Badge variant="warn" size="sm">
              <AlertTriangle className="size-3 shrink-0" strokeWidth={2} aria-hidden="true" />
              <span>{t("networkFlows.kpi.orphanPill", { count: summary.orphanLanes })}</span>
            </Badge>
          ) : null}
        </div>
      </div>

      {/* Right: Quick Switchboard Actions */}
      <div className="flex shrink-0 flex-wrap items-center gap-1.5 sm:gap-2">
        <ConfirmDialog
          trigger={
            <Button
              type="button"
              variant="secondary"
              size="xs"
              data-action="reset-route-cache"
              disabled={resettingCache}
            >
              <RotateCcw
                className={cn("size-3.5 text-muted", resettingCache && "motion-safe:animate-spin")}
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span>
                {t(
                  resettingCache
                    ? "networkFlows.actions.resettingCache"
                    : "networkFlows.actions.resetCache",
                )}
              </span>
            </Button>
          }
          title={t("networkFlows.actions.resetCacheTitle")}
          description={t("networkFlows.actions.resetCacheDesc")}
          confirmLabel={t("networkFlows.actions.resetCacheConfirm")}
          onConfirm={onResetCache}
        />

        <Button
          type="button"
          variant="secondary"
          size="xs"
          data-action="refresh-flows"
          aria-label={t("networkFlows.refresh")}
          disabled={isFetching}
          onClick={onRefresh}
        >
          <RefreshCw
            className={cn("size-3.5", isFetching && "motion-safe:animate-spin")}
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <span className="hidden sm:inline">{t("networkFlows.refresh")}</span>
        </Button>

        <Button
          type="button"
          variant="secondary"
          size="xs"
          data-action="add-dst-rule"
          onClick={onCreateDstRule}
        >
          <Plus className="size-3.5" strokeWidth={2} aria-hidden="true" />
          <span>{t("networkFlows.actions.newDstRule")}</span>
        </Button>

        <Button
          type="button"
          variant="primary"
          size="xs"
          data-action="create-flow"
          onClick={onCreateFlow}
        >
          <Plus className="size-3.5" strokeWidth={2} aria-hidden="true" />
          <span>{t("networkFlows.actions.newFlow")}</span>
        </Button>
      </div>
    </div>
  );
}
