import { useMemo } from "react";
import { queryOptions, useQuery } from "@tanstack/react-query";
import { useDevicesQuery } from "@/features/devices/useDevicesQuery";
import { useOverviewQuery } from "@/features/overview/useOverviewQuery";
import { fetchFlowDnsReadings } from "@/lib/api/dns";
import {
  deleteDstIpRule,
  deleteFlowRule,
  deleteWanShaper,
  fetchFlowsBundle,
  resetRouteCache,
  saveDstIpRule,
  saveFlowRule,
  saveWanShaper,
  traceFlowEntryMatch,
  traceFlowVerdict,
} from "@/lib/api/flows";
import { withFlowDns, type FlowDnsReadings } from "@/lib/domain/flows";
import { queryKeys } from "@/lib/query-keys";
import {
  buildFlowsContextIndex,
  type DstIpRuleConfig,
  type FlowDeviceContext,
  type FlowRuleConfig,
  type FlowWanContext,
  type WanShaperConfig,
} from "./flows-workbench-model";

const GUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Normalizes non-GUID mock scenario IDs into deterministic GUIDs in mock builds only.
// Tree-shaken completely in production builds where `__VISTA_MOCK__` is `false`.
function resolveGuidId(raw: string): string {
  if (!__VISTA_MOCK__ || GUID_RE.test(raw)) return raw;
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < raw.length; i++) {
    const code = raw.charCodeAt(i);
    h1 = Math.imul(h1 ^ code, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (code + i * 31), 0x01000193) >>> 0;
  }
  const h3 = Math.imul(h1 ^ 0x9e3779b9, 0x85ebca6b) >>> 0;
  const h4 = Math.imul(h2 ^ 0xc2b2ae35, 0x27d4eb2f) >>> 0;
  const hex = `${h1.toString(16).padStart(8, "0")}${h2.toString(16).padStart(8, "0")}${h3.toString(16).padStart(8, "0")}${h4.toString(16).padStart(8, "0")}`;
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

const directoryOptions = queryOptions({
  queryKey: queryKeys.flows.all,
  queryFn: ({ signal }) => fetchFlowsBundle(signal),
  staleTime: 8_000,
  retry: 1,
});

export function useFlowDirectory(dns: FlowDnsReadings | undefined) {
  const query = useQuery(directoryOptions);
  const bundle = useMemo(
    () => query.data && dns ? withFlowDns(query.data, dns) : query.data ?? null,
    [query.data, dns],
  );
  return { query, bundle };
}

export function useFlowsData() {
  const dnsQuery = useQuery({
    queryKey: queryKeys.dns.flowReadings,
    queryFn: ({ signal }) => fetchFlowDnsReadings(signal),
    staleTime: 5_000,
    retry: 1,
  });
  const { query: flowsQuery, bundle } = useFlowDirectory(dnsQuery.data);

  const overviewQuery = useOverviewQuery({ paused: true });
  const devicesQuery = useDevicesQuery({ paused: true });

  const wanLinks = useMemo<FlowWanContext[]>(() => {
    const rawLinks = overviewQuery.data?.wanLinks ?? [];
    return rawLinks.map((link) => ({
      id: resolveGuidId(link.id),
      name: link.name,
      ifaceName: link.ifaceName,
      media: link.media,
      state: link.state,
      probeEnabled: link.probeEnabled,
      ipv4: link.ipv4,
      ipv6Prefix: link.ipv6Prefix,
      defaultRoute: link.defaultRoute ?? link.role === "primary",
    }));
  }, [overviewQuery.data?.wanLinks]);

  const devices = useMemo<FlowDeviceContext[]>(() => {
    const rawDevices = devicesQuery.data?.devices ?? [];
    return rawDevices.map((dev) => ({
      id: dev.id,
      deviceId: dev.binding?.id ? resolveGuidId(dev.binding.id) : null,
      name: dev.name,
      mac: dev.mac,
      ipv4: dev.ipv4,
      ipv6: dev.ipv6[0] ?? null,
      online: dev.online,
      hasAssignedLan: Boolean(dev.binding?.lan_network_id),
      icon: dev.binding?.icon ?? null,
    }));
  }, [devicesQuery.data?.devices]);

  const enrolledDevices = useMemo(
    () => devices.filter((dev): dev is FlowDeviceContext & { deviceId: string } => dev.deviceId !== null),
    [devices],
  );

  const contextIndex = useMemo(
    () => buildFlowsContextIndex(wanLinks, devices),
    [wanLinks, devices],
  );

  return {
    bundle,
    policyUpdatedAt: `${flowsQuery.dataUpdatedAt}:${dnsQuery.dataUpdatedAt}`,
    isPolicyFetching: flowsQuery.fetchStatus !== "idle" || dnsQuery.fetchStatus !== "idle",
    flowsStale: flowsQuery.isRefetchError,
    dnsStale: dnsQuery.isRefetchError,
    dnsRead: dnsQuery.data?.rules ? "ready" as const : dnsQuery.isPending ? "loading" as const : "error" as const,
    retryDns: dnsQuery.refetch,
    dnsStatusUnavailable: dnsQuery.data?.flowStatuses === null,
    isLoading: flowsQuery.isLoading,
    isError: flowsQuery.isError,
    refetch: () => Promise.all([flowsQuery.refetch(), dnsQuery.refetch()]),
    wanLinks,
    devices,
    enrolledDevices,
    contextIndex,
  };
}

export function saveFlowRuleConfig(original: FlowRuleConfig | null, draft: FlowRuleConfig) {
  if (!original) return saveFlowRule(null, draft);
  return saveFlowRule(original, draft);
}

export function saveDstIpRuleConfig(original: DstIpRuleConfig | null, draft: DstIpRuleConfig) {
  if (!original) return saveDstIpRule(null, draft);
  return saveDstIpRule(original, draft);
}

export function saveWanShaperConfig(original: WanShaperConfig | null, draft: WanShaperConfig) {
  if (!original) return saveWanShaper(null, draft);
  return saveWanShaper(original, draft);
}

export {
  deleteDstIpRule,
  deleteFlowRule,
  deleteWanShaper,
  resetRouteCache,
  traceFlowEntryMatch,
  traceFlowVerdict,
};
