import { useCallback, useEffect, useMemo, useState } from "react";
import {
  applyLiveOrderLock,
  type SortComparator,
  type SortSpec,
  type StableOrderState,
} from "@/lib/domain/collection";

interface UseLiveOrderFreezeOptions<T> {
  enabled: boolean;
  frozen: boolean;
  items: readonly T[];
  getId: (item: T) => string;
  sort: SortSpec;
  comparators: Readonly<Record<string, SortComparator<T>>>;
  hysteresisRatio?: number;
  getHysteresisMetric?: (item: T, sortKey: string) => number | null;
}

/**
 * Reusable live-mode order freeze & column-aware hysteresis hook.
 * Shared by the main collection view and secondary collapsible live groups (e.g. silent devices).
 */
export function useLiveOrderFreeze<T>({
  enabled,
  frozen,
  items,
  getId,
  sort,
  comparators,
  hysteresisRatio,
  getHysteresisMetric,
}: UseLiveOrderFreezeOptions<T>) {
  const [orderState, setOrderState] = useState<StableOrderState | null>(null);

  const result = useMemo(
    () =>
      applyLiveOrderLock({
        items,
        getId,
        sort,
        comparators,
        frozen: enabled && frozen,
        prevOrder: enabled ? orderState : null,
        hysteresisRatio: enabled ? hysteresisRatio : undefined,
        getHysteresisMetric: enabled ? getHysteresisMetric : undefined,
      }),
    [items, getId, sort, comparators, enabled, frozen, orderState, hysteresisRatio, getHysteresisMetric],
  );

  useEffect(() => {
    if (!enabled) return;
    const next = result.nextOrder;
    setOrderState((prev) => {
      if (
        prev
        && prev.sortKey === next.sortKey
        && prev.sortDir === next.sortDir
        && prev.orderedIds.length === next.orderedIds.length
        && prev.orderedIds.every((id, idx) => id === next.orderedIds[idx])
      ) {
        return prev;
      }
      return next;
    });
  }, [enabled, result.nextOrder]);

  const applyPendingOrder = useCallback(() => {
    const fresh = applyLiveOrderLock({
      items,
      getId,
      sort,
      comparators,
      frozen: false,
      prevOrder: null,
    });
    setOrderState(fresh.nextOrder);
  }, [items, getId, sort, comparators]);

  return {
    items: result.items,
    pendingReorderCount: enabled ? result.pendingReorderCount : 0,
    applyPendingOrder,
  };
}
