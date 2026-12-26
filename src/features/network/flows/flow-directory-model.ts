import type { TFunction } from "i18next";
import { compareRuleIds } from "../../../lib/domain/policy.ts";
import {
  computeExitAllocations, dnsFlowRuleKey, dstRuleKey, resolveBalanceMode,
  type CrossbarExitItem, type DstIpRuleConfig, type DstIpRuleSource, type FlowLane,
  type RedirectHighlightGraph,
} from "./flows-workbench-model.ts";

export type FlowDnsRule = FlowLane["dnsRules"][number];
export type DnsRead = "ready" | "error" | "loading";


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

function laneExits(lane: FlowLane, exits: ReadonlyMap<string, CrossbarExitItem>, defaults: readonly CrossbarExitItem[]) {
  const mode = resolveBalanceMode(lane.flow);
  const allocations = computeExitAllocations(lane.targets, mode, exits);
  const active = allocations.filter((exit) => !exit.excluded);
  const effective = lane.state === "default"
    ? defaults.map((exit) => ({ ...exit, failoverRank: null, sharePct: null, weight: null }))
    : active.map((exit) => ({ ...exit, reading: exits.get(exit.exitKey) }));
  return { mode, effective, excluded: allocations.filter((exit) => exit.excluded) };
}

export interface FlowDirectoryContext {
  lanes: readonly FlowLane[];
  shapersRead: boolean;
  names: ReadonlyMap<number, string>;
  references: ReadonlyMap<number, string>;
  graph: RedirectHighlightGraph;
  dnsRead: DnsRead;
  dnsStatusUnavailable: boolean;
  exits: ReadonlyMap<string, CrossbarExitItem>;
  defaultExits: readonly CrossbarExitItem[];
  routingRead: boolean;
}

// IDs remain the stored value and a search keyword. Only surface them when
// a name would not uniquely identify the referenced Smart Route.
export function routeReferences(lanes: readonly FlowLane[], names: ReadonlyMap<number, string>) {
  const counts = new Map<string, number>();
  const key = (name: string) => name.trim().toLowerCase();
  for (const name of names.values()) counts.set(key(name), (counts.get(key(name)) ?? 0) + 1);
  return new Map(lanes.map(({ flowId, flow }) => {
    const name = names.get(flowId)?.trim();
    const named = flowId === 0 || !!flow?.name?.trim();
    const unique = name && named && counts.get(key(name)) === 1;
    return [flowId, !name ? `#${flowId}` : unique ? name : `${name} #${flowId}`];
  }));
}

export function routeOptions(references: ReadonlyMap<number, string>) {
  return Array.from(references, ([id, label]) => ({ value: String(id), label, searchText: `#${id}` }));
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
  if (source.t === "geo_key") return source.name ? `${source.name}/${source.key}` : source.key;
  if (source.t === "config") return `${source.ip}/${source.prefix}`;
  const protocol = source.protocol && source.protocol !== "any" ? source.protocol.toUpperCase() : anyProtocol;
  const ports = source.start_port === source.end_port ? source.start_port : `${source.start_port}–${source.end_port}`;
  return `${protocol} ${ports}`;
}

function matchSummary(items: string[], empty: string, t: TFunction) {
  const separator = t("networkFlows.ui.separator");
  return {
    text: items.join(separator) || empty,
    preview: items.slice(0, 2).join(separator) || empty,
    remaining: Math.max(0, items.length - 2),
  };
}

export function ipRuleMatch(rule: DstIpRuleConfig, t: TFunction) {
  return matchSummary(rule.source.map((source) => formatIpSource(source, t("networkFlows.dstModal.portAny"))),
    t("networkFlows.lanes.emptySource"), t);
}

export function dnsRuleMatch(rule: FlowDnsRule, t: TFunction) {
  const items = rule.source.map((source) => source.t === "geo_key"
    ? source.name ? `${source.name}/${source.key}` : source.key : source.value);
  return matchSummary(items, t("networkFlows.detail.allDomains"), t);
}

export type RuleTab = "dns" | "destination" | "priority";
export interface RuleScope {
  id: number;
  tab: RuleTab;
  target?: number;
  incoming?: boolean;
  enabled?: boolean;
  candidates?: string[];
}

export function routeRules(lane: FlowLane) {
  return [
    ...lane.dnsRules.map((rule) => ({ kind: "dns" as const, rule, key: dnsFlowRuleKey(rule) })),
    ...lane.destinations.map((rule) => ({ kind: "destination" as const, rule, key: dstRuleKey(rule) })),
  ];
}
export type RouteRule = ReturnType<typeof routeRules>[number];
export type RuleStatus = "" | "enabled" | "disabled";

