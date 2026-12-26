import { delay, http, HttpResponse } from "msw";
import type {
  GeoDomainConfig,
  GeoFileCacheKey,
  GeoIpConfig,
  GeoIpLookupResult,
  GeoIpSourceConfig,
  GeoSiteFileConfig,
  GeoSiteLookupResult,
  GeoSiteSourceConfig,
  GeoTaskProgress,
  IpConfig,
} from "@landscape-router/types/api/schemas/index.ts";

function mockOption(name: string): string | null {
  if (typeof window === "undefined") return null;
  const { hash, search } = window.location;
  return new URLSearchParams(hash.split("?")[1]).get(name) ?? new URLSearchParams(search).get(name);
}

const nowSecs = () => Math.floor(Date.now() / 1000);
const nowMs = () => Date.now();

function cacheMapKey(name: string, key: string): string {
  return `${name}\0${key}`;
}

function makeUuid(prefix: string): string {
  return `${prefix}-${Math.random().toString(16).slice(2, 10)}`;
}

// Synthetic RFC 2606 / RFC 5737 / RFC 3849 seed data (zero private domains or IPs).
let siteSources: GeoSiteSourceConfig[] = [
  {
    id: "geo-site-routing",
    name: "geosite-routing",
    enable: true,
    update_at: 1_760_000_001_000,
    source: {
      t: "url",
      url: "https://lists.example.org/geosite.dat",
      next_update_at: nowSecs() + 18_000,
      geo_keys: ["STREAMING", "DEV", "CN-DIRECT", "SOCIAL", "GAMING", "AI-TOOLS", "NEWS"],
    },
  },
  {
    id: "geo-site-adguard",
    name: "adguard-filters",
    enable: true,
    update_at: 1_760_000_002_000,
    source: {
      t: "adguard_home",
      url: "https://filters.example.net/adguard-dns.txt",
      next_update_at: nowSecs() + 7_200,
      key: "ADS-BLOCK",
    },
  },
  {
    id: "geo-site-custom",
    name: "custom-domains",
    enable: true,
    update_at: 1_760_000_003_000,
    source: {
      t: "direct",
      data: [
        {
          key: "INTERNAL",
          values: [
            { match_type: "domain", value: "lab.example.org", attributes: ["internal"] },
            { match_type: "full", value: "nas.example.org", attributes: ["internal", "lan"] },
          ],
        },
        {
          key: "WORK",
          values: [
            { match_type: "domain", value: "docs.example.com", attributes: ["work"] },
            { match_type: "plain", value: "tracker.example.net", attributes: ["telemetry"] },
            { match_type: "regex", value: "^cdn[0-9]+\\.example\\.org$", attributes: ["cdn", "media"] },
          ],
        },
      ],
    },
  },
];

let ipSources: GeoIpSourceConfig[] = [
  {
    id: "geo-ip-regions",
    name: "geoip-regions",
    enable: true,
    update_at: 1_760_000_011_000,
    source: {
      t: "url",
      url: "https://lists.example.org/geoip.dat",
      next_update_at: nowSecs() + 21_600,
      format: "dat",
    },
  },
  {
    id: "geo-ip-cloud",
    name: "cloud-edge-txt",
    enable: true,
    update_at: 1_760_000_012_000,
    source: {
      t: "url",
      url: "https://lists.example.net/cloud-edge-cidrs.txt",
      next_update_at: nowSecs() + 10_800,
      format: "txt",
      txt_key: "CLOUD-EDGE",
    },
  },
  {
    id: "geo-ip-office",
    name: "office-cidrs",
    enable: false,
    update_at: 1_760_000_013_000,
    source: {
      t: "direct",
      data: [
        {
          key: "OFFICE",
          values: [
            { ip: "192.0.2.0", prefix: 24 },
            { ip: "203.0.113.0", prefix: 25 },
            { ip: "2001:db8:10::", prefix: 48 },
          ],
        },
      ],
    },
  },
];

