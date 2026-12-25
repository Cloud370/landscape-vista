/**
 * Unified query predicate shared by normal filtering, empty-state recovery evaluation,
 * autocomplete candidate scoping, and live silent-group matching.
 */

import { matchesRowTerm, type SearchableRowFields } from "./match.ts";
import type { ParsedQuery } from "./query.ts";

export function matchesCollectionQuery<T>(
  item: T,
  parsedQuery: ParsedQuery,
  getTextFields: (item: T) => SearchableRowFields,
  tokenMatchers?: Readonly<Record<string, (item: T, value: string) => boolean>>,
  options?: { excludeText?: boolean; excludeTokenIndex?: number },
): boolean {
  const excludeText = Boolean(options?.excludeText);
  const excludeTokenIndex = options?.excludeTokenIndex ?? -1;

  if (!excludeText && parsedQuery.terms.length > 0) {
    const fields = getTextFields(item);
    for (const term of parsedQuery.terms) {
      if (!matchesRowTerm(fields, term)) return false;
    }
  }

  if (parsedQuery.tokens.length > 0) {
    const matchers = tokenMatchers ?? {};
    for (let i = 0; i < parsedQuery.tokens.length; i++) {
      if (i === excludeTokenIndex) continue;
      const token = parsedQuery.tokens[i]!;
      const matcher = matchers[token.key];
      if (matcher) {
        if (!matcher(item, token.value)) return false;
      } else {
        const fields = getTextFields(item);
        if (!matchesRowTerm(fields, token.value)) return false;
      }
    }
  }

  return true;
}