export function isDefaultDnsRule({ kind, rule }: RouteRule) {
  return kind === "dns" && rule.source.length === 0 && rule.index === 10000;
}

export function matchingRules(lanes: readonly FlowLane[], scope: RuleScope) {
  const unique = new Map(lanes.map((lane) => [lane.flowId, lane]));
  const source = unique.get(scope.id);
  const rules = scope.incoming
    ? [...unique.values()].filter((lane) => lane.flowId !== scope.id).flatMap(routeRules)
    : source ? routeRules(source) : [];
  const target = scope.incoming ? scope.id : scope.target;
  return rules.filter(({ rule, key }) =>
    (target === undefined || (rule.mark.action.t === "redirect" && rule.mark.flow_id === target))
    && (scope.enabled === undefined || scope.enabled === rule.enable)
    && (!scope.candidates || scope.candidates.includes(key))
  ).sort((a, b) => a.rule.index - b.rule.index || tieRank(a) - tieRank(b) || compareRuleIds(a.rule.id, b.rule.id));
}

function tieRank(item: RouteRule) {
  return item.kind === "dns" ? 1 : item.rule.source.some((source) => source.t === "port") ? 0 : 2;
}

export function exitName(exit: CrossbarExitItem) {
  return exit.kind === "interface" ? exit.ifaceName || exit.label : exit.label;
}

export function routeExit(lane: FlowLane, context: FlowDirectoryContext, t: TFunction) {
  const { effective, mode } = laneExits(lane, context.exits, context.defaultExits);
  const exits = effective.flatMap(({ exitKey }) => context.exits.get(exitKey) ?? []);
  const first = exits[0];
  const label = !first ? t(lane.state === "default" ? context.routingRead ? "networkFlows.ui.noDefault" : "networkFlows.ui.unread"
    : lane.flow ? "networkFlows.workbench.noExits" : "networkFlows.inspector.unconfigured")
    : exits.length === 1 ? exitName(first)
    : lane.state === "default" ? exits.map(exitName).join(" · ")
    : t("networkFlows.ui.multi", { count: exits.length, mode: flowBalanceLabel(mode, t) });
  const families = ["ipv4Route", "ipv6Route"] as const;
  const readings = exits.flatMap((exit) => families.map((key) => exit[key]));
  const family = families.find((key) => exits.some((exit) =>
    exit[key].state === "observed" && exit[key].health === "unhealthy"));
  const absent = families.find((key) => exits.length && exits.every((exit) => exit[key].state === "not_observed"));
  const status = lane.state === "blocked" ? t("networkFlows.ui.blocked")
    : !context.routingRead ? t("networkFlows.ui.unread")
    : family ? t("networkFlows.ui.failure", { family: family === "ipv4Route" ? "IPv4" : "IPv6" })
    : !first ? t(lane.state === "default" ? "networkFlows.ui.noDefault" : "networkFlows.ui.noRoute")
    : exits.some((exit) => families.some((key) => exit[key].state === "missing")) ? t("networkFlows.ui.unread")
    : exits.every((exit) => families.every((key) => exit[key].state === "not_observed")) ? t("networkFlows.ui.noRoute")
    : absent ? t("networkFlows.ui.onlyRoute", { family: absent === "ipv4Route" ? "IPv6" : "IPv4" })
    : exits.every((exit) => families.every((key) => exit[key].state === "observed"))
      ? t("networkFlows.detail.route.observed")
      : t("networkFlows.ui.partial");
  const healthy = context.routingRead && exits.length > 0 && exits.length === effective.length
    && readings.every((route) => route.state === "observed" && route.health === "healthy");
  return { label, status, exits, healthy, fault: Boolean(family) };
}

export function redirectTarget(id: number, context: FlowDirectoryContext, t: TFunction) {
  const lane = context.lanes.find((item) => item.flowId === id);
  const route = context.references.get(id) ?? `#${id}`;
  if (!lane || (id && !lane.flow)) return { route, name: "", multiple: false };
  if (lane.state === "disabled") return { route, name: t("networkFlows.detail.disabled"), multiple: false, disabled: true };
  const { effective, mode } = laneExits(lane, context.exits, context.defaultExits);
  const multiple = effective.length > 1 && !!lane.flow;
  const name = multiple ? flowBalanceLabel(mode, t) : routeExit(lane, context, t).label;
  return { route, name, multiple };
}

export function redirectLabel(id: number, context: FlowDirectoryContext, t: TFunction, compact = false) {
  const { route, name, multiple, disabled } = redirectTarget(id, context, t);
  if (!name) return route;
  if (compact || disabled) return `${route} · ${name}`;
  return t(multiple ? "networkFlows.ui.targets" : "networkFlows.ui.target", { route, name });
}
