import { useCallback, useSyncExternalStore } from "react";
import { hashKey, useQueryClient } from "@tanstack/react-query";
import type { fetchTimeSyncStatus, systemConfigSections } from "@/lib/api/system-config";
import { queryKeys } from "@/lib/query-keys";

type Resolved<T extends (...args: never[]) => Promise<unknown>> = Awaited<ReturnType<T>>;

interface CachedQuerySnapshot<T> {
  readonly data: T | undefined;
  readonly isPending: boolean;
  readonly isError: boolean;
}

const SECTION_KEYS = {
  timeSyncStatus: [...queryKeys.config.all, "time-sync-status"] as const,
  time: [...queryKeys.config.all, "time"] as const,
  ui: [...queryKeys.config.all, "ui"] as const,
  lanHostname: [...queryKeys.config.all, "lan_hostname"] as const,
  dnsCache: [...queryKeys.config.all, "dnsCache"] as const,
  doh: [...queryKeys.config.all, "doh"] as const,
  connectMetric: [...queryKeys.config.all, "connectMetric"] as const,
  dnsMetric: [...queryKeys.config.all, "dnsMetric"] as const,
  selfMonitor: [...queryKeys.config.all, "selfMonitor"] as const,
  gateway: [...queryKeys.config.all, "gateway"] as const,
} as const;

/**
 * Pure read-only subscription to TanStack Query's cache via `useSyncExternalStore`.
 * Never creates a QueryObserver or Query entry and never supplies a `queryFn`,
 * guaranteeing zero extra network fetches, zero polling, and zero probing of
 * capability-gated optional endpoints.
 */
function useReadOnlyQueryCache<T>(queryKey: readonly unknown[]): CachedQuerySnapshot<T> {
  const queryClient = useQueryClient();
  const targetHash = hashKey(queryKey);

  const subscribe = useCallback(
    (onStoreChange: () => void) =>
      queryClient.getQueryCache().subscribe((event) => {
        if (event.query.queryHash === targetHash) {
          onStoreChange();
        }
      }),
    [queryClient, targetHash],
  );

  const getSnapshot = useCallback(
    () => queryClient.getQueryCache().find<T>({ queryKey })?.state,
    [queryClient, queryKey],
  );

  const state = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

  return {
    data: state?.data,
    isPending: !state || state.status === "pending",
    isError: state?.status === "error",
  };
}

export function useCachedTimeSyncStatus() {
  return useReadOnlyQueryCache<Resolved<typeof fetchTimeSyncStatus>>(SECTION_KEYS.timeSyncStatus);
}

export function useCachedTimeConfig() {
  return useReadOnlyQueryCache<Resolved<typeof systemConfigSections.time.fetch>>(SECTION_KEYS.time);
}

export function useCachedUiConfig() {
  return useReadOnlyQueryCache<Resolved<typeof systemConfigSections.ui.fetch>>(SECTION_KEYS.ui);
}

export function useCachedLanHostnameConfig() {
  return useReadOnlyQueryCache<Resolved<typeof systemConfigSections.lan_hostname.fetch>>(
    SECTION_KEYS.lanHostname,
  );
}

export function useCachedDnsCacheConfig() {
  return useReadOnlyQueryCache<Resolved<typeof systemConfigSections.dnsCache.fetch>>(
    SECTION_KEYS.dnsCache,
  );
}

export function useCachedDohConfig() {
  return useReadOnlyQueryCache<Resolved<typeof systemConfigSections.doh.fetch>>(SECTION_KEYS.doh);
}

export function useCachedConnectMetricConfig() {
  return useReadOnlyQueryCache<Resolved<typeof systemConfigSections.connectMetric.fetch>>(
    SECTION_KEYS.connectMetric,
  );
}

export function useCachedDnsMetricConfig() {
  return useReadOnlyQueryCache<Resolved<typeof systemConfigSections.dnsMetric.fetch>>(
    SECTION_KEYS.dnsMetric,
  );
}

export function useCachedSelfMonitorConfig() {
  return useReadOnlyQueryCache<Resolved<typeof systemConfigSections.selfMonitor.fetch>>(
    SECTION_KEYS.selfMonitor,
  );
}

export function useCachedGatewayConfig() {
  return useReadOnlyQueryCache<Resolved<typeof systemConfigSections.gateway.fetch>>(
    SECTION_KEYS.gateway,
  );
}
