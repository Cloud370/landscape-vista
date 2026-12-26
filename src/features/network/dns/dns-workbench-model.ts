/**
 * Pure domain view-model for `/network/dns`:
 * service status normalization, flow-scoped rule grouping, provable shadowing detection,
 * shared upstream reverse-reference indexing, redirect verdict classification, and
 * read-only domain probe matching.
 */

import type { buildDnsConfigBundle } from "../../../lib/domain/dns.ts";
import { compareRuleIds, parseRulePriority, RULE_PRIORITY_MAX } from "../../../lib/domain/policy.ts";
import { flowColorForId } from "../../../lib/domain/flow-colors.ts";
import { normalizeDomainInput } from "../../../lib/domain/overview.ts";
import type { mapLiveTrace } from "../../../lib/domain/trace.ts";

type DnsConfigBundle = ReturnType<typeof buildDnsConfigBundle>;
type DnsUpstreamBundleItem = DnsConfigBundle["upstreams"][number];
export type DnsUpstreamConfig = DnsUpstreamBundleItem["config"];
type DnsRuleBundleItem = DnsConfigBundle["rules"][number];
export type DnsRuleConfig = DnsRuleBundleItem["config"];
type DnsRedirectBundleItem = DnsConfigBundle["redirects"][number];
export type DnsRedirectConfig = DnsRedirectBundleItem["config"];
type DnsDynamicBatch = NonNullable<DnsConfigBundle["dynamic"]>[number];
type DnsDynamicRecordEntry = DnsDynamicBatch["records"][number];
type DnsServiceStatus = NonNullable<DnsConfigBundle["service"]>;
type DnsFlowStatus = NonNullable<DnsConfigBundle["flowStatuses"]>[number];
export type DnsRuleSource = DnsRuleConfig["source"][number];
export type DnsFilterKind = DnsRuleConfig["filter"];
export type DnsUpstreamModeKind = DnsUpstreamConfig["mode"]["t"];
export type DnsRedirectAnswerMode = DnsRedirectConfig["answer_mode"];
export type DnsFlowMark = DnsRuleConfig["mark"];
export type DnsFlowMarkActionKind = DnsFlowMark["action"]["t"];
export type DnsTraceOutcome = ReturnType<typeof mapLiveTrace>;

type DnsServiceDisplayState =
  | "running"
  | "stopped"
  | "starting"
  | "idle"
  | "degraded"
  | "failed"
  | "unknown";

export interface DnsServiceSummary {
  state: DnsServiceDisplayState;
  tone: "healthy" | "warn" | "danger" | "hint";
  canStart: boolean;
  canStop: boolean;
  runningFlows: number;
  totalFlows: number;
  failedFlows: number;
  startingFlows: number;
  idleFlows: number;
  advertisedDoh: DnsServiceStatus["advertised_doh"];
}

export function normalizeDnsServiceStatus(service: DnsConfigBundle["service"]): DnsServiceSummary {
  if (!service) {
    return {
      state: "unknown",
      tone: "hint",
      canStart: false,
      canStop: false,
      runningFlows: 0,
      totalFlows: 0,
      failedFlows: 0,
      startingFlows: 0,
      idleFlows: 0,
      advertisedDoh: null,
    };
  }

  const state: DnsServiceDisplayState = service.phase;
  const tone: DnsServiceSummary["tone"] =
    state === "running"
      ? "healthy"
      : state === "degraded" || state === "starting"
        ? "warn"
        : state === "failed"
          ? "danger"
          : "hint";

  return {
    state,
    tone,
    canStart: state === "stopped" || state === "failed",
    canStop: state === "running" || state === "degraded" || state === "starting" || state === "idle",
    runningFlows: service.running_flows,
    totalFlows: service.total_flows,
    failedFlows: service.failed_flows,
    startingFlows: service.starting_flows,
    idleFlows: service.idle_flows,
    advertisedDoh: service.advertised_doh ?? null,
  };
}

function formatHostPort(host: string, port: number): string {
  return `${host.includes(":") ? `[${host}]` : host}:${port}`;
}

export function defaultPortForUpstreamMode(mode: DnsUpstreamModeKind): number {
  switch (mode) {
    case "plaintext":
      return 53;
    case "https":
      return 443;
    case "tls":
    case "quic":
      return 853;
  }
}

