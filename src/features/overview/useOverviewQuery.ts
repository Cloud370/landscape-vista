import { queryOptions, useQuery } from "@tanstack/react-query";
import { fetchOverviewSnapshot } from "@/lib/api/overview";
import { overviewPollInterval } from "@/lib/api/overview-samples";
import {
  summarizeWanLinkCounts,
  type OverviewSnapshot,
  type RouterVitals,
} from "@/lib/domain/overview";
import { queryKeys } from "@/lib/query-keys";

const overviewQueryOptions = queryOptions({
  queryKey: queryKeys.overview.all,
  queryFn: ({ signal }) => fetchOverviewSnapshot(signal),
  staleTime: 2_000,
  refetchInterval: (query) => overviewPollInterval(query.state.status),
  refetchIntervalInBackground: false,
  retry: 1,
});

export interface OverviewShellSummary {
  onlineDevices: number;
  wanCounts: ReturnType<typeof summarizeWanLinkCounts>;
  wanTotalLinks: number;
  capture: { minutes: number; idleLinks: number } | null;
}

function selectOverviewShellSummary(snapshot: OverviewSnapshot): OverviewShellSummary {
  return {
    onlineDevices: snapshot.lan.online,
    wanCounts: summarizeWanLinkCounts(snapshot.wanLinks),
    wanTotalLinks: snapshot.wanLinks.length,
    capture: snapshot.capture
      ? { minutes: snapshot.capture.minutes, idleLinks: snapshot.capture.idleLinks }
      : null,
  };
}

function selectSidebarVitals(snapshot: OverviewSnapshot): RouterVitals {
  const vitals: RouterVitals = { ...snapshot.vitals };
  delete vitals.history;
  return vitals;
}

export function useOverviewQuery(options?: { paused?: boolean }) {
  const paused = options?.paused ?? false;
  return useQuery({
    ...overviewQueryOptions,
    refetchInterval: paused ? false : overviewQueryOptions.refetchInterval,
    refetchOnWindowFocus: !paused,
  });
}

/**
 * Lightweight derived subscription for AppShell & WorkspaceHeader.
 * Shares the exact same `queryKeys.overview.all` cache without triggering 5s shell re-renders
 * when only instantaneous throughput or history rings change.
 */
export function useOverviewShellSummary(options?: { paused?: boolean }) {
  const paused = options?.paused ?? false;
  return useQuery({
    ...overviewQueryOptions,
    select: selectOverviewShellSummary,
    notifyOnChangeProps: ["data"],
    refetchInterval: paused ? false : overviewQueryOptions.refetchInterval,
    refetchOnWindowFocus: !paused,
  });
}

/**
 * Isolated subscription for the non-home SidebarVitalsCard leaf component.
 * Omits the 5-second rolling `history` array so the card only re-renders when vitals readings change.
 */
export function useOverviewVitals() {
  return useQuery({
    ...overviewQueryOptions,
    select: selectSidebarVitals,
    notifyOnChangeProps: ["data"],
    refetchInterval: false,
    refetchOnWindowFocus: false,
  });
}
