import { getDnsRules } from "@landscape-router/types/api/dns-rules/dns-rules.ts";
import { checkDomain } from "@landscape-router/types/api/dns-service/dns-service.ts";
import { getDnsUpstreams } from "@landscape-router/types/api/dns-upstreams/dns-upstreams.ts";
import { getFlowRules } from "@landscape-router/types/api/flow-rules/flow-rules.ts";
import { traceFlowMatch } from "@landscape-router/types/api/route/route.ts";
import type { TopDeviceSummary, WanLinkSummary } from "@/lib/domain/overview";
import { mapLiveTrace } from "../domain/trace.ts";
import { optionalReading } from "./client.ts";

export async function fetchDomainTrace(
  domain: string, wanLinks: WanLinkSummary[], signal: AbortSignal,
  device?: TopDeviceSummary | null, flowId = 0,
) {
  const options = { signal };
  if (device) {
    const match = await traceFlowMatch({
      src_ipv4: device.ip ?? undefined, src_ipv6: device.ipv6 ?? undefined, src_mac: device.mac,
    }, options);
    flowId = match.effective_flow_id_v4;
  }
  const [check, rules, upstreams, flows] = await Promise.all([
    checkDomain({ domain, flow_id: flowId, record_type: "A", apply_filter: true }, options),
    optionalReading(getDnsRules(options), signal),
    optionalReading(getDnsUpstreams(options), signal),
    optionalReading(getFlowRules(options), signal),
  ]);
  return mapLiveTrace({ domain, flowId, check, rules, upstreams, flows, wanLinks });
}
