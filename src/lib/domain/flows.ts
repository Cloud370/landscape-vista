import type {
  ApiFlowConfig, DNSRuleConfig, FlowDnsStatus, RouteStatusView, WanIpRuleConfig, WanLinkShaperConfig,
} from "@landscape-router/types/api/schemas/index.ts";
import { z } from "zod";
import {
  byFlowIndex, type ConfigEdit, flowId, geoReference, indexedRule, ipAddress, ipNetwork, portNumber, PORT_RULE_PRIORITY_MAX, prepareConfig,
} from "./policy.ts";

interface FlowReadings {
  flows: ApiFlowConfig[];
  destinations: WanIpRuleConfig[];
  shapers: WanLinkShaperConfig[] | null;
  routing: RouteStatusView | null;
}

export interface FlowDnsReadings {
  rules: readonly DNSRuleConfig[] | null;
  flowStatuses: readonly FlowDnsStatus[] | null;
}

function groupFlowRules<T extends { flow_id: number; index: number }>(rules: readonly T[]) {
  const grouped = new Map<number, T[]>();
  for (const rule of [...rules].sort(byFlowIndex)) {
    const lane = grouped.get(rule.flow_id);
    if (lane) lane.push(rule);
    else grouped.set(rule.flow_id, [rule]);
  }
  return grouped;
}

export function buildFlowsBundle(
  { flows, destinations, shapers, routing }: FlowReadings,
  dns?: FlowDnsReadings,
) {
  const byLink = new Map(shapers?.map((shaper) => [shaper.link_id, shaper]));
  const ipRules = groupFlowRules(destinations);
  const dnsRules = groupFlowRules(dns?.rules ?? []);
  const dnsStatuses = new Map(dns?.flowStatuses?.map((status) => [status.flow_id, status]));
  const configs = new Map<number, ApiFlowConfig[]>();
  for (const flow of flows) {
    const existing = configs.get(flow.flow_id);
    if (existing) existing.push(flow);
    else configs.set(flow.flow_id, [flow]);
  }
  const ids = new Set([0, ...configs.keys(), ...ipRules.keys(), ...dnsRules.keys(), ...dnsStatuses.keys()]);
  for (const rule of [...destinations, ...(dns?.rules ?? [])]) {
    if (rule.mark.action.t === "redirect") ids.add(rule.mark.flow_id);
  }

  // Keep each existing configuration addressable by UUID, including duplicate flow IDs.
  const rows = [...ids].sort((a, b) => a - b)
    .flatMap((id) => (configs.get(id) ?? [null]).map((flow) => ({ id, flow })));
  const lanes = rows.map(({ id, flow }) => {
    const rules = ipRules.get(id) ?? [];
    const dns = dnsRules.get(id) ?? [];
    const dnsStatus = dnsStatuses.get(id) ?? null;
    const targets = flow?.flow_targets.map(({ target, weight }) => ({
      target, weight: weight ?? 1,
      shaper: target.t === "interface" ? byLink.get(target.link_id) ?? null : null,
    })) ?? null;
    const state = id === 0 ? "default"
      : !flow ? (rules.length || dns.length || dnsStatus ? "rules_only" : "referenced_only")
        : !flow.enable ? "disabled"
          : targets?.some(({ weight }) => weight > 0) ? "configured" : "blocked";
    return {
      flowId: id, state, flow, matches: flow?.flow_match_rules ?? [], targets, destinations: rules,
      dnsRules: dns, dnsStatus,
    } as const;
  });
  return { lanes, shapers, routing };
}

export function withFlowDns(bundle: ReturnType<typeof buildFlowsBundle>, dns: FlowDnsReadings) {
  const destinationsById = new Map(bundle.lanes.map(({ flowId, destinations }) => [flowId, destinations]));
  return buildFlowsBundle({
    flows: bundle.lanes.flatMap(({ flow }) => flow ? [flow] : []),
    destinations: [...destinationsById.values()].flat(),
    shapers: bundle.shapers,
    routing: bundle.routing,
  }, dns);
}

const entryMode = z.discriminatedUnion("t", [
  z.object({ t: z.literal("mac"), mac_addr: z.mac() }),
  z.object({ t: z.literal("device"), device_id: z.guid() }),
  z.object({ t: z.literal("ip"), ip: ipAddress, prefix_len: z.uint32() }),
]);
const flowSchema = z.object({
  flow_id: flowId.min(1), enable: z.boolean(), remark: z.string(),
  flow_match_rules: z.array(z.object({ mode: entryMode, qos: z.uint32().nullish() })),
  flow_targets: z.array(z.object({
    weight: z.uint32().optional(),
    target: z.discriminatedUnion("t", [
      z.object({ t: z.literal("interface"), link_id: z.guid() }),
      z.object({ t: z.literal("netns"), container_name: z.string().trim().min(1) }),
    ]),
  })).max(16),
  balance_mode: z.object({ t: z.enum(["dst_ip", "five_tuple", "failover"]) }).optional(),
});

