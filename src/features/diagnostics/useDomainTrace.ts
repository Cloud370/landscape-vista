import { useState } from "react";
import { skipToken, useQuery } from "@tanstack/react-query";
import { traceFlowEntryMatch } from "@/lib/api/flows";
import { fetchDomainTrace } from "@/lib/api/trace";
import { looksLikeDomain, normalizeDomainInput, type OverviewSnapshot, type TopDeviceSummary } from "@/lib/domain/overview";
import { resolveDomainTrace, resolveTraceQuery, type LoggedDnsQuery } from "@/lib/domain/trace";
import { queryKeys } from "@/lib/query-keys";

export function useDomainTrace(
  snapshot?: OverviewSnapshot, seed = "", device?: TopDeviceSummary | null, explicitFlowId?: number, logged?: LoggedDnsQuery,
) {
  const [domainInput, setDomain] = useState(() => normalizeDomainInput(seed));
  const domain = logged?.domain ?? domainInput;
  const valid = logged ? !!domain.trim() : looksLikeDomain(domain);
  const usesRouter = !__VISTA_MOCK__ || !!logged;
  const match = useQuery({
    queryKey: queryKeys.trace.device(device),
    queryFn: ({ signal }) => traceFlowEntryMatch({
      src_ipv4: device?.ip ?? undefined, src_ipv6: device?.ipv6 ?? undefined, src_mac: device?.mac,
    }, signal),
    enabled: usesRouter && !!device && valid,
    retry: false, gcTime: 0, staleTime: Infinity,
  });
  const requestedFlowId = logged?.flowId ?? explicitFlowId;
  const { recordType, flowId } = resolveTraceQuery(logged?.recordType, requestedFlowId, match.data);
  const needsMatch = !!device && requestedFlowId === undefined;
  const enabled = usesRouter && valid && recordType !== null && (!needsMatch || !!match.data);
  const query = useQuery({
    queryKey: queryKeys.trace.domain(domain, flowId, recordType ?? ""),
    queryFn: recordType
      ? ({ signal }) => fetchDomainTrace(domain, snapshot?.wanLinks ?? [], signal, flowId, recordType)
      : skipToken,
    enabled, retry: false, gcTime: 0,
    refetchOnMount: false, refetchOnWindowFocus: false, refetchOnReconnect: false,
  });

  function run(raw: string) {
    if (logged || domain === normalizeDomainInput(raw)) {
      if (enabled) void query.refetch();
      if (usesRouter && device && valid) void match.refetch();
    } else {
      setDomain(normalizeDomainInput(raw));
    }
  }

  return {
    domain, valid, run, recordType, flowId,
    deviceMatch: match.data,
    deviceMatchLoading: usesRouter && !!device && match.isFetching,
    loading: (enabled && query.isFetching) || (needsMatch && match.isFetching),
    failed: (enabled && query.isError) || (needsMatch && match.isError),
    result: !usesRouter && snapshot ? resolveDomainTrace(domain, snapshot) : query.data,
  };
}
