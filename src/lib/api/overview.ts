import { getAllDhcpV4ServiceStatus } from "@landscape-router/types/api/dhcpv4/dhcpv4.ts";
import { getDnsRules } from "@landscape-router/types/api/dns-rules/dns-rules.ts";
import { getDnsServiceStatus } from "@landscape-router/types/api/dns-service/dns-service.ts";
import { getFlowRules } from "@landscape-router/types/api/flow-rules/flow-rules.ts";
import { getIfaces } from "@landscape-router/types/api/interfaces/interfaces.ts";
import { getLanDevices } from "@landscape-router/types/api/lan-devices/lan-devices.ts";
import { getConnectsInfo, getDnsLightweightSummary, getIfaceStats, getMetricStatus } from "@landscape-router/types/api/metric/metric.ts";
import { getRoutingStatus } from "@landscape-router/types/api/route/route.ts";
import { listLanNetworkChoices } from "@landscape-router/types/api/route-lan/route-lan.ts";
import { getMetricConfigFast } from "@landscape-router/types/api/system-config/system-config.ts";
import { getIntervalFetchInfo } from "@landscape-router/types/api/system-info/system-info.ts";
import { getAllWanLinkStatus, getWanLinkRuntimeStatus, listWanLinks } from "@landscape-router/types/api/wan-link/wan-link.ts";
import type { OverviewSnapshot } from "@/lib/domain/overview";
import { mapLiveOverview } from "@/lib/domain/overview-live";
import { hasWanSession } from "@/lib/domain/wan";
import { apiHttp, optionalReading } from "./client";
import { createOverviewSamples } from "./overview-samples";
import { sessionManager } from "./session";

const samples = createOverviewSamples(sessionManager.getGeneration());
if (!__VISTA_MOCK__) {
  sessionManager.subscribe(() => samples.reset(sessionManager.getGeneration()));
}

async function fetchLinks(signal?: AbortSignal) {
  const links = await listWanLinks({ signal });
  signal?.throwIfAborted();
  const runtimes = await Promise.all(links.flatMap((link) => {
    if (!link.id || !hasWanSession(link)) return [];
    const id = link.id;
    return optionalReading(getWanLinkRuntimeStatus(id, { signal }), signal).then((value) => [id, value] as const);
  }));
  return { links, runtimes: Object.fromEntries(runtimes) };
}

export async function fetchOverviewSnapshot(signal?: AbortSignal): Promise<OverviewSnapshot> {
  if (__VISTA_MOCK__) {
    const body = await apiHttp.get<unknown, { data: OverviewSnapshot }>("/api/v1/vista/overview", { signal });
    return body.data;
  }

  const generation = sessionManager.getGeneration();
  const options = { signal };
  const optional = <T>(request: Promise<T>) => optionalReading(request, signal);
  const [
    system, wan, statuses, ifaces, devices, routing, networks, dhcp,
    metricStatus, metricConfig, ifaceStats, connections, dnsStatus, dnsSummary, flows, rules,
  ] = await Promise.all([
    getIntervalFetchInfo(options), fetchLinks(signal), getAllWanLinkStatus(options),
    getIfaces(options), getLanDevices(options), optional(getRoutingStatus(options)),
    optional(listLanNetworkChoices(options)), optional(getAllDhcpV4ServiceStatus(options)),
    optional(getMetricStatus(options)), optional(getMetricConfigFast(options)),
    optional(getIfaceStats(options)), optional(getConnectsInfo(options)), optional(getDnsServiceStatus(options)),
    // (0, 0) uses the router's recent window, including before NTP synchronizes.
    optional(getDnsLightweightSummary({ start_time: 0, end_time: 0 }, options)),
    optional(getFlowRules(options)), optional(getDnsRules(options)),
  ]);
  signal?.throwIfAborted();
  const reading = mapLiveOverview({
    system, ...wan, statuses, ifaces, devices, routing, networks, dhcp,
    metricStatus, metricConfig, ifaceStats, connections, dnsStatus, dnsSummary, flows, rules,
  }, Date.now());
  return samples.record(generation, reading);
}
