import { queryOptions, useQuery } from "@tanstack/react-query";
import { fetchOverviewSnapshot } from "@/lib/api/overview";
import { overviewPollInterval } from "@/lib/api/overview-samples";
import {
  isVitalsElevated,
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

export interface SidebarIdentitySummary {
  uptimeHours: number;
  dnsStatus: RouterVitals["dnsStatus"];
  cpuModel: string;
  coreCount: number;
  isElevated: boolean;
}

export interface SidebarPulseSummary {
  cpuPct: number;
  memoryPct: number | null;
  temperatureC: number | null;
  uptimeHours: number;
  dnsStatus: RouterVitals["dnsStatus"];
  isElevated: boolean;
  totalDownloadBps: number | null;
  totalUploadBps: number | null;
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

function selectSidebarIdentity(snapshot: OverviewSnapshot): SidebarIdentitySummary {
  return {
    uptimeHours: snapshot.vitals.uptimeHours,
    dnsStatus: snapshot.vitals.dnsStatus,
    cpuModel: snapshot.vitals.hardware.cpuModel,
    coreCount: snapshot.vitals.hardware.coreUsagePct.length,
    isElevated: isVitalsElevated(snapshot.vitals),
  };
}

function selectSidebarPulse(snapshot: OverviewSnapshot): SidebarPulseSummary {
  return {
    cpuPct: snapshot.vitals.cpuPct,
    memoryPct: snapshot.vitals.memoryPct,
    temperatureC: snapshot.vitals.temperatureC,
    uptimeHours: snapshot.vitals.uptimeHours,
    dnsStatus: snapshot.vitals.dnsStatus,
    isElevated: isVitalsElevated(snapshot.vitals),
    totalDownloadBps: snapshot.totalDownloadBps,
    totalUploadBps: snapshot.totalUploadBps,
  };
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
 * Isolated subscription for the homepage sidebar identity card.
 * Excludes volatile 5s throughput and CPU readings so the sidebar stays quiet on `/`.
 */
export function useOverviewSidebarIdentity() {
  return useQuery({
    ...overviewQueryOptions,
    select: selectSidebarIdentity,
    notifyOnChangeProps: ["data"],
    refetchInterval: false,
    refetchOnWindowFocus: false,
  });
}

/**
 * Isolated subscription for the sub-page sidebar live pulse card.
 * Keeps 5s updates confined to the sidebar leaf without re-rendering AppShell.
 */
export function useOverviewSidebarPulse() {
  return useQuery({
    ...overviewQueryOptions,
    select: selectSidebarPulse,
    notifyOnChangeProps: ["data"],
    refetchInterval: false,
    refetchOnWindowFocus: false,
  });
}