export function prepareFlowRule(...edit: ConfigEdit<ApiFlowConfig>) {
  return prepareConfig<ApiFlowConfig>(edit, flowSchema, ({ flow_id, flow_targets, flow_match_rules }, original) => {
    const issues: string[] = [];
    if (original && flow_id !== original.flow_id) issues.push("flow_id");
    if (flow_targets.length && flow_targets.every((exit) => exit.weight === 0)) issues.push("flow_targets.weight");
    const seen = new Set<string>();
    for (const { mode } of flow_match_rules) {
      if (mode.t === "ip" && mode.prefix_len > (mode.ip.includes(":") ? 128 : 32)) issues.push("flow_match_rules.prefix_len");
      const key = mode.t === "mac" ? mode.mac_addr.toLowerCase()
        : mode.t === "device" ? mode.device_id.toLowerCase() : `${mode.ip}/${mode.prefix_len}`;
      if (seen.has(key)) issues.push("flow_match_rules.duplicate");
      seen.add(key);
    }
    return issues;
  });
}

export function makeDstGeoSource(name: string, key: string) {
  return { t: "geo_key" as const, name, key, inverse: false, attribute_key: null };
}

const destinationSchema = z.object({
  ...indexedRule, remark: z.string(), override_dns: z.boolean(),
  source: z.array(z.discriminatedUnion("t", [
    geoReference.extend({ t: z.literal("geo_key") }),
    ipNetwork.safeExtend({ t: z.literal("config") }),
    z.object({
      t: z.literal("port"), protocol: z.enum(["tcp", "udp", "any"]).optional(), start_port: portNumber, end_port: portNumber,
    }),
  ])),
});

export const FLOW_PORT_LIMIT = 32;

export function countFlowPorts(
  rules: readonly Pick<WanIpRuleConfig, "enable" | "source">[],
): number {
  const tuples = new Set<string>();
  for (const rule of rules) {
    if (!rule.enable) continue;
    for (const source of rule.source) {
      if (source.t === "port") {
        tuples.add(`${source.protocol ?? "any"}/${source.start_port}/${source.end_port}`);
      }
    }
  }
  return tuples.size;
}

export function prepareDstIpRule(...edit: ConfigEdit<WanIpRuleConfig>) {
  return prepareConfig<WanIpRuleConfig>(edit, destinationSchema, (rule, original) => {
    const issues: string[] = [];
    if (original && rule.flow_id !== original.flow_id) issues.push("dst_ip_rule.cannot_change_flow");
    const hasPorts = rule.source.some((source) => source.t === "port");
    rule.source.forEach((source, index) => {
      if (source.t === "geo_key") {
        if (source.inverse === true) issues.push(`source.${index}.inverse`);
        if (source.attribute_key != null) issues.push(`source.${index}.attribute_key`);
      } else if (source.t === "port" && source.start_port > source.end_port) {
        issues.push("source.port_range");
      }
    });
    if (hasPorts && rule.index > PORT_RULE_PRIORITY_MAX) issues.push("index");
    if (countFlowPorts([rule]) > FLOW_PORT_LIMIT) issues.push("source.port_limit");
    return issues;
  });
}

// 0.29 exposes a per-link CAKE egress queue only. Ingress cannot be configured.
const shaperSchema = z.object({
  link_id: z.guid(), enable: z.boolean().optional(), egress_kbps: z.uint32().optional(),
  diffserv: z.enum(["diffserv4", "best_effort"]).optional(),
  overhead: z.int().min(-64).max(256).nullish(), mpu: z.int().min(0).max(256).nullish(),
  ack_filter: z.boolean().optional(), wash: z.boolean().optional(),
});

export function prepareWanShaper(...edit: ConfigEdit<WanLinkShaperConfig>) {
  return prepareConfig<WanLinkShaperConfig>(edit, shaperSchema, (data) => {
    const issues: string[] = [];
    if (data.enable && (!data.egress_kbps || data.egress_kbps > 10_000_000)) issues.push("egress_kbps");
    if ("ingress_kbps" in edit[1]) issues.push("unsupported_ingress");
    return issues;
  });
}
