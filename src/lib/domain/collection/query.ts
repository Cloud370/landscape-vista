/**
 * Tokenized search query parser, serializer, draft-aware autocomplete helpers,
 * and URLSearchParams codec.
 * Supports free text + `key:value` and quoted `key:"value with spaces"` tokens
 * while preserving IPv6/MAC colons as plain search terms when keys are constrained.
 */

interface QueryToken {
  key: string;
  value: string;
  raw: string;
}

export interface ParsedQuery {
  text: string;
  terms: string[];
  tokens: QueryToken[];
}

interface ActiveTokenDraft {
  start: number;
  end: number;
  key: string;
  rawValue: string;
  partial: string;
}

interface CollectionUrlState {
  q: string;
  facets: Record<string, string[]>;
  preset: string | null;
  sort: { key: string; dir: "asc" | "desc" } | null;
}

interface RawSegment {
  text: string;
  start: number;
  end: number;
  unclosedQuote: boolean;
}

const VALID_KEY_RE = /^[a-z][a-z0-9_-]*$/i;

function unquote(raw: string): string {
  if (raw.length >= 2 && ((raw.startsWith('"') && raw.endsWith('"')) || (raw.startsWith("'") && raw.endsWith("'")))) {
    const quote = raw[0]!;
    return raw.slice(1, -1).replaceAll(`\\${quote}`, quote).replaceAll("\\\\", "\\");
  }
  if (raw.length >= 1 && (raw.startsWith('"') || raw.startsWith("'"))) {
    const quote = raw[0]!;
    return raw.slice(1).replaceAll(`\\${quote}`, quote).replaceAll("\\\\", "\\");
  }
  return raw;
}

/**
 * Splits a query string into whitespace-delimited segments with exact `[start, end)` offsets,
 * respecting single- or double-quoted strings (including after a `key:` prefix).
 */
function scanSegments(raw: string): RawSegment[] {
  const segments: RawSegment[] = [];
  let start = -1;
  let quote: '"' | "'" | null = null;
  let escaping = false;

  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i]!;
    if (escaping) {
      escaping = false;
      continue;
    }
    if (ch === "\\" && quote !== null) {
      escaping = true;
      continue;
    }
    if (quote !== null) {
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      if (start < 0) start = i;
      quote = ch;
      continue;
    }
    if (/\s/.test(ch)) {
      if (start >= 0) {
        segments.push({ text: raw.slice(start, i), start, end: i, unclosedQuote: false });
        start = -1;
      }
      continue;
    }
    if (start < 0) start = i;
  }

  if (start >= 0) {
    segments.push({ text: raw.slice(start), start, end: raw.length, unclosedQuote: quote !== null });
  }
  return segments;
}

export function extractQueryPrefixDraft(raw: string): string {
  const last = scanSegments(raw).at(-1);
  return last?.end === raw.length ? last.text : "";
}

