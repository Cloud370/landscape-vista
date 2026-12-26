import type {
  buildGeoOverview,
  formatGeoIpLookup,
  formatGeoSiteLookup,
} from "../../../lib/domain/geo.ts";

type GeoOverviewData = ReturnType<typeof buildGeoOverview>;
type GeoSiteSourceEntry = GeoOverviewData["sites"]["sources"][number];
type GeoIpSourceEntry = GeoOverviewData["ips"]["sources"][number];
export type GeoSourceEntry = GeoSiteSourceEntry | GeoIpSourceEntry;
export type GeoSiteConfig = GeoSiteSourceEntry["config"];
export type GeoIpConfig = GeoIpSourceEntry["config"];
type GeoTask = NonNullable<GeoSourceEntry["task"]>;
type GeoSiteLookupHit = ReturnType<typeof formatGeoSiteLookup>[number];
type GeoIpLookupHit = ReturnType<typeof formatGeoIpLookup>[number];

export type GeoProbeMode = "auto" | "domain" | "ip";
type GeoResolvedProbeKind = "domain" | "ip" | "invalid";
export type GeoCatalogKindFilter = "all" | "site" | "ip";
type GeoSourceHealthStatus = "syncing" | "failed" | "enabled" | "disabled";

const DEFAULT_KEY_PREVIEW_LIMIT = 6;

export interface GeoStageSummary {
  totalSources: number;
  enabledSources: number;
  siteSourcesCount: number;
  ipSourcesCount: number;
  siteKeysCount: number | null;
  ipKeysCount: number | null;
  activeTaskCount: number | null;
  tasksPartiallyUnavailable: boolean;
}

type GeoCacheKeyState =
  | { kind: "unavailable" }
  | { kind: "empty" }
  | {
      kind: "ready";
      keys: readonly string[];
      preview: readonly string[];
      overflowCount: number;
      matchedKeys: readonly string[];
    };

interface GeoTaskProgressView {
  phase: GeoTask["phase"];
  phaseDetail: string | null;
  determinate: boolean;
  percent: number | null;
  bytesDone: number | null;
  bytesTotal: number | null;
  startedAt: number;
  updatedAt: number;
}

interface GeoLookupHighlightMap {
  active: boolean;
  kind: "site" | "ip" | null;
  bySourceKey: ReadonlyMap<string, readonly string[]>;
  matchedSourceKeys: ReadonlySet<string>;
}

interface GeoSourceOriginMeta {
  originType: "url" | "adguard_home" | "direct";
  format: "dat" | "txt" | null;
  url: string | null;
  nextUpdateAt: number | null;
  configuredKeysCount: number | null;
  singleKeyLabel: string | null;
  directGroupCount: number;
  directEntryCount: number;
}

export function sourceCardKey(kind: "site" | "ip", name: string): string {
  return `${kind}:${name}`;
}

function isValidIpv4(value: string): boolean {
  const parts = value.split(".");
  if (parts.length !== 4) return false;
  for (const part of parts) {
    if (!/^(?:0|[1-9]\d{0,2})$/.test(part)) return false;
    const num = Number(part);
    if (!Number.isInteger(num) || num < 0 || num > 255) return false;
  }
  return true;
}

function isValidIpv6(raw: string): boolean {
  const value = raw.startsWith("[") && raw.endsWith("]") ? raw.slice(1, -1) : raw;
  if (!value || !value.includes(":")) return false;
  if (value.includes(":::")) return false;
  const doubleColonParts = value.split("::");
  if (doubleColonParts.length > 2) return false;

  const parseGroups = (segment: string, allowIpv4Tail: boolean): number | null => {
    if (segment === "") return 0;
    const parts = segment.split(":");
    let count = 0;
    for (let i = 0; i < parts.length; i += 1) {
      const part = parts[i] ?? "";
      if (allowIpv4Tail && i === parts.length - 1 && part.includes(".")) {
        if (!isValidIpv4(part)) return null;
        count += 2;
      } else {
        if (!/^[0-9a-fA-F]{1,4}$/.test(part)) return null;
        count += 1;
      }
    }
    return count;
  };

  if (doubleColonParts.length === 1) {
    const groups = parseGroups(doubleColonParts[0] ?? "", true);
    return groups === 8;
  }
  const left = parseGroups(doubleColonParts[0] ?? "", false);
  const right = parseGroups(doubleColonParts[1] ?? "", true);
  if (left === null || right === null) return false;
  return left + right < 8;
}

