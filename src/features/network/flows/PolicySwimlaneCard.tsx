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
  computeExitAllocations, dnsFlowRuleKey, dstRuleKey, flowMatchLabel, formatKbpsRate, resolveBalanceMode,
  type CrossbarExitItem, type DstIpRuleConfig, type DstIpRuleSource,
  type FlowLane, type FlowRuleConfig, type FlowsContextIndex, type RedirectHighlightGraph,
} from "./flows-workbench-model";

export const flowLedgerColumns = "grid min-w-0 grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-2 px-3 @min-[43rem]/flow-ledger:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,0.65fr)_minmax(0,1fr)_minmax(5rem,0.8fr)_4.25rem] sm:px-5";

interface PolicySwimlaneCardProps {
  lane: FlowLane;
  laneColor: string;
  contextIndex: FlowsContextIndex;
  crossbarByKey: ReadonlyMap<string, CrossbarExitItem>;
  defaultExits: readonly CrossbarExitItem[];
  routingRead: boolean;
  redirectGraph: RedirectHighlightGraph;
  flowNames: ReadonlyMap<number, string>;
  expanded: boolean;
  dnsRead: "ready" | "error" | "loading";
  verdictDnsPriorities?: ReadonlySet<number>;
  onExpand: () => void;
  onEditShaper: (id: string) => void;
  isVerdictEntry: boolean;
  isVerdictFinal: boolean;
  verdictMatchedPriorities: ReadonlySet<number> | null;
  located: boolean;
  locatedRuleKey?: string;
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
  onLocateFlow: (targetId: number, sourceId: number, sourceRuleKey?: string, targetRuleKey?: string) => void;
}

function formatIpSource(source: DstIpRuleSource, any: string) {
  if (source.t === "geo_key") return `${source.name} / ${source.key}`;
  if (source.t === "config") return `${source.ip}/${source.prefix}`;
  const protocol = source.protocol && source.protocol !== "any" ? source.protocol.toUpperCase() : any;
  const ports = source.start_port === source.end_port ? source.start_port : `${source.start_port}–${source.end_port}`;
  return `${protocol} ${ports}`;
}

function FamilyRoutes({ exit }: { exit: CrossbarExitItem }) {
  const { t } = useTranslation();
  return (
    <span data-slot="exit-route-observations" className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted">
      {([["ipv4", exit.ipv4Route], ["ipv6", exit.ipv6Route]] as const).map(([family, route]) => (
        <span key={family} data-family={family} data-route-state={route.state}
          className={cn(route.state === "observed" && route.health === "unhealthy" && "text-danger")}>
          {t(`networkFlows.detail.${family}`)} {t(`networkFlows.detail.route.${route.state === "observed" && route.isDefault
            ? "defaultObserved" : route.state}`)}
          {route.state === "observed" && route.health === "unhealthy" && <> · {t("networkFlows.detail.route.unhealthy")}</>}
        </span>
      ))}
    </span>
  );
}

