import type { buildDomainChains, GatewayRuleConfig, GatewayUpstreamConfig } from "../../../lib/domain/domains.ts";
import type { ConfigEdit } from "../../../lib/domain/policy.ts";

export type GatewayBundle = ReturnType<typeof buildDomainChains>;
export type GatewaySummary = NonNullable<GatewayBundle["gateway"]>;
export type GatewayRule = GatewaySummary["rules"][number];
type GatewayTarget = GatewayRule["targets"][number];
export type GatewayCertificate = GatewayBundle["certificates"][number];
export type GatewayMode = "host" | "sni_proxy";

export function supportsGateway(capabilities: readonly string[] | null | undefined) {
  return capabilities?.includes("gateway") === true;
}

export function isGatewayRuleEditable(rule: { type: GatewayRule["type"] }) {
  return rule.type !== "legacy_path_prefix";
}

export function toggleGatewayExpansion(expanded: ReadonlySet<string>, id: string) {
  const next = new Set(expanded);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return next;
}

export function targetAddress({ address, port }: GatewayTarget) {
  return address.includes(":") && !address.startsWith("[") ? `[${address}]:${port}` : `${address}:${port}`;
}

export function matchesGatewayRule(rule: GatewayRule, search: string) {
  const query = search.trim().toLowerCase();
  return !query || [
    rule.name, ...rule.domains, rule.legacyPrefix, ...rule.paths,
    ...rule.targets.map(targetAddress),
    ...rule.pathGroups.flatMap((group) => group.targets.map(targetAddress)),
  ].some((value) => value?.toLowerCase().includes(query));
}

export function readGatewayScope(params: URLSearchParams) {
  return {
    host: params.get("host")?.trim().toLowerCase().replace(/\.+$/, "") || null,
    ruleId: params.get("rule")?.trim() || null,
  };
}

export function matchesGatewayScope(rule: Pick<GatewayRule, "id" | "domains">, scope: ReturnType<typeof readGatewayScope>) {
  const { host, ruleId } = scope;
  return (!ruleId || rule.id === ruleId) && (!host || rule.domains.some((domain) => {
    const pattern = domain.toLowerCase().replace(/\.+$/, "");
    return pattern === host || (pattern.startsWith("*.") && host.endsWith(pattern.slice(1))
      && host.length > pattern.length - 1);
  }));
}

export function gatewayCertificateIndex(chains: GatewayBundle["chains"]) {
  return new Map(chains.map(({ domain, certificates }) => {
    const matching = certificates.filter((cert) => cert.forGateway);
    matching.sort((a, b) => Number(b.status === "valid") - Number(a.status === "valid")
      || (b.daysLeft ?? -Infinity) - (a.daysLeft ?? -Infinity));
    return [domain, matching[0] ?? null];
  }));
}

export const defaultHealthCheck: NonNullable<GatewayUpstreamConfig["health_check"]> = {
  interval_secs: 10, timeout_secs: 3, unhealthy_threshold: 3, healthy_threshold: 2,
};

export function newGatewayTarget(): GatewayUpstreamConfig["targets"][number] {
  return { address: "", port: 80, weight: 1, tls: false };
}

export function newGatewayRule(): GatewayRuleConfig {
  return {
    name: "", domains: [], enable: true, match_rule: { t: "host" },
    upstream: { targets: [newGatewayTarget()] },
  };
}

export function duplicateGatewayRule(source: GatewayRuleConfig, name: string): GatewayRuleConfig {
  return { ...source, name, domains: [], enable: false };
}

// Edited arrays contain the actual full objects from the detail response. Never rebuild them from ledger summaries.
export function gatewayRuleEdit(
  original: GatewayRuleConfig | null, draft: GatewayRuleConfig, mode: GatewayMode,
): ConfigEdit<GatewayRuleConfig> {
  const config: GatewayRuleConfig = {
    ...draft,
    match_rule: mode === "host"
      ? draft.match_rule.t === "host" ? draft.match_rule : { t: "host" }
      : { t: "sni_proxy" },
    upstream: mode === "sni_proxy" && draft.match_rule.t !== "sni_proxy"
      ? { ...draft.upstream, request_headers: [], client_ip_headers: "none" }
      : draft.upstream,
  };
  return original ? [original, config] : [null, config];
}