function isValidIpAddress(raw: string): boolean {
  const value = raw.trim();
  if (!value || value.includes("/")) return false;
  return isValidIpv4(value) || isValidIpv6(value);
}

function normalizeIpProbeTarget(raw: string): string {
  const value = raw.trim();
  if (value.startsWith("[") && value.endsWith("]")) {
    return value.slice(1, -1);
  }
  return value;
}

function isValidDomainName(raw: string): boolean {
  const trimmed = raw.trim().replace(/\.$/, "");
  if (!trimmed || trimmed.length > 253) return false;
  if (/\s/.test(trimmed) || trimmed.includes("/") || trimmed.includes(":")) return false;
  if (isValidIpv4(trimmed)) return false;
  const labels = trimmed.split(".");
  if (labels.some((label) => !label || label.length > 63)) return false;
  return labels.every((label) => /^[a-zA-Z0-9](?:[a-zA-Z0-9-]*[a-zA-Z0-9])?$/.test(label));
}

export function classifyProbeInput(
  raw: string,
  mode: GeoProbeMode = "auto",
): {
  trimmed: string;
  normalized: string;
  resolvedKind: GeoResolvedProbeKind;
  detectedKind: "domain" | "ip" | null;
} {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { trimmed: "", normalized: "", resolvedKind: "invalid", detectedKind: null };
  }

  const isIp = isValidIpAddress(trimmed);
  const isDomain = !isIp && isValidDomainName(trimmed);
  const detectedKind: "domain" | "ip" | null = isIp ? "ip" : isDomain ? "domain" : null;

  if (mode === "ip") {
    return {
      trimmed,
      normalized: isIp ? normalizeIpProbeTarget(trimmed) : trimmed,
      resolvedKind: isIp ? "ip" : "invalid",
      detectedKind,
    };
  }
  if (mode === "domain") {
    return {
      trimmed,
      normalized: isDomain ? trimmed.replace(/\.$/, "").toLowerCase() : trimmed,
      resolvedKind: isDomain ? "domain" : "invalid",
      detectedKind,
    };
  }

  if (isIp) {
    return {
      trimmed,
      normalized: normalizeIpProbeTarget(trimmed),
      resolvedKind: "ip",
      detectedKind: "ip",
    };
  }
  if (isDomain) {
    return {
      trimmed,
      normalized: trimmed.replace(/\.$/, "").toLowerCase(),
      resolvedKind: "domain",
      detectedKind: "domain",
    };
  }
  return { trimmed, normalized: trimmed, resolvedKind: "invalid", detectedKind: null };
}

function countUniqueCacheKeys(keys: ReadonlyArray<{ name: string; key: string }> | null): number | null {
  if (keys === null) return null;
  const seen = new Set<string>();
  for (const item of keys) {
    seen.add(`${item.name}\0${item.key}`);
  }
  return seen.size;
}

export function summarizeGeoStage(overview: GeoOverviewData): GeoStageSummary {
  const siteSources = overview.sites.sources;
  const ipSources = overview.ips.sources;
  const totalSources = siteSources.length + ipSources.length;
  const enabledSources =
    siteSources.filter((s) => s.config.enable).length +
    ipSources.filter((s) => s.config.enable).length;

  const siteTasks = overview.sites.tasks;
  const ipTasks = overview.ips.tasks;
  const activeTaskCount =
    siteTasks === null && ipTasks === null
      ? null
      : (siteTasks?.length ?? 0) + (ipTasks?.length ?? 0);
  const tasksPartiallyUnavailable = (siteTasks === null) !== (ipTasks === null);

  return {
    totalSources,
    enabledSources,
    siteSourcesCount: siteSources.length,
    ipSourcesCount: ipSources.length,
    siteKeysCount: countUniqueCacheKeys(overview.sites.keys),
    ipKeysCount: countUniqueCacheKeys(overview.ips.keys),
    activeTaskCount,
    tasksPartiallyUnavailable,
  };
}

export function deriveCacheKeyState(
  keys: readonly string[] | null,
  matchedKeys: readonly string[] = [],
  previewLimit = DEFAULT_KEY_PREVIEW_LIMIT,
): GeoCacheKeyState {
  if (keys === null) return { kind: "unavailable" };
  if (keys.length === 0) return { kind: "empty" };

  const matchedSet = new Set(matchedKeys);
  const ordered = [
    ...keys.filter((key) => matchedSet.has(key)),
    ...keys.filter((key) => !matchedSet.has(key)),
  ];
  const safeLimit = Math.max(1, previewLimit);
  const preview = ordered.slice(0, safeLimit);
  const overflowCount = Math.max(0, ordered.length - preview.length);
  const matchedInKeys = keys.filter((key) => matchedSet.has(key));

  return {
    kind: "ready",
    keys,
    preview,
    overflowCount,
    matchedKeys: matchedInKeys,
  };
}

