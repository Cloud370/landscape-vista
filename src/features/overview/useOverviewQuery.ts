import { queryOptions, useQuery } from "@tanstack/react-query";
import { fetchOverviewSnapshot } from "@/lib/api/overview";
import { OVERVIEW_POLL_MS } from "@/lib/api/overview-samples";

const overviewQueryOptions = queryOptions({
  queryKey: ["vista", "overview"] as const,
  queryFn: ({ signal }) => fetchOverviewSnapshot(signal),
  staleTime: 2_000,
  refetchInterval: OVERVIEW_POLL_MS,
  refetchIntervalInBackground: false,
  retry: 1,
});

export function useOverviewQuery() {
  return useQuery(overviewQueryOptions);
}
