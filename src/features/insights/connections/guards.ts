export type PersistenceProbeState = "pending" | "probe_error" | "unavailable" | "available";

export const MAX_SERVER_OFFSET = 10_000;

export function isModuleCollectorDisabled(input: {
  moduleEnabled?: boolean;
  hasMetricConfig: boolean;
  aggregateStatus?: string | null;
}): boolean {
  if (input.moduleEnabled === false) return true;
  if (!input.hasMetricConfig && (input.aggregateStatus === "disabled" || input.aggregateStatus === "stop")) {
    return true;
  }
  return false;
}

export function resolvePersistenceProbeState(input: {
  capabilities: readonly string[] | null | undefined;
  contextPending: boolean;
  contextError: boolean;
  availabilityEnabled: boolean;
  collectorDisabled: boolean;
  endpointReturnedNull?: boolean;
}): PersistenceProbeState {
  if (input.collectorDisabled) return "unavailable";
  if (input.capabilities === undefined || input.contextPending) return "pending";
  if (input.capabilities === null || input.contextError) return "probe_error";
  if (!input.availabilityEnabled || input.endpointReturnedNull) return "unavailable";
  return "available";
}

export function computeServerPageBounds(input: {
  total: number;
  offset: number;
  pageSize: number;
  shownCount: number;
}) {
  const safeTotal = Math.max(0, Math.trunc(input.total));
  const safeSize = Math.max(1, Math.trunc(input.pageSize));
  const clampedOffset = Math.max(0, Math.min(MAX_SERVER_OFFSET, Math.trunc(input.offset)));
  const maxPageOffset = Math.floor(MAX_SERVER_OFFSET / safeSize) * safeSize;
  const maxReachableItems = maxPageOffset + safeSize;
  const truncated = safeTotal > maxReachableItems;
  const from = safeTotal > 0 && input.shownCount > 0 ? clampedOffset + 1 : 0;
  const to = from > 0 ? clampedOffset + input.shownCount : 0;
  const hasPrev = clampedOffset > 0;
  const hasNext = clampedOffset + safeSize <= MAX_SERVER_OFFSET && clampedOffset + safeSize < safeTotal;
  return {
    clampedOffset,
    from,
    to,
    hasPrev,
    hasNext,
    prevOffset: Math.max(0, clampedOffset - safeSize),
    nextOffset: Math.min(MAX_SERVER_OFFSET, clampedOffset + safeSize),
    truncated,
    maxReachableItems,
  };
}
