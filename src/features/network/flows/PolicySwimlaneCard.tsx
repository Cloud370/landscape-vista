import { useId, useState } from "react";
import { ArrowRight, Ban, ChevronDown, Pencil, Plus, Trash2 } from "lucide-react";
import { Link } from "react-router";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ChipOverflow } from "@/components/ui/chip-overflow";
import { ConfirmDialog } from "@/components/ui/dialog";
import { RowActionMenu } from "@/components/ui/row-action-menu";
import { StatusDot } from "@/components/ui/status-dot";
import { Switch } from "@/components/ui/switch";
import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import {
  computeExitAllocations, dstRuleKey, flowMatchLabel, formatKbpsRate, resolveBalanceMode,
  type CrossbarExitItem, type DstIpRuleConfig, type DstIpRuleSource,
  type FlowLane, type FlowRuleConfig, type FlowsContextIndex, type RedirectHighlightGraph,
} from "./flows-workbench-model";

export const flowLedgerColumns = "grid min-w-0 grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-2 px-2 @min-[43rem]/flow-ledger:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)_minmax(0,0.9fr)_minmax(0,1fr)_minmax(3.75rem,0.5fr)_4.25rem] sm:px-3";

interface PolicySwimlaneCardProps {
  lane: FlowLane;
  laneColor: string;
  contextIndex: FlowsContextIndex;
  crossbarByKey: ReadonlyMap<string, CrossbarExitItem>;
  defaultExits: readonly CrossbarExitItem[];
  redirectGraph: RedirectHighlightGraph;
  flowNames: ReadonlyMap<number, string>;
  expanded: boolean;
  dnsRuleCount?: number;
  verdictDnsPriorities?: ReadonlySet<number>;
  onExpand: () => void;
  onEditShaper: (id: string) => void;
  isVerdictEntry: boolean;
  isVerdictFinal: boolean;
  verdictMatchedPriorities: ReadonlySet<number> | null;
  redirectHoverFromFlowId: number | null;
  selectedExitKey: string | null;
  busyFlowId: number | null;
  busyRuleId: string | null;
  onToggleFlow: (flow: FlowRuleConfig) => void;
  onEditFlow: (flow: FlowRuleConfig) => void;
  onDeleteFlow: (flow: FlowRuleConfig) => void;
  onAdoptFlow: (flowId: number) => void;
  onAddDstRule: (flowId: number) => void;
  onToggleDstRule: (rule: DstIpRuleConfig) => void;
  onEditDstRule: (rule: DstIpRuleConfig) => void;
  onDeleteDstRule: (rule: DstIpRuleConfig) => void;
  onHoverRedirectTarget: (targetFlowId: number | null, sourceFlowId: number | null) => void;
  onSelectExitKey: (exitKey: string) => void;
}

function formatSource(source: DstIpRuleSource, any: string) {
  if (source.t === "geo_key") {
    return `GeoIP:${source.key}`;
  }
  if (source.t === "config") return `${source.ip}/${source.prefix}`;
  const protocol = source.protocol && source.protocol !== "any" ? source.protocol.toUpperCase() : any;
  const ports = source.start_port === source.end_port ? source.start_port : `${source.start_port}–${source.end_port}`;
  return `${protocol} ${ports}`;
}