function formatUpstreamTraceSignature(
  upstream: Pick<DnsUpstreamBundleItem, "protocol" | "address" | "port">,
): string {
  const hosts = Array.isArray(upstream.address) ? upstream.address : [upstream.address];
  if (hosts.length === 0) return "";
  return `${upstream.protocol} ${hosts.map((host) => formatHostPort(host, upstream.port)).join(", ")}`;
}

function formatUpstreamEndpoint(item: DnsUpstreamBundleItem): string {
  const { config, port } = item;
  const { mode } = config;
  if (mode.t === "https") {
    const host = port === 443 ? mode.domain : formatHostPort(mode.domain, port);
    const endpoint = mode.http_endpoint?.trim() || "/dns-query";
    return `${host}${endpoint}`;
  }
  if (mode.t === "tls" || mode.t === "quic") {
    return formatHostPort(mode.domain, port);
  }
  return config.ips.map((ip) => formatHostPort(ip, port)).join(", ");
}

export function canonicalSourceSignature(source: DnsRuleSource): string {
  if (source.t === "geo_key") {
    const name = source.name.trim().toLowerCase();
    const key = source.key.trim().toLowerCase();
    const attr = (source.attribute_key ?? "").trim().toLowerCase();
    const inv = source.inverse ? "1" : "0";
    return `geo:${name}|${key}|${attr}|${inv}`;
  }
  const value =
    source.match_type === "full" || source.match_type === "domain"
      ? source.value.trim().toLowerCase().replace(/\.+$/, "")
      : source.match_type === "plain"
        ? source.value.trim().toLowerCase()
        : source.value.trim();
  return `cfg:${source.match_type}:${value}`;
}

interface DescribedRuleSource {
  kind: "geo" | "full" | "domain" | "regex" | "plain";
  value: string;
  sourceName?: string;
  attribute?: string | null;
  inverse?: boolean;
}

export function describeRuleSource(source: DnsRuleSource): DescribedRuleSource {
  if (source.t === "geo_key") {
    return {
      kind: "geo",
      value: source.key,
      sourceName: source.name,
      attribute: source.attribute_key,
      inverse: source.inverse,
    };
  }
  return {
    kind: source.match_type,
    value: source.value,
  };
}

type ShadowedReason = "earlier_catch_all" | "duplicate_source";

interface ShadowedByRef {
  id: string;
  index: number;
  name: string;
  reason: ShadowedReason;
}

export interface DnsPipelineRule extends DnsRuleBundleItem {
  id: string;
  shadowedBy: ShadowedByRef | null;
  upstreamMissing: boolean;
  hasRoutingMark: boolean;
}

function stableRuleId(rule: DnsRuleBundleItem): string {
  return rule.config.id ?? `flow-${rule.flowId}-idx-${rule.index}`;
}

/**
 * Marks a rule as provably shadowed ONLY when an earlier *enabled* rule in the
 * same flow either matches all domains (`source.length === 0`) or has an
 * identical single source signature. Never guesses regex or GeoSite overlap.
 */
export function annotateFlowRules(rulesInSameFlow: readonly DnsRuleBundleItem[]): DnsPipelineRule[] {
  const sorted = [...rulesInSameFlow].sort(
    (a, b) => a.index - b.index || compareRuleIds(a.config.id, b.config.id),
  );

  let firstCatchAll: { id: string; index: number; name: string } | null = null;
  const seenSingleSources = new Map<string, { id: string; index: number; name: string }>();

  return sorted.map((rule) => {
    const id = stableRuleId(rule);
    let shadowedBy: ShadowedByRef | null = null;

    if (rule.config.enable) {
      if (firstCatchAll) {
        shadowedBy = { ...firstCatchAll, reason: "earlier_catch_all" };
      } else if (rule.config.source.length === 1) {
        const onlySource = rule.config.source[0]!;
        const sig = canonicalSourceSignature(onlySource);
        const earlier = seenSingleSources.get(sig);
        if (earlier) {
          shadowedBy = { ...earlier, reason: "duplicate_source" };
        } else {
          seenSingleSources.set(sig, {
            id,
            index: rule.index,
            name: rule.config.name.trim(),
          });
        }
      }

      if (rule.matchesAll && !firstCatchAll) {
        firstCatchAll = {
          id,
          index: rule.index,
          name: rule.config.name.trim(),
        };
      }
    }

    return {
      ...rule,
      id,
      shadowedBy,
      upstreamMissing: rule.upstream === null,
      hasRoutingMark: rule.config.mark.action.t !== "keep_going",
    };
  });
}