const siteCache = new Map<string, GeoSiteFileConfig[]>([
  [
    cacheMapKey("geosite-routing", "STREAMING"),
    [
      { match_type: "domain", value: "video.example.com", attributes: ["media", "hd"] },
      { match_type: "domain", value: "stream.example.org", attributes: ["media"] },
      { match_type: "full", value: "live.video.example.com", attributes: ["live", "media"] },
      { match_type: "regex", value: "^edge[0-9]+\\.video\\.example\\.com$", attributes: ["cdn", "media"] },
    ],
  ],
  [
    cacheMapKey("geosite-routing", "DEV"),
    [
      { match_type: "domain", value: "git.example.org", attributes: ["dev"] },
      { match_type: "domain", value: "registry.example.net", attributes: ["dev", "pkg"] },
      { match_type: "full", value: "api.dev.example.org", attributes: ["dev", "api"] },
    ],
  ],
  [
    cacheMapKey("geosite-routing", "CN-DIRECT"),
    [
      { match_type: "domain", value: "mirror.example.cn", attributes: ["cn"] },
      { match_type: "domain", value: "static.example.cn", attributes: ["cn", "cdn"] },
    ],
  ],
  [
    cacheMapKey("geosite-routing", "SOCIAL"),
    [
      { match_type: "domain", value: "chat.example.net", attributes: ["social"] },
      { match_type: "plain", value: "social-feed.example", attributes: ["social"] },
    ],
  ],
  [
    cacheMapKey("geosite-routing", "GAMING"),
    [
      { match_type: "domain", value: "lobby.games.example.com", attributes: ["gaming"] },
      { match_type: "domain", value: "patch.games.example.org", attributes: ["gaming", "cdn"] },
    ],
  ],
  [
    cacheMapKey("geosite-routing", "AI-TOOLS"),
    [
      { match_type: "domain", value: "api.models.example.com", attributes: ["ai", "api"] },
      { match_type: "full", value: "studio.models.example.com", attributes: ["ai"] },
    ],
  ],
  [
    cacheMapKey("geosite-routing", "NEWS"),
    [
      { match_type: "domain", value: "news.example.org", attributes: ["news"] },
    ],
  ],
  [
    cacheMapKey("adguard-filters", "ADS-BLOCK"),
    [
      { match_type: "domain", value: "ads.example.net", attributes: ["ads"] },
      { match_type: "plain", value: "metrics-beacon.example", attributes: ["ads", "tracker"] },
    ],
  ],
  [
    cacheMapKey("custom-domains", "INTERNAL"),
    [
      { match_type: "domain", value: "lab.example.org", attributes: ["internal"] },
      { match_type: "full", value: "nas.example.org", attributes: ["internal", "lan"] },
    ],
  ],
  [
    cacheMapKey("custom-domains", "WORK"),
    [
      { match_type: "domain", value: "docs.example.com", attributes: ["work"] },
      { match_type: "plain", value: "tracker.example.net", attributes: ["telemetry"] },
      { match_type: "regex", value: "^cdn[0-9]+\\.example\\.org$", attributes: ["cdn", "media"] },
    ],
  ],
]);

const ipCache = new Map<string, IpConfig[]>([
  [
    cacheMapKey("geoip-regions", "CN"),
    [
      { ip: "192.0.2.0", prefix: 25 },
      { ip: "2001:db8:100::", prefix: 48 },
    ],
  ],
  [
    cacheMapKey("geoip-regions", "JP"),
    [
      { ip: "198.51.100.0", prefix: 25 },
      { ip: "2001:db8:110::", prefix: 48 },
    ],
  ],
  [
    cacheMapKey("geoip-regions", "SG"),
    [
      { ip: "198.51.100.128", prefix: 25 },
      { ip: "2001:db8:120::", prefix: 48 },
    ],
  ],
  [
    cacheMapKey("geoip-regions", "US"),
    [
      { ip: "203.0.113.0", prefix: 24 },
      { ip: "2001:db8:130::", prefix: 48 },
    ],
  ],
  [
    cacheMapKey("geoip-regions", "EU"),
    [
      { ip: "192.0.2.128", prefix: 25 },
      { ip: "2001:db8:140::", prefix: 48 },
    ],
  ],
  [
    cacheMapKey("geoip-regions", "AU"),
    [{ ip: "2001:db8:150::", prefix: 48 }],
  ],
  [
    cacheMapKey("geoip-regions", "KR"),
    [{ ip: "2001:db8:160::", prefix: 48 }],
  ],
  [
    cacheMapKey("cloud-edge-txt", "CLOUD-EDGE"),
    [
      { ip: "198.51.100.0", prefix: 24 },
      { ip: "2001:db8:200::", prefix: 48 },
    ],
  ],
  [
    cacheMapKey("office-cidrs", "OFFICE"),
    [
      { ip: "192.0.2.0", prefix: 24 },
      { ip: "203.0.113.0", prefix: 25 },
      { ip: "2001:db8:10::", prefix: 48 },
    ],
  ],
]);

