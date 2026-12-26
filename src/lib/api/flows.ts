import { getDnsRules } from "@landscape-router/types/api/dns-rules/dns-rules.ts";
import {
  addDstIpRules, addManyDstIpRules, delDstIpRule, getDstIpRules, getFlowDstIpRules, modifyDstIpRules,
} from "@landscape-router/types/api/destination-ip-rules/destination-ip-rules.ts";
import { addFlowRule, delFlowRule, getFlowRules, updateFlowRule } from "@landscape-router/types/api/flow-rules/flow-rules.ts";
import { getRoutingStatus, resetCache, traceFlowMatch, traceVerdict } from "@landscape-router/types/api/route/route.ts";
import type { ApiFlowConfig, FlowMatchRequest, FlowVerdictRequest, WanIpRuleConfig, WanLinkShaperConfig } from "@landscape-router/types/api/schemas/index.ts";
import {
  createWanShaper, deleteWanShaper as removeWanShaper, listWanShapers, updateWanShaper,
} from "@landscape-router/types/api/wan-shaper/wan-shaper.ts";
import { buildFlowsBundle, prepareDstIpRule, prepareFlowRule, prepareWanShaper } from "../domain/flows.ts";
import type { ConfigEdit } from "../domain/policy.ts";
import { invalidationKeys } from "../query-keys.ts";
import { optionalReading } from "./client.ts";
import { executeOptimisticWrite, importConfigs, saveConfig } from "./concurrency.ts";

const keys = invalidationKeys.flows;

export async function fetchFlowsBundle(signal?: AbortSignal) {
  const options = { signal };
  const [flows, destinations, shapers, routing] = await Promise.all([
    getFlowRules(options), getDstIpRules(options),
    optionalReading(listWanShapers(options), signal), optionalReading(getRoutingStatus(options), signal),
  ]);
  signal?.throwIfAborted();
  return buildFlowsBundle({ flows, destinations, shapers, routing });
}

export const saveFlowRule = (...edit: ConfigEdit<ApiFlowConfig>) =>
  saveConfig(prepareFlowRule(...edit), addFlowRule, updateFlowRule, keys);
export async function fetchFlowDeleteCounts(flowId: number) {
  const [dns, destinations] = await Promise.all([getDnsRules(), getFlowDstIpRules(flowId)]);
  return { dns: dns.filter((rule) => rule.flow_id === flowId).length, destinations: destinations.length };
}

export const deleteFlowRule = (id: string) => executeOptimisticWrite(() => delFlowRule(id), keys);

export const fetchFlowDstIpRules = (flowId: number, signal?: AbortSignal) => getFlowDstIpRules(flowId, { signal });
export const saveDstIpRule = (...edit: ConfigEdit<WanIpRuleConfig>) =>
  saveConfig(prepareDstIpRule(...edit), addDstIpRules, modifyDstIpRules, keys);
export const importDstIpRules = (rules: WanIpRuleConfig[]) => importConfigs(rules, prepareDstIpRule, addManyDstIpRules, keys);
export const deleteDstIpRule = (id: string) => executeOptimisticWrite(() => delDstIpRule(id), keys);

export const saveWanShaper = (...edit: ConfigEdit<WanLinkShaperConfig>) =>
  saveConfig(prepareWanShaper(...edit), createWanShaper, updateWanShaper, keys);
export const deleteWanShaper = (id: string) => executeOptimisticWrite(() => removeWanShaper(id), keys);

export const traceFlowEntryMatch = (request: FlowMatchRequest, signal?: AbortSignal) => traceFlowMatch(request, { signal });
export const traceFlowVerdict = (request: FlowVerdictRequest, signal?: AbortSignal) => traceVerdict(request, { signal });
export const resetRouteCache = () => executeOptimisticWrite(() => resetCache(), keys);
