import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router";
import {
  computeEmptyRecovery,
  computeFacetCounts,
  matchesCollectionQuery,
  matchesFacetSelection,
  parseQuery,
  removeQueryText,
  removeQueryToken,
  upsertQueryToken,
  type ActiveCondition,
  type ComputedFacet,
  type EmptyRecoveryHint,
  type FacetSpec,
  type ParsedQuery,
  type SearchableRowFields,
  type SortComparator,
  type SortDirection,
  type SortSpec,
} from "@/lib/domain/collection";
import { useLiveOrderFreeze } from "./collection-live-lock";
import {
  decodeCollectionUrl,
  encodeCollectionUrl,
  extractManagedSearchSlice,
  type CollectionUrlCodecConfig,
} from "./collection-url";

export interface CollectionPreset<T> {
  id: string;
  label: string;
  predicate: (item: T) => boolean;
  /** Non-restrictive catch-all preset (e.g. "All") is excluded from ActiveFilterBar chips. */
  isAll?: boolean;
}

export interface ExternalCollectionFilter<T> {
  id: string;
  key: string;
  label: string;
  valueLabel?: string;
  predicate: (item: T) => boolean;
  onRemove: () => void;
}

interface UseCollectionViewOptions<T> {
  items: readonly T[];
  getId: (item: T) => string;
  search: {
    getTextFields: (item: T) => SearchableRowFields;
    tokenKeys?: readonly string[];
    tokenLabels?: Readonly<Record<string, string>>;
    tokenMatchers?: Readonly<Record<string, (item: T, value: string) => boolean>>;
    formatTokenValue?: (key: string, value: string) => string;
    textConditionLabel: string;
  };
  presets?: readonly CollectionPreset<T>[];
  defaultPreset?: string | null;
  fallbackPresetWhenEmpty?: string | null;
  facets?: readonly FacetSpec<T>[];
  /** Optional row-level projection applied after filtering and before sorting. Returning `null` excludes the item. */
  projectMatchedItem?: (
    item: T,
    ctx: {
      selectedFacets: Readonly<Record<string, readonly string[]>>;
      parsedQuery: ParsedQuery;
      excludedExternalId?: string;
    },
  ) => T | null;
  comparators: Readonly<Record<string, SortComparator<T>>>;
  defaultSort: SortSpec;
  defaultSortDirByKey?: Readonly<Record<string, SortDirection>>;
  live?: {
    enabled: boolean;
    defaultFrozen?: boolean;
    hysteresisRatio?: number;
    getHysteresisMetric?: (item: T, sortKey: string) => number | null;
  };
  pageSize?: number;
  pageStep?: number;
  urlSync?: {
    enabled: boolean;
    externalTokenParams?: readonly string[];
  };
  externalFilters?: readonly ExternalCollectionFilter<T>[];
}

interface CollectionLiveLockState {
  enabled: boolean;
  isFrozen: boolean;
  manualPaused: boolean;
  pendingReorderCount: number;
  toggleManualLock: () => void;
  setAutoLock: (reason: string, active: boolean) => void;
  applyPendingOrder: () => void;
}

interface CollectionViewState<T> {
  rawQuery: string;
  parsedQuery: ParsedQuery;
  setQuery: (next: string) => void;
  upsertToken: (key: string, value: string) => void;
  removeToken: (key: string, value: string) => void;
  effectivePreset: string | null;
  presetCounts: ReadonlyMap<string, number>;
  setPreset: (id: string) => void;
  selectedFacets: Readonly<Record<string, string[]>>;
  computedFacets: readonly ComputedFacet[];
  toggleFacetValue: (facetId: string, value: string) => void;
  setFacetValues: (facetId: string, values: readonly string[]) => void;
  clearFacet: (facetId: string) => void;
  clearAllFacets: () => void;
  sort: SortSpec;
  toggleSort: (key: string) => void;
  setSort: (next: SortSpec) => void;
  liveLock: CollectionLiveLockState;
  allMatchedItems: readonly T[];
  visibleItems: readonly T[];
  totalUnfilteredCount: number;
  totalMatchedCount: number;
  visibleCount: number;
  remainingCount: number;
  nextBatchCount: number;
  loadMore: () => void;
  resetPagination: () => void;
  activeConditions: readonly ActiveCondition[];
  removeCondition: (id: string) => void;
  clearAllFilters: () => void;
  recoveryHints: readonly EmptyRecoveryHint[];
}