// Track simulated background tasks. Initial adguard-filters download showcases live progress cleanly.
interface MockTaskRecord {
  task: GeoTaskProgress;
  stickyDemo?: boolean;
  pollsRemaining?: number;
}

const activeTasks = new Map<string, MockTaskRecord>([
  [
    "site:geo-site-adguard",
    {
      stickyDemo: true,
      task: {
        source_id: "geo-site-adguard",
        kind: "site",
        phase: "downloading",
        phase_detail: "filters.example.net",
        bytes_done: 1_887_437,
        bytes_total: 4_718_592,
        started_at: nowSecs() - 18,
        updated_at: nowSecs() - 1,
      },
    },
  ],
]);

// Track which remote sources have a raw .dat ready on disk.
const readyDatSourceIds = new Set<string>(["geo-site-routing", "geo-ip-regions", "geo-ip-cloud"]);

function syncDirectCache(kind: "site" | "ip", config: GeoSiteSourceConfig | GeoIpSourceConfig) {
  const map = kind === "site" ? siteCache : ipCache;
  for (const existingKey of [...map.keys()]) {
    if (existingKey.startsWith(`${config.name}\0`)) {
      map.delete(existingKey);
    }
  }
  if (kind === "site") {
    const src = (config as GeoSiteSourceConfig).source;
    if (src.t === "direct") {
      for (const group of src.data) {
        siteCache.set(cacheMapKey(config.name, group.key), structuredClone(group.values));
      }
    } else if (src.t === "adguard_home") {
      const targetKey = src.key?.trim() || "ADGUARD";
      siteCache.set(cacheMapKey(config.name, targetKey), [
        { match_type: "domain", value: "ads.example.net", attributes: ["ads"] },
      ]);
    } else if (src.t === "url") {
      const keys = src.geo_keys.length > 0 ? src.geo_keys : ["DEFAULT"];
      for (const key of keys) {
        siteCache.set(cacheMapKey(config.name, key), [
          { match_type: "domain", value: `${key.toLowerCase()}.example.org`, attributes: ["synced"] },
        ]);
      }
    }
  } else {
    const src = (config as GeoIpSourceConfig).source;
    if (src.t === "direct") {
      for (const group of src.data) {
        ipCache.set(cacheMapKey(config.name, group.key), structuredClone(group.values));
      }
    } else if (src.t === "url") {
      const targetKey = src.format === "txt" ? (src.txt_key?.trim() || "TXT") : "GLOBAL";
      ipCache.set(cacheMapKey(config.name, targetKey), [{ ip: "198.51.100.0", prefix: 24 }]);
    }
  }
}

function listCacheKeys(map: Map<string, unknown>): GeoFileCacheKey[] {
  const items: GeoFileCacheKey[] = [];
  for (const composite of map.keys()) {
    const [name, key] = composite.split("\0");
    if (name && key) items.push({ name, key });
  }
  return items.sort((a, b) => a.name.localeCompare(b.name) || a.key.localeCompare(b.key));
}

function filterSearchKeys(
  keys: GeoFileCacheKey[],
  url: URL,
): GeoFileCacheKey[] {
  const name = url.searchParams.get("name")?.trim();
  const exactKey = url.searchParams.get("key")?.trim();
  const q = url.searchParams.get("q")?.trim().toLowerCase();
  const limitRaw = Number(url.searchParams.get("limit"));
  const limit = Number.isFinite(limitRaw) && limitRaw > 0 ? limitRaw : 100;

  let filtered = keys;
  if (name) filtered = filtered.filter((item) => item.name === name);
  if (exactKey) filtered = filtered.filter((item) => item.key === exactKey);
  if (q) {
    filtered = filtered.filter(
      (item) => item.key.toLowerCase().includes(q) || item.name.toLowerCase().includes(q),
    );
    filtered.sort((a, b) => {
      const aExact = a.key.toLowerCase() === q ? 1 : 0;
      const bExact = b.key.toLowerCase() === q ? 1 : 0;
      if (aExact !== bExact) return bExact - aExact;
      const aStarts = a.key.toLowerCase().startsWith(q) ? 1 : 0;
      const bStarts = b.key.toLowerCase().startsWith(q) ? 1 : 0;
      if (aStarts !== bStarts) return bStarts - aStarts;
      return a.key.localeCompare(b.key) || a.name.localeCompare(b.name);
    });
  }
  return filtered.slice(0, limit);
}

