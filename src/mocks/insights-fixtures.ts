import { delay, http, HttpResponse } from "msw";
import type {
  ConnectGlobalStats,
  ConnectHistoryResponse,
  ConnectHistoryStatus,
  ConnectRealtimeStatus,
  DnsHistoryResponse,
  DnsLiveDashboard,
  DnsMetric,
  DnsOutcome,
  DnsSummaryResponse,
  IfaceRealtimeStat,
  IpHistoryStat,
  IpRealtimeStat,
} from "@landscape-router/types/api/schemas/index.ts";
import type { OverviewSnapshot } from "@/lib/domain/overview";
import { getMockScenario, getOverviewForCurrentScenario, type MockScenarioId } from "./scenarios";

function mockOption(name: string): string | null {
  const { hash, search } = window.location;
  return new URLSearchParams(hash.split("?")[1]).get(name) ?? new URLSearchParams(search).get(name);
}

function parseOptionalInt(sp: URLSearchParams, key: string): number | undefined {
  const raw = sp.get(key);
  if (raw === null || raw === "") return undefined;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? Math.trunc(parsed) : undefined;
}

// Deterministic fast PRNG so scenarios stay reproducible across reloads and Playwright runs.
function mulberry32(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function scenarioSeed(scenario: MockScenarioId): number {
  switch (scenario) {
    case "onboarding": return 101;
    case "home": return 202;
    case "incident": return 404;
    case "sample": return 505;
    default: return 303;
  }
}

function scenarioLiveCount(scenario: MockScenarioId): number {
  switch (scenario) {
    case "onboarding": return 48;
    case "home": return 180;
    case "incident": return 240;
    default: return 620;
  }
}

const REMOTE_ENDPOINTS: readonly { ip: string; ipv6: string; port: number; proto: number; weight: number }[] = [
  { ip: "198.51.100.21", ipv6: "2001:db8:200::21", port: 443, proto: 6, weight: 6 },
  { ip: "203.0.113.27", ipv6: "2001:db8:200::27", port: 443, proto: 6, weight: 8 },
  { ip: "203.0.113.91", ipv6: "2001:db8:200::91", port: 443, proto: 6, weight: 5 },
  { ip: "203.0.113.23", ipv6: "2001:db8:200::23", port: 3478, proto: 17, weight: 4 },
  { ip: "198.51.100.53", ipv6: "2001:db8:200::53", port: 853, proto: 6, weight: 2 },
  { ip: "203.0.113.50", ipv6: "2001:db8:200::50", port: 443, proto: 17, weight: 4 },
  { ip: "198.51.100.88", ipv6: "2001:db8:200::88", port: 80, proto: 6, weight: 2 },
  { ip: "203.0.113.114", ipv6: "2001:db8:200::114", port: 22, proto: 6, weight: 1 },
  { ip: "198.51.100.142", ipv6: "2001:db8:200::142", port: 51820, proto: 17, weight: 3 },
  { ip: "203.0.113.199", ipv6: "2001:db8:200::199", port: 0, proto: 1, weight: 1 },
];

const DNS_DOMAINS: readonly {
  domain: string;
  flowId: number;
  outcome: DnsOutcome;
  type: string;
  answers: string[];
  code: string;
  baseMs: number;
}[] = [
  { domain: "netflix.com", flowId: 102, outcome: "hit", type: "A", answers: ["203.0.113.27"], code: "NOERROR", baseMs: 1 },
  { domain: "youtube.com", flowId: 102, outcome: "normal", type: "HTTPS", answers: ["1 . alpn=h3,h2 ipv4hint=203.0.113.28"], code: "NOERROR", baseMs: 28 },
  { domain: "github.com", flowId: 104, outcome: "hit", type: "A", answers: ["203.0.113.91"], code: "NOERROR", baseMs: 2 },
  { domain: "api.github.com", flowId: 104, outcome: "normal", type: "A", answers: ["203.0.113.92"], code: "NOERROR", baseMs: 36 },
  { domain: "npmjs.com", flowId: 104, outcome: "normal", type: "AAAA", answers: ["2001:db8:200::91"], code: "NOERROR", baseMs: 42 },
  { domain: "bilibili.com", flowId: 0, outcome: "hit", type: "A", answers: ["198.51.100.21"], code: "NOERROR", baseMs: 1 },
  { domain: "cdn.example.net", flowId: 0, outcome: "normal", type: "A", answers: ["198.51.100.44", "198.51.100.45"], code: "NOERROR", baseMs: 19 },
  { domain: "playstation.net", flowId: 106, outcome: "normal", type: "A", answers: ["203.0.113.23"], code: "NOERROR", baseMs: 54 },
  { domain: "steam.com", flowId: 106, outcome: "filter", type: "AAAA", answers: [], code: "NOERROR", baseMs: 12 },
  { domain: "disneyplus.com", flowId: 102, outcome: "filter", type: "AAAA", answers: [], code: "NOERROR", baseMs: 16 },
  { domain: "ads.tracker.example", flowId: 0, outcome: "block", type: "A", answers: ["0.0.0.0"], code: "NOERROR", baseMs: 1 },
  { domain: "telemetry.metrics.example", flowId: 0, outcome: "block", type: "HTTPS", answers: [], code: "NOERROR", baseMs: 1 },
  { domain: "blocked.example", flowId: 108, outcome: "block", type: "A", answers: ["0.0.0.0"], code: "NOERROR", baseMs: 2 },
  { domain: "printer.lan", flowId: 0, outcome: "local", type: "A", answers: ["192.0.2.50"], code: "NOERROR", baseMs: 1 },
  { domain: "nas.home.arpa", flowId: 0, outcome: "local", type: "A", answers: ["192.0.2.20"], code: "NOERROR", baseMs: 1 },
  { domain: "missing-host.example", flowId: 0, outcome: "nxdomain", type: "A", answers: [], code: "NXDOMAIN", baseMs: 24 },
  { domain: "legacy-sync.example", flowId: 104, outcome: "normal", type: "TXT", answers: ["v=spf1 include:example.net ~all"], code: "NOERROR", baseMs: 248 },
  { domain: "slow-upstream.example", flowId: 102, outcome: "normal", type: "A", answers: ["203.0.113.180"], code: "NOERROR", baseMs: 365 },
  { domain: "timeout-edge.example", flowId: 104, outcome: "error", type: "A", answers: [], code: "SERVFAIL", baseMs: 620 },
  { domain: "stun.voice.example", flowId: 106, outcome: "normal", type: "SRV", answers: ["0 5 3478 stun.voice.example."], code: "NOERROR", baseMs: 218 },
  { domain: "mirror.packages.example", flowId: 0, outcome: "normal", type: "CNAME", answers: ["cdn.example.net."], code: "NOERROR", baseMs: 31 },
];

let livePollTick = 0;

function collectMockIfaces(snapshot: OverviewSnapshot): { ifindex: number; name: string; role: "wan" | "lan" }[] {
  const list: { ifindex: number; name: string; role: "wan" | "lan" }[] = [];
  let idx = 2;
  for (const wan of snapshot.wanLinks) {
    list.push({ ifindex: idx++, name: wan.ifaceName, role: "wan" });
  }
  for (const port of snapshot.lan.ports) {
    if (!list.some((item) => item.name === port.ifaceName)) {
      list.push({ ifindex: idx++, name: port.ifaceName, role: "lan" });
    }
  }
  if (list.length === 0) {
    list.push({ ifindex: 2, name: "ppp1", role: "wan" });
  }
  return list;
}

function collectClientIps(snapshot: OverviewSnapshot): { ip: string; ipv6: string | null; flowIds: number[]; weight: number }[] {
  const clients: { ip: string; ipv6: string | null; flowIds: number[]; weight: number }[] = [];
  for (const device of snapshot.topDevices) {
    if (!device.ip && !device.ipv6) continue;
    const flowIds = device.routeShares?.length
      ? device.routeShares.map((s) => s.flowId ?? 0)
      : [0];
    clients.push({
      ip: device.ip ?? device.ipv6!,
      ipv6: device.ipv6,
      flowIds,
      weight: Math.max(1, Math.round((device.downloadBps + device.uploadBps) / 1_000_000)),
    });
  }
  for (const silent of snapshot.liveSilentDevices ?? []) {
    if (!silent.ip) continue;
    clients.push({
      ip: silent.ip,
      ipv6: silent.ipv6,
      flowIds: [silent.routeShares?.[0]?.flowId ?? 0],
      weight: 1,
    });
  }
  if (clients.length === 0) {
    clients.push({ ip: "192.0.2.12", ipv6: "2001:db8:100::12", flowIds: [0], weight: 4 });
  }
  return clients;
}

function buildLiveConnections(snapshot: OverviewSnapshot, scenario: MockScenarioId, tick: number): ConnectRealtimeStatus[] {
  const rand = mulberry32(scenarioSeed(scenario));
  const count = scenarioLiveCount(scenario);
  const clients = collectClientIps(snapshot);
  const ifaces = collectMockIfaces(snapshot);
  const wanIfaces = ifaces.filter((i) => i.role === "wan");
  const targetIfaces = wanIfaces.length > 0 ? wanIfaces : ifaces;
  const now = Date.now();
  const baseDownload = Math.max(4_000_000, snapshot.totalDownloadBps ?? 40_000_000);
  const baseUpload = Math.max(1_000_000, snapshot.totalUploadBps ?? 8_000_000);

  const rows: ConnectRealtimeStatus[] = [];
  for (let i = 0; i < count; i++) {
    const client = clients[i % clients.length]!;
    const remote = REMOTE_ENDPOINTS[Math.floor(rand() * REMOTE_ENDPOINTS.length)]!;
    const isV6 = Boolean(client.ipv6) && rand() < 0.24 && remote.proto !== 1;
    const l3Proto = isV6 ? 1 : 0;
    const l4Proto = isV6 && remote.proto === 1 ? 58 : remote.proto;
    const flowId = client.flowIds[i % client.flowIds.length] ?? 0;
    const iface = targetIfaces[flowId === 0 ? 0 : i % targetIfaces.length]!;
    const active = i < count - Math.max(2, Math.floor(count * 0.04));

    // Spread durations logarithmically across 3s..4h so both <5m and >=5m quadrants are well populated.
    const logAgeSec = Math.log1p(3) + rand() * (Math.log1p(14_400) - Math.log1p(3));
    const ageMs = Math.round(Math.expm1(logAgeSec) * 1000);

    // Keep ~18% of active sessions genuinely quiescent (0 bps) for the bottom zero-rate density band.
    const isSilentActive = active && i >= 18 && rand() < 0.18;

    // Concentrate realistic heavy throughput (>= 1 Mbps) in top ~18 sessions across both short and long durations,
    // mid-tier traffic in ~18..75, and calm low-bandwidth telemetry below.
    const tier = i < 18
      ? 1.9 / (i * 0.65 + 1)
      : i < 75
        ? 0.055 * (0.3 + rand())
        : 0.004 * (0.2 + rand());
    // Gentle deterministic wave per poll tick on top sessions so LiveLock reorder detection is real.
    const jitter = active && !isSilentActive
      ? 0.72 + 0.56 * Math.abs(Math.sin((tick + 1) * 1.1 + i * 1.7))
      : 0;
    const ingressBps = active && !isSilentActive ? Math.round((baseDownload * 0.24) * tier * jitter) : 0;
    const egressBps = active && !isSilentActive ? Math.round((baseUpload * 0.28) * tier * (0.6 + rand() * 0.8)) : 0;

    rows.push({
      key: {
        cpu_id: i % 4,
        create_time: String(18_446_744_000_000_000n + BigInt(scenarioSeed(scenario) * 10_000 + i)),
      },
      create_time_ms: now - ageMs,
      last_report_time: now - (active ? Math.floor(rand() * 3500) : Math.floor(15_000 + rand() * 45_000)),
      src_ip: isV6 ? client.ipv6! : client.ip,
      dst_ip: isV6 ? remote.ipv6 : remote.ip,
      src_port: l4Proto === 1 || l4Proto === 58 ? 0 : 32_768 + ((i * 73 + Math.floor(rand() * 200)) % 28_000),
      dst_port: remote.port,
      l3_proto: l3Proto,
      l4_proto: l4Proto,
      flow_id: flowId,
      ifindex: iface.ifindex,
      gress: i % 9 === 0 ? 0 : 1,
      status: active ? "active" : "disabled",
      ingress_bps: ingressBps,
      egress_bps: egressBps,
      ingress_pps: ingressBps > 0 ? Math.max(1, Math.round(ingressBps / 9600)) : 0,
      egress_pps: egressBps > 0 ? Math.max(1, Math.round(egressBps / 7200)) : 0,
      trace_id: 1000 + i,
    });
  }
  return rows;
}

function buildHistoryConnections(snapshot: OverviewSnapshot, scenario: MockScenarioId): ConnectHistoryStatus[] {
  const rand = mulberry32(scenarioSeed(scenario) + 999);
  const clients = collectClientIps(snapshot);
  const ifaces = collectMockIfaces(snapshot);
  const wanIfaces = ifaces.filter((i) => i.role === "wan");
  const targetIfaces = wanIfaces.length > 0 ? wanIfaces : ifaces;
  const now = Date.now();
  const total = scenario === "onboarding" ? 42 : 180;
  const rows: ConnectHistoryStatus[] = [];

  for (let i = 0; i < total; i++) {
    const client = clients[i % clients.length]!;
    const remote = REMOTE_ENDPOINTS[Math.floor(rand() * REMOTE_ENDPOINTS.length)]!;
    const isV6 = Boolean(client.ipv6) && rand() < 0.22 && remote.proto !== 1;
    const l3Proto = isV6 ? 1 : 0;
    const l4Proto = isV6 && remote.proto === 1 ? 58 : remote.proto;
    const flowId = client.flowIds[i % client.flowIds.length] ?? 0;
    const iface = targetIfaces[i % targetIfaces.length]!;
    // Distribute across 15m, 1h, 6h, 24h, and 7d so every time window has rich realistic data.
    const bucketOffsetMs =
      i < 45 ? rand() * 14 * 60_000
        : i < 85 ? (15 + rand() * 44) * 60_000
          : i < 120 ? (60 + rand() * 300) * 60_000
            : i < 155 ? (360 + rand() * 1080) * 60_000
              : (1440 + rand() * 8640) * 60_000;
    const durationMs = Math.round((3 + Math.pow(rand(), 2) * 1800) * 1000);
    const lastReport = Math.round(now - bucketOffsetMs);
    const createdAt = Math.max(0, lastReport - durationMs);
    const dlBytes = Math.round((8_000 + Math.pow(rand(), 3) * 480_000_000) * (remote.weight / 4));
    const ulBytes = Math.round((2_400 + Math.pow(rand(), 3) * 84_000_000) * (remote.weight / 5));

    rows.push({
      key: {
        cpu_id: i % 4,
        create_time: String(18_446_740_000_000_000n + BigInt(scenarioSeed(scenario) * 10_000 + i)),
      },
      create_time_ms: createdAt,
      last_report_time: lastReport,
      src_ip: isV6 ? client.ipv6! : client.ip,
      dst_ip: isV6 ? remote.ipv6 : remote.ip,
      src_port: l4Proto === 1 || l4Proto === 58 ? 0 : 40_000 + ((i * 109) % 20_000),
      dst_port: remote.port,
      l3_proto: l3Proto,
      l4_proto: l4Proto,
      flow_id: flowId,
      ifindex: iface.ifindex,
      gress: i % 8 === 0 ? 0 : 1,
      status: i < 24 ? 1 : 2,
      total_ingress_bytes: dlBytes,
      total_egress_bytes: ulBytes,
      total_ingress_pkts: Math.max(1, Math.round(dlBytes / 1280)),
      total_egress_pkts: Math.max(1, Math.round(ulBytes / 960)),
      trace_id: 2000 + i,
    });
  }
  return rows;
}

function aggregateLiveIpStats(rows: ConnectRealtimeStatus[], field: "src_ip" | "dst_ip"): IpRealtimeStat[] {
  const map = new Map<string, IpRealtimeStat>();
  for (const row of rows) {
    const ip = row[field];
    const existing = map.get(ip);
    if (existing) {
      existing.stats.active_conns += 1;
      existing.stats.ingress_bps += row.ingress_bps;
      existing.stats.egress_bps += row.egress_bps;
      existing.stats.ingress_pps += row.ingress_pps;
      existing.stats.egress_pps += row.egress_pps;
    } else {
      map.set(ip, {
        ip,
        stats: {
          active_conns: 1,
          ingress_bps: row.ingress_bps,
          egress_bps: row.egress_bps,
          ingress_pps: row.ingress_pps,
          egress_pps: row.egress_pps,
        },
      });
    }
  }
  return Array.from(map.values());
}

function buildIfaceStats(snapshot: OverviewSnapshot, liveRows: ConnectRealtimeStatus[]): IfaceRealtimeStat[] {
  const ifaces = collectMockIfaces(snapshot);
  const now = Date.now();
  const byIndex = new Map<number, IfaceRealtimeStat>();

  for (const iface of ifaces) {
    const wan = snapshot.wanLinks.find((w) => w.ifaceName === iface.name);
    const lan = snapshot.lan.ports.find((p) => p.ifaceName === iface.name);
    const baseDl = wan?.downloadBps ?? lan?.downloadBps ?? 0;
    const baseUl = wan?.uploadBps ?? lan?.uploadBps ?? 0;
    byIndex.set(iface.ifindex, {
      ifindex: iface.ifindex,
      last_report_time: now - 1200,
      stats: {
        active_conns: 0,
        ingress_bps: baseDl,
        egress_bps: baseUl,
        ingress_pps: baseDl > 0 ? Math.max(1, Math.round(baseDl / 9600)) : 0,
        egress_pps: baseUl > 0 ? Math.max(1, Math.round(baseUl / 7200)) : 0,
      },
    });
  }

  for (const row of liveRows) {
    const entry = byIndex.get(row.ifindex);
    if (!entry) continue;
    entry.stats.active_conns += 1;
  }

  // Assign proportional active conns for LAN ports so LAN interfaces aren't zero while showing rates.
  const totalConns = liveRows.length;
  for (const iface of ifaces) {
    if (iface.role !== "lan") continue;
    const entry = byIndex.get(iface.ifindex);
    const port = snapshot.lan.ports.find((p) => p.ifaceName === iface.name);
    if (entry && port && entry.stats.active_conns === 0 && port.online > 0) {
      entry.stats.active_conns = Math.max(1, Math.round((port.online / Math.max(1, snapshot.lan.online)) * totalConns));
    }
  }

  return Array.from(byIndex.values());
}

function buildDnsSummary(snapshot: OverviewSnapshot, scale = 1, flowId?: number): DnsSummaryResponse {
  const base = snapshot.kpis.dns;
  const flowFactor = flowId === undefined ? 1 : flowId === 0 ? 0.55 : 0.18;
  const mult = Math.max(0.1, scale * flowFactor);
  const queries = Math.max(0, Math.round((base?.queries ?? 2400) * mult));
  const blocked = Math.round((base?.blocked ?? 84) * mult);
  const filtered = Math.round((base?.filtered ?? 62) * mult);
  const errors = Math.round((base?.errors ?? 12) * mult);
  const nxdomain = Math.round((base?.nxDomain ?? 48) * mult);
  const effective = Math.max(0, Math.min(queries, Math.round((base?.effective ?? Math.max(0, queries - blocked - filtered - errors)) * mult)));
  const hits = Math.min(effective, Math.round((base?.cacheHits ?? Math.round(effective * 0.62)) * mult));
  const v4 = Math.round(queries * 0.62);
  const v6 = Math.round(queries * 0.28);
  const other = Math.max(0, queries - v4 - v6);

  const slowestMax = 620;
  return {
    total_queries: queries,
    total_effective_queries: effective,
    cache_hit_count: hits,
    block_count: blocked,
    filter_count: filtered,
    nxdomain_count: nxdomain,
    error_count: errors,
    avg_duration_ms: base?.averageMs ?? 14,
    max_duration_ms: Math.max(slowestMax, (base?.p99Ms ?? 120) * 3),
    p50_duration_ms: base?.p50Ms ?? 4,
    p95_duration_ms: base?.p95Ms ?? 48,
    p99_duration_ms: base?.p99Ms ?? 138,
    total_v4: v4,
    total_v6: v6,
    total_other: other,
    hit_count_v4: Math.round(hits * 0.65),
    hit_count_v6: Math.round(hits * 0.27),
    hit_count_other: Math.max(0, hits - Math.round(hits * 0.65) - Math.round(hits * 0.27)),
    top_clients: snapshot.topDevices
      .filter((d) => d.ip)
      .slice(0, 5)
      .map((d, idx) => ({ name: d.ip!, count: Math.max(12, Math.round(queries / (idx + 2.5))) })),
    top_domains: [
      { name: "youtube.com", count: Math.max(8, Math.round(queries * 0.14)) },
      { name: "github.com", count: Math.max(6, Math.round(queries * 0.11)) },
      { name: "netflix.com", count: Math.max(5, Math.round(queries * 0.09)) },
      { name: "bilibili.com", count: Math.max(4, Math.round(queries * 0.07)) },
    ],
    top_blocked: [
      { name: "ads.tracker.example", count: Math.max(3, Math.round(blocked * 0.45)) },
      { name: "telemetry.metrics.example", count: Math.max(2, Math.round(blocked * 0.35)) },
      { name: "blocked.example", count: Math.max(1, Math.round(blocked * 0.2)) },
    ],
    slowest_domains: [
      { name: "timeout-edge.example", count: Math.max(1, errors), value: 620 },
      { name: "slow-upstream.example", count: 8, value: 365 },
      { name: "legacy-sync.example", count: 14, value: 248 },
    ],
  };
}

function distributeByWeights(total: number, weights: readonly number[]): number[] {
  const safeTotal = Math.max(0, Math.round(total));
  if (safeTotal === 0) return weights.map(() => 0);
  const weightSum = weights.reduce((sum, w) => sum + w, 0) || 1;
  const raw = weights.map((w) => (safeTotal * w) / weightSum);
  const floored = raw.map((v) => Math.floor(v));
  const remainder = safeTotal - floored.reduce((sum, v) => sum + v, 0);
  const order = raw
    .map((v, idx) => ({ idx, frac: v - floored[idx]! }))
    .sort((a, b) => b.frac - a.frac);
  for (let i = 0; i < remainder; i++) {
    floored[order[i % order.length]!.idx]! += 1;
  }
  return floored;
}

function buildDnsLiveDashboard(
  snapshot: OverviewSnapshot,
  scenario: MockScenarioId,
  flowId?: number,
): DnsLiveDashboard {
  const summary = buildDnsSummary(snapshot, 1, flowId);
  const now = Date.now();
  const baseMin = Math.floor(now / 60_000) * 60_000;

  // Scenario-authentic 5-minute pulse weights (oldest -> newest) & latency bucket profiles.
  const minuteQueryWeights: readonly number[] =
    scenario === "onboarding"
      ? [0.16, 0.21, 0.19, 0.24, 0.20]
      : scenario === "home"
        ? [0.18, 0.23, 0.17, 0.22, 0.20]
        : scenario === "incident"
          ? [0.13, 0.16, 0.21, 0.24, 0.26]
          : [0.17, 0.24, 0.19, 0.22, 0.18];

  const minuteErrorWeights: readonly number[] =
    scenario === "incident"
      ? [0.08, 0.12, 0.19, 0.27, 0.34]
      : [0.05, 0.2, 0.1, 0.35, 0.3];

  const minuteQueries = distributeByWeights(summary.total_queries, minuteQueryWeights);
  const minuteHits = distributeByWeights(summary.cache_hit_count, minuteQueryWeights);
  const minuteBlocks = distributeByWeights(summary.block_count, [0.18, 0.22, 0.19, 0.21, 0.20]);
  const minuteErrors = distributeByWeights(summary.error_count, minuteErrorWeights);

  const minutes = Array.from({ length: 5 }, (_, idx) => ({
    start_ms: baseMin - (4 - idx) * 60_000,
    queries: minuteQueries[idx] ?? 0,
    hits: Math.min(minuteQueries[idx] ?? 0, minuteHits[idx] ?? 0),
    blocks: minuteBlocks[idx] ?? 0,
    errors: minuteErrors[idx] ?? 0,
  }));

  // Keep latency bucket shares mathematically consistent with summary P50 / P95 / P99 across every scenario.
  const latencyWeights: readonly number[] =
    scenario === "onboarding"
      ? [0.78, 0.18, 0.032, 0.005, 0.003]
      : scenario === "home"
        ? [0.78, 0.18, 0.032, 0.005, 0.003]
        : scenario === "incident"
          ? [0.24, 0.18, 0.21, 0.24, 0.13]
          : [0.78, 0.18, 0.032, 0.005, 0.003];

  const bucketCounts = distributeByWeights(summary.total_queries, latencyWeights);
  const uppers: readonly (number | null)[] = [5, 20, 50, 200, null];
  const latency = uppers.map((upper_ms, idx) => ({
    upper_ms,
    count: bucketCounts[idx] ?? 0,
  }));

  return { summary, minutes, latency };
}

function buildDnsLogs(snapshot: OverviewSnapshot, scenario: MockScenarioId): DnsMetric[] {
  const rand = mulberry32(scenarioSeed(scenario) + 7777);
  const clients = collectClientIps(snapshot);
  const now = Date.now();
  const count = scenario === "onboarding" ? 64 : 240;
  const items: DnsMetric[] = [];

  for (let i = 0; i < count; i++) {
    // In incident scenario, surface elevated errors and slow upstream lookups realistically.
    const tpl =
      scenario === "incident" && i % 7 === 0
        ? DNS_DOMAINS[18]! // timeout-edge.example (error, 620ms)
        : scenario === "incident" && i % 5 === 0
          ? DNS_DOMAINS[17]! // slow-upstream.example (365ms)
          : DNS_DOMAINS[i % DNS_DOMAINS.length]!;
    const client = clients[i % clients.length]!;
    // Distribute across 5m, 1h, 6h, 24h so every window shows meaningful entries.
    const offsetMs =
      i < 70 ? rand() * 4.5 * 60_000
        : i < 130 ? (5 + rand() * 54) * 60_000
          : i < 185 ? (60 + rand() * 290) * 60_000
            : (360 + rand() * 1040) * 60_000;
    const baseMs = scenario === "incident" && tpl.outcome === "normal" ? Math.round(tpl.baseMs * 2.1) : tpl.baseMs;
    const jitterMs = baseMs <= 2 ? Math.floor(rand() * 2) : Math.round(baseMs * (0.85 + rand() * 0.35));
    const flowId = scenario === "onboarding" ? 0 : tpl.flowId;
    items.push({
      report_time: Math.round(now - offsetMs),
      src_ip: client.ip,
      domain: tpl.domain,
      query_type: tpl.type,
      status: tpl.outcome,
      response_code: tpl.code,
      answers: [...tpl.answers],
      duration_ms: jitterMs,
      flow_id: flowId,
    });
  }
  return items;
}

export const insightsMockHandlers = [
  http.get("/api/v1/metrics/status", () => {
    const mode = mockOption("mockMetrics");
    if (mode === "disabled") {
      return HttpResponse.json({ data: { t: "disabled" } });
    }
    if (mode === "partial_fail") {
      return HttpResponse.json({ data: { t: "failed" } });
    }
    if (getMockScenario() === "incident") {
      return HttpResponse.json({ data: { t: "stop" } });
    }
    return HttpResponse.json({ data: { t: "running" } });
  }),

  http.get("/api/v1/metrics/connections", async () => {
    if (mockOption("mockLive") === "missing") {
      return new HttpResponse(null, { status: 404 });
    }
    await delay(60);
    livePollTick += 1;
    const data = buildLiveConnections(getOverviewForCurrentScenario(), getMockScenario(), livePollTick);
    return HttpResponse.json({ data });
  }),

  http.get("/api/v1/metrics/connections/global_stats", async () => {
    if (mockOption("mockHistory") === "absent") {
      return new HttpResponse(null, { status: 404 });
    }
    await delay(50);
    const history = buildHistoryConnections(getOverviewForCurrentScenario(), getMockScenario());
    const data: ConnectGlobalStats = {
      last_calculate_time: Date.now() - 12_000,
      total_connect_count: history.length * 14,
      total_ingress_bytes: history.reduce((sum, r) => sum + r.total_ingress_bytes, 0) * 12,
      total_egress_bytes: history.reduce((sum, r) => sum + r.total_egress_bytes, 0) * 12,
      total_ingress_pkts: history.reduce((sum, r) => sum + r.total_ingress_pkts, 0) * 12,
      total_egress_pkts: history.reduce((sum, r) => sum + r.total_egress_pkts, 0) * 12,
    };
    return HttpResponse.json({ data });
  }),

  http.get("/api/v1/metrics/connections/history", async ({ request }) => {
    if (mockOption("mockHistory") === "absent") {
      return new HttpResponse(null, { status: 404 });
    }
    await delay(80);
    const sp = new URL(request.url).searchParams;
    const startTime = parseOptionalInt(sp, "start_time");
    const endTime = parseOptionalInt(sp, "end_time");
    const srcIp = sp.get("src_ip")?.trim() || undefined;
    const dstIp = sp.get("dst_ip")?.trim() || undefined;
    const portStart = parseOptionalInt(sp, "port_start");
    const portEnd = parseOptionalInt(sp, "port_end");
    const l3Proto = parseOptionalInt(sp, "l3_proto");
    const l4Proto = parseOptionalInt(sp, "l4_proto");
    const flowId = parseOptionalInt(sp, "flow_id");
    const status = parseOptionalInt(sp, "status");
    const gress = parseOptionalInt(sp, "gress");
    const ifindex = parseOptionalInt(sp, "ifindex");
    const sortKey = sp.get("sort_key") || "time";
    const sortOrder = sp.get("sort_order") === "asc" ? 1 : -1;
    const limit = parseOptionalInt(sp, "limit") ?? 100;
    const offset = parseOptionalInt(sp, "offset") ?? 0;

    const all = buildHistoryConnections(getOverviewForCurrentScenario(), getMockScenario());
    const filtered = all.filter((row) =>
      (startTime == null || row.last_report_time >= startTime)
      && (endTime == null || endTime === 0 || row.last_report_time <= endTime)
      && (!srcIp || row.src_ip.toLowerCase().includes(srcIp.toLowerCase()))
      && (!dstIp || row.dst_ip.toLowerCase().includes(dstIp.toLowerCase()))
      && (portStart == null || row.src_port === portStart)
      && (portEnd == null || row.dst_port === portEnd)
      && (l3Proto == null || row.l3_proto === l3Proto)
      && (l4Proto == null || row.l4_proto === l4Proto)
      && (flowId == null || row.flow_id === flowId)
      && (status == null || row.status === status)
      && (gress == null || row.gress === gress)
      && (ifindex == null || row.ifindex === ifindex),
    );

    const metricFor = (row: ConnectHistoryStatus): number => {
      switch (sortKey) {
        case "port": return row.src_port;
        case "ingress": return row.total_ingress_bytes;
        case "egress": return row.total_egress_bytes;
        case "duration": return row.last_report_time - row.create_time_ms;
        default: return row.last_report_time;
      }
    };
    filtered.sort((a, b) => (metricFor(a) - metricFor(b)) * sortOrder || b.trace_id - a.trace_id);

    const items = limit === 0 ? filtered.slice(offset) : filtered.slice(offset, offset + limit);
    const data: ConnectHistoryResponse = { items, total: filtered.length };
    return HttpResponse.json({ data });
  }),

  http.get("/api/v1/metrics/connections/dst_ip_stats", async () => {
    await delay(50);
    const live = buildLiveConnections(getOverviewForCurrentScenario(), getMockScenario(), livePollTick);
    return HttpResponse.json({ data: aggregateLiveIpStats(live, "dst_ip") });
  }),

  http.get("/api/v1/metrics/connections/history/dst_ip_stats", async ({ request }) => {
    if (mockOption("mockHistory") === "absent") {
      return new HttpResponse(null, { status: 404 });
    }
    await delay(70);
    const sp = new URL(request.url).searchParams;
    const startTime = parseOptionalInt(sp, "start_time");
    const endTime = parseOptionalInt(sp, "end_time");
    const flowId = parseOptionalInt(sp, "flow_id");
    const sortKey = sp.get("sort_key") === "egress" ? "total_egress_bytes" : "total_ingress_bytes";
    const sortOrder = sp.get("sort_order") === "asc" ? 1 : -1;
    const limit = parseOptionalInt(sp, "limit") ?? 50;

    const history = buildHistoryConnections(getOverviewForCurrentScenario(), getMockScenario());
    const map = new Map<string, IpHistoryStat>();
    for (const row of history) {
      if (startTime != null && row.last_report_time < startTime) continue;
      if (endTime != null && endTime > 0 && row.last_report_time > endTime) continue;
      if (flowId != null && row.flow_id !== flowId) continue;
      const existing = map.get(row.dst_ip);
      if (existing) {
        existing.connect_count += 1;
        existing.total_ingress_bytes += row.total_ingress_bytes;
        existing.total_egress_bytes += row.total_egress_bytes;
        existing.total_ingress_pkts += row.total_ingress_pkts;
        existing.total_egress_pkts += row.total_egress_pkts;
      } else {
        map.set(row.dst_ip, {
          ip: row.dst_ip,
          flow_id: flowId ?? 0,
          connect_count: 1,
          total_ingress_bytes: row.total_ingress_bytes,
          total_egress_bytes: row.total_egress_bytes,
          total_ingress_pkts: row.total_ingress_pkts,
          total_egress_pkts: row.total_egress_pkts,
        });
      }
    }
    const items = Array.from(map.values()).sort(
      (a, b) => (a[sortKey] - b[sortKey]) * sortOrder || a.ip.localeCompare(b.ip),
    );
    return HttpResponse.json({ data: items.slice(0, limit) });
  }),

  http.get("/api/v1/metrics/connections/iface_stats", async () => {
    await delay(50);
    const snapshot = getOverviewForCurrentScenario();
    const live = buildLiveConnections(snapshot, getMockScenario(), livePollTick);
    return HttpResponse.json({ data: buildIfaceStats(snapshot, live) });
  }),

  http.get("/api/v1/metrics/dns/live", async ({ request }) => {
    await delay(60);
    const flowId = parseOptionalInt(new URL(request.url).searchParams, "flow_id");
    const data = buildDnsLiveDashboard(getOverviewForCurrentScenario(), getMockScenario(), flowId);
    return HttpResponse.json({ data });
  }),

  http.get("/api/v1/metrics/dns/summary", async ({ request }) => {
    if (mockOption("mockHistory") === "absent") {
      return new HttpResponse(null, { status: 404 });
    }
    await delay(70);
    const sp = new URL(request.url).searchParams;
    const startTime = parseOptionalInt(sp, "start_time") ?? 0;
    const endTime = parseOptionalInt(sp, "end_time") ?? 0;
    const flowId = parseOptionalInt(sp, "flow_id");
    const spanMs = startTime > 0 && endTime > startTime ? endTime - startTime : 3_600_000;
    const scale = Math.max(1, Math.min(48, spanMs / 300_000));
    const data = buildDnsSummary(getOverviewForCurrentScenario(), scale, flowId);
    return HttpResponse.json({ data });
  }),

  http.get("/api/v1/metrics/dns/history", async ({ request }) => {
    if (mockOption("mockHistory") === "absent") {
      return new HttpResponse(null, { status: 404 });
    }
    await delay(75);
    const sp = new URL(request.url).searchParams;
    const startTime = parseOptionalInt(sp, "start_time");
    const endTime = parseOptionalInt(sp, "end_time");
    const domain = sp.get("domain")?.trim().toLowerCase() || undefined;
    const srcIp = sp.get("src_ip")?.trim().toLowerCase() || undefined;
    const queryType = sp.get("query_type")?.trim().toUpperCase() || undefined;
    const status = sp.get("status")?.trim() || undefined;
    const minDuration = parseOptionalInt(sp, "min_duration_ms");
    const maxDuration = parseOptionalInt(sp, "max_duration_ms");
    const flowId = parseOptionalInt(sp, "flow_id");
    const sortKey = sp.get("sort_key") || "time";
    const sortOrder = sp.get("sort_order") === "asc" ? 1 : -1;
    const limit = parseOptionalInt(sp, "limit") ?? 20;
    const offset = parseOptionalInt(sp, "offset") ?? 0;

    const all = buildDnsLogs(getOverviewForCurrentScenario(), getMockScenario());
    const filtered = all.filter((row) =>
      (startTime == null || row.report_time >= startTime)
      && (endTime == null || endTime === 0 || row.report_time <= endTime)
      && (!domain || row.domain.toLowerCase().includes(domain))
      && (!srcIp || row.src_ip.toLowerCase().includes(srcIp))
      && (!queryType || row.query_type.toUpperCase() === queryType)
      && (!status || row.status === status)
      && (minDuration == null || row.duration_ms >= minDuration)
      && (maxDuration == null || row.duration_ms <= maxDuration)
      && (flowId == null || row.flow_id === flowId),
    );

    filtered.sort((a, b) => {
      let diff = 0;
      if (sortKey === "domain") diff = a.domain.localeCompare(b.domain);
      else if (sortKey === "duration") diff = a.duration_ms - b.duration_ms;
      else diff = a.report_time - b.report_time;
      return diff * sortOrder || b.report_time - a.report_time;
    });

    const data: DnsHistoryResponse = {
      items: filtered.slice(offset, offset + limit),
      total: filtered.length,
    };
    return HttpResponse.json({ data });
  }),
];
