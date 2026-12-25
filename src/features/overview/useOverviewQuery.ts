import { queryOptions, useQuery } from "@tanstack/react-query";
import { fetchOverviewSnapshot } from "@/lib/api/overview";
import { overviewPollInterval } from "@/lib/api/overview-samples";
import { queryKeys } from "@/lib/query-keys";

const overviewQueryOptions = queryOptions({
  queryKey: queryKeys.overview.all,
  queryFn: ({ signal }) => fetchOverviewSnapshot(signal),
  staleTime: 2_000,
  refetchInterval: (query) => overviewPollInterval(query.state.status),
  refetchIntervalInBackground: false,
  retry: 1,
});

export function useOverviewQuery(options?: { paused?: boolean }) {
  const paused = options?.paused ?? false;
  return useQuery({
    ...overviewQueryOptions,
    refetchInterval: paused ? false : overviewQueryOptions.refetchInterval,
  });
}
