import type {
  DnsOutcome,
  DnsSortKey,
  DnsSummaryData,
  GetDnsHistoryParams,
  SortOrder,
} from "../../../lib/api/insights-meta.ts";
import { parseQuery, serializeQuery, upsertQueryToken } from "../../../lib/domain/collection/query.ts";
import { isBareIpAddress } from "../../../lib/domain/flow-identity.ts";
import { dnsQuery } from "../../../lib/domain/insights.ts";
import type { FlowDisplayMeta } from "../connections/model.ts";

export type DnsWindowKey = "5m" | "1h" | "6h" | "24h";
export type DnsPresetId = "all" | "slow" | "block" | "filter" | "error" | "hit";

export const DNS_WINDOWS: readonly DnsWindowKey[] = ["5m", "1h", "6h", "24h"];
export const DNS_PRESETS: readonly DnsPresetId[] = ["all", "slow", "block", "filter", "error", "hit"];
export const SLOW_QUERY_THRESHOLD_MS = 200;
export const DNS_QUERY_TYPES: readonly string[] = ["A", "AAAA", "HTTPS", "TXT", "SRV", "CNAME", "MX", "PTR"];
const DNS_TOKEN_KEYS = ["domain", "src", "type", "flow", "status"] as const;
export const DNS_TOKEN_KEY_SET: ReadonlySet<string> = new Set(DNS_TOKEN_KEYS);

export const DNS_WINDOW_MS: Readonly<Record<DnsWindowKey, number>> = {
  "5m": 5 * 60_000,
  "1h": 60 * 60_000,
  "6h": 6 * 60 * 60_000,
  "24h": 24 * 60 * 60_000,
};

const VALID_OUTCOMES: ReadonlySet<string> = new Set<DnsOutcome>([
  "hit", "local", "normal", "filter", "block", "nxdomain", "error",
]);

interface DnsUrlState {
  window: DnsWindowKey;
  preset: DnsPresetId;
  rawQuery: string;
}

interface DnsCompositionSegment {
  key: "cached" | "forwarded" | "filtered" | "blocked" | "failures";
  tone: "cache" | "dnsMiss" | "dnsFilter" | "dnsBlock" | "dnsError";
  value: number;
  isError: boolean;
}

export function isValidDnsOutcome(raw: string): raw is DnsOutcome {
  return VALID_OUTCOMES.has(raw);
}

export function parseDnsWindow(raw: string | null): DnsWindowKey {
  if (raw === "1h" || raw === "6h" || raw === "24h" || raw === "5m") return raw;
  return "5m";
}

export function parseDnsPreset(raw: string | null): DnsPresetId {
  if (raw === "slow" || raw === "block" || raw === "filter" || raw === "error" || raw === "hit" || raw === "all") {
    return raw;
  }
  return "all";
}

export function readDnsStateFromSearchParams(params: URLSearchParams): DnsUrlState {
  const window = parseDnsWindow(params.get("window"));
  let preset = parseDnsPreset(params.get("preset"));
  let rawQuery = (params.get("q") ?? "").trim();

  const domain = params.get("domain")?.trim();
  if (domain) rawQuery = upsertQueryToken(rawQuery, "domain", domain, DNS_TOKEN_KEY_SET);

  const src = params.get("src")?.trim();
  if (src) rawQuery = upsertQueryToken(rawQuery, "src", src, DNS_TOKEN_KEY_SET);

  const type = params.get("type")?.trim();
  if (type) rawQuery = upsertQueryToken(rawQuery, "type", type.toUpperCase(), DNS_TOKEN_KEY_SET);

  const flow = params.get("flow")?.trim();
  if (flow) rawQuery = upsertQueryToken(rawQuery, "flow", flow, DNS_TOKEN_KEY_SET);

  const status = params.get("status")?.trim().toLowerCase();
  if (status && isValidDnsOutcome(status)) {
    if (status === "block" || status === "filter" || status === "error" || status === "hit") {
      preset = status;
    } else {
      rawQuery = upsertQueryToken(rawQuery, "status", status, DNS_TOKEN_KEY_SET);
    }
  }

  return { window, preset, rawQuery };
}

const DNS_MANAGED_URL_KEYS = ["window", "preset", "q", "domain", "src", "type", "flow", "status"] as const;

export function extractManagedDnsSearchSlice(params: URLSearchParams): string {
  const slice = new URLSearchParams();
  for (const key of DNS_MANAGED_URL_KEYS) {
    for (const val of params.getAll(key)) {
      slice.append(key, val);
    }
  }
  return slice.toString();
}

export function stripStatusTokens(raw: string): string {
  const parsed = parseQuery(raw, DNS_TOKEN_KEY_SET);
  const remaining = parsed.tokens.filter((token) => token.key !== "status");
  return serializeQuery({ tokens: remaining, terms: parsed.terms });
}

