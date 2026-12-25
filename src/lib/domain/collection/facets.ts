/**
 * Pure cross-faceted counting and smart empty-state recovery attribution.
 */

export interface FacetOption {
  value: string;
  label: string;
  count: number;
  color?: string;
  meta?: string;
}

export interface FacetSpec<T> {
  id: string;
  label: string;
  multi?: boolean;
  getValues: (item: T) => readonly string[];
  formatOption?: (value: string) => { label: string; color?: string; meta?: string };
}

export interface ComputedFacet {
  id: string;
  label: string;
  multi: boolean;
  options: FacetOption[];
  selected: string[];
  /** Automatically hidden when <= 1 distinct option exists and nothing is selected. */
  hidden: boolean;
}

export interface ActiveCondition {
  id: string;
  kind: "text" | "token" | "facet" | "preset" | "external";
  key: string;
  value?: string;
  label: string;
  valueLabel?: string;
}

export interface EmptyRecoveryHint {
  condition: ActiveCondition;
  recoveredCount: number;
}

export function matchesFacetSelection<T>(
  item: T,
  specs: readonly FacetSpec<T>[],
  activeFacets: Readonly<Record<string, readonly string[]>>,
  excludeFacetId?: string,
): boolean {
  for (const spec of specs) {
    if (spec.id === excludeFacetId) continue;
    const selected = activeFacets[spec.id];
    if (!selected || selected.length === 0) continue;
    const itemValues = spec.getValues(item);
    const matched = selected.some((sel) => itemValues.includes(sel));
    if (!matched) return false;
  }
  return true;
}

/**
 * Computes per-facet option counts using standard cross-filtering:
 * for facet F, counts reflect all items passing `basePredicate`, every OTHER active facet,
 * and optional row-level projection (`projectForFacet`) excluding facet F itself.
 */
export function computeFacetCounts<T>(
  items: readonly T[],
  specs: readonly FacetSpec<T>[],
  activeFacets: Readonly<Record<string, readonly string[]>>,
  basePredicate?: (item: T) => boolean,
  projectForFacet?: (item: T, excludeFacetId: string) => T | null,
): ComputedFacet[] {
  const baseItems = basePredicate ? items.filter(basePredicate) : items;

  return specs.map((spec) => {
    const selected = [...(activeFacets[spec.id] ?? [])];
    const counts = new Map<string, number>();

    // Track all distinct option keys present across baseItems (and selected keys) so labels stay known.
    for (const item of baseItems) {
      if (!matchesFacetSelection(item, specs, activeFacets, spec.id)) continue;
      const effectiveItem = projectForFacet ? projectForFacet(item, spec.id) : item;
      if (effectiveItem === null) continue;
      const uniqueVals = new Set(spec.getValues(effectiveItem));
      for (const val of uniqueVals) {
        if (!val) continue;
        counts.set(val, (counts.get(val) ?? 0) + 1);
      }
    }

    for (const sel of selected) {
      if (!counts.has(sel)) counts.set(sel, 0);
    }

    const options: FacetOption[] = Array.from(counts.entries())
      .map(([value, count]) => {
        const formatted = spec.formatOption?.(value);
        return {
          value,
          label: formatted?.label ?? value,
          count,
          ...(formatted?.color ? { color: formatted.color } : {}),
          ...(formatted?.meta ? { meta: formatted.meta } : {}),
        };
      })
      .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));

    return {
      id: spec.id,
      label: spec.label,
      multi: spec.multi ?? true,
      options,
      selected,
      hidden: options.length <= 1 && selected.length === 0,
    };
  });
}

/**
 * When the combined filter set yields zero rows, evaluates dropping each single condition
 * and returns recovery suggestions ordered by the number of rows restored (highest first).
 */
export function computeEmptyRecovery(
  conditions: readonly ActiveCondition[],
  evaluateExcluding: (excludedConditionId: string) => number,
  maxHints = 3,
): EmptyRecoveryHint[] {
  if (conditions.length === 0) return [];
  const hints: EmptyRecoveryHint[] = [];
  for (const condition of conditions) {
    const recoveredCount = evaluateExcluding(condition.id);
    if (recoveredCount > 0) {
      hints.push({ condition, recoveredCount });
    }
  }
  hints.sort((a, b) => b.recoveredCount - a.recoveredCount);
  return hints.slice(0, Math.max(1, maxHints));
}
