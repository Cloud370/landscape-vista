import {
  readCollectionFromSearchParams,
  writeCollectionToSearchParams,
  type SortSpec,
} from "@/lib/domain/collection";

export interface CollectionUrlCodecConfig {
  facetKeys: readonly string[];
  allowedTokenKeys?: ReadonlySet<string>;
  externalTokenParams?: readonly string[];
  allowedSortKeys?: readonly string[];
  allowedPresets?: readonly string[];
  defaultPreset?: string | null;
  defaultSort?: SortSpec | null;
}

/**
 * Produces a deterministic canonical string containing ONLY the query parameters
 * managed by this collection view. Unrelated params (`guide`, `routerVersion`,
 * `mockScenario`, etc.) are excluded so they never trigger collection resets.
 */
export function extractManagedSearchSlice(
  params: URLSearchParams,
  config: Pick<CollectionUrlCodecConfig, "facetKeys" | "externalTokenParams">,
): string {
  const managedKeys = [
    "q",
    "preset",
    "sort",
    ...config.facetKeys,
    ...(config.externalTokenParams ?? []),
  ];
  const uniqueKeys = Array.from(new Set(managedKeys)).sort();
  const slice = new URLSearchParams();
  for (const key of uniqueKeys) {
    for (const val of params.getAll(key)) {
      slice.append(key, val);
    }
  }
  return slice.toString();
}

export function decodeCollectionUrl(
  params: URLSearchParams,
  config: CollectionUrlCodecConfig,
) {
  return readCollectionFromSearchParams(params, {
    facetKeys: config.facetKeys,
    allowedTokenKeys: config.allowedTokenKeys,
    externalTokenParams: config.externalTokenParams,
    allowedSortKeys: config.allowedSortKeys,
    allowedPresets: config.allowedPresets,
  });
}

export function encodeCollectionUrl(
  base: URLSearchParams,
  state: {
    q: string;
    facets: Record<string, string[]>;
    preset: string | null;
    sort: SortSpec | null;
  },
  config: CollectionUrlCodecConfig,
): URLSearchParams {
  return writeCollectionToSearchParams(base, state, {
    facetKeys: config.facetKeys,
    externalTokenParams: config.externalTokenParams,
    defaultPreset: config.defaultPreset,
    defaultSort: config.defaultSort,
  });
}