export function PolicySwimlaneCard({
  lane, laneColor, contextIndex, crossbarByKey, defaultExits, routingRead, redirectGraph, flowNames,
  expanded, dnsRead, verdictDnsPriorities, onExpand, onEditShaper, isVerdictEntry, isVerdictFinal,
  verdictMatchedPriorities, located, locatedRuleKey, busyFlowId, busyRuleId, onToggleFlow, onEditFlow,
  onDeleteFlow, onAdoptFlow, onAddDstRule, onToggleDstRule, onEditDstRule, onDeleteDstRule, onLocateFlow,
}: PolicySwimlaneCardProps) {
  const { t } = useTranslation();
  const panelId = useId();
  const [ruleToDelete, setRuleToDelete] = useState<DstIpRuleConfig | null>(null);
  const { flow, flowId, state } = lane;
  const flowName = flowId === 0 ? flowNames.get(0) : flow?.name?.trim() || flow?.remark.trim();
  const mode = resolveBalanceMode(flow);
  const allocations = computeExitAllocations(lane.targets, mode, crossbarByKey);
  const shares = allocations.filter((exit) => !exit.excluded);
  const visibleExits = state === "default" ? defaultExits : shares;
  const dnsReady = dnsRead === "ready";
  const dnsRules = dnsReady ? lane.dnsRules : [];
  const ruleCount = dnsRules.length + lane.destinations.length;
  const ruleSummary = dnsReady ? t("networkFlows.detail.ruleCount", { count: ruleCount })
    : t("networkFlows.detail.ipRulesOnly", { count: lane.destinations.length });
  const incoming = (redirectGraph.incomingByFlowId.get(flowId) ?? []).filter((ref) => dnsReady || ref.kind !== "dns");
  const activeDns = incoming.filter((ref) => ref.enabled && ref.kind === "dns");
  const activeIp = incoming.filter((ref) => ref.enabled && ref.kind === "destination");
  const dnsOrigins = [...new Set(activeDns.map((ref) => ref.sourceFlowId))];
  const firstEntry = lane.matches[0];
  const firstExit = visibleExits[0];
  const highlighted = isVerdictEntry || isVerdictFinal;
  const labelMore = (label: string, extra: number) => extra > 0 ? `${label} +${extra}` : label;
  const sourceSummary = firstEntry ? labelMore(flowMatchLabel(firstEntry.mode, contextIndex), lane.matches.length - 1)
    : t(state === "default" ? "networkFlows.workbench.defaultEntry"
      : activeDns.length || activeIp.length ? "networkFlows.detail.redirectedEntry"
        : dnsReady ? "networkFlows.workbench.noEntry" : `networkFlows.detail.noDirectEntry.${dnsRead}`);
  const exitSummary = state === "blocked" ? t("networkFlows.workbench.noExits")
    : firstExit ? labelMore(firstExit.label, visibleExits.length - 1)
      : t(state === "default" ? "networkFlows.detail.systemExit" : "networkFlows.workbench.noExits");
  const missing = state === "rules_only" || state === "referenced_only";
  const runtimeOnly = state === "rules_only" && Boolean(lane.dnsStatus) && dnsReady && ruleCount === 0;
  const runtimeUnknownRules = state === "rules_only" && Boolean(lane.dnsStatus) && !dnsReady && lane.destinations.length === 0;
  const stateLabel = t(
    runtimeOnly
      ? "networkFlows.detail.runtimeOnly"
      : runtimeUnknownRules
        ? "networkFlows.detail.runtimeUnknownRules"
        : `networkFlows.workbench.states.${state}`,
  );
  const balanceLabel = t(mode === "failover" ? "networkFlows.lanes.balanceFailover"
    : mode === "five_tuple" ? "networkFlows.lanes.balanceFiveTuple" : "networkFlows.lanes.balanceDstIp");

  function ruleAction(mark: DstIpRuleConfig["mark"], key: string) {
    const action = mark.action.t;
    if (action !== "redirect") {
      return <span className={cn(action === "drop" && "text-dns-block")}>
        {t(action === "drop" ? "networkFlows.lanes.markDrop" : action === "direct"
          ? "networkFlows.lanes.markDirect" : "networkFlows.lanes.markKeepGoing")}
      </span>;
    }
    const id = mark.flow_id;
    const dangling = redirectGraph.danglingRuleKeys.has(key);
    return (
      <div className="grid min-w-0 gap-0.5">
        <button type="button" data-action="highlight-redirect-target" data-target-flow-id={id}
          onClick={() => onLocateFlow(id, flowId, key)}
          className="flex min-w-0 cursor-pointer items-center gap-1 text-left font-medium text-accent outline-accent hover:underline focus-visible:outline-2">
          <ArrowRight className="size-3 shrink-0" aria-hidden="true" />
          <span className="min-w-0 break-words">{flowNames.get(id) ?? `#${id}`}</span>
        </button>
        {dangling && <span className="text-warn">{t("networkFlows.detail.missingTarget", { id })}</span>}
      </div>
    );
  }

  function ruleContent(kind: "dns" | "destination", index: number, title: string, match: string) {
    return (
      <div className="min-w-0">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-1.5 gap-y-0.5 text-xs">
          <span className="shrink-0 font-medium text-muted">{t(`networkFlows.detail.${kind}`)}</span>
          <span className="shrink-0 font-mono text-hint">{`#${index}`}</span>
          <span className="min-w-0 break-words font-medium text-ink">{title}</span>
        </div>
        <Tooltip content={match}><p className="truncate text-xs text-muted">{match}</p></Tooltip>
      </div>
    );
  }

  const ruleRowClass = "grid min-h-14 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1 px-1 py-2 @min-[28rem]/flow-ledger:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_auto]";
  const actionClass = "col-start-1 row-start-2 min-w-0 text-xs text-muted @min-[28rem]/flow-ledger:col-start-auto @min-[28rem]/flow-ledger:row-start-auto";
  const ruleControlsClass = "col-start-2 row-span-2 row-start-1 flex items-center justify-end gap-1 @min-[28rem]/flow-ledger:col-start-auto @min-[28rem]/flow-ledger:row-span-1 @min-[28rem]/flow-ledger:row-start-auto";
  const anchorClass = "scroll-mt-[calc(var(--workspace-content-top)+3.5rem)]";
  const dnsLink = `/network/dns?flow=${flowId}`;

  return (
    <article data-slot="policy-swimlane" data-flow-id={flowId} data-lane-state={state}
      data-verdict-hit={highlighted || undefined} data-redirect-target={located || undefined} tabIndex={-1}
      className={cn("border-b border-hairline outline-none last:border-b-0", anchorClass)}>
      <header data-ledger-row="" className={cn(flowLedgerColumns, "cursor-pointer gap-y-1 py-2 hover:bg-surface-subtle/45",
        (highlighted || located) && "bg-accent-soft/65")}
        onClick={(event) => {
          if (event.target instanceof Element && !event.target.closest("button, a, [popover]")) onExpand();
        }}>
        <h3 className="min-w-0">
          <button type="button" data-action="toggle-flow-details" aria-expanded={expanded} aria-controls={panelId} onClick={onExpand}
            className="flex min-h-7 w-full cursor-pointer items-center gap-1.5 text-left text-sm font-semibold text-ink outline-accent focus-visible:outline-2">
            <ChevronDown className={cn("size-3.5 shrink-0 text-muted", !expanded && "-rotate-90")} aria-hidden="true" />
            <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: laneColor }} aria-hidden="true" />
            <span className="shrink-0 font-mono text-xs text-muted">{`#${flowId}`}</span>
            {flowName && <span className="truncate">{flowName}</span>}
          </button>
        </h3>
        <div className="hidden min-w-0 truncate text-xs text-muted @min-[43rem]/flow-ledger:block">{sourceSummary}</div>
        <div className="hidden min-w-0 text-xs text-muted @min-[43rem]/flow-ledger:block">
          <p className="truncate">{t("networkFlows.workbench.ipRules", { count: lane.destinations.length })}</p>
          <p className="truncate">{dnsRead === "ready" ? t("networkFlows.workbench.dnsRules", { count: lane.dnsRules.length })
            : t(`networkFlows.detail.dnsRead.${dnsRead}`)}</p>
        </div>
        <div className="hidden min-w-0 truncate text-xs text-muted @min-[43rem]/flow-ledger:block">{exitSummary}</div>
        <div className="col-start-2 row-start-1 flex min-w-0 items-center gap-1 @min-[43rem]/flow-ledger:col-start-auto @min-[43rem]/flow-ledger:row-start-auto">
          <StatusDot tone={state === "blocked" || missing ? "warn" : "hint"} size="sm" />
          <span className="max-w-24 text-xs leading-tight text-muted">{stateLabel}</span>
        </div>
        <div data-ledger-actions="" className="col-start-3 row-start-1 flex items-center gap-1 @min-[43rem]/flow-ledger:col-start-auto @min-[43rem]/flow-ledger:row-start-auto">
          {flow && flowId !== 0 && (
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
          )}
        </div>
        <div data-slot="flow-compact-summary" className="col-span-full flex min-w-0 flex-wrap gap-x-3 gap-y-0.5 pl-5 text-xs text-muted @min-[43rem]/flow-ledger:hidden">
          <span className="min-w-0 break-words">{t("networkFlows.detail.sourceLabel")} · {sourceSummary}</span>
          <span className="min-w-0 break-words">{t("networkFlows.detail.exitLabel")} · {exitSummary}</span>
          {(ruleCount > 0 || !dnsReady) && <span>{ruleSummary}</span>}
        </div>
      </header>

      <div id={panelId} hidden={!expanded}>
        {expanded && (
          <div className="border-t border-hairline">
            <div className="grid gap-4 px-4 py-4 sm:px-5">
              <section className="grid min-w-0 gap-1 text-xs">
                <h4 className="font-semibold text-ink">{t("networkFlows.detail.sourceLabel")}</h4>
                {state === "default"
                  ? <p className="text-muted">{t("networkFlows.lanes.defaultInboundHint")}</p>
                  : <p data-slot="flow-ingress-summary" className="flex flex-wrap gap-x-3 gap-y-1 text-muted">
                      <span>{t("networkFlows.detail.directMatches", { count: lane.matches.length })}</span>
                      <span>{dnsReady ? t("networkFlows.detail.dnsIncoming", { count: activeDns.length })
                        : t("networkFlows.detail.dnsIncomingUnknown")}{dnsOrigins.length > 0
                        ? ` · ${t("networkFlows.detail.incomingOrigins", { names: dnsOrigins.map((id) => flowNames.get(id) ?? `#${id}`).join(" · ") })}`
                        : ""}</span>
                      <span>{t("networkFlows.detail.ipIncoming", { count: activeIp.length })}</span>
                    </p>}
                {dnsReady && state !== "default" && lane.matches.length === 0 && incoming.length === 0 && (
                  <p className="text-muted">{t("networkFlows.detail.noIngress")}</p>
                )}
                {lane.matches.length > 0 && <ChipOverflow maxVisible={4} items={lane.matches.map(({ mode }, index) => ({
                  key: String(index),
                  content: <Badge variant="neutral" size="sm"><span className="max-w-48 truncate">{flowMatchLabel(mode, contextIndex)}</span></Badge>,
                }))} />}
                {incoming.length > 0 && (
                  <ul className="flex flex-wrap gap-1">
                    {incoming.map((ref) => (
                      <li key={ref.ruleKey}>
                        <Button type="button" size="xs" variant="ghost" data-action="locate-redirect-source"
                          onClick={() => onLocateFlow(ref.sourceFlowId, flowId, undefined, ref.ruleKey)}>
                          <span className="max-w-56 truncate">{t("networkFlows.detail.incomingRule", {
                            kind: t(`networkFlows.detail.${ref.kind}`), index: ref.ruleIndex,
                            source: flowNames.get(ref.sourceFlowId) ?? `#${ref.sourceFlowId}`,
                          })}</span>
                          {!ref.enabled && <span className="text-muted">{t("status.disabled")}</span>}
                        </Button>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
              <section className="grid min-w-0 gap-1.5 text-xs">
                <h4 className="font-semibold text-ink">{t("networkFlows.detail.configuredExit")}</h4>
                {state === "blocked" ? (
                  <p data-slot="lane-blocked-exit" className="flex items-center gap-1.5 text-dns-block">
                    <Ban className="size-3.5 shrink-0" aria-hidden="true" />{t("networkFlows.lanes.blockedExitTitle")}
                  </p>
                ) : state === "default" ? (
                  <>
                    <p className="text-muted">{t("networkFlows.detail.systemExit")}</p>
                    {defaultExits.length === 0 && <p className="text-muted">
                      {t(routingRead ? "networkFlows.detail.noDefaultRoute" : "networkFlows.detail.route.read_failed")}
                    </p>}
                    {defaultExits.map((exit) => (
                      <div key={exit.exitKey} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                        <span className="break-all font-medium">{exit.label}</span>
                        <FamilyRoutes exit={exit} />
                      </div>
                    ))}
                  </>
                ) : allocations.length ? (
                  <div data-slot={allocations.length === 1 ? "lane-single-exit" : mode === "failover" ? "lane-failover-exits" : "lane-weighted-exits"}>
                    {allocations.length > 1 && (
                      <div className="mb-1 grid max-w-80 gap-1 text-muted">
                        <p>{balanceLabel}</p>
                        {mode !== "failover" && shares.length > 1 && <div className="flex h-1.5 overflow-hidden rounded-full bg-surface-subtle" aria-hidden="true">
                          {shares.map((exit, index) => <span key={exit.exitKey} className={index % 2 === 0 ? "bg-accent" : "bg-upload"}
                            style={{ width: `${exit.sharePct}%` }} />)}
                        </div>}
                      </div>
                    )}
                    <ul className="divide-y divide-hairline">
                      {allocations.map((exit) => {
                        const reading = crossbarByKey.get(exit.exitKey);
                        return (
                          <li key={exit.exitKey} className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 py-1">
                            <span className="break-all font-medium">{exit.label}</span>
                            {exit.excluded ? <span className="text-muted">{t("networkFlows.lanes.excludedTarget")}</span>
                              : allocations.length > 1 && <span className="font-mono text-muted">
                                  {mode === "failover" ? t("networkFlows.detail.exitPriority", { rank: exit.failoverRank }) : `${exit.sharePct}%`}
                                </span>}
                            {reading && <FamilyRoutes exit={reading} />}
                            {exit.shaper?.enable && <span className="font-mono text-muted">{`CAKE · ↑${formatKbpsRate(exit.shaper.egress_kbps)}`}</span>}
                            {exit.kind === "interface" && <Button type="button" variant="ghost" size="icon-xs"
                              aria-label={t("networkFlows.crossbar.shaperConfigure")} onClick={() => onEditShaper(exit.id)}>
                              <Pencil className="size-3" aria-hidden="true" />
                            </Button>}
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                ) : <p className="text-muted">{exitSummary}</p>}
              </section>
            </div>

            <section className="border-t border-hairline px-4 py-3 sm:px-5">
              <div className="flex min-w-0 flex-wrap items-baseline gap-2">
                <h4 className="text-xs font-semibold">{t("networkFlows.detail.relatedRules")}</h4>
                <span className="text-xs text-muted">{ruleSummary}</span>
              </div>
              {dnsRead !== "ready" && <p className="mt-1 text-xs text-muted">{t(`networkFlows.detail.dnsRead.${dnsRead}`)}</p>}
              {state === "default" && lane.destinations.length === 0 ? (
                <p className="mt-1 text-xs text-muted">{t(dnsRules.length
                  ? "networkFlows.detail.defaultWithDns" : "networkFlows.detail.noIpExceptions", {
                    count: dnsRules.length,
                    redirects: dnsRules.filter((rule) => rule.enable && rule.mark.action.t === "redirect" && rule.mark.flow_id !== flowId).length,
                  })}</p>
              ) : ruleCount === 0 && dnsRead === "ready" && (
                <p className="mt-1 text-xs text-muted">{t("networkFlows.detail.noRules")}</p>
              )}
              {ruleCount > 0 && (
                <ol className="mt-1 divide-y divide-hairline">
                  {dnsRules.map((rule) => {
                    const key = dnsFlowRuleKey(rule);
                    const hit = rule.enable && verdictDnsPriorities?.has(rule.index);
                    const params = new URLSearchParams({ flow: String(flowId), ...(rule.id ? { edit: rule.id } : { priority: String(rule.index) }) });
                    const match = rule.source.map((source) => source.t === "geo_key" ? `${source.name} / ${source.key}` : source.value)
                      .join(` ${t("networkFlows.lanes.or")} `) || t("networkFlows.detail.allDomains");
                    return (
                      <li key={key} tabIndex={-1} data-rule-key={key} data-slot="flow-dns-rule-row" data-rule-index={rule.index}
                        data-verdict-rule-hit={hit || undefined} className={cn(ruleRowClass, anchorClass, (hit || locatedRuleKey === key) && "bg-accent-soft")}>
                        {ruleContent("dns", rule.index, rule.name.trim() || t("networkFlows.lanes.unnamedRule"), match)}
                        <div className={actionClass}>{ruleAction(rule.mark, key)}</div>
                        <div className={ruleControlsClass}>
                          <span className="text-xs text-muted">{t(rule.enable ? "networkFlows.detail.enabled" : "status.disabled")}</span>
                          <Button asChild size="icon-sm" variant="ghost" aria-label={t("networkFlows.detail.editDnsRule")}>
                            <Link to={`/network/dns?${params}`}><Pencil className="size-3.5" aria-hidden="true" /></Link>
                          </Button>
                        </div>
                      </li>
                    );
                  })}
                  {lane.destinations.map((rule) => {
                    const key = dstRuleKey(rule);
                    const hit = rule.enable && verdictMatchedPriorities?.has(rule.index);
                    const sources = rule.source.map((source) => formatIpSource(source, t("networkFlows.dstModal.portAny")));
                    return (
                      <li key={key} tabIndex={-1} data-rule-key={key} data-slot="dst-ip-rule-row" data-rule-index={rule.index}
                        data-verdict-rule-hit={hit || undefined} className={cn(ruleRowClass, anchorClass, (hit || locatedRuleKey === key) && "bg-accent-soft")}>
                        {ruleContent("destination", rule.index, rule.remark.trim() || t("networkFlows.lanes.unnamedRule"),
                          sources.join(` ${t("networkFlows.lanes.or")} `) || t("networkFlows.lanes.emptySource"))}
                        <div className={actionClass}>
                          {ruleAction(rule.mark, key)}
                          {rule.qos && rule.qos !== "best_effort" && <span>{t(rule.qos === "bulk" ? "networkFlows.lanes.qosBulk"
                            : rule.qos === "video" ? "networkFlows.lanes.qosVideo" : "networkFlows.lanes.qosVoice")}</span>}
                        </div>
                        <div className={ruleControlsClass}>
                          <Switch size="sm" checked={rule.enable} disabled={busyRuleId === rule.id}
                            aria-label={t(rule.enable ? "networkFlows.lanes.toggleRuleDisable" : "networkFlows.lanes.toggleRuleEnable")}
                            onCheckedChange={() => onToggleDstRule(rule)} />
                          <RowActionMenu label={t("networkFlows.lanes.ruleActions")} items={[
                            { id: "edit", label: t("networkFlows.lanes.editRule"), icon: Pencil, onSelect: () => onEditDstRule(rule) },
                            { id: "delete", label: t("networkFlows.lanes.deleteRule"), icon: Trash2, tone: "danger", onSelect: () => setRuleToDelete(rule) },
                          ]} />
                        </div>
                      </li>
                    );
                  })}
                </ol>
              )}
              <div className="mt-2 flex flex-wrap items-center gap-1">
                {!missing && <Button type="button" variant="ghost" size="xs" onClick={() => onAddDstRule(flowId)}>
                  <Plus className="size-3.5" aria-hidden="true" />{t("networkFlows.lanes.addDstRule")}
                </Button>}
                <Button asChild variant="ghost" size="xs" data-slot="flow-dns-link">
                  <Link to={dnsLink}>{t("networkFlows.detail.manageDns")}</Link>
                </Button>
                {missing && flowId <= 255 && dnsRead !== "loading" && <Button type="button" size="xs" variant="secondary"
                  onClick={() => onAdoptFlow(flowId)}>
                  <Plus className="size-3.5" aria-hidden="true" />{t("networkFlows.lanes.adoptOrphan", { id: flowId })}
                </Button>}
              </div>
            </section>
          </div>
        )}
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
