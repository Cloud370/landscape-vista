import type {
  ApiFlowConfig, ApiWeightedFlowTarget, CheckChainDnsResult, DNSRuleConfig, DnsUpstreamConfig, FlowMark, LandscapeDnsRecordType,
} from "@landscape-router/types/api/schemas/index.ts";
import { extractFlowExits } from "./flow-identity.ts";
import { normalizeDomainInput, type OverviewSnapshot, type WanLinkSummary } from "./overview.ts";

export interface LoggedDnsQuery {
  domain: string;
  recordType: string;
  flowId: number;
  client: string;
}

interface DeviceFlowMatch {
  effective_flow_id_v4: number;
  effective_flow_id_v6: number;
}

export function resolveTraceQuery(queryType = "A", explicitFlowId?: number, device?: DeviceFlowMatch | null) {
  const type = queryType.trim().toUpperCase();
  const recordType: LandscapeDnsRecordType | null = type === "A" || type === "AAAA" || type === "HTTPS" ? type : null;
  const deviceFlowId = recordType === "AAAA" ? device?.effective_flow_id_v6 : device?.effective_flow_id_v4;
  return { recordType, flowId: explicitFlowId ?? deviceFlowId ?? 0 };
}

interface TraceSource {
  check: CheckChainDnsResult;
  ruleLabel: string | null;
  upstream: { protocol: string; address: string | string[]; port: number } | null;
  mark: Pick<FlowMark, "action" | "flow_id"> | null;
  flowName: string | null;
  targets?: ApiWeightedFlowTarget[] | null;
}

// A DNS check identifies a rule, not the eventual packet path. An explicit empty
// target list blocks traffic. Missing configuration provides no such evidence.
export function mapTracePolicy({ check, ruleLabel, upstream, mark, flowName, targets }: TraceSource) {
  const action = mark?.action.t;
  const addresses = upstream ? [upstream.address].flat().map((host) =>
    `${host.includes(":") ? `[${host}]` : host}:${upstream.port}`) : [];
  const activeExits = extractFlowExits(targets) ?? [];
  return {
    ruleId: check.rule_id ?? null,
    rule: ruleLabel,
    filter: check.rule_filter ?? null,
    queryFiltered: check.query_filtered ?? false,
    redirect: check.dynamic_redirect_source ?? check.redirect_id ?? null,
    upstream: upstream && addresses.length ? `${upstream.protocol} ${addresses.join(", ")}` : null,
    records: check.records ?? [],
    cached: check.cache_records ?? [],
    cacheHit: check.cache_records != null,
    action,
    flowId: action === "redirect" ? mark?.flow_id : undefined,
    flowName,
    blocked: action === "drop" || (targets != null && activeExits.length === 0),
    exits: activeExits,
  };
}

export type TracePolicy = ReturnType<typeof mapTracePolicy> & { domains: string[] };

type TraceLink = Pick<WanLinkSummary, "id" | "name" | "ifaceName" | "defaultRoute">;

function traceResult(domain: string, policy: ReturnType<typeof mapTracePolicy> | null, wanLinks: TraceLink[]) {
  const exits = policy?.exits.map(({ kind, id }) => {
    const link = kind === "interface" ? wanLinks.find((wan) => wan.id === id) : undefined;
    return { kind, label: link ? `${link.name} · ${link.ifaceName}` : id };
  }) ?? [];
  return { domain, policy, exits };
}

export function describeDnsUpstream(config: DnsUpstreamConfig) {
  const { mode, port, ips } = config;
  const [protocol, defaultPort] = ({
    plaintext: ["UDP/TCP", 53], tls: ["DoT", 853], https: ["DoH", 443], quic: ["DoQ", 853],
  } as const)[mode.t];
  const address = mode.t === "plaintext" || !mode.domain ? ips : mode.domain;
  return { protocol, address, port: port ?? defaultPort };
}

function labelForRule(check: CheckChainDnsResult, rule?: DNSRuleConfig) {
  if (!rule) return check.rule_id ?? null;
  const name = rule.name.trim();
  if (name) return name;
  const [source] = rule.source;
  // An intentionally empty source matches all domains, even with an unnamed rule.
  if (!source) return null;
  return rule.source.length === 1 && source.t === "geo_key" ? source.key : check.rule_id ?? null;
}

interface TraceReadings {
  domain: string;
  flowId: number;
  check: CheckChainDnsResult;
  rules: DNSRuleConfig[] | null;
  upstreams: DnsUpstreamConfig[] | null;
  flows: ApiFlowConfig[] | null;
  wanLinks: TraceLink[];
}

export function mapLiveTrace({ domain, flowId, check, rules, upstreams, flows, wanLinks }: TraceReadings) {
  const redirect = check.dynamic_redirect_source ?? check.redirect_id;
  // A stopped DNS service or absent flow also returns a successful, empty check.
  if (!redirect && !check.rule_id && !check.records && !check.cache_records && !check.query_filtered) {
    return traceResult(domain, null, wanLinks);
  }
  const rule = !redirect && check.rule_id
    ? rules?.find((r) => r.enable && r.id === check.rule_id && r.flow_id === flowId) : undefined;
  const upstream = rule && upstreams?.find(({ id }) => id === rule.upstream_id);
  const mark = rule?.mark;
  const action = mark?.action.t;
  const targetId = action === "redirect" ? mark?.flow_id
    : action === "direct" ? 0 : action === "keep_going" ? flowId : undefined;
  const flow = flows?.find((f) => f.enable && f.flow_id === targetId);
  // Flow 0 is implicit in Landscape. Its WAN candidates come from default routes.
  let targets = flow?.flow_targets;
  if (targetId === 0 && !flow) {
    const defaults = wanLinks.filter((wan) => wan.defaultRoute);
    if (defaults.length) targets = defaults.map(({ id }) => ({ target: { t: "interface", link_id: id } }));
  }
  const policy = mapTracePolicy({
    check: { ...check, rule_filter: check.rule_filter ?? rule?.filter },
    ruleLabel: labelForRule(check, rule), upstream: upstream ? describeDnsUpstream(upstream) : null, mark: mark ?? null,
    flowName: flow?.name?.trim() || null, targets,
  });
  return traceResult(domain, policy, wanLinks);
}

export function resolveDomainTrace(raw: string, snapshot: OverviewSnapshot) {
  const domain = normalizeDomainInput(raw);
  const { tracePolicies, wanLinks } = snapshot;
  const policy = tracePolicies.find(({ domains }) =>
    domains.some((suffix) => domain === suffix || domain.endsWith(`.${suffix}`)),
  ) ?? tracePolicies.find(({ domains }) => domains.length === 0);
  return traceResult(domain, policy ?? null, wanLinks);
}