export interface DnsFlowLane {
  flowId: number;
  isDefault: boolean;
  flowName: string | null;
  color: string;
  status: DnsFlowStatus | null;
  rules: DnsPipelineRule[];
  enabledCount: number;
  totalCount: number;
  shadowedCount: number;
  missingUpstreamCount: number;
}

export function buildFlowLanes(
  bundle: DnsConfigBundle,
  flowNameById?: ReadonlyMap<number, string>,
): DnsFlowLane[] {
  const rulesByFlow = new Map<number, DnsRuleBundleItem[]>();
  const statusByFlow = new Map<number, DnsFlowStatus>();
  const flowIds = new Set<number>([0, ...(flowNameById?.keys() ?? [])]);

  for (const rule of bundle.rules) {
    flowIds.add(rule.flowId);
    if (rule.config.mark.action.t === "redirect") flowIds.add(rule.config.mark.flow_id);
    const list = rulesByFlow.get(rule.flowId);
    if (list) list.push(rule);
    else rulesByFlow.set(rule.flowId, [rule]);
  }

  for (const status of bundle.flowStatuses ?? []) {
    flowIds.add(status.flow_id);
    statusByFlow.set(status.flow_id, status);
  }

  return [...flowIds]
    .sort((a, b) => a - b)
    .map((flowId) => {
      const annotated = annotateFlowRules(rulesByFlow.get(flowId) ?? []);
      return {
        flowId,
        isDefault: flowId === 0,
        flowName: flowNameById?.get(flowId) ?? null,
        color: flowColorForId(flowId),
        status: statusByFlow.get(flowId) ?? null,
        rules: annotated,
        enabledCount: annotated.filter((r) => r.config.enable).length,
        totalCount: annotated.length,
        shadowedCount: annotated.filter((r) => r.shadowedBy !== null).length,
        missingUpstreamCount: annotated.filter((r) => r.upstreamMissing).length,
      };
    });
}

export interface DnsUpstreamIndexItem extends DnsUpstreamBundleItem {
  id: string;
  modeKind: DnsUpstreamModeKind;
  displayName: string;
  endpointSummary: string;
  traceSignature: string;
  ruleCount: number;
  enabledRuleCount: number;
  referencingRuleIds: string[];
  flowIds: number[];
  hasBindConfig: boolean;
  bindAddr4: string | null;
  bindAddr6: string | null;
  httpEndpoint: string | null;
}

export function buildUpstreamIndex(bundle: DnsConfigBundle): DnsUpstreamIndexItem[] {
  const refMap = new Map<
    string,
    { ruleIds: string[]; enabled: number; flowIds: Set<number> }
  >();

  for (const rule of bundle.rules) {
    const uid = rule.config.upstream_id;
    let bucket = refMap.get(uid);
    if (!bucket) {
      bucket = { ruleIds: [], enabled: 0, flowIds: new Set<number>() };
      refMap.set(uid, bucket);
    }
    bucket.ruleIds.push(stableRuleId(rule));
    if (rule.config.enable) bucket.enabled += 1;
    bucket.flowIds.add(rule.flowId);
  }

  const items: DnsUpstreamIndexItem[] = bundle.upstreams.map((item, idx) => {
    const id = item.config.id ?? `upstream-${idx}`;
    const refs = refMap.get(id);
    const endpointSummary = formatUpstreamEndpoint(item);
    const displayName =
      item.config.remark.trim() || item.config.name?.trim() || endpointSummary;
    const bindAddr4 = item.config.bind_config?.bind_addr4?.trim() || null;
    const bindAddr6 = item.config.bind_config?.bind_addr6?.trim() || null;
    const httpEndpoint =
      item.config.mode.t === "https" ? (item.config.mode.http_endpoint?.trim() || null) : null;

    return {
      ...item,
      id,
      modeKind: item.config.mode.t,
      displayName,
      endpointSummary,
      traceSignature: formatUpstreamTraceSignature(item),
      ruleCount: refs?.ruleIds.length ?? 0,
      enabledRuleCount: refs?.enabled ?? 0,
      referencingRuleIds: refs?.ruleIds ?? [],
      flowIds: refs ? [...refs.flowIds].sort((a, b) => a - b) : [],
      hasBindConfig: Boolean(bindAddr4 || bindAddr6),
      bindAddr4,
      bindAddr6,
      httpEndpoint,
    };
  });

  return items.sort(
    (a, b) =>
      b.ruleCount - a.ruleCount ||
      a.displayName.localeCompare(b.displayName) ||
      a.id.localeCompare(b.id),
  );
}