export function writeDnsStateToSearchParams(base: URLSearchParams, state: DnsUrlState): URLSearchParams {
  const next = new URLSearchParams(base);
  for (const key of DNS_MANAGED_URL_KEYS) {
    next.delete(key);
  }
  if (state.window !== "5m") next.set("window", state.window);
  if (state.preset !== "all") next.set("preset", state.preset);
  if (state.rawQuery.trim()) next.set("q", state.rawQuery.trim());
  return next;
}

export function resolveFlowTokenToId(
  raw: string,
  flows: ReadonlyMap<number, FlowDisplayMeta>,
): number | undefined {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  const asNum = Number(trimmed);
  if (Number.isInteger(asNum) && asNum >= 0) return asNum;
  const lower = trimmed.toLowerCase();
  for (const flow of flows.values()) {
    if (flow.label.toLowerCase() === lower) return flow.flowId;
  }
  for (const flow of flows.values()) {
    if (flow.label.toLowerCase().includes(lower)) return flow.flowId;
  }
  return undefined;
}

interface ParsedDnsFilters {
  domain?: string;
  srcIp?: string;
  queryType?: string;
  flowId?: number;
  flowToken?: string;
  status?: DnsOutcome;
  minDurationMs?: number;
  hasExplicitFilters: boolean;
}

export function parseDnsFilters(
  rawQuery: string,
  preset: DnsPresetId,
  flows: ReadonlyMap<number, FlowDisplayMeta>,
): ParsedDnsFilters {
  const parsed = parseQuery(rawQuery, DNS_TOKEN_KEY_SET);
  let domain: string | undefined;
  let srcIp: string | undefined;
  let queryType: string | undefined;
  let flowId: number | undefined;
  let flowToken: string | undefined;
  let status: DnsOutcome | undefined;

  for (const token of parsed.tokens) {
    if (token.key === "domain") domain = token.value;
    else if (token.key === "src") srcIp = token.value;
    else if (token.key === "type") queryType = token.value.toUpperCase();
    else if (token.key === "flow") {
      flowToken = token.value;
      flowId = resolveFlowTokenToId(flowToken, flows);
    }
    else if (token.key === "status") {
      const lower = token.value.toLowerCase();
      if (isValidDnsOutcome(lower)) status = lower;
    }
  }

  if (parsed.text) {
    if (!srcIp && isBareIpAddress(parsed.text)) {
      srcIp = parsed.text;
    } else if (!domain) {
      domain = parsed.text;
    }
  }

  let minDurationMs: number | undefined;
  if (preset === "slow") {
    minDurationMs = SLOW_QUERY_THRESHOLD_MS;
  } else if (preset !== "all") {
    // Explicit outcome presets always override any leftover `status:` token.
    status = preset;
  }

  const hasExplicitFilters = Boolean(domain || srcIp || queryType || flowId !== undefined || status || minDurationMs !== undefined);
  return { domain, srcIp, queryType, flowId, flowToken, status, minDurationMs, hasExplicitFilters };
}

export function buildDnsHistoryServerParams(input: {
  rawQuery: string;
  preset: DnsPresetId;
  window: DnsWindowKey;
  sortKey: DnsSortKey;
  sortOrder: SortOrder;
  limit: number;
  offset: number;
  nowMs: number;
  flows: ReadonlyMap<number, FlowDisplayMeta>;
}): GetDnsHistoryParams {
  const parsed = parseDnsFilters(input.rawQuery, input.preset, input.flows);
  const startTime = Math.max(0, input.nowMs - DNS_WINDOW_MS[input.window]);
  return dnsQuery({
    start_time: startTime,
    end_time: input.nowMs,
    domain: parsed.domain,
    src_ip: parsed.srcIp,
    query_type: parsed.queryType,
    flow_id: parsed.flowId,
    status: parsed.status,
    min_duration_ms: parsed.minDurationMs,
    sort_key: input.sortKey,
    sort_order: input.sortOrder,
    limit: input.limit,
    offset: input.offset,
  });
}

export function buildDnsCompositionSegments(summary: DnsSummaryData | null): DnsCompositionSegment[] {
  if (!summary) return [];
  const forwarded = Math.max(0, summary.effective - summary.cacheHits);
  const slices: DnsCompositionSegment[] = [
    { key: "cached", tone: "cache", value: summary.cacheHits, isError: false },
    { key: "forwarded", tone: "dnsMiss", value: forwarded, isError: false },
    { key: "filtered", tone: "dnsFilter", value: summary.filtered, isError: false },
    { key: "blocked", tone: "dnsBlock", value: summary.blocked, isError: false },
  ];
  if (summary.errors > 0) {
    slices.push({ key: "failures", tone: "dnsError", value: summary.errors, isError: true });
  }
  return slices;
}

export function formatDnsSharePct(value: number, total: number): string {
  if (total <= 0 || value <= 0) return "0%";
  const pct = (value * 100) / total;
  if (pct < 1) return "<1%";
  return `${Math.round(pct)}%`;
}

export function formatDnsCacheHitRate(summary: DnsSummaryData | null): string {
  if (!summary || summary.cacheHitPct === null) return "--";
  return `${summary.cacheHitPct}%`;
}