export function deriveTaskProgressView(
  source: Pick<GeoSourceEntry, "task" | "progress">,
): GeoTaskProgressView | null {
  const { task, progress } = source;
  if (!task) return null;

  const bytesTotal =
    typeof task.bytes_total === "number" && Number.isFinite(task.bytes_total) && task.bytes_total > 0
      ? task.bytes_total
      : null;
  const bytesDone =
    typeof task.bytes_done === "number" && Number.isFinite(task.bytes_done) && task.bytes_done >= 0
      ? task.bytes_done
      : null;
  const determinate = progress !== null && Number.isFinite(progress) && bytesTotal !== null;
  const percent = determinate ? Math.round(Math.min(1, Math.max(0, progress)) * 100) : null;
  const phaseDetail = task.phase_detail?.trim() ? task.phase_detail.trim() : null;

  return {
    phase: task.phase,
    phaseDetail,
    determinate,
    percent,
    bytesDone,
    bytesTotal,
    startedAt: task.started_at,
    updatedAt: task.updated_at,
  };
}

export function deriveSourceHealthStatus(
  source: Pick<GeoSourceEntry, "config" | "task">,
  hasError = false,
): GeoSourceHealthStatus {
  if (source.task) return "syncing";
  if (hasError) return "failed";
  return source.config.enable ? "enabled" : "disabled";
}

export type ActiveProbeLookup =
  | { kind: "site"; query: string; hits: readonly GeoSiteLookupHit[] }
  | { kind: "ip"; query: string; hits: readonly GeoIpLookupHit[] };

export function buildLookupHighlightMap(lookup: ActiveProbeLookup | null): GeoLookupHighlightMap {
  if (!lookup || lookup.hits.length === 0) {
    return {
      active: false,
      kind: lookup?.kind ?? null,
      bySourceKey: new Map(),
      matchedSourceKeys: new Set(),
    };
  }

  const bySource = new Map<string, Set<string>>();
  for (const hit of lookup.hits) {
    const id = sourceCardKey(lookup.kind, hit.name);
    let keys = bySource.get(id);
    if (!keys) {
      keys = new Set<string>();
      bySource.set(id, keys);
    }
    keys.add(hit.key);
  }

  const bySourceKey = new Map<string, readonly string[]>();
  for (const [id, keys] of bySource.entries()) {
    bySourceKey.set(id, [...keys].sort((a, b) => a.localeCompare(b)));
  }

  return {
    active: bySourceKey.size > 0,
    kind: lookup.kind,
    bySourceKey,
    matchedSourceKeys: new Set(bySourceKey.keys()),
  };
}

export function describeSourceOrigin(entry: GeoSourceEntry): GeoSourceOriginMeta {
  const src = entry.config.source;
  if (entry.kind === "site") {
    const siteSrc = src as GeoSiteConfig["source"];
    if (siteSrc.t === "url") {
      return {
        originType: "url",
        format: "dat",
        url: siteSrc.url,
        nextUpdateAt: siteSrc.next_update_at > 0 ? siteSrc.next_update_at : null,
        configuredKeysCount: siteSrc.geo_keys.length,
        singleKeyLabel: null,
        directGroupCount: 0,
        directEntryCount: 0,
      };
    }
    if (siteSrc.t === "adguard_home") {
      return {
        originType: "adguard_home",
        format: "txt",
        url: siteSrc.url,
        nextUpdateAt: siteSrc.next_update_at > 0 ? siteSrc.next_update_at : null,
        configuredKeysCount: null,
        singleKeyLabel: siteSrc.key?.trim() || "ADGUARD",
        directGroupCount: 0,
        directEntryCount: 0,
      };
    }
    const directEntryCount = siteSrc.data.reduce((sum, group) => sum + group.values.length, 0);
    return {
      originType: "direct",
      format: null,
      url: null,
      nextUpdateAt: null,
      configuredKeysCount: null,
      singleKeyLabel: null,
      directGroupCount: siteSrc.data.length,
      directEntryCount,
    };
  }

  const ipSrc = src as GeoIpConfig["source"];
  if (ipSrc.t === "url") {
    const format = ipSrc.format === "txt" ? "txt" : "dat";
    return {
      originType: "url",
      format,
      url: ipSrc.url,
      nextUpdateAt: ipSrc.next_update_at > 0 ? ipSrc.next_update_at : null,
      configuredKeysCount: null,
      singleKeyLabel: format === "txt" ? (ipSrc.txt_key?.trim() || null) : null,
      directGroupCount: 0,
      directEntryCount: 0,
    };
  }
  const directEntryCount = ipSrc.data.reduce((sum, group) => sum + group.values.length, 0);
  return {
    originType: "direct",
    format: null,
    url: null,
    nextUpdateAt: null,
    configuredKeysCount: null,
    singleKeyLabel: null,
    directGroupCount: ipSrc.data.length,
    directEntryCount,
  };
}