export type DnsRedirectVerdict = "block" | "local" | "static";

export function classifyRedirectVerdict(entry: {
  blocked: boolean;
  local: boolean;
}): DnsRedirectVerdict {
  if (entry.blocked) return "block";
  if (entry.local) return "local";
  return "static";
}

export interface DnsStaticRedirectView extends DnsRedirectBundleItem {
  id: string;
  verdict: DnsRedirectVerdict;
  applyFlows: number[];
  displayName: string;
}

export function buildStaticRedirectViews(bundle: DnsConfigBundle): DnsStaticRedirectView[] {
  return bundle.redirects.map((entry, idx) => {
    const id = entry.config.id ?? `redirect-${idx}`;
    const firstSource = entry.config.match_rules[0];
    const fallbackLabel = firstSource
      ? firstSource.t === "geo_key"
        ? firstSource.key
        : firstSource.value
      : id;
    return {
      ...entry,
      id,
      verdict: classifyRedirectVerdict(entry),
      applyFlows: [...entry.config.apply_flows].sort((a, b) => a - b),
      displayName: entry.config.remark.trim() || entry.config.name?.trim() || fallbackLabel,
    };
  });
}

interface DnsDynamicRecordView extends DnsDynamicRecordEntry {
  verdict: DnsRedirectVerdict;
}

interface DnsDynamicBatchView {
  sourceId: string;
  flowId: number | null;
  global: boolean;
  records: DnsDynamicRecordView[];
}

export type DnsDynamicState =
  | { status: "unavailable"; batches: readonly DnsDynamicBatchView[]; totalRecords: 0 }
  | { status: "empty"; batches: readonly DnsDynamicBatchView[]; totalRecords: 0 }
  | { status: "available"; batches: readonly DnsDynamicBatchView[]; totalRecords: number };

export function buildDynamicRedirectState(bundle: DnsConfigBundle): DnsDynamicState {
  if (bundle.dynamic === null) {
    return { status: "unavailable", batches: [], totalRecords: 0 };
  }
  if (bundle.dynamic.length === 0) {
    return { status: "empty", batches: [], totalRecords: 0 };
  }
  let totalRecords = 0;
  const batches: DnsDynamicBatchView[] = bundle.dynamic.map((batch) => {
    const records: DnsDynamicRecordView[] = batch.records.map((entry) => ({
      ...entry,
      verdict: classifyRedirectVerdict(entry),
    }));
    totalRecords += records.length;
    return {
      sourceId: batch.sourceId,
      flowId: batch.flowId,
      global: batch.flowId === null,
      records,
    };
  });
  return { status: "available", batches, totalRecords };
}

export interface DnsWorkbenchSummary {
  activeRules: number;
  totalRules: number;
  upstreamsCount: number;
  activeRedirects: number;
  totalRedirects: number;
  dynamicStatus: DnsDynamicState["status"];
  dynamicRecordCount: number;
  shadowedCount: number;
  danglingUpstreamRuleCount: number;
  service: DnsServiceSummary;
}

