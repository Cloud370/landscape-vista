import type { ApiWeightedFlowTarget } from "@landscape-router/types/api/schemas/apiWeightedFlowTarget.ts";
import type { CheckChainDnsResult } from "@landscape-router/types/api/schemas/checkChainDnsResult.ts";
import type { FlowMark } from "@landscape-router/types/api/schemas/flowMark.ts";
import { normalizeDomainInput, type OverviewSnapshot } from "./overview";

interface TraceSource {
  check: CheckChainDnsResult;
  geoKey: string | null;
  upstream: { protocol: string; address: string; port: number } | null;
  mark: Pick<FlowMark, "action" | "flow_id"> | null;
  flowName: string | null;
  targets?: ApiWeightedFlowTarget[] | null;
}

// The DNS check does not prove which exit carried a packet. Join its rule to the
// upstream, mark and configured targets. An absent configuration is not a block.
export function mapTracePolicy({ check, geoKey, upstream, mark, flowName, targets }: TraceSource) {
  const host = upstream?.address;
  const authority = host?.includes(":") ? `[${host}]` : host;
  const action = mark?.action.t;
  return {
    rule: geoKey ?? check.rule_id ?? null,
    filter: check.rule_filter ?? null,
    queryFiltered: check.query_filtered ?? false,
    redirect: check.dynamic_redirect_source ?? check.redirect_id ?? null,
    upstream: upstream ? `${upstream.protocol} ${authority}:${upstream.port}` : null,
    records: check.records ?? [],
    cached: check.cache_records ?? [],
    action,
    flowId: action === "redirect" ? mark?.flow_id : undefined,
    flowName,
    blocked: action === "drop" || targets?.length === 0,
    exits: targets?.map(({ target }) => target.t === "interface"
      ? { kind: target.t, id: target.link_id }
      : { kind: target.t, id: target.container_name }) ?? [],
  };
}

export type TracePolicy = ReturnType<typeof mapTracePolicy> & { domains: string[] };

export function resolveDomainTrace(raw: string, snapshot: OverviewSnapshot) {
  const domain = normalizeDomainInput(raw);
  const { tracePolicies, wanLinks } = snapshot;
  const policy = tracePolicies.find(({ domains }) =>
    domains.some((suffix) => domain === suffix || domain.endsWith(`.${suffix}`)),
  ) ?? tracePolicies.find(({ domains }) => domains.length === 0);
  if (!policy) return { domain, policy: null, exits: [] };

  const exits = policy.exits.map(({ kind, id }) => {
    const link = kind === "interface" ? wanLinks.find((wan) => wan.id === id) : undefined;
    return { kind, label: link ? `${link.name} · ${link.ifaceName}` : id };
  });
  return { domain, policy, exits };
}