export function filterAndSortGeoSources(
  overview: GeoOverviewData,
  options: {
    kindFilter: GeoCatalogKindFilter;
    query: string;
    highlightMap?: GeoLookupHighlightMap;
  },
): GeoSourceEntry[] {
  const { kindFilter, query, highlightMap } = options;
  const combined: GeoSourceEntry[] = [];
  if (kindFilter === "all" || kindFilter === "site") combined.push(...overview.sites.sources);
  if (kindFilter === "all" || kindFilter === "ip") combined.push(...overview.ips.sources);

  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const filtered =
    terms.length === 0
      ? combined
      : combined.filter((entry) => {
          const meta = describeSourceOrigin(entry);
          const haystack = [
            entry.kind,
            entry.kind === "site" ? "geosite" : "geoip",
            entry.config.name,
            meta.originType,
            meta.format ?? "",
            meta.url ?? "",
            meta.singleKeyLabel ?? "",
            ...(entry.keys ?? []),
          ]
            .join(" ")
            .toLowerCase();
          return terms.every((term) => haystack.includes(term));
        });

  const matchedKeys = highlightMap?.active ? highlightMap.matchedSourceKeys : null;
  return [...filtered].sort((a, b) => {
    if (matchedKeys) {
      const aMatched = matchedKeys.has(sourceCardKey(a.kind, a.config.name)) ? 1 : 0;
      const bMatched = matchedKeys.has(sourceCardKey(b.kind, b.config.name)) ? 1 : 0;
      if (aMatched !== bMatched) return bMatched - aMatched;
    }
    const aSync = a.task ? 1 : 0;
    const bSync = b.task ? 1 : 0;
    if (aSync !== bSync) return bSync - aSync;
    const aEnabled = a.config.enable ? 1 : 0;
    const bEnabled = b.config.enable ? 1 : 0;
    if (aEnabled !== bEnabled) return bEnabled - aEnabled;
    if (a.kind !== b.kind) return a.kind === "site" ? -1 : 1;
    return a.config.name.localeCompare(b.config.name);
  });
}

export function parseCommaKeys(raw: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const token of raw.split(/[\s,]+/)) {
    const trimmed = token.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
  }
  return out;
}

export function parseCidrLines(raw: string): {
  valid: Array<{ ip: string; prefix: number }>;
  invalidLines: string[];
} {
  const valid: Array<{ ip: string; prefix: number }> = [];
  const invalidLines: string[] = [];

  for (const rawLine of raw.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const slashIdx = line.indexOf("/");
    if (slashIdx <= 0 || slashIdx !== line.lastIndexOf("/")) {
      invalidLines.push(line);
      continue;
    }
    const ip = line.slice(0, slashIdx).trim();
    const prefixRaw = line.slice(slashIdx + 1).trim();
    if (!/^\d+$/.test(prefixRaw)) {
      invalidLines.push(line);
      continue;
    }
    const prefix = Number(prefixRaw);
    if (isValidIpv4(ip) && prefix >= 0 && prefix <= 32) {
      valid.push({ ip, prefix });
    } else if (isValidIpv6(ip) && prefix >= 0 && prefix <= 128) {
      valid.push({ ip: normalizeIpProbeTarget(ip), prefix });
    } else {
      invalidLines.push(line);
    }
  }
  return { valid, invalidLines };
}

export function formatCidrLines(values: ReadonlyArray<{ ip: string; prefix: number }>): string {
  return values.map((entry) => `${entry.ip}/${entry.prefix}`).join("\n");
}