export function summarizeDnsWorkbench(
  bundle: DnsConfigBundle,
  flowLanes?: readonly DnsFlowLane[],
): DnsWorkbenchSummary {
  const lanes = flowLanes ?? buildFlowLanes(bundle);
  const dynamicState = buildDynamicRedirectState(bundle);
  let shadowedCount = 0;
  let danglingUpstreamRuleCount = 0;
  for (const lane of lanes) {
    shadowedCount += lane.shadowedCount;
    danglingUpstreamRuleCount += lane.missingUpstreamCount;
  }

  return {
    activeRules: bundle.rules.filter((r) => r.config.enable).length,
    totalRules: bundle.rules.length,
    upstreamsCount: bundle.upstreams.length,
    activeRedirects: bundle.redirects.filter((r) => r.config.enable).length,
    totalRedirects: bundle.redirects.length,
    dynamicStatus: dynamicState.status,
    dynamicRecordCount: dynamicState.totalRecords,
    shadowedCount,
    danglingUpstreamRuleCount,
    service: normalizeDnsServiceStatus(bundle.service),
  };
}

function expectedTraceRuleLabel(rule: DnsRuleBundleItem): string | null {
  const name = rule.config.name.trim();
  if (name) return name;
  const [first] = rule.config.source;
  if (!first) return null;
  if (rule.config.source.length === 1 && first.t === "geo_key") return first.key;
  return rule.config.id ?? null;
}

function domainMatchesConfigSource(domain: string, source: DnsRuleSource): boolean {
  if (source.t !== "config") return false;
  const target = normalizeDomainInput(domain);
  const pattern = source.value.trim();
  if (!target || !pattern) return false;
  switch (source.match_type) {
    case "full":
      return target === normalizeDomainInput(pattern);
    case "domain": {
      const suffix = normalizeDomainInput(pattern);
      return target === suffix || target.endsWith(`.${suffix}`);
    }
    case "plain":
      return target.includes(pattern.toLowerCase());
    case "regex":
      try {
        return new RegExp(pattern).test(target);
      } catch {
        return false;
      }
  }
}

export interface DnsProbeMatch {
  kind: "empty" | "redirect" | "rule";
  matchedRuleId: string | null;
  matchedRuleIndex: number | null;
  matchedUpstreamId: string | null;
  matchedRedirectId: string | null;
  matchedDynamicSourceId: string | null;
}

export function matchProbeOutcomeToBundle(args: {
  domain: string;
  flowId: number;
  trace: DnsTraceOutcome | null | undefined;
  bundle: DnsConfigBundle;
  flowLanes?: readonly DnsFlowLane[];
  upstreamIndex?: readonly DnsUpstreamIndexItem[];
}): DnsProbeMatch {
  const empty: DnsProbeMatch = {
    kind: "empty",
    matchedRuleId: null,
    matchedRuleIndex: null,
    matchedUpstreamId: null,
    matchedRedirectId: null,
    matchedDynamicSourceId: null,
  };

  const policy = args.trace?.policy;
  if (!policy) return empty;

  if (policy.redirect) {
    const staticHit = args.bundle.redirects.find((r) => r.config.id === policy.redirect);
    if (staticHit) {
      return {
        ...empty,
        kind: "redirect",
        matchedRedirectId: staticHit.config.id ?? null,
      };
    }
    const dynamicHit = args.bundle.dynamic?.find((d) => d.sourceId === policy.redirect);
    return {
      ...empty,
      kind: "redirect",
      matchedDynamicSourceId: dynamicHit?.sourceId ?? policy.redirect,
    };
  }

  const lanes = args.flowLanes ?? buildFlowLanes(args.bundle);
  const upstreams = args.upstreamIndex ?? buildUpstreamIndex(args.bundle);
  const lane = lanes.find((entry) => entry.flowId === args.flowId);
  const enabledRules = lane ? lane.rules.filter((r) => r.config.enable) : [];

  const authoritativeRule = policy.ruleId
    ? enabledRules.find((rule) => rule.id === policy.ruleId || rule.config.id === policy.ruleId) ?? null
    : null;

  let matchedRule: DnsPipelineRule | null = authoritativeRule;
  if (!matchedRule && !policy.ruleId) {
    const candidates = enabledRules.filter((rule) => {
      const label = expectedTraceRuleLabel(rule);
      if (label !== policy.rule && rule.config.id !== policy.rule) return false;
      if (policy.upstream) {
        const sig = rule.upstream ? formatUpstreamTraceSignature(rule.upstream) : null;
        if (sig !== policy.upstream) return false;
      }
      if (policy.filter && rule.config.filter !== policy.filter) return false;
      if (policy.action && rule.config.mark.action.t !== policy.action) return false;
      if (policy.flowId !== undefined && rule.config.mark.flow_id !== policy.flowId) return false;
      return true;
    });

    if (candidates.length === 1) {
      matchedRule = candidates[0]!;
    } else if (candidates.length > 1) {
      const configMatches = candidates.filter((rule) =>
        rule.config.source.some((source) => domainMatchesConfigSource(args.domain, source)),
      );
      if (configMatches.length === 1) {
        matchedRule = configMatches[0]!;
      }
    }
  }

  const matchedUpstreamId =
    matchedRule?.config.upstream_id ??
    (policy.upstream
      ? upstreams.find((u) => u.traceSignature === policy.upstream)?.id ?? null
      : null);

  if (!matchedRule && !matchedUpstreamId) {
    return {
      ...empty,
      kind: "rule",
    };
  }

  return {
    kind: "rule",
    matchedRuleId: matchedRule?.id ?? null,
    matchedRuleIndex: matchedRule?.index ?? null,
    matchedUpstreamId,
    matchedRedirectId: null,
    matchedDynamicSourceId: null,
  };
}

