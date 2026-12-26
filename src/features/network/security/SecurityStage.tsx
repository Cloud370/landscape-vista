import { AlertTriangle, Router, Server, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { ChipOverflow } from "@/components/ui/chip-overflow";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { Tooltip } from "@/components/ui/tooltip";
import { DeviceIcon } from "@/features/devices/DeviceIcon";
import { useMediaQuery } from "@/lib/hooks/useMediaQuery";
import { cn } from "@/lib/utils";
import type { ExposureStageSummary, SecurityTabId } from "./security-workbench-model";

interface SecurityStageProps {
  summary: ExposureStageSummary;
  activeTab: SecurityTabId;
  allPortsOnly: boolean;
  selectedTargetKey: string | null;
  onSelectTab: (tab: SecurityTabId) => void;
  onFilterAllPorts: () => void;
  onToggleTarget: (targetKey: string) => void;
  onClearTarget: () => void;
}

export function SecurityStage({
  summary, activeTab, allPortsOnly, selectedTargetKey, onSelectTab, onFilterAllPorts, onToggleTarget,
  onClearTarget,
}: SecurityStageProps) {
  const { t } = useTranslation();
  const desktop = useMediaQuery("(min-width: 768px)");
  const metrics = [
    { id: "nat4", label: t("networkSecurity.stage.natV4Label"), active: summary.activeNatV4Rules, total: summary.totalNatV4Rules },
    { id: "nat6", label: t("networkSecurity.stage.natV6Label"), active: summary.activeNatV6Rules, total: summary.totalNatV6Rules },
    { id: "blacklist", label: t("networkSecurity.stage.blacklistLabel"), active: summary.activeBlacklistRules, total: summary.totalBlacklistRules },
  ] as const;
  const targets = summary.exposedTargets.map((target) => {
    const selected = selectedTargetKey === target.key;
    const label = target.kind === "local" ? t("networkSecurity.common.routerLocal")
      : target.label ?? target.address ?? t("networkSecurity.common.unknownDevice", { id: target.deviceId?.slice(0, 8) });
    const tooltip = t(target.activeRuleCount ? "networkSecurity.stage.targetEnabled" : "networkSecurity.stage.targetConfigured", { target: label });
    const Icon = target.kind === "local" ? Router : Server;
    return {
      key: target.key,
      content: (
        <Tooltip content={tooltip}>
          <button
            type="button" data-slot="target-filter-pill" data-target-key={target.key}
            data-enabled={target.activeRuleCount > 0} aria-label={tooltip} aria-pressed={selected}
            onClick={() => onToggleTarget(target.key)}
            className={cn(
              "flex h-7 max-w-28 min-w-0 cursor-pointer items-center gap-1.5 rounded-control border px-2 text-xs outline-accent hover:text-accent focus-visible:outline-2 sm:max-w-44",
              selected ? "border-accent bg-accent-soft text-ink" : "border-hairline bg-surface text-ink",
              !target.activeRuleCount && "border-dashed text-muted",
            )}
          >
            {target.kind === "device" ? <DeviceIcon icon={target.deviceIcon ?? undefined} className="size-3.5 shrink-0" />
              : <Icon className="size-3.5 shrink-0" aria-hidden="true" />}
            <span className="truncate">{label}</span>
            {target.hasActiveV6AllPorts ? <AlertTriangle className="size-3 shrink-0 text-warn" aria-hidden="true" /> : null}
          </button>
        </Tooltip>
      ),
    };
  });

  return (
    <div data-slot="security-stage" className="min-w-0 @min-[77rem]/security-shell:grid @min-[77rem]/security-shell:grid-cols-[minmax(30rem,0.95fr)_minmax(0,1.5fr)]">
      <div className="grid grid-cols-3 divide-x divide-hairline">
        {metrics.map(({ id, label, active, total }) => (
          <div key={id} data-slot={`stage-pillar-${id}`} className={cn(
            "grid min-w-0 grid-rows-[1.75rem_1.5rem] gap-0.5 px-2 py-1 sm:grid-rows-[1.25rem_1.5rem] sm:px-5",
            activeTab === id && "bg-accent-soft/35",
          )}>
            <div className="flex min-w-0 items-start gap-1 sm:items-center">
              <button type="button" onClick={() => onSelectTab(activeTab === id ? "all" : id)}
                className="min-w-0 cursor-pointer rounded-sm text-left text-xs leading-tight font-medium text-muted outline-accent hover:text-ink focus-visible:outline-2">
                {label}
              </button>
              {id === "nat6" ? <span className="hidden sm:inline-flex"><GuideHoverCard topic="ipv6InboundAllow" facts={[]} /></span> : null}
            </div>
            <div className="flex min-w-0 items-baseline gap-x-1">
              <span className="font-mono text-2xl leading-none font-semibold tracking-tight tabular-nums">{active}</span>
              <span className="font-mono text-xs text-muted tabular-nums">{`/${total}`}</span>
              {id === "nat6" && summary.activeV6AllPortsCount > 0 ? (
                <Tooltip content={t("networkSecurity.stage.natV6AllAlertTooltip", { count: summary.activeV6AllPortsCount })}>
                  <button type="button" data-slot="v6-all-ports-alert" onClick={onFilterAllPorts} aria-pressed={allPortsOnly}
                    aria-label={t("networkSecurity.stage.natV6AllAlert", { count: summary.activeV6AllPortsCount })}
                    className="ml-auto inline-flex shrink-0 cursor-pointer items-center gap-1 self-center rounded-sm px-0.5 text-xs font-medium text-warn outline-accent hover:underline focus-visible:outline-2">
                    <AlertTriangle className="size-3.5" aria-hidden="true" />
                    <span className="hidden lg:inline">{t("networkSecurity.stage.natV6AllAlert", { count: summary.activeV6AllPortsCount })}</span>
                  </button>
                </Tooltip>
              ) : null}
            </div>
          </div>
        ))}
      </div>
      <div data-slot="exposure-target-strip" className="flex min-w-0 items-center gap-2 border-t border-hairline bg-surface-subtle/30 px-3 py-1 sm:px-5 @min-[77rem]/security-shell:border-t-0 @min-[77rem]/security-shell:border-l">
        <span className="shrink-0 text-xs font-medium text-muted">
          {t("networkSecurity.stage.targetsCompact")}
        </span>
        {targets.length ? (
          <ChipOverflow items={targets} maxVisible={desktop ? 6 : 2} selectedKey={selectedTargetKey ?? undefined} />
        ) : <span className="text-xs text-muted">{t("networkSecurity.stage.targetsEmpty")}</span>}
        {selectedTargetKey ? (
          <Button type="button" variant="ghost" size="icon-sm" data-action="clear-target-filter"
            aria-label={t("networkSecurity.stage.clearTargetFilter")} onClick={onClearTarget}>
            <X className="size-3.5" aria-hidden="true" />
          </Button>
        ) : null}
      </div>
    </div>
  );
}