export function useCollectionView<T>(options: UseCollectionViewOptions<T>): CollectionViewState<T> {
  const {
    items,
    getId,
    search,
    presets = [],
    defaultPreset = null,
    fallbackPresetWhenEmpty = null,
    facets = [],
    projectMatchedItem,
    comparators,
    defaultSort,
    defaultSortDirByKey,
    live,
    pageSize = 15,
    pageStep = 20,
    urlSync,
    externalFilters = [],
  } = options;

  const [searchParams, setSearchParams] = useSearchParams();
  const urlEnabled = Boolean(urlSync?.enabled);
  const facetKeyList = useMemo(() => facets.map((f) => f.id), [facets]);
  const presetIdList = useMemo(() => presets.map((p) => p.id), [presets]);
  const sortKeyList = useMemo(() => Object.keys(comparators), [comparators]);
  const allowedTokenKeys = useMemo(
    () => new Set((search.tokenKeys ?? Object.keys(search.tokenMatchers ?? {})).map((k) => k.toLowerCase())),
    [search.tokenKeys, search.tokenMatchers],
  );
  const externalTokenParams = urlSync?.externalTokenParams;

  const urlCodecConfig = useMemo<CollectionUrlCodecConfig>(
    () => ({
      facetKeys: facetKeyList,
      allowedTokenKeys,
      externalTokenParams,
      allowedSortKeys: sortKeyList,
      allowedPresets: presetIdList,
      defaultPreset,
      defaultSort,
    }),
    [facetKeyList, allowedTokenKeys, externalTokenParams, sortKeyList, presetIdList, defaultPreset, defaultSort],
  );

  const initialUrlState = useMemo(
    () => (urlEnabled ? decodeCollectionUrl(searchParams, urlCodecConfig) : null),
    // Read initial URL state once on mount; subsequent external navigations are reconciled below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const [rawQuery, setRawQueryState] = useState<string>(() => initialUrlState?.q ?? "");
  const [selectedFacets, setSelectedFacets] = useState<Record<string, string[]>>(
    () => initialUrlState?.facets ?? {},
  );
  const [userPreset, setUserPreset] = useState<string | null>(() => initialUrlState?.preset ?? null);
  const [sort, setSortState] = useState<SortSpec>(() => initialUrlState?.sort ?? defaultSort);
  const [visibleCount, setVisibleCount] = useState<number>(pageSize);

  // Live lock state: manual toggle + composable auto-lock reasons (hover, expanded, focus, popover, search).
  const [manualPaused, setManualPaused] = useState<boolean>(() => Boolean(live?.defaultFrozen));
  const [autoLockReasons, setAutoLockReasons] = useState<ReadonlySet<string>>(() => new Set());

  const liveEnabled = Boolean(live?.enabled);
  const isFrozen = liveEnabled && (manualPaused || autoLockReasons.size > 0);

  // Keep latest state + URL params in refs so user action handlers commit URL writes synchronously
  // without a bidirectional URL<->state effect mirror loop.
  // Preserve an optimistic URL write across local renders until the router publishes new params.
  const routerParamsRef = useRef(searchParams);
  const searchParamsRef = useRef(searchParams);
  if (routerParamsRef.current !== searchParams) {
    routerParamsRef.current = searchParams;
    searchParamsRef.current = searchParams;
  }
  const stateRef = useRef({ rawQuery, selectedFacets, userPreset, sort });
  stateRef.current = { rawQuery, selectedFacets, userPreset, sort };

  const managedSlice = useMemo(
    () => (urlEnabled ? extractManagedSearchSlice(searchParams, urlCodecConfig) : ""),
    [urlEnabled, searchParams, urlCodecConfig],
  );
  const lastManagedSliceRef = useRef<string>(managedSlice);

  // Inbound ONLY: react strictly to external URL navigations (deep-links, Back/Forward) on managed keys.
  // Never writes back to URL here, eliminating same-page ?ip=... + Back replace loops.
  useEffect(() => {
    if (!urlEnabled) return;
    if (managedSlice === lastManagedSliceRef.current) return;
    lastManagedSliceRef.current = managedSlice;

    const incoming = decodeCollectionUrl(searchParamsRef.current, urlCodecConfig);
    setRawQueryState(incoming.q);
    setSelectedFacets(incoming.facets);
    setUserPreset(incoming.preset);
    setSortState(incoming.sort ?? defaultSort);
    setVisibleCount(pageSize);
  }, [urlEnabled, managedSlice, urlCodecConfig, defaultSort, pageSize]);

  // Outbound ONLY: invoked explicitly by user interaction handlers.
  const commitUrl = useCallback(
    (patch: Partial<{ q: string; facets: Record<string, string[]>; preset: string | null; sort: SortSpec }>) => {
      if (!urlEnabled) return;
      const cur = stateRef.current;
      const nextState = {
        q: patch.q !== undefined ? patch.q : cur.rawQuery,
        facets: patch.facets !== undefined ? patch.facets : cur.selectedFacets,
        preset: patch.preset !== undefined ? patch.preset : cur.userPreset,
        sort: patch.sort !== undefined ? patch.sort : cur.sort,
      };
      const nextParams = encodeCollectionUrl(searchParamsRef.current, nextState, urlCodecConfig);
      const nextSlice = extractManagedSearchSlice(nextParams, urlCodecConfig);
      lastManagedSliceRef.current = nextSlice;
      if (nextParams.toString() !== searchParamsRef.current.toString()) {
        searchParamsRef.current = nextParams;
        setSearchParams(nextParams, { replace: true });
      }
    },
    [urlEnabled, urlCodecConfig, setSearchParams],
  );

  const parsedQuery = useMemo(
    () => parseQuery(rawQuery, allowedTokenKeys),
    [rawQuery, allowedTokenKeys],
  );

  const itemsAfterExternal = useMemo(() => {
    if (externalFilters.length === 0) return items;
    return items.filter((item) => externalFilters.every((ef) => ef.predicate(item)));
  }, [items, externalFilters]);

  const presetCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const preset of presets) {
      let count = 0;
      for (const item of itemsAfterExternal) {
        if (preset.predicate(item)) count++;
      }
      map.set(preset.id, count);
    }
    return map;
  }, [presets, itemsAfterExternal]);

  const effectivePreset = useMemo(() => {
    if (presets.length === 0) return null;
    if (userPreset && presets.some((p) => p.id === userPreset)) {
      return userPreset;
    }
    const base = defaultPreset && presets.some((p) => p.id === defaultPreset)
      ? defaultPreset
      : presets[0]!.id;
    if (
      fallbackPresetWhenEmpty
      && base !== fallbackPresetWhenEmpty
      && (presetCounts.get(base) ?? 0) === 0
      && (presetCounts.get(fallbackPresetWhenEmpty) ?? 0) > 0
    ) {
      return fallbackPresetWhenEmpty;
    }
    return base;
  }, [presets, userPreset, defaultPreset, fallbackPresetWhenEmpty, presetCounts]);

  const activePresetObj = useMemo(
    () => (effectivePreset ? presets.find((p) => p.id === effectivePreset) ?? null : null),
    [presets, effectivePreset],
  );

  const matchesSearch = useCallback(
    (item: T, excludeText = false, excludeTokenIndex = -1): boolean =>
      matchesCollectionQuery(item, parsedQuery, search.getTextFields, search.tokenMatchers, {
        excludeText,
        excludeTokenIndex,
      }),
    [parsedQuery, search],
  );

  const basePredicateForFacets = useCallback(
    (item: T) => {
      if (activePresetObj && !activePresetObj.predicate(item)) return false;
      if (externalFilters.some((ef) => !ef.predicate(item))) return false;
      return matchesSearch(item);
    },
    [activePresetObj, externalFilters, matchesSearch],
  );

  const projectForFacet = useMemo(() => {
    if (!projectMatchedItem) return undefined;
    return (item: T, excludeFacetId: string): T | null => {
      const otherFacets: Record<string, readonly string[]> = {};
      for (const [key, values] of Object.entries(selectedFacets)) {
        if (key !== excludeFacetId && values.length > 0) otherFacets[key] = values;
      }
      return projectMatchedItem(item, { selectedFacets: otherFacets, parsedQuery });
    };
  }, [projectMatchedItem, selectedFacets, parsedQuery]);

  const computedFacets = useMemo(
    () => computeFacetCounts(items, facets, selectedFacets, basePredicateForFacets, projectForFacet),
    [items, facets, selectedFacets, basePredicateForFacets, projectForFacet],
  );

  const projectedItems = useMemo(() => {
    const out: T[] = [];
    for (const item of items) {
      if (!basePredicateForFacets(item)) continue;
      if (!matchesFacetSelection(item, facets, selectedFacets)) continue;
      if (projectMatchedItem) {
        const projected = projectMatchedItem(item, { selectedFacets, parsedQuery });
        if (projected !== null) out.push(projected);
      } else {
        out.push(item);
      }
    }
    return out;
  }, [items, basePredicateForFacets, facets, selectedFacets, projectMatchedItem, parsedQuery]);

  const frozenOrder = useLiveOrderFreeze<T>({
    enabled: liveEnabled,
    frozen: isFrozen,
    items: projectedItems,
    getId,
    sort,
    comparators,
    hysteresisRatio: live?.hysteresisRatio,
    getHysteresisMetric: live?.getHysteresisMetric,
  });

  // Build unified list of active filter conditions for <ActiveFilterBar> and <EmptyResult>.
  const activeConditions = useMemo<ActiveCondition[]>(() => {
    const list: ActiveCondition[] = [];

    for (const ef of externalFilters) {
      list.push({
        id: `ext:${ef.id}`,
        kind: "external",
        key: ef.key,
        label: ef.label,
        valueLabel: ef.valueLabel,
      });
    }

    if (parsedQuery.text) {
      list.push({
        id: "text:query",
        kind: "text",
        key: "q",
        value: parsedQuery.text,
        label: search.textConditionLabel,
        valueLabel: parsedQuery.text,
      });
    }

    parsedQuery.tokens.forEach((token, idx) => {
      const displayVal = search.formatTokenValue?.(token.key, token.value) ?? token.value;
      list.push({
        id: `token:${idx}:${token.key}:${token.value}`,
        kind: "token",
        key: token.key,
        value: token.value,
        label: search.tokenLabels?.[token.key] ?? token.key,
        valueLabel: displayVal,
      });
    });

    for (const facet of computedFacets) {
      for (const val of facet.selected) {
        const opt = facet.options.find((o) => o.value === val);
        list.push({
          id: `facet:${facet.id}:${val}`,
          kind: "facet",
          key: facet.id,
          value: val,
          label: facet.label,
          valueLabel: opt?.label ?? val,
        });
      }
    }

    if (userPreset && userPreset !== defaultPreset && activePresetObj && !activePresetObj.isAll) {
      list.push({
        id: `preset:${activePresetObj.id}`,
        kind: "preset",
        key: "preset",
        value: activePresetObj.id,
        label: activePresetObj.label,
      });
    }

    return list;
  }, [
    externalFilters,
    parsedQuery,
    search,
    computedFacets,
    userPreset,
    defaultPreset,
    activePresetObj,
  ]);

  const recoveryHints = useMemo<readonly EmptyRecoveryHint[]>(() => {
    if (frozenOrder.items.length > 0 || activeConditions.length === 0) return [];
    return computeEmptyRecovery(activeConditions, (excludedId) => {
      let count = 0;
      for (const item of items) {
        if (activePresetObj && excludedId !== `preset:${activePresetObj.id}`) {
          if (!activePresetObj.predicate(item)) continue;
        }
        let extOk = true;
        for (const ef of externalFilters) {
          if (excludedId === `ext:${ef.id}`) continue;
          if (!ef.predicate(item)) {
            extOk = false;
            break;
          }
        }
        if (!extOk) continue;

        const excludeText = excludedId === "text:query";
        let excludeTokenIdx = -1;
        if (excludedId.startsWith("token:")) {
          const parsedIdx = Number(excludedId.split(":")[1]);
          if (Number.isInteger(parsedIdx)) excludeTokenIdx = parsedIdx;
        }
        if (!matchesSearch(item, excludeText, excludeTokenIdx)) continue;

        let facetOk = true;
        const remainingFacets: Record<string, string[]> = {};
        for (const spec of facets) {
          const sel = selectedFacets[spec.id];
          if (!sel || sel.length === 0) continue;
          const remainingSel = sel.filter((val) => excludedId !== `facet:${spec.id}:${val}`);
          if (remainingSel.length === 0) continue;
          remainingFacets[spec.id] = remainingSel;
          const itemVals = spec.getValues(item);
          if (!remainingSel.some((val) => itemVals.includes(val))) {
            facetOk = false;
            break;
          }
        }
        if (!facetOk) continue;

        if (projectMatchedItem) {
          const remainingQuery: ParsedQuery = {
            text: excludeText ? "" : parsedQuery.text,
            terms: excludeText ? [] : parsedQuery.terms,
            tokens:
              excludeTokenIdx >= 0
                ? parsedQuery.tokens.filter((_, idx) => idx !== excludeTokenIdx)
                : parsedQuery.tokens,
          };
          const projected = projectMatchedItem(item, {
            selectedFacets: remainingFacets,
            parsedQuery: remainingQuery,
            excludedExternalId: excludedId.startsWith("ext:") ? excludedId.slice(4) : undefined,
          });
          if (projected === null) continue;
        }
        count++;
      }
      return count;
    });
  }, [
    frozenOrder.items.length,
    activeConditions,
    items,
    activePresetObj,
    externalFilters,
    matchesSearch,
    facets,
    selectedFacets,
    projectMatchedItem,
    parsedQuery,
  ]);

  // Explicit user actions (each syncs URL cleanly on interaction).
  const setQuery = useCallback(
    (next: string) => {
      setRawQueryState(next);
      setVisibleCount(pageSize);
      commitUrl({ q: next });
    },
    [pageSize, commitUrl],
  );

  const upsertToken = useCallback(
    (key: string, value: string) => {
      const next = upsertQueryToken(stateRef.current.rawQuery, key, value, allowedTokenKeys);
      setRawQueryState(next);
      setVisibleCount(pageSize);
      commitUrl({ q: next });
    },
    [allowedTokenKeys, pageSize, commitUrl],
  );

  const removeToken = useCallback(
    (key: string, value: string) => {
      const next = removeQueryToken(stateRef.current.rawQuery, key, value, allowedTokenKeys);
      setRawQueryState(next);
      setVisibleCount(pageSize);
      commitUrl({ q: next });
    },
    [allowedTokenKeys, pageSize, commitUrl],
  );

  const setPreset = useCallback(
    (id: string) => {
      setUserPreset(id);
      setVisibleCount(pageSize);
      commitUrl({ preset: id });
    },
    [pageSize, commitUrl],
  );

  const setFacetValues = useCallback(
    (facetId: string, values: readonly string[]) => {
      const clean = Array.from(new Set(values.map((v) => v.trim()).filter(Boolean)));
      const copy = { ...stateRef.current.selectedFacets };
      if (clean.length === 0) delete copy[facetId];
      else copy[facetId] = clean;
      stateRef.current = { ...stateRef.current, selectedFacets: copy };
      setSelectedFacets(copy);
      setVisibleCount(pageSize);
      commitUrl({ facets: copy });
    },
    [pageSize, commitUrl],
  );

  const toggleFacetValue = useCallback(
    (facetId: string, value: string) => {
      const spec = facets.find((f) => f.id === facetId);
      const isMulti = spec?.multi ?? true;
      const prev = stateRef.current.selectedFacets;
      const current = prev[facetId] ?? [];
      const has = current.includes(value);
      const nextVals = has
        ? current.filter((v) => v !== value)
        : isMulti
          ? [...current, value]
          : [value];
      setFacetValues(facetId, nextVals);
    },
    [facets, setFacetValues],
  );

  const clearFacet = useCallback(
    (facetId: string) => {
      if (!(facetId in stateRef.current.selectedFacets)) return;
      setFacetValues(facetId, []);
    },
    [setFacetValues],
  );

  const clearAllFacets = useCallback(() => {
    if (Object.keys(stateRef.current.selectedFacets).length === 0) return;
    const empty: Record<string, string[]> = {};
    stateRef.current = { ...stateRef.current, selectedFacets: empty };
    setSelectedFacets(empty);
    setVisibleCount(pageSize);
    commitUrl({ facets: empty });
  }, [pageSize, commitUrl]);

  const setSort = useCallback(
    (next: SortSpec) => {
      setSortState(next);
      setVisibleCount(pageSize);
      commitUrl({ sort: next });
    },
    [pageSize, commitUrl],
  );

  const toggleSort = useCallback(
    (key: string) => {
      const prev = stateRef.current.sort;
      const next: SortSpec =
        prev.key === key
          ? { key, dir: prev.dir === "desc" ? "asc" : "desc" }
          : { key, dir: defaultSortDirByKey?.[key] ?? "desc" };
      setSort(next);
    },
    [defaultSortDirByKey, setSort],
  );

  const removeCondition = useCallback(
    (id: string) => {
      if (id === "text:query") {
        const next = removeQueryText(stateRef.current.rawQuery, allowedTokenKeys);
        setRawQueryState(next);
        setVisibleCount(pageSize);
        commitUrl({ q: next });
        return;
      }
      if (id.startsWith("ext:")) {
        const extId = id.slice(4);
        externalFilters.find((ef) => ef.id === extId)?.onRemove();
        setVisibleCount(pageSize);
        return;
      }
      if (id.startsWith("token:")) {
        const cond = activeConditions.find((c) => c.id === id);
        if (cond && cond.value) {
          removeToken(cond.key, cond.value);
        }
        return;
      }
      if (id.startsWith("facet:")) {
        const cond = activeConditions.find((c) => c.id === id);
        if (cond && cond.value) {
          toggleFacetValue(cond.key, cond.value);
        }
        return;
      }
      if (id.startsWith("preset:")) {
        setUserPreset(null);
        setVisibleCount(pageSize);
        commitUrl({ preset: null });
      }
    },
    [allowedTokenKeys, externalFilters, activeConditions, removeToken, toggleFacetValue, pageSize, commitUrl],
  );

  const clearAllFilters = useCallback(() => {
    setRawQueryState("");
    setSelectedFacets({});
    setUserPreset(null);
    for (const ef of externalFilters) ef.onRemove();
    setVisibleCount(pageSize);
    commitUrl({ q: "", facets: {}, preset: null });
  }, [externalFilters, pageSize, commitUrl]);

  const setAutoLock = useCallback((reason: string, active: boolean) => {
    setAutoLockReasons((prev) => {
      const has = prev.has(reason);
      if (has === active) return prev;
      const next = new Set(prev);
      if (active) next.add(reason);
      else next.delete(reason);
      return next;
    });
  }, []);

  const toggleManualLock = useCallback(() => {
    setManualPaused((prev) => !prev);
  }, []);

  const loadMore = useCallback(() => {
    setVisibleCount((prev) => prev + pageStep);
  }, [pageStep]);

  const resetPagination = useCallback(() => {
    setVisibleCount(pageSize);
  }, [pageSize]);

  const allMatchedItems = frozenOrder.items;
  const visibleItems = useMemo(
    () => allMatchedItems.slice(0, visibleCount),
    [allMatchedItems, visibleCount],
  );
  const remainingCount = Math.max(0, allMatchedItems.length - visibleItems.length);
  const nextBatchCount = Math.min(pageStep, remainingCount);

  return {
    rawQuery,
    parsedQuery,
    setQuery,
    upsertToken,
    removeToken,
    effectivePreset,
    presetCounts,
    setPreset,
    selectedFacets,
    computedFacets,
    toggleFacetValue,
    setFacetValues,
    clearFacet,
    clearAllFacets,
    sort,
    toggleSort,
    setSort,
    liveLock: {
      enabled: liveEnabled,
      isFrozen,
      manualPaused,
      pendingReorderCount: frozenOrder.pendingReorderCount,
      toggleManualLock,
      setAutoLock,
      applyPendingOrder: frozenOrder.applyPendingOrder,
    },
    allMatchedItems,
    visibleItems,
    totalUnfilteredCount: items.length,
    totalMatchedCount: allMatchedItems.length,
    visibleCount,
    remainingCount,
    nextBatchCount,
    loadMore,
    resetPagination,
    activeConditions,
    removeCondition,
    clearAllFilters,
    recoveryHints,
  };
}