export function extractProbeSampleDomains(
  bundle: DnsConfigBundle,
  activeFlowId: number,
): string[] {
  const samples: string[] = [];
  const seen = new Set<string>();

  const pushCandidate = (raw: string) => {
    const normalized = normalizeDomainInput(raw);
    if (!normalized || !normalized.includes(".") || seen.has(normalized)) return;
    seen.add(normalized);
    samples.push(normalized);
  };

  for (const rule of bundle.rules) {
    if (!rule.config.enable || rule.flowId !== activeFlowId) continue;
    for (const source of rule.config.source) {
      if (samples.length >= 2) break;
      if (source.t === "config" && (source.match_type === "full" || source.match_type === "domain")) {
        pushCandidate(source.value);
      }
    }
    if (samples.length >= 2) break;
  }

  for (const redirect of bundle.redirects) {
    if (!redirect.config.enable) continue;
    if (
      redirect.config.apply_flows.length > 0 &&
      !redirect.config.apply_flows.includes(activeFlowId)
    ) {
      continue;
    }
    for (const source of redirect.config.match_rules) {
      if (samples.length >= 3) break;
      if (source.t === "config" && (source.match_type === "full" || source.match_type === "domain")) {
        pushCandidate(source.value);
      }
    }
    if (samples.length >= 3) break;
  }

  if (samples.length < 3) {
    for (const fallback of ["app.example.com", "cdn.example.net", "media.example.org"]) {
      if (samples.length >= 3) break;
      pushCandidate(fallback);
    }
  }

  return samples.slice(0, 3);
}

function matchesDnsRuleSearch(
  rule: DnsPipelineRule,
  upstream: Pick<DnsUpstreamIndexItem, "displayName" | "endpointSummary" | "traceSignature"> | undefined,
  query: string,
): boolean {
  const terms = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  if (!terms.length) return true;
  const fields = [
    rule.config.name,
    `#${rule.index}`,
    upstream?.displayName,
    upstream?.endpointSummary,
    upstream?.traceSignature,
    ...rule.config.source.map(canonicalSourceSignature),
  ].join(" ").toLowerCase();
  return terms.every((term) => fields.includes(term));
}

export function resolveDnsFlowScope(raw: string | null, lanes: readonly DnsFlowLane[]): string {
  return raw !== null && lanes.some((lane) => String(lane.flowId) === raw) ? raw : "all";
}

export function filterDnsRules(
  lanes: readonly DnsFlowLane[],
  scope: string,
  upstreams: ReadonlyMap<string, DnsUpstreamIndexItem>,
  search: string,
): DnsPipelineRule[] {
  return lanes.flatMap((lane) => scope === "all" || scope === String(lane.flowId)
    ? lane.rules.filter((rule) => matchesDnsRuleSearch(rule, upstreams.get(rule.config.upstream_id), search))
    : []);
}

export function parseDnsInteger(raw: string, max = Number.MAX_SAFE_INTEGER): number | null {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const value = Number(trimmed);
  return Number.isSafeInteger(value) && value <= max ? value : null;
}

export interface DnsSourceText {
  domain: string;
  geoName: string;
  lastGeoName: string;
  geoKey: string;
  geoAttr: string;
}

