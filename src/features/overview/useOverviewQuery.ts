import { queryOptions, useQuery } from "@tanstack/react-query";
import { fetchOverviewSnapshot } from "@/lib/api/overview";

const overviewQueryOptions = queryOptions({
  queryKey: ["vista", "overview"] as const,
  queryFn: ({ signal }) => fetchOverviewSnapshot(signal),
  staleTime: 2_000,
  refetchInterval: 5_000,
  refetchIntervalInBackground: false,
  retry: 1,
});

export function useOverviewQuery() {
  return useQuery(overviewQueryOptions);
}