export function PolicySwimlaneCard({
  lane, laneColor, contextIndex, crossbarByKey, defaultExits, redirectGraph, flowNames,
  expanded, dnsRuleCount, verdictDnsPriorities, onExpand, onEditShaper, isVerdictEntry, isVerdictFinal, verdictMatchedPriorities,
  redirectHoverFromFlowId, selectedExitKey, busyFlowId, busyRuleId, onToggleFlow, onEditFlow,
  onDeleteFlow, onAdoptFlow, onAddDstRule, onToggleDstRule, onEditDstRule, onDeleteDstRule,
  onHoverRedirectTarget, onSelectExitKey,
}: PolicySwimlaneCardProps) {
  const { t } = useTranslation();
  const panelId = useId();
  const [ruleToDelete, setRuleToDelete] = useState<DstIpRuleConfig | null>(null);
  const { flow, flowId, state } = lane;
  const flowName = flowNames.get(flowId) ?? `#${flowId}`;
  const mode = resolveBalanceMode(flow);
  const balanceLabel = t(mode === "failover" ? "networkFlows.lanes.balanceFailover"
    : mode === "five_tuple" ? "networkFlows.lanes.balanceFiveTuple" : "networkFlows.lanes.balanceDstIp");
  const allocations = computeExitAllocations(lane.targets, mode, crossbarByKey);
  const shares = allocations.filter((exit) => !exit.excluded);
  const highlighted = isVerdictEntry || isVerdictFinal;
  const firstEntry = lane.matches[0];
  const visibleExits = state === "default" ? defaultExits : shares;
  const firstExit = visibleExits[0];
  const stateLabel = t(`networkFlows.workbench.states.${state}`);
  const labelMore = (name: string, extra: number) => extra > 0 ? `${name} +${extra}` : name;
  const dnsLink = (
    <Link to={`/network/dns?flow=${flowId}`} data-slot="flow-dns-link"
      className={cn("block truncate rounded-sm text-left text-xs text-accent outline-accent hover:underline focus-visible:outline-2",
        verdictDnsPriorities?.size && "bg-accent-soft font-semibold")}>
      {dnsRuleCount === undefined ? t("networkFlows.workbench.dns") : t("networkFlows.workbench.dnsRules", { count: dnsRuleCount })}
    </Link>
  );
  const colorForShare = (index: number) => state === "disabled"
    ? (index % 2 === 0 ? "bg-muted" : "bg-hint")
    : (index % 2 === 0 ? "bg-accent" : "bg-upload");

  const renderAction = (rule: DstIpRuleConfig) => {
    const action = rule.mark.action.t;
    if (action === "redirect") {
      const id = rule.mark.flow_id;
      const name = flowNames.get(id) ?? `#${id}`;
      return (
        <Tooltip content={t(redirectGraph.danglingRuleKeys.has(dstRuleKey(rule))
          ? "networkFlows.lanes.danglingRedirectTip" : "networkFlows.lanes.redirectTip", { id, name })}>
          <button
            type="button"
            data-action="highlight-redirect-target"
            data-target-flow-id={id}
            onMouseEnter={() => onHoverRedirectTarget(id, flowId)}
            onMouseLeave={() => onHoverRedirectTarget(null, null)}
            onFocus={() => onHoverRedirectTarget(id, flowId)}
            onBlur={() => onHoverRedirectTarget(null, null)}
            className="flex min-w-0 cursor-pointer items-center gap-1 text-left font-medium text-accent outline-accent focus-visible:outline-2"
          >
            <ArrowRight className="size-3 shrink-0" aria-hidden="true" />
            <span className="truncate">{name}</span>
          </button>
        </Tooltip>
      );
    }
    return (
      <span className={cn("flex items-center gap-1", action === "drop" && "text-dns-block")}>
        {action === "drop" ? <Ban className="size-3 shrink-0" aria-hidden="true" /> : null}
        {t(action === "drop" ? "networkFlows.lanes.markDrop"
          : action === "direct" ? "networkFlows.lanes.markDirect" : "networkFlows.lanes.markKeepGoing")}
      </span>
    );
  };

  return (
    <article
      data-slot="policy-swimlane"
      data-flow-id={flowId}
      data-lane-state={state}
      data-verdict-hit={highlighted || undefined}
      data-redirect-target={redirectHoverFromFlowId !== null || undefined}
      className="border-b border-hairline last:border-b-0"
    >
      <header data-ledger-row=""
        className={cn(flowLedgerColumns, "cursor-pointer py-1 outline-accent hover:bg-surface-subtle/45",
          (highlighted || redirectHoverFromFlowId !== null) && "bg-accent-soft/65")}
        onClick={(event) => {
          if (event.target instanceof Element && !event.target.closest("button, a, [data-control-popover]")) onExpand();
        }}>
        <h3 className="min-w-0">
          <button type="button" aria-expanded={expanded} aria-controls={panelId}
            onClick={onExpand}
            className="flex min-h-8 w-full cursor-pointer items-center gap-1.5 text-left text-sm font-semibold text-ink outline-accent focus-visible:outline-2">
            <ChevronDown className={cn("size-3.5 shrink-0 text-muted", !expanded && "-rotate-90")} aria-hidden="true" />
            <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: laneColor }} aria-hidden="true" />
            <span className="shrink-0 font-mono text-xs text-muted">{`#${flowId}`}</span>
            <span className="truncate">{flowName}</span>
          </button>
        </h3>
        <div className="hidden min-w-0 truncate text-xs text-muted @min-[43rem]/flow-ledger:block">
          {firstEntry ? labelMore(flowMatchLabel(firstEntry.mode, contextIndex), lane.matches.length - 1)
            : t(state === "default" ? "networkFlows.workbench.defaultEntry" : "networkFlows.workbench.noEntry")}
        </div>
        <div className="col-start-1 row-start-2 flex min-w-0 items-baseline gap-2 pl-5 text-xs text-muted
          @min-[43rem]/flow-ledger:col-start-auto @min-[43rem]/flow-ledger:row-start-auto @min-[43rem]/flow-ledger:block @min-[43rem]/flow-ledger:pl-0">
          <span className="shrink-0">{t("networkFlows.workbench.ipRules", { count: lane.destinations.length })}</span>
          {dnsLink}
        </div>
        <div className="hidden min-w-0 text-xs text-muted @min-[43rem]/flow-ledger:block">
          {firstExit ? (
            <>
              <p className="truncate">{labelMore(firstExit.label, visibleExits.length - 1)}</p>
              {firstExit.shaper?.enable && <p className="truncate font-mono">{`CAKE · ↑${formatKbpsRate(firstExit.shaper.egress_kbps)}`}</p>}
            </>
          ) : <span>{t("networkFlows.workbench.noExits")}</span>}
        </div>
        <div className="col-start-2 row-span-2 row-start-1 flex min-w-0 items-center gap-1 text-xs text-muted
          @min-[43rem]/flow-ledger:col-start-auto @min-[43rem]/flow-ledger:row-span-1 @min-[43rem]/flow-ledger:row-start-auto">
          <StatusDot tone={state === "blocked" ? "warn" : "hint"} size="sm" />
          <span className="truncate">{stateLabel}</span>
        </div>
        <div data-ledger-actions="" className="col-start-3 row-span-2 row-start-1 flex items-center gap-1
          @min-[43rem]/flow-ledger:col-start-auto @min-[43rem]/flow-ledger:row-span-1 @min-[43rem]/flow-ledger:row-start-auto">
          {flow ? (
            <>
              <Switch size="sm" checked={flow.enable} disabled={busyFlowId === flowId}
                aria-label={t(flow.enable ? "networkFlows.lanes.toggleFlowDisable" : "networkFlows.lanes.toggleFlowEnable")}
                onCheckedChange={() => onToggleFlow(flow)} />
              <RowActionMenu label={t("networkFlows.lanes.flowActions")} items={[
                { id: "edit", label: t("networkFlows.lanes.editFlow"), icon: Pencil, onSelect: () => onEditFlow(flow) },
                { id: "delete", label: t("networkFlows.lanes.deleteFlow"), icon: Trash2, tone: "danger",
                  disabled: busyFlowId === flowId, onSelect: () => onDeleteFlow(flow) },
              ]} />
            </>
          ) : state === "unknown" ? (
            <Tooltip content={t("networkFlows.lanes.adoptOrphan", { id: flowId })}>
              <Button type="button" size="icon-sm" variant="ghost"
                aria-label={t("networkFlows.lanes.adoptOrphan", { id: flowId })} onClick={() => onAdoptFlow(flowId)}>
                <Plus className="size-3.5" aria-hidden="true" />
              </Button>
            </Tooltip>
          ) : null}
        </div>
      </header>

      <div id={panelId} hidden={!expanded}>
        {expanded ? (
          <div className="@container/lane border-t border-hairline">
            <div className="grid divide-y divide-hairline @min-[50rem]/lane:grid-cols-[minmax(0,1fr)_minmax(0,2.2fr)_minmax(0,1.15fr)] @min-[50rem]/lane:divide-x @min-[50rem]/lane:divide-y-0">
              <section className="min-w-0 space-y-2 px-3 py-2">
                <h4 className="text-xs font-medium text-muted">{t("networkFlows.lanes.colInbound")}</h4>
                {lane.matches.length ? (
                  <ChipOverflow maxVisible={2} items={lane.matches.map(({ mode }, index) => ({
                    key: String(index),
                    content: <Badge variant="neutral" size="sm">{flowMatchLabel(mode, contextIndex)}</Badge>,
                  }))} />
                ) : <p className="text-xs text-muted">{t(state === "default" ? "networkFlows.lanes.defaultInboundHint"
                  : state === "unknown" ? "networkFlows.lanes.orphanDesc" : "networkFlows.lanes.inboundEmpty")}</p>}
              </section>
              <section className="min-w-0 px-3 pt-2">
                <div className="flex min-w-0 flex-wrap items-center justify-between gap-1">
                  <h4 className="text-xs font-medium text-muted">{t("networkFlows.lanes.colDestinations")}</h4>
                  {dnsLink}
                </div>
                {lane.destinations.length === 0 && (
                  <p className="py-1 text-xs text-muted">{t("networkFlows.lanes.dstEmpty")}</p>
                )}
                {verdictDnsPriorities && [...verdictDnsPriorities].map((priority) => (
                  <Link key={priority} to={`/network/dns?flow=${flowId}&priority=${priority}`}
                    data-verdict-rule-hit="" className="block bg-accent-soft py-1.5 text-xs font-medium text-accent hover:underline">
                    {t("networkFlows.workbench.matchedDnsRule", { priority })}
                  </Link>
                ))}
                <ol className="divide-y divide-hairline">
                  {lane.destinations.map((rule) => {
                    const title = rule.remark.trim() || t("networkFlows.lanes.unnamedRule");
                    const hit = rule.enable && verdictMatchedPriorities?.has(rule.index);
                    const sources = rule.source.map((src) => formatSource(src, t("networkFlows.dstModal.portAny")));
                    return (
                      <li key={dstRuleKey(rule)} data-slot="dst-ip-rule-row" data-rule-index={rule.index} data-verdict-rule-hit={hit || undefined}
                        className={cn("grid min-h-12 grid-cols-[minmax(0,1fr)_minmax(5.2rem,29%)_auto] items-center gap-2 py-1.5", hit && "bg-accent-soft")}>
                        <div className="min-w-0">
                          <button type="button" onClick={() => onEditDstRule(rule)}
                            className="flex w-full cursor-pointer items-baseline gap-1 truncate text-left text-xs font-medium text-ink outline-accent hover:text-accent focus-visible:outline-2">
                            <span className="shrink-0 font-mono text-muted">{`#${rule.index}`}</span>
                            <span className="truncate">{title}</span>
                          </button>
                          <Tooltip content={sources.length > 0 ? sources.join(` ${t("networkFlows.lanes.or")} `) : t("networkFlows.lanes.emptySource")}>
                            <p className="truncate text-[0.6875rem] text-muted">
                              {sources.length > 0 ? sources.join(` ${t("networkFlows.lanes.or")} `) : t("networkFlows.lanes.emptySource")}
                            </p>
                          </Tooltip>
                        </div>
                        <div className="min-w-0 text-[0.6875rem] text-muted">
                          {renderAction(rule)}
                          {rule.qos && rule.qos !== "best_effort" ? (
                            <span>{t(rule.qos === "bulk" ? "networkFlows.lanes.qosBulk" : rule.qos === "video"
                              ? "networkFlows.lanes.qosVideo" : "networkFlows.lanes.qosVoice")}</span>
                          ) : null}
                        </div>
                        <div className="flex items-center gap-1">
                          <Switch size="sm" checked={rule.enable} disabled={busyRuleId === rule.id}
                            aria-label={t(rule.enable ? "networkFlows.lanes.toggleRuleDisable" : "networkFlows.lanes.toggleRuleEnable")}
                            onCheckedChange={() => onToggleDstRule(rule)} />
                          <RowActionMenu label={t("networkFlows.lanes.ruleActions")} items={[
                            { id: "edit", label: t("networkFlows.lanes.editRule"), icon: Pencil, onSelect: () => onEditDstRule(rule) },
                            { id: "delete", label: t("networkFlows.lanes.deleteRule"), icon: Trash2, tone: "danger",
                              onSelect: () => setRuleToDelete(rule) },
                          ]} />
                        </div>
                      </li>
                    );
                  })}
                </ol>
                {state !== "unknown" ? (
                  <Button type="button" variant="ghost" size="xs" onClick={() => onAddDstRule(flowId)}>
                    <Plus className="size-3" aria-hidden="true" />{t("networkFlows.lanes.addDstRule")}
                  </Button>
                ) : null}
              </section>
              <section className="min-w-0 space-y-1.5 px-3 py-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <h4 className="text-xs font-medium text-muted">{t("networkFlows.lanes.colExits")}</h4>
                  {flow && state !== "blocked" ? <Badge variant="neutral" size="sm">{balanceLabel}</Badge> : null}
                </div>
                {state === "blocked" ? (
                  <p data-slot="lane-blocked-exit" className="flex items-center gap-1.5 text-xs text-dns-block">
                    <Ban className="size-3.5 shrink-0" aria-hidden="true" />{t("networkFlows.lanes.blockedExitTitle")}
                  </p>
                ) : state === "default" ? (
                  <>
                    <ChipOverflow maxVisible={2} selectedKey={selectedExitKey ?? undefined} items={defaultExits.map((exit) => ({
                      key: exit.exitKey,
                      content: <Button type="button" variant="ghost" size="xs" onClick={() => onSelectExitKey(exit.exitKey)}
                        aria-pressed={selectedExitKey === exit.exitKey}>{exit.label}</Button>,
                    }))} />
                    <p className="text-xs text-muted">{t("networkFlows.lanes.defaultExitHint")}</p>
                  </>
                ) : allocations.length > 0 ? (
                  <div data-slot={mode === "failover" ? "lane-failover-exits" : "lane-weighted-exits"}>
                    {mode !== "failover" && shares.length > 0 ? (
                      <div className="mb-1 flex h-1.5 overflow-hidden rounded-full bg-surface-subtle" aria-hidden="true">
                        {shares.map((exit, idx) => <span key={exit.exitKey} className={colorForShare(idx)}
                          style={{ width: `${exit.sharePct}%` }} />)}
                      </div>
                    ) : null}
                    {mode === "failover" ? <p className="mb-1 text-[0.6875rem] text-muted">{t("networkFlows.flowModal.priority")}</p> : null}
                    <ol>
                      {allocations.map((exit, idx) => (
                        <li key={exit.exitKey} className="flex min-w-0 items-center gap-1">
                          <button type="button" aria-pressed={selectedExitKey === exit.exitKey}
                            onClick={() => onSelectExitKey(exit.exitKey)}
                            className="flex min-h-6 min-w-0 flex-1 cursor-pointer items-center gap-1.5 rounded-badge px-1 text-left text-xs text-ink outline-accent hover:bg-surface-subtle focus-visible:outline-2">
                            {exit.failoverRank !== null ? <span className="font-mono text-muted">{exit.failoverRank}</span>
                              : mode !== "failover" && !exit.excluded ? <span aria-hidden="true" className={cn("size-1.5 shrink-0 rounded-full", colorForShare(shares.indexOf(exit)))} /> : null}
                            <span className="min-w-0 flex-1 truncate">{exit.label}</span>
                            <span className="shrink-0 font-mono text-[0.6875rem] text-muted">{exit.excluded
                              ? t("networkFlows.lanes.excludedTarget")
                              : mode === "failover" ? exit.weight : `${exit.sharePct}%`}</span>
                            {exit.shaper?.enable && idx < 2 ? <span className="shrink-0 text-[0.625rem] text-muted">
                              {`↑${formatKbpsRate(exit.shaper.egress_kbps)}`}
                            </span> : null}
                          </button>
                          {exit.kind === "interface" && (
                            <Button type="button" variant="ghost" size="icon-sm" aria-label={t("networkFlows.crossbar.shaperConfigure")}
                              onClick={() => onEditShaper(exit.id)}>
                              <Pencil className="size-3.5" aria-hidden="true" />
                            </Button>
                          )}
                        </li>
                      ))}
                    </ol>
                  </div>
                ) : null}
              </section>
            </div>
          </div>
        ) : null}
      </div>
      <ConfirmDialog open={ruleToDelete !== null} onOpenChange={(open) => { if (!open) setRuleToDelete(null); }}
        title={t("networkFlows.lanes.deleteRuleTitle")}
        description={t("networkFlows.lanes.deleteRuleDesc", {
          flowId, index: ruleToDelete?.index, name: ruleToDelete?.remark || t("networkFlows.lanes.unnamedRule"),
        })}
        confirmLabel={t("networkFlows.lanes.deleteRuleConfirm")}
        onConfirm={() => { if (ruleToDelete) onDeleteDstRule(ruleToDelete); }} />
    </article>
  );
}