export const EMPTY_DNS_SOURCE_TEXT: DnsSourceText = {
  domain: "",
  geoName: "geosite.dat",
  lastGeoName: "geosite.dat",
  geoKey: "",
  geoAttr: "",
};

export function pendingDnsSource(text: DnsSourceText): "domain" | "geo" | null {
  if (text.domain.trim()) return "domain";
  if (text.geoKey.trim() || text.geoAttr.trim() || text.geoName.trim() !== text.lastGeoName) return "geo";
  return null;
}

export function validateDnsRuleDraft(
  indexText: string,
  flowText: string,
  sourceText: DnsSourceText,
) {
  return { index: parseRulePriority(indexText), flowId: parseDnsInteger(flowText, 255), pendingSource: pendingDnsSource(sourceText) };
}

type PrioritizedRule = { index: number; config?: Pick<DnsRuleConfig, "id" | "enable" | "source"> };

export function findEarlierDnsRule(
  rules: readonly PrioritizedRule[],
  index: number,
  sources: readonly DnsRuleSource[],
  editingId?: string | null,
) {
  const signature = sources.length === 1 ? canonicalSourceSignature(sources[0]!) : null;
  return rules.find((rule) => (
    rule.index < index
    || (rule.index === index && editingId != null && rule.config?.id != null && compareRuleIds(rule.config.id, editingId) < 0)
  ) && rule.config?.enable
    && (!editingId || rule.config.id !== editingId)
    && (rule.config.source.length === 0 || (signature !== null && rule.config.source.length === 1
      && canonicalSourceSignature(rule.config.source[0]!) === signature)));
}

export function hasDnsRuleIndexConflict(
  flowId: number,
  index: number,
  rulesInFlow: readonly PrioritizedRule[],
  original?: Pick<DnsRuleConfig, "id" | "flow_id" | "index"> | null,
): boolean {
  const editingOriginal = Boolean(original?.id && original.flow_id === flowId);
  if (editingOriginal && original?.index === index) return false;
  return rulesInFlow.some(
    (other) => other.index === index && (!editingOriginal || other.config?.id !== original?.id),
  );
}

export function extractApiErrorId(error: unknown): string | null {
  if (!error || typeof error !== "object" || !("errorId" in error)) return null;
  return typeof (error as { errorId?: unknown }).errorId === "string"
    ? (error as { errorId: string }).errorId
    : null;
}

export function suggestNextRuleIndex(rulesInFlow: readonly PrioritizedRule[]): number {
  if (rulesInFlow.length === 0) return 10;
  const used = new Set(rulesInFlow.map(({ index }) => index));
  const catchAll = Math.min(...rulesInFlow
    .filter(({ config }) => config?.enable && config.source.length === 0)
    .map(({ index }) => index));
  if (Number.isFinite(catchAll)) {
    let candidate = Math.min(catchAll - 1, RULE_PRIORITY_MAX);
    while (candidate >= 0 && used.has(candidate)) candidate -= 1;
    if (candidate >= 0) return candidate;
  }
  const maxIndex = Math.max(...used);
  const next = Math.floor(maxIndex / 10) * 10 + 10;
  if (next <= RULE_PRIORITY_MAX) return next;
  for (let candidate = RULE_PRIORITY_MAX; candidate >= 0; candidate -= 1) {
    if (!used.has(candidate)) return candidate;
  }
  return RULE_PRIORITY_MAX;
}

export function toggleDnsFlowToken(raw: string, flowId: number): string {
  const matches = (token: string) => parseDnsInteger(token, 255) === flowId;
  if (!raw.split(/[\s,;]+/).some(matches)) {
    return raw.trim() ? `${raw}${/[\s,;]$/.test(raw) ? "" : ", "}${flowId}` : String(flowId);
  }
  return raw.replace(/(^|[\s,;]+)(\d+)(?=$|[\s,;])/g, (match, _separator, token: string) =>
    matches(token) ? "" : match,
  ).replace(/^[\s,;]+|[\s,;]+$/g, "");
}

export function parseIpListInput(raw: string): string[] {
  const parts = raw
    .split(/[\s,;]+/)
    .map((item) => item.trim())
    .filter(Boolean);
  return [...new Set(parts)];
}
