import type {
  DNSRedirectRule, DNSRuleConfig, DnsServiceStatus, DnsUpstreamConfig, DynamicDnsRedirectBatch, FlowDnsStatus,
} from "@landscape-router/types/api/schemas/index.ts";
import { z } from "zod";
import {
  byFlowIndex, type ConfigEdit, domainPattern, flowId, geoReference, indexedRule, ipAddress, portNumber, prepareConfig,
} from "./policy.ts";
import { describeDnsUpstream } from "./trace.ts";

interface DnsReadings {
  upstreams: DnsUpstreamConfig[];
  rules: DNSRuleConfig[];
  redirects: DNSRedirectRule[];
  dynamic: DynamicDnsRedirectBatch[] | null;
  service: DnsServiceStatus | null;
  flowStatuses: FlowDnsStatus[] | null;
}

function redirectAnswer({ answer_mode, result_info, block_metadata_queries }: Pick<DNSRedirectRule,
  "answer_mode" | "result_info" | "block_metadata_queries">) {
  return {
    blocked: answer_mode === "static_ips" && result_info.length === 0,
    local: answer_mode === "all_local_ips", blockMetadata: block_metadata_queries ?? true,
  };
}

export function buildDnsConfigBundle(input: DnsReadings) {
  const upstreams = input.upstreams.map((config) => ({ config, ...describeDnsUpstream(config) }));
  const byId = new Map(upstreams.map((item) => [item.config.id, item]));
  const rules = [...input.rules].sort(byFlowIndex).map((config) => ({
    config, flowId: config.flow_id, index: config.index,
    matchesAll: !config.source.length, upstream: byId.get(config.upstream_id) ?? null,
  }));
  const redirects = input.redirects.map((config) => ({
    config, global: !config.apply_flows.length, ...redirectAnswer(config),
  }));
  const dynamic = input.dynamic?.map(({ source_id, scope, records }) => ({
    sourceId: source_id, flowId: scope === "global" ? null : scope.flow,
    records: records.map((record) => ({ record, ...redirectAnswer(record) })),
  })) ?? null;
  return { upstreams, rules, redirects, dynamic, service: input.service, flowStatuses: input.flowStatuses };
}

const serverName = z.string().trim().min(1).regex(/^[^\s/:]+$/);
const upstreamSchema = z.object({
  ips: z.array(ipAddress).min(1), port: portNumber.nullish(), remark: z.string(),
  mode: z.discriminatedUnion("t", [
    z.object({ t: z.literal("plaintext") }),
    z.object({ t: z.literal("tls"), domain: serverName }),
    z.object({ t: z.literal("quic"), domain: serverName }),
    z.object({
      t: z.literal("https"), domain: serverName,
      http_endpoint: z.string().refine((path) => !path || path.startsWith("/")).nullish(),
    }),
  ]),
  bind_config: z.object({ bind_addr4: z.ipv4().nullish(), bind_addr6: z.ipv6().nullish() }).optional(),
});

const sources = z.array(z.discriminatedUnion("t", [
  geoReference.extend({ t: z.literal("geo_key") }), domainPattern.extend({ t: z.literal("config") }),
]));
const ruleSchema = z.object({
  ...indexedRule, name: z.string(), upstream_id: z.guid(), source: sources,
  filter: z.enum(["unfilter", "only_ipv4", "only_ipv6"]),
});
const redirectSchema = z.object({
  enable: z.boolean(), remark: z.string(), apply_flows: z.array(flowId), match_rules: sources,
  answer_mode: z.enum(["static_ips", "all_local_ips"]), result_info: z.array(ipAddress),
  block_metadata_queries: z.boolean().optional(),
});

export const prepareDnsUpstream = (...edit: ConfigEdit<DnsUpstreamConfig>) =>
  prepareConfig<DnsUpstreamConfig>(edit, upstreamSchema);

export const prepareDnsRule = (...edit: ConfigEdit<DNSRuleConfig>) =>
  prepareConfig<DNSRuleConfig>(edit, ruleSchema, (rule, original) =>
    original && rule.flow_id !== original.flow_id ? ["dns_rule.cannot_change_flow"] : []);

export const prepareDnsRedirect = (...edit: ConfigEdit<DNSRedirectRule>) =>
  prepareConfig<DNSRedirectRule>(edit, redirectSchema, (rule) =>
    rule.enable && !rule.match_rules.length ? ["match_rules"] : []);