function matchesDomainRule(domain: string, rule: GeoSiteFileConfig): boolean {
  const target = domain.toLowerCase();
  const pattern = rule.value.toLowerCase();
  switch (rule.match_type) {
    case "full":
      return target === pattern;
    case "domain":
      return target === pattern || target.endsWith(`.${pattern}`);
    case "plain":
      return target.includes(pattern);
    case "regex":
      try {
        return new RegExp(rule.value, "i").test(domain);
      } catch {
        return false;
      }
    default:
      return false;
  }
}

function parseIpv4BigInt(ip: string): bigint | null {
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  let value = 0n;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const num = Number(part);
    if (num < 0 || num > 255) return null;
    value = (value << 8n) | BigInt(num);
  }
  return value;
}

function parseIpv6BigInt(raw: string): bigint | null {
  if (!raw.includes(":")) return null;
  const halves = raw.split("::");
  if (halves.length > 2) return null;
  const parseSide = (side: string): number[] | null => {
    if (!side) return [];
    const groups: number[] = [];
    for (const part of side.split(":")) {
      if (!/^[0-9a-fA-F]{1,4}$/.test(part)) return null;
      groups.push(parseInt(part, 16));
    }
    return groups;
  };
  const left = parseSide(halves[0] ?? "");
  const right = halves.length === 2 ? parseSide(halves[1] ?? "") : [];
  if (!left || !right) return null;
  const missing = halves.length === 2 ? 8 - (left.length + right.length) : 0;
  if (missing < 0 || (halves.length === 1 && left.length !== 8)) return null;
  const all = [...left, ...Array.from({ length: missing }, () => 0), ...right];
  let value = 0n;
  for (const group of all) {
    value = (value << 16n) | BigInt(group);
  }
  return value;
}

function ipMatchesCidr(ip: string, cidr: IpConfig): boolean {
  const ipIsV6 = ip.includes(":");
  const cidrIsV6 = cidr.ip.includes(":");
  if (ipIsV6 !== cidrIsV6) return false;
  if (!ipIsV6) {
    const a = parseIpv4BigInt(ip);
    const b = parseIpv4BigInt(cidr.ip);
    if (a === null || b === null) return false;
    if (cidr.prefix <= 0) return true;
    const shift = BigInt(32 - Math.min(32, cidr.prefix));
    return (a >> shift) === (b >> shift);
  }
  const a = parseIpv6BigInt(ip);
  const b = parseIpv6BigInt(cidr.ip);
  if (a === null || b === null) return false;
  if (cidr.prefix <= 0) return true;
  const shift = BigInt(128 - Math.min(128, cidr.prefix));
  return (a >> shift) === (b >> shift);
}

function advanceTasksForKind(kind: "site" | "ip"): GeoTaskProgress[] {
  const out: GeoTaskProgress[] = [];
  for (const [key, record] of [...activeTasks.entries()]) {
    if (record.task.kind !== kind) continue;
    if (record.stickyDemo) {
      if (mockOption("mockGeoTasks") === "phase-only") {
        out.push({
          ...record.task,
          phase: "parsing",
          bytes_total: 0,
          updated_at: nowSecs(),
        });
      } else {
        out.push({ ...record.task, updated_at: nowSecs() });
      }
      continue;
    }
    const left = (record.pollsRemaining ?? 1) - 1;
    if (left <= 0) {
      readyDatSourceIds.add(record.task.source_id);
      activeTasks.delete(key);
      continue;
    }
    record.pollsRemaining = left;
    const total = record.task.bytes_total ?? 0;
    if (total > 0) {
      record.task.bytes_done = Math.min(total, Math.round(total * (left === 2 ? 0.65 : 0.92)));
      record.task.phase = left === 1 ? "applying" : "downloading";
    } else {
      record.task.phase = left === 1 ? "applying" : "parsing";
    }
    record.task.updated_at = nowSecs();
    out.push({ ...record.task });
  }
  return out;
}