export function insertQueryTokenPrefix(raw: string, key: string): string {
  const draft = extractQueryPrefixDraft(raw);
  const before = draft && !/[:'"]/.test(draft) ? raw.slice(0, -draft.length) : raw;
  return [before.trimEnd(), `${key}:`].filter(Boolean).join(" ");
}

/**
 * Inspects the trailing segment of `raw` (when not followed by unquoted whitespace)
 * to identify an actively edited `key:` or `key:partial` or `key:"partial` token draft.
 */
export function extractActiveTokenDraft(
  raw: string,
  allowedKeys: ReadonlySet<string>,
): ActiveTokenDraft | null {
  if (!raw || /\s$/.test(raw)) {
    const segments = scanSegments(raw);
    const last = segments.at(-1);
    if (!last || !last.unclosedQuote) return null;
  }
  const segments = scanSegments(raw);
  const last = segments.at(-1);
  if (!last || last.end !== raw.length) return null;

  const colonIdx = last.text.indexOf(":");
  if (colonIdx <= 0) return null;
  const candidateKey = last.text.slice(0, colonIdx);
  const normKey = candidateKey.toLowerCase();
  if (!allowedKeys.has(normKey)) return null;

  const rawValue = last.text.slice(colonIdx + 1);
  // A closed quoted token (e.g. `flow:"HK Stream"`) is complete, not an active draft.
  if (
    rawValue.length >= 2
    && !last.unclosedQuote
    && ((rawValue.startsWith('"') && rawValue.endsWith('"')) || (rawValue.startsWith("'") && rawValue.endsWith("'")))
  ) {
    return null;
  }

  return {
    start: last.start,
    end: last.end,
    key: normKey,
    rawValue,
    partial: unquote(rawValue).trim(),
  };
}

/**
 * Removes an active trailing draft segment (e.g. `flow:` or `flow:"HK St`) so autocomplete
 * candidate counts and facets are not filtered down to zero by an incomplete prefix.
 */
export function stripActiveTokenDraft(
  raw: string,
  allowedKeys: ReadonlySet<string>,
): string {
  const draft = extractActiveTokenDraft(raw, allowedKeys);
  if (!draft) return raw;
  return `${raw.slice(0, draft.start)}${raw.slice(draft.end)}`.replace(/\s{2,}/g, " ").trim();
}

export function parseQuery(raw: string, allowedKeys?: ReadonlySet<string>): ParsedQuery {
  const segments = scanSegments(raw.trim());
  const terms: string[] = [];
  const tokens: QueryToken[] = [];

  for (const seg of segments) {
    const segment = seg.text;
    const colonIdx = segment.indexOf(":");
    if (colonIdx > 0) {
      const candidateKey = segment.slice(0, colonIdx);
      const normKey = candidateKey.toLowerCase();
      const rawValue = segment.slice(colonIdx + 1);
      const isAllowed = allowedKeys
        ? allowedKeys.has(normKey)
        : VALID_KEY_RE.test(candidateKey) && (rawValue.startsWith('"') || rawValue.startsWith("'") || !rawValue.includes(":"));

      if (isAllowed) {
        // Ignore empty `key:` or unclosed quote draft `key:"...` while user is mid-edit.
        if (rawValue.length === 0 || seg.unclosedQuote) {
          continue;
        }
        const value = unquote(rawValue).trim();
        if (value.length > 0) {
          tokens.push({ key: normKey, value, raw: segment });
        }
        continue;
      }
    }
    const cleanTerm = unquote(segment).trim();
    if (cleanTerm.length > 0) terms.push(cleanTerm);
  }

  return {
    text: terms.join(" "),
    terms,
    tokens,
  };
}

export function formatQueryToken(key: string, value: string): string {
  const cleanKey = key.trim().toLowerCase();
  const cleanVal = value.trim();
  if (/[\s"']/.test(cleanVal)) {
    const escaped = cleanVal.replaceAll("\\", "\\\\").replaceAll('"', '\\"');
    return `${cleanKey}:"${escaped}"`;
  }
  return `${cleanKey}:${cleanVal}`;
}

export function serializeQuery(input: {
  terms?: readonly string[];
  tokens?: readonly Pick<QueryToken, "key" | "value">[];
}): string {
  const parts: string[] = [];
  for (const token of input.tokens ?? []) {
    if (!token.key.trim() || !token.value.trim()) continue;
    parts.push(formatQueryToken(token.key, token.value));
  }
  for (const term of input.terms ?? []) {
    const trimmed = term.trim();
    if (!trimmed) continue;
    parts.push(/\s/.test(trimmed) ? `"${trimmed.replaceAll('"', '\\"')}"` : trimmed);
  }
  return parts.join(" ");
}

export function removeQueryToken(
  raw: string,
  key: string,
  value: string,
  allowedKeys?: ReadonlySet<string>,
): string {
  const parsed = parseQuery(raw, allowedKeys);
  const targetKey = key.toLowerCase();
  const targetVal = value.toLowerCase();
  const remaining = parsed.tokens.filter(
    (token) => !(token.key === targetKey && token.value.toLowerCase() === targetVal),
  );
  return serializeQuery({ tokens: remaining, terms: parsed.terms });
}

export function removeQueryText(raw: string, allowedKeys?: ReadonlySet<string>): string {
  const parsed = parseQuery(raw, allowedKeys);
  return serializeQuery({ tokens: parsed.tokens, terms: [] });
}

/**
 * Inserts or replaces a token cleanly. When the input ends with an active draft for `key`
 * (including unclosed quoted drafts such as `flow:"HK St`), replaces the exact `[start, end)`
 * range rather than splitting on whitespace.
 */
export function upsertQueryToken(
  raw: string,
  key: string,
  value: string,
  allowedKeys?: ReadonlySet<string>,
): string {
  const targetKey = key.trim().toLowerCase();
  const targetVal = value.trim();
  if (!targetKey || !targetVal) return raw;

  const keySet = allowedKeys ? new Set([...allowedKeys, targetKey]) : new Set([targetKey]);
  const draft = extractActiveTokenDraft(raw, keySet);
  const formatted = formatQueryToken(targetKey, targetVal);

  let candidate: string;
  if (draft && draft.key === targetKey) {
    const before = raw.slice(0, draft.start).trimEnd();
    const after = raw.slice(draft.end).trimStart();
    candidate = [before, formatted, after].filter(Boolean).join(" ");
  } else {
    candidate = [raw.trim(), formatted].filter(Boolean).join(" ");
  }

  // Deduplicate identical key+value tokens while keeping user ordering intact.
  const parsed = parseQuery(candidate, allowedKeys);
  const seen = new Set<string>();
  const dedupedTokens: QueryToken[] = [];
  for (const token of parsed.tokens) {
    const sig = `${token.key}:${token.value.toLowerCase()}`;
    if (seen.has(sig)) continue;
    seen.add(sig);
    dedupedTokens.push(token);
  }
  return serializeQuery({ tokens: dedupedTokens, terms: parsed.terms });
}

export function readCollectionFromSearchParams(
  params: URLSearchParams,
  config: {
    facetKeys: readonly string[];
    allowedTokenKeys?: ReadonlySet<string>;
    externalTokenParams?: readonly string[];
    allowedSortKeys?: readonly string[];
    allowedPresets?: readonly string[];
  },
): CollectionUrlState {
  let q = (params.get("q") ?? "").trim();

  // Deep-link shortcuts such as `?ip=192.0.2.30` or `?flow=10` inject into query tokens.
  for (const key of config.externalTokenParams ?? []) {
    const values = params.getAll(key).map((v) => v.trim()).filter(Boolean);
    for (const value of values) {
      q = upsertQueryToken(q, key, value, config.allowedTokenKeys);
    }
  }

  const facets: Record<string, string[]> = {};
  for (const key of config.facetKeys) {
    const values = Array.from(new Set(params.getAll(key).map((v) => v.trim()).filter(Boolean)));
    if (values.length > 0) {
      facets[key] = values;
    }
  }

  const rawPreset = params.get("preset")?.trim() ?? null;
  const preset =
    rawPreset && (!config.allowedPresets || config.allowedPresets.includes(rawPreset))
      ? rawPreset
      : null;

  let sort: { key: string; dir: "asc" | "desc" } | null = null;
  const rawSort = params.get("sort")?.trim();
  if (rawSort) {
    const [key, dir] = rawSort.split(":");
    if (
      key
      && (dir === "asc" || dir === "desc")
      && (!config.allowedSortKeys || config.allowedSortKeys.includes(key))
    ) {
      sort = { key, dir };
    }
  }

  return { q, facets, preset, sort };
}

export function writeCollectionToSearchParams(
  base: URLSearchParams,
  state: CollectionUrlState,
  config: {
    facetKeys: readonly string[];
    externalTokenParams?: readonly string[];
    defaultPreset?: string | null;
    defaultSort?: { key: string; dir: "asc" | "desc" } | null;
  },
): URLSearchParams {
  const next = new URLSearchParams(base);
  const managed = new Set<string>(["q", "preset", "sort", ...config.facetKeys, ...(config.externalTokenParams ?? [])]);
  for (const key of managed) next.delete(key);

  const cleanQ = state.q.trim();
  if (cleanQ) next.set("q", cleanQ);

  for (const key of config.facetKeys) {
    const vals = state.facets[key] ?? [];
    for (const val of vals) {
      if (val.trim()) next.append(key, val);
    }
  }

  if (state.preset && state.preset !== config.defaultPreset) {
    next.set("preset", state.preset);
  }

  if (
    state.sort
    && (!config.defaultSort
      || state.sort.key !== config.defaultSort.key
      || state.sort.dir !== config.defaultSort.dir)
  ) {
    next.set("sort", `${state.sort.key}:${state.sort.dir}`);
  }

  return next;
}
