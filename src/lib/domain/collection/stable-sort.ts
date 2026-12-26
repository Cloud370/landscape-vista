/**
 * Deterministic sorting, natural device/IP ordering, and live-mode order freeze / hysteresis.
 */

import { ipv4ToSortableNumber } from "./match.ts";

export type SortDirection = "asc" | "desc";

export interface SortSpec {
  key: string;
  dir: SortDirection;
}

export type SortComparator<T> = (a: T, b: T) => number;

export interface StableOrderState {
  orderedIds: readonly string[];
  sortKey: string;
  sortDir: SortDirection;
}

interface StableSortResult<T> {
  items: T[];
  pendingReorderCount: number;
  nextOrder: StableOrderState;
}

const NATURAL_COLLATOR = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

/**
 * Natural name comparator:
 * - Named devices always precede unnamed/bare-IP rows.
 * - Named rows sort via numeric-aware natural collation.
 * - Bare IPv4 rows sort by numeric IPv4 order (`192.0.2.2` before `192.0.2.12`).
 */
export function compareNaturalName(
  a: { name: string; isUnnamed?: boolean; ip?: string | null },
  b: { name: string; isUnnamed?: boolean; ip?: string | null },
): number {
  const aUnnamed = Boolean(a.isUnnamed);
  const bUnnamed = Boolean(b.isUnnamed);
  if (aUnnamed !== bUnnamed) return aUnnamed ? 1 : -1;

  if (aUnnamed && bUnnamed) {
    const aIp = ipv4ToSortableNumber(a.ip ?? a.name);
    const bIp = ipv4ToSortableNumber(b.ip ?? b.name);
    if (aIp !== null && bIp !== null && aIp !== bIp) return aIp - bIp;
    if (aIp !== null && bIp === null) return -1;
    if (aIp === null && bIp !== null) return 1;
  }

  return NATURAL_COLLATOR.compare(a.name, b.name);
}

export function sortCollectionItems<T>(
  items: readonly T[],
  sort: SortSpec,
  comparators: Readonly<Record<string, SortComparator<T>>>,
  getId: (item: T) => string,
): T[] {
  const cmp = comparators[sort.key];
  const mult = sort.dir === "asc" ? 1 : -1;
  return [...items].sort((a, b) => {
    const diff = cmp ? cmp(a, b) : 0;
    if (diff !== 0) return diff * mult;
    return getId(a).localeCompare(getId(b));
  });
}

function countPositionChanges(currentIds: readonly string[], idealIds: readonly string[]): number {
  const idealPos = new Map<string, number>();
  for (let i = 0; i < idealIds.length; i++) {
    idealPos.set(idealIds[i]!, i);
  }
  let changed = 0;
  for (let i = 0; i < currentIds.length; i++) {
    if (idealPos.get(currentIds[i]!) !== i) changed++;
  }
  return changed;
}

/**
 * Applies order freeze and column-aware live polling jitter guard:
 * - When `frozen` is true and `prevOrder` matches the active sort spec, keeps all previously
 *   visible rows in exact pinned positions (updating values in place) and appends newly appeared
 *   rows at the tail in ideal order, reporting how many items would move on the next reorder.
 * - When `sort` changes (user clicked a column header), immediately adopts the new sort order
 *   even while hovered/frozen.
 * - When not frozen and `hysteresisRatio` + `getHysteresisMetric` are provided on a descending
 *   numeric sort, applies ratio hysteresis strictly using the ACTIVE sort key's own metric
 *   (skipping hysteresis whenever `getHysteresisMetric` returns `null` for that column).
 */
export function applyLiveOrderLock<T>(params: {
  items: readonly T[];
  getId: (item: T) => string;
  sort: SortSpec;
  comparators: Readonly<Record<string, SortComparator<T>>>;
  frozen: boolean;
  prevOrder: StableOrderState | null;
  hysteresisRatio?: number;
  getHysteresisMetric?: (item: T, sortKey: string) => number | null;
}): StableSortResult<T> {
  const { items, getId, sort, comparators, frozen, prevOrder, hysteresisRatio, getHysteresisMetric } = params;
  const ideal = sortCollectionItems(items, sort, comparators, getId);
  const idealIds = ideal.map(getId);
  const sameSort = prevOrder !== null && prevOrder.sortKey === sort.key && prevOrder.sortDir === sort.dir;

  if (!sameSort) {
    return {
      items: ideal,
      pendingReorderCount: 0,
      nextOrder: { orderedIds: idealIds, sortKey: sort.key, sortDir: sort.dir },
    };
  }

  const byId = new Map<string, T>();
  for (const item of items) byId.set(getId(item), item);

  const pinned: T[] = [];
  const seen = new Set<string>();
  for (const id of prevOrder.orderedIds) {
    const item = byId.get(id);
    if (item) {
      pinned.push(item);
      seen.add(id);
    }
  }
  for (const item of ideal) {
    const id = getId(item);
    if (!seen.has(id)) {
      pinned.push(item);
      seen.add(id);
    }
  }

  if (frozen) {
    const pinnedIds = pinned.map(getId);
    return {
      items: pinned,
      pendingReorderCount: countPositionChanges(pinnedIds, idealIds),
      nextOrder: { orderedIds: pinnedIds, sortKey: sort.key, sortDir: sort.dir },
    };
  }

  // Non-frozen live hysteresis: only promote a row above its predecessor if the active sort key
  // exposes a numeric metric and the challenger exceeds its predecessor by `hysteresisRatio`.
  if (hysteresisRatio && hysteresisRatio > 1 && getHysteresisMetric && sort.dir === "desc" && pinned.length > 1) {
    const firstMetric = getHysteresisMetric(pinned[0]!, sort.key);
    if (firstMetric !== null) {
      const stabilized = [...pinned];
      let swapped = true;
      while (swapped) {
        swapped = false;
        for (let i = 1; i < stabilized.length; i++) {
          const upper = stabilized[i - 1]!;
          const lower = stabilized[i]!;
          const rawUpper = getHysteresisMetric(upper, sort.key);
          const rawLower = getHysteresisMetric(lower, sort.key);
          if (rawUpper === null || rawLower === null) {
            // Non-numeric column: fall back directly to ideal order.
            return {
              items: ideal,
              pendingReorderCount: 0,
              nextOrder: { orderedIds: idealIds, sortKey: sort.key, sortDir: sort.dir },
            };
          }
          const upperMetric = Math.max(0, rawUpper);
          const lowerMetric = Math.max(0, rawLower);
          const shouldPromote =
            (upperMetric === 0 && lowerMetric > 0)
            || (lowerMetric > 0 && lowerMetric >= upperMetric * hysteresisRatio);
          if (shouldPromote) {
            stabilized[i - 1] = lower;
            stabilized[i] = upper;
            swapped = true;
          }
        }
      }
      const stableIds = stabilized.map(getId);
      return {
        items: stabilized,
        pendingReorderCount: 0,
        nextOrder: { orderedIds: stableIds, sortKey: sort.key, sortDir: sort.dir },
      };
    }
  }

  return {
    items: ideal,
    pendingReorderCount: 0,
    nextOrder: { orderedIds: idealIds, sortKey: sort.key, sortDir: sort.dir },
  };
}