function startSimulatedTask(kind: "site" | "ip", sourceId: string, withTotal = true): boolean {
  const key = `${kind}:${sourceId}`;
  if (activeTasks.has(key)) return false;
  activeTasks.set(key, {
    pollsRemaining: 3,
    task: {
      source_id: sourceId,
      kind,
      phase: withTotal ? "downloading" : "parsing",
      bytes_done: withTotal ? 614_400 : 0,
      bytes_total: withTotal ? 2_621_440 : 0,
      started_at: nowSecs(),
      updated_at: nowSecs(),
    },
  });
  return true;
}

export const networkGeoMockHandlers = [
  // ---- Static GeoSite cache & task endpoints (registered BEFORE :id routes) ----
  http.get("/api/v1/geo/sites/cache/lookup", async ({ request }) => {
    await delay(90);
    const domain = new URL(request.url).searchParams.get("domain")?.trim() ?? "";
    const results: GeoSiteLookupResult[] = [];
    if (domain) {
      for (const [composite, entries] of siteCache.entries()) {
        const [name, key] = composite.split("\0");
        if (!name || !key) continue;
        const matched = entries.filter((entry) => matchesDomainRule(domain, entry));
        if (matched.length > 0) {
          results.push({ key: { name, key }, values: matched });
        }
      }
    }
    return HttpResponse.json({ data: results });
  }),

  http.get("/api/v1/geo/sites/cache/search", async ({ request }) => {
    await delay(70);
    const data = filterSearchKeys(listCacheKeys(siteCache), new URL(request.url));
    return HttpResponse.json({ data });
  }),

  http.get("/api/v1/geo/sites/cache/detail", async ({ request }) => {
    await delay(70);
    const sp = new URL(request.url).searchParams;
    const name = sp.get("name") ?? "";
    const key = sp.get("key") ?? "";
    const values = siteCache.get(cacheMapKey(name, key));
    if (!values) {
      return HttpResponse.json({ error_id: "geo.key_not_found", message: "GeoSite key not found" }, { status: 404 });
    }
    const detail: GeoDomainConfig = { name, key, values: structuredClone(values) };
    return HttpResponse.json({ data: detail });
  }),

  http.get("/api/v1/geo/sites/cache/attributes", async ({ request }) => {
    await delay(50);
    const sp = new URL(request.url).searchParams;
    const name = sp.get("name") ?? "";
    const key = sp.get("key") ?? "";
    const values = siteCache.get(cacheMapKey(name, key)) ?? [];
    const attrs = new Set<string>();
    for (const item of values) {
      for (const attr of item.attributes) attrs.add(attr);
    }
    return HttpResponse.json({ data: [...attrs].sort((a, b) => a.localeCompare(b)) });
  }),

  http.get("/api/v1/geo/sites/cache", async () => {
    await delay(60);
    if (mockOption("mockGeoCache") === "unavailable") {
      return HttpResponse.json({ error_id: "geo.cache_unavailable", message: "Cache unavailable" }, { status: 503 });
    }
    return HttpResponse.json({ data: listCacheKeys(siteCache) });
  }),

  http.post("/api/v1/geo/sites/cache", async () => {
    await delay(120);
    for (const source of siteSources) {
      if (source.enable && source.id && source.source.t !== "direct") {
        startSimulatedTask("site", source.id, true);
      }
    }
    return HttpResponse.json({ data: null });
  }),

  http.get("/api/v1/geo/sites/tasks", async () => {
    await delay(50);
    return HttpResponse.json({ data: advanceTasksForKind("site") });
  }),

  http.get("/api/v1/geo/sites", async () => {
    await delay(70);
    return HttpResponse.json({ data: structuredClone(siteSources) });
  }),

  http.post("/api/v1/geo/sites", async ({ request }) => {
    await delay(110);
    const body = (await request.json()) as GeoSiteSourceConfig;
    if (siteSources.some((item) => item.name === body.name)) {
      return HttpResponse.json(
        { error_id: "geo.duplicate_name", message: "GeoSite source name already exists" },
        { status: 409 },
      );
    }
    const created: GeoSiteSourceConfig = {
      ...structuredClone(body),
      id: makeUuid("geo-site"),
      update_at: nowMs(),
    };
    siteSources = [...siteSources, created];
    syncDirectCache("site", created);
    return HttpResponse.json({ data: structuredClone(created) });
  }),

  http.post("/api/v1/geo/sites/:name/refresh", async ({ params }) => {
    await delay(100);
    const name = decodeURIComponent(String(params.name));
    const source = siteSources.find((item) => item.name === name);
    if (!source?.id) {
      return HttpResponse.json({ error_id: "geo.source_not_found", message: "Source not found" }, { status: 404 });
    }
    if (!startSimulatedTask("site", source.id, source.source.t !== "direct")) {
      return HttpResponse.json(
        { error_id: "geo.task_already_running", message: "A task is already running for this source" },
        { status: 409 },
      );
    }
    return HttpResponse.json({ data: null });
  }),

  http.post("/api/v1/geo/sites/:name/update_by_upload", async ({ params }) => {
    await delay(130);
    const name = decodeURIComponent(String(params.name));
    const source = siteSources.find((item) => item.name === name);
    if (!source?.id) {
      return HttpResponse.json({ error_id: "geo.source_not_found", message: "Source not found" }, { status: 404 });
    }
    readyDatSourceIds.add(source.id);
    if (!listCacheKeys(siteCache).some((k) => k.name === name)) {
      siteCache.set(cacheMapKey(name, "UPLOADED"), [
        { match_type: "domain", value: "uploaded.example.org", attributes: ["custom"] },
      ]);
    }
    return HttpResponse.json({ data: null });
  }),

  http.post("/api/v1/geo/sites/:id/cancel", async ({ params }) => {
    await delay(90);
    const id = decodeURIComponent(String(params.id));
    activeTasks.delete(`site:${id}`);
    return HttpResponse.json({ data: true });
  }),

  http.get("/api/v1/geo/sites/:id/dat", async ({ params }) => {
    await delay(90);
    const id = decodeURIComponent(String(params.id));
    if (activeTasks.has(`site:${id}`)) {
      return HttpResponse.json(
        { error_id: "geo.raw_dat_download_running", message: "Raw file download is already running" },
        { status: 409 },
      );
    }
    if (!readyDatSourceIds.has(id)) {
      return HttpResponse.json(
        { error_id: "geo.raw_dat_missing", message: "Raw .dat file is not available for this source" },
        { status: 404 },
      );
    }
    return new HttpResponse(new Uint8Array([0x56, 0x49, 0x53, 0x54, 0x41, 0x01]), {
      status: 200,
      headers: { "Content-Type": "application/octet-stream" },
    });
  }),

  http.get("/api/v1/geo/sites/:id/snapshot", async ({ params }) => {
    await delay(90);
    const id = decodeURIComponent(String(params.id));
    if (activeTasks.has(`site:${id}`)) {
      return HttpResponse.json(
        { error_id: "geo.raw_dat_download_running", message: "Sync task is already running" },
        { status: 409 },
      );
    }
    const source = siteSources.find((item) => item.id === id);
    if (source && source.source.t !== "direct" && !readyDatSourceIds.has(id)) {
      startSimulatedTask("site", id, true);
      return HttpResponse.json(
        { error_id: "geo.raw_dat_not_ready", message: "Raw file not ready; background refresh started" },
        { status: 404 },
      );
    }
    return new HttpResponse(new Uint8Array([0x53, 0x4e, 0x41, 0x50, 0x00, 0x01]), {
      status: 200,
      headers: { "Content-Type": "application/octet-stream" },
    });
  }),

  http.put("/api/v1/geo/sites/:id", async ({ params, request }) => {
    await delay(110);
    const id = decodeURIComponent(String(params.id));
    const body = (await request.json()) as GeoSiteSourceConfig;
    const index = siteSources.findIndex((item) => item.id === id);
    if (index < 0) {
      return HttpResponse.json({ error_id: "geo.source_not_found", message: "Source not found" }, { status: 404 });
    }
    const existing = siteSources[index]!;
    if (existing.update_at !== body.update_at) {
      return HttpResponse.json({ error_id: "config.conflict", message: "Stale update_at" }, { status: 409 });
    }
    if (siteSources.some((item) => item.id !== id && item.name === body.name)) {
      return HttpResponse.json({ error_id: "geo.duplicate_name", message: "Duplicate name" }, { status: 409 });
    }
    const updated: GeoSiteSourceConfig = {
      ...structuredClone(body),
      id,
      update_at: nowMs(),
    };
    siteSources = siteSources.map((item, idx) => (idx === index ? updated : item));
    if (updated.source.t === "direct") {
      syncDirectCache("site", updated);
    }
    return HttpResponse.json({ data: structuredClone(updated) });
  }),

  http.delete("/api/v1/geo/sites/:id", async ({ params }) => {
    await delay(100);
    const id = decodeURIComponent(String(params.id));
    const existing = siteSources.find((item) => item.id === id);
    if (existing) {
      for (const composite of [...siteCache.keys()]) {
        if (composite.startsWith(`${existing.name}\0`)) siteCache.delete(composite);
      }
    }
    siteSources = siteSources.filter((item) => item.id !== id);
    activeTasks.delete(`site:${id}`);
    readyDatSourceIds.delete(id);
    return HttpResponse.json({ data: null });
  }),

  // ---- Static GeoIP cache & task endpoints (registered BEFORE :id routes) ----
  http.get("/api/v1/geo/ips/cache/lookup", async ({ request }) => {
    await delay(90);
    const ip = new URL(request.url).searchParams.get("ip")?.trim() ?? "";
    const results: GeoIpLookupResult[] = [];
    if (ip) {
      for (const [composite, entries] of ipCache.entries()) {
        const [name, key] = composite.split("\0");
        if (!name || !key) continue;
        const matched = entries.filter((entry) => ipMatchesCidr(ip, entry));
        if (matched.length > 0) {
          results.push({ key: { name, key }, values: matched });
        }
      }
    }
    return HttpResponse.json({ data: results });
  }),

  http.get("/api/v1/geo/ips/cache/search", async ({ request }) => {
    await delay(70);
    const data = filterSearchKeys(listCacheKeys(ipCache), new URL(request.url));
    return HttpResponse.json({ data });
  }),

  http.get("/api/v1/geo/ips/cache/detail", async ({ request }) => {
    await delay(70);
    const sp = new URL(request.url).searchParams;
    const name = sp.get("name") ?? "";
    const key = sp.get("key") ?? "";
    const values = ipCache.get(cacheMapKey(name, key));
    if (!values) {
      return HttpResponse.json({ error_id: "geo.key_not_found", message: "GeoIP key not found" }, { status: 404 });
    }
    const detail: GeoIpConfig = { name, key, values: structuredClone(values) };
    return HttpResponse.json({ data: detail });
  }),

  http.get("/api/v1/geo/ips/cache", async () => {
    await delay(60);
    if (mockOption("mockGeoCache") === "unavailable") {
      return HttpResponse.json({ error_id: "geo.cache_unavailable", message: "Cache unavailable" }, { status: 503 });
    }
    return HttpResponse.json({ data: listCacheKeys(ipCache) });
  }),

  http.post("/api/v1/geo/ips/cache", async () => {
    await delay(120);
    for (const source of ipSources) {
      if (source.enable && source.id && source.source.t !== "direct") {
        startSimulatedTask("ip", source.id, source.source.format !== "txt");
      }
    }
    return HttpResponse.json({ data: null });
  }),

  http.get("/api/v1/geo/ips/tasks", async () => {
    await delay(50);
    return HttpResponse.json({ data: advanceTasksForKind("ip") });
  }),

  http.get("/api/v1/geo/ips", async () => {
    await delay(70);
    return HttpResponse.json({ data: structuredClone(ipSources) });
  }),

  http.post("/api/v1/geo/ips", async ({ request }) => {
    await delay(110);
    const body = (await request.json()) as GeoIpSourceConfig;
    if (ipSources.some((item) => item.name === body.name)) {
      return HttpResponse.json(
        { error_id: "geo.duplicate_name", message: "GeoIP source name already exists" },
        { status: 409 },
      );
    }
    const created: GeoIpSourceConfig = {
      ...structuredClone(body),
      id: makeUuid("geo-ip"),
      update_at: nowMs(),
    };
    ipSources = [...ipSources, created];
    syncDirectCache("ip", created);
    return HttpResponse.json({ data: structuredClone(created) });
  }),

  http.post("/api/v1/geo/ips/:name/refresh", async ({ params }) => {
    await delay(100);
    const name = decodeURIComponent(String(params.name));
    const source = ipSources.find((item) => item.name === name);
    if (!source?.id) {
      return HttpResponse.json({ error_id: "geo.source_not_found", message: "Source not found" }, { status: 404 });
    }
    const withTotal = source.source.t === "url" && source.source.format !== "txt";
    if (!startSimulatedTask("ip", source.id, withTotal)) {
      return HttpResponse.json(
        { error_id: "geo.task_already_running", message: "A task is already running for this source" },
        { status: 409 },
      );
    }
    return HttpResponse.json({ data: null });
  }),

  http.post("/api/v1/geo/ips/:name/update_by_upload", async ({ params }) => {
    await delay(130);
    const name = decodeURIComponent(String(params.name));
    const source = ipSources.find((item) => item.name === name);
    if (!source?.id) {
      return HttpResponse.json({ error_id: "geo.source_not_found", message: "Source not found" }, { status: 404 });
    }
    readyDatSourceIds.add(source.id);
    if (!listCacheKeys(ipCache).some((k) => k.name === name)) {
      ipCache.set(cacheMapKey(name, "UPLOADED"), [{ ip: "198.51.100.0", prefix: 24 }]);
    }
    return HttpResponse.json({ data: null });
  }),

  http.post("/api/v1/geo/ips/:id/cancel", async ({ params }) => {
    await delay(90);
    const id = decodeURIComponent(String(params.id));
    activeTasks.delete(`ip:${id}`);
    return HttpResponse.json({ data: true });
  }),

  http.get("/api/v1/geo/ips/:id/dat", async ({ params }) => {
    await delay(90);
    const id = decodeURIComponent(String(params.id));
    if (activeTasks.has(`ip:${id}`)) {
      return HttpResponse.json(
        { error_id: "geo.raw_dat_download_running", message: "Raw file download is already running" },
        { status: 409 },
      );
    }
    if (!readyDatSourceIds.has(id)) {
      return HttpResponse.json(
        { error_id: "geo.raw_dat_missing", message: "Raw .dat file is not available for this source" },
        { status: 404 },
      );
    }
    return new HttpResponse(new Uint8Array([0x47, 0x45, 0x4f, 0x49, 0x50, 0x01]), {
      status: 200,
      headers: { "Content-Type": "application/octet-stream" },
    });
  }),

  http.get("/api/v1/geo/ips/:id/snapshot", async ({ params }) => {
    await delay(90);
    const id = decodeURIComponent(String(params.id));
    if (activeTasks.has(`ip:${id}`)) {
      return HttpResponse.json(
        { error_id: "geo.raw_dat_download_running", message: "Sync task is already running" },
        { status: 409 },
      );
    }
    const source = ipSources.find((item) => item.id === id);
    if (source && source.source.t !== "direct" && !readyDatSourceIds.has(id)) {
      startSimulatedTask("ip", id, true);
      return HttpResponse.json(
        { error_id: "geo.raw_dat_not_ready", message: "Raw file not ready; background refresh started" },
        { status: 404 },
      );
    }
    return new HttpResponse(new Uint8Array([0x53, 0x4e, 0x41, 0x50, 0x49, 0x50]), {
      status: 200,
      headers: { "Content-Type": "application/octet-stream" },
    });
  }),

  http.put("/api/v1/geo/ips/:id", async ({ params, request }) => {
    await delay(110);
    const id = decodeURIComponent(String(params.id));
    const body = (await request.json()) as GeoIpSourceConfig;
    const index = ipSources.findIndex((item) => item.id === id);
    if (index < 0) {
      return HttpResponse.json({ error_id: "geo.source_not_found", message: "Source not found" }, { status: 404 });
    }
    const existing = ipSources[index]!;
    if (existing.update_at !== body.update_at) {
      return HttpResponse.json({ error_id: "config.conflict", message: "Stale update_at" }, { status: 409 });
    }
    if (ipSources.some((item) => item.id !== id && item.name === body.name)) {
      return HttpResponse.json({ error_id: "geo.duplicate_name", message: "Duplicate name" }, { status: 409 });
    }
    const updated: GeoIpSourceConfig = {
      ...structuredClone(body),
      id,
      update_at: nowMs(),
    };
    ipSources = ipSources.map((item, idx) => (idx === index ? updated : item));
    if (updated.source.t === "direct") {
      syncDirectCache("ip", updated);
    }
    return HttpResponse.json({ data: structuredClone(updated) });
  }),

  http.delete("/api/v1/geo/ips/:id", async ({ params }) => {
    await delay(100);
    const id = decodeURIComponent(String(params.id));
    const existing = ipSources.find((item) => item.id === id);
    if (existing) {
      for (const composite of [...ipCache.keys()]) {
        if (composite.startsWith(`${existing.name}\0`)) ipCache.delete(composite);
      }
    }
    ipSources = ipSources.filter((item) => item.id !== id);
    activeTasks.delete(`ip:${id}`);
    readyDatSourceIds.delete(id);
    return HttpResponse.json({ data: null });
  }),
];
