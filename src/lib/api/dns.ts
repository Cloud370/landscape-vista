import {
  addDnsRedirects, addManyDnsRedirects, delDnsRedirects, getDnsRedirects, getDynamicDnsRedirects, updateDnsRedirect,
} from "@landscape-router/types/api/dns-redirects/dns-redirects.ts";
import {
  addDnsRules, addManyDnsRules, delDnsRules, getDnsRules, updateDnsRule,
} from "@landscape-router/types/api/dns-rules/dns-rules.ts";
import {
  getDnsFlowStatuses, getDnsServiceStatus, invalidateDomainCache, refreshDomainCache, startDnsService, stopDnsService,
} from "@landscape-router/types/api/dns-service/dns-service.ts";
import {
  addDnsUpstream, addManyDnsUpstreams, delDnsUpstream, getDnsUpstreams, updateDnsUpstream,
} from "@landscape-router/types/api/dns-upstreams/dns-upstreams.ts";
import type {
  DNSRedirectRule, DNSRuleConfig, DnsUpstreamConfig, InvalidateDomainCacheParams, RefreshDomainCacheParams,
} from "@landscape-router/types/api/schemas/index.ts";
import { buildDnsConfigBundle, prepareDnsRedirect, prepareDnsRule, prepareDnsUpstream } from "../domain/dns.ts";
import type { ConfigEdit } from "../domain/policy.ts";
import { invalidationKeys } from "../query-keys.ts";
import { optionalReading } from "./client.ts";
import { executeOptimisticWrite, importConfigs, saveConfig } from "./concurrency.ts";

const keys = invalidationKeys.dns;

export async function fetchFlowDnsReadings(signal?: AbortSignal) {
  const [rules, flowStatuses] = await Promise.all([
    optionalReading(getDnsRules({ signal }), signal), optionalReading(getDnsFlowStatuses({ signal }), signal),
  ]);
  signal?.throwIfAborted();
  return { rules, flowStatuses };
}

export async function fetchDnsConfigBundle(signal?: AbortSignal) {
  const options = { signal };
  const [upstreams, rules, redirects, dynamic, service, flowStatuses] = await Promise.all([
    getDnsUpstreams(options), getDnsRules(options), getDnsRedirects(options),
    // 0.29.2 cannot serialize nonempty DynamicDnsMatch batches. Static rules are independent.
    optionalReading(getDynamicDnsRedirects(options), signal), optionalReading(getDnsServiceStatus(options), signal),
    optionalReading(getDnsFlowStatuses(options), signal),
  ]);
  signal?.throwIfAborted();
  return buildDnsConfigBundle({ upstreams, rules, redirects, dynamic, service, flowStatuses });
}

export const saveDnsUpstream = (...edit: ConfigEdit<DnsUpstreamConfig>) =>
  saveConfig(prepareDnsUpstream(...edit), addDnsUpstream, updateDnsUpstream, keys);
export const importDnsUpstreams = (rows: DnsUpstreamConfig[]) =>
  importConfigs(rows, prepareDnsUpstream, addManyDnsUpstreams, keys);
export const deleteDnsUpstream = (id: string) => executeOptimisticWrite(() => delDnsUpstream(id), keys);

export const saveDnsRule = (...edit: ConfigEdit<DNSRuleConfig>) =>
  saveConfig(prepareDnsRule(...edit), addDnsRules, updateDnsRule, keys);
export const importDnsRules = (rows: DNSRuleConfig[]) => importConfigs(rows, prepareDnsRule, addManyDnsRules, keys);
export const deleteDnsRule = (id: string) => executeOptimisticWrite(() => delDnsRules(id), keys);

export const saveDnsRedirect = (...edit: ConfigEdit<DNSRedirectRule>) =>
  saveConfig(prepareDnsRedirect(...edit), addDnsRedirects, updateDnsRedirect, keys);
export const importDnsRedirects = (rows: DNSRedirectRule[]) =>
  importConfigs(rows, prepareDnsRedirect, addManyDnsRedirects, keys);
export const deleteDnsRedirect = (id: string) => executeOptimisticWrite(() => delDnsRedirects(id), keys);

export const startDns = () => executeOptimisticWrite(() => startDnsService(), keys);
export const stopDns = () => executeOptimisticWrite(() => stopDnsService(), keys);
export const invalidateDnsCache = (params: InvalidateDomainCacheParams) =>
  executeOptimisticWrite(() => invalidateDomainCache(params), keys);
export const refreshDnsCache = (params: RefreshDomainCacheParams) =>
  executeOptimisticWrite(() => refreshDomainCache(params), keys);
