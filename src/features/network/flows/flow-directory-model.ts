import type { TFunction } from "i18next";
import {
  computeExitAllocations, dnsFlowRuleKey, dstRuleKey, resolveBalanceMode,
  type CrossbarExitItem, type DstIpRuleConfig, type DstIpRuleSource, type FlowLane,
  type RedirectHighlightGraph,
} from "./flows-workbench-model.ts";

export type FlowTab = "dns" | "destination" | "source" | "exit";
export type FlowDnsRule = FlowLane["dnsRules"][number];
export type DnsRead = "ready" | "error" | "loading";

export interface FlowLocation {
  laneKey: string;
  flowId: number;
  tab: FlowTab;
  ruleKey?: string;
  focusVerdict?: boolean;
}

export function flowLaneKey(lane: FlowLane) {
  return lane.flow?.id ?? `flow-${lane.flowId}`;
}

export function laneOutgoing(lane: FlowLane, includeDns: boolean) {
  const targets = new Map<number, { tab: "dns" | "destination"; ruleKey: string }>();
  const rules = [
    ...(includeDns ? lane.dnsRules : []).map((rule) => ({ rule, tab: "dns" as const, ruleKey: dnsFlowRuleKey(rule) })),
    ...lane.destinations.map((rule) => ({ rule, tab: "destination" as const, ruleKey: dstRuleKey(rule) })),
  ];
  for (const { rule, tab, ruleKey } of rules) {
    if (rule.enable && rule.mark.action.t === "redirect" && rule.mark.flow_id !== lane.flowId && !targets.has(rule.mark.flow_id)) {
      targets.set(rule.mark.flow_id, { tab, ruleKey });
    }
  }
  return [...targets].map(([id, from]) => ({ id, from }));
}

export function laneIncoming(lane: FlowLane, graph: RedirectHighlightGraph, includeDns: boolean) {
  return (graph.incomingByFlowId.get(lane.flowId) ?? []).filter((ref) => includeDns || ref.kind !== "dns");
}

export function laneExits(lane: FlowLane, exits: ReadonlyMap<string, CrossbarExitItem>, defaults: readonly CrossbarExitItem[]) {
  const mode = resolveBalanceMode(lane.flow);
  const allocations = computeExitAllocations(lane.targets, mode, exits);
  const active = allocations.filter((exit) => !exit.excluded);
  const effective = lane.state === "default"
    ? defaults.map((exit) => ({ ...exit, failoverRank: null, sharePct: null, weight: null }))
    : active.map((exit) => ({ ...exit, reading: exits.get(exit.exitKey) }));
  return { mode, effective, excluded: allocations.filter((exit) => exit.excluded) };
}

export interface FlowDirectoryContext {
  names: ReadonlyMap<number, string>;
  graph: RedirectHighlightGraph;
  dnsRead: DnsRead;
  dnsStatusUnavailable: boolean;
  exits: ReadonlyMap<string, CrossbarExitItem>;
  defaultExits: readonly CrossbarExitItem[];
  routingRead: boolean;
}

export function flowStateLabel(lane: FlowLane, dnsRead: DnsRead, t: TFunction) {
  const { state } = lane;
  if (state === "rules_only" && lane.dnsStatus && !lane.destinations.length && !lane.dnsRules.length) {
    return t(dnsRead === "ready" ? "networkFlows.detail.runtimeOnly" : "networkFlows.detail.runtimeUnknownRules");
  }
  return t(`networkFlows.workbench.states.${state}`);
}

export function flowBalanceLabel(mode: ReturnType<typeof resolveBalanceMode>, t: TFunction) {
  return t(mode === "failover" ? "networkFlows.lanes.balanceFailover"
    : mode === "five_tuple" ? "networkFlows.lanes.balanceFiveTuple" : "networkFlows.lanes.balanceDstIp");
}

function formatIpSource(source: DstIpRuleSource, anyProtocol: string) {
  if (source.t === "geo_key") return source.name ? `${source.name} / ${source.key}` : source.key;
  if (source.t === "config") return `${source.ip}/${source.prefix}`;
  const protocol = source.protocol && source.protocol !== "any" ? source.protocol.toUpperCase() : anyProtocol;
  const ports = source.start_port === source.end_port ? source.start_port : `${source.start_port}–${source.end_port}`;
  return `${protocol} ${ports}`;
}

export function ipRuleMatch(rule: DstIpRuleConfig, t: TFunction) {
  return rule.source.map((source) => formatIpSource(source, t("networkFlows.dstModal.portAny")))
    .join(` ${t("networkFlows.lanes.or")} `) || t("networkFlows.lanes.emptySource");
}

export function dnsRuleMatch(rule: FlowDnsRule, t: TFunction) {
  return rule.source.map((source) => source.t === "geo_key" ? source.name ? `${source.name} / ${source.key}` : source.key : source.value)
    .join(` ${t("networkFlows.lanes.or")} `) || t("networkFlows.detail.allDomains");
}
