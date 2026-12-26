import { getDnsRules } from "@landscape-router/types/api/dns-rules/dns-rules.ts";
import { checkDomain } from "@landscape-router/types/api/dns-service/dns-service.ts";
import { getDnsUpstreams } from "@landscape-router/types/api/dns-upstreams/dns-upstreams.ts";
import { getFlowRules } from "@landscape-router/types/api/flow-rules/flow-rules.ts";
import type { CheckDomainParams } from "@landscape-router/types/api/schemas/index.ts";
import type { WanLinkSummary } from "@/lib/domain/overview";
import { mapLiveTrace } from "../domain/trace.ts";
import { optionalReading } from "./client.ts";

export async function fetchDomainTrace(
  domain: string, wanLinks: WanLinkSummary[], signal: AbortSignal,
  flowId = 0, recordType: CheckDomainParams["record_type"] = "A",
) {
  const options = { signal };
  const [check, rules, upstreams, flows] = await Promise.all([
    checkDomain({ domain, flow_id: flowId, record_type: recordType, apply_filter: true }, options),
    optionalReading(getDnsRules(options), signal),
    optionalReading(getDnsUpstreams(options), signal),
    optionalReading(getFlowRules(options), signal),
  ]);
  return mapLiveTrace({ domain, flowId, check, rules, upstreams, flows, wanLinks });
}
