import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { fetchDomainTrace } from "@/lib/api/trace";
import { looksLikeDomain, normalizeDomainInput, type OverviewSnapshot, type TopDeviceSummary } from "@/lib/domain/overview";
import { resolveDomainTrace } from "@/lib/domain/trace";

export function useDomainTrace(
  snapshot?: OverviewSnapshot, seed = "", device?: TopDeviceSummary | null, flowId = 0,
) {
  const [domain, setDomain] = useState(() => normalizeDomainInput(seed));
  const enabled = !__VISTA_MOCK__ && !!snapshot && looksLikeDomain(domain);
  const query = useQuery({
    queryKey: ["vista", "trace", domain, flowId, device?.entryId, device?.ip, device?.ipv6, device?.mac],
    queryFn: ({ signal }) => fetchDomainTrace(domain, snapshot!.wanLinks, signal, device, flowId),
    enabled, retry: false, gcTime: 0,
    refetchOnMount: false, refetchOnWindowFocus: false, refetchOnReconnect: false,
  });

  function run(raw: string) {
    const next = normalizeDomainInput(raw);
    if (enabled && domain === next) void query.refetch();
    else setDomain(next);
  }

  return {
    domain, run,
    loading: enabled && query.isFetching,
    failed: enabled && query.isError,
    result: __VISTA_MOCK__ && snapshot ? resolveDomainTrace(domain, snapshot) : query.data,
  };
}
