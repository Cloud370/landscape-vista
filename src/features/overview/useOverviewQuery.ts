import { queryOptions, useQuery } from "@tanstack/react-query";
import { fetchOverviewSnapshot } from "@/lib/api/overview";
import { OVERVIEW_POLL_MS } from "@/lib/api/overview-samples";
import { queryKeys } from "@/lib/query-keys";

const overviewQueryOptions = queryOptions({
  queryKey: queryKeys.overview.all,
  queryFn: ({ signal }) => fetchOverviewSnapshot(signal),
  staleTime: 2_000,
  refetchInterval: OVERVIEW_POLL_MS,
  refetchIntervalInBackground: false,
  retry: 1,
});

export function useOverviewQuery() {
  return useQuery(overviewQueryOptions);
}
