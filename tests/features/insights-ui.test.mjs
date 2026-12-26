import assert from "node:assert/strict";
import { test } from "node:test";
import {
  computeServerPageBounds,
  isModuleCollectorDisabled,
  MAX_SERVER_OFFSET,
  resolvePersistenceProbeState,
} from "../../src/features/insights/connections/guards.ts";
import {
  buildDeviceNameByIp,
  buildConnectionDevicesByIp,
  buildFlowDirectory,
  buildHistoryServerParams,
  buildIfaceDirectory,
  connectionRowId,
  decomposeDuration,
  EMPTY_HISTORY_FILTERS,
  formatEndpoint,
  getLiveConnectionHysteresisMetric,
  l4ProtoKey,
  LIVE_CONNECTION_COMPARATORS,
  mapHistoryConnections,
  mapLiveConnections,
  normalizeHistoryStatus,
  parseConnectionsTab,
  parseL4ProtoInput,
  readInitialHistoryFiltersFromParams,
  readHistoryAnchorFromParams,
  statusKeyToCode,
  summarizeLiveConnections,
  writeHistoryLink,
} from "../../src/features/insights/connections/model.ts";
import {
  buildConnectionsScatterModel,
  classifyDurationBucket,
  classifyScatterRegion,
  findNearestScatterCluster,
  matchesDurationBucket,
  matchesScatterRegion,
  projectLogCoord,
  protoShape,
  SCATTER_HIGH_BPS_THRESHOLD,
  SCATTER_LONG_DURATION_MS,
} from "../../src/features/insights/connections/scatter-model.ts";
import {
  buildDnsCompositionSegments,
  buildDnsHistoryServerParams,
  DNS_TOKEN_KEY_SET,
  extractManagedDnsSearchSlice,
  formatDnsCacheHitRate,
  formatDnsSharePct,
  isValidDnsOutcome,
  parseDnsFilters,
  parseDnsPreset,
  parseDnsWindow,
  readDnsStateFromSearchParams,
  resolveFlowTokenToId,
  SLOW_QUERY_THRESHOLD_MS,
  stripStatusTokens,
  writeDnsStateToSearchParams,
} from "../../src/features/insights/dns/model.ts";
import {
  buildDnsMinutePulses,
  buildDnsRiverModel,
  buildLatencyRuler,
  normalizeLatencyBuckets,
  positionOnLogRuler,
} from "../../src/features/insights/dns/stage-model.ts";
import { dnsSummary } from "../../src/lib/domain/insights.ts";
import { removeQueryToken } from "../../src/lib/domain/collection/query.ts";

test("removing a named DNS flow chip drops the original token and keeps other filters", () => {
  const flows = new Map([[12, { flowId: 12, label: "Work" }]]);
  const query = "flow:Work type:A";
  const { flowId, flowToken } = parseDnsFilters(query, "all", flows);
  assert.equal(flowId, 12);
  const next = removeQueryToken(query, "flow", flowToken, DNS_TOKEN_KEY_SET);
  assert.equal(next, "type:A");
  assert.equal(parseDnsFilters(next, "all", flows).flowId, undefined);
});

const sampleOverview = {
  wanLinks: [
    { id: "wan-1", ifaceName: "ppp1", name: "Fiber" },
    { id: "wan-2", ifaceName: "enp1s0", name: "Backup" },
  ],
  lan: {
    ports: [{ ifaceName: "enp2s0", online: 2, discovered: 2 }],
  },
  routes: [
    { flowId: 0, routeLabel: "Direct", isDefault: true, exits: [{ kind: "interface", id: "ppp1" }] },
    { flowId: 102, routeLabel: "HK Stream", exits: [{ kind: "netns", id: "mi-01" }] },
  ],
  tracePolicies: [
    { flowId: 104, flowName: "Work", exits: [{ kind: "netns", id: "xray" }], domains: ["github.com"] },
  ],
  topDevices: [
    { name: "Living Room TV", isUnnamed: false, ip: "192.0.2.30", ipv6: "2001:db8:100::30" },
    { name: "192.0.2.99", isUnnamed: true, ip: "192.0.2.99", ipv6: null },
  ],
  liveSilentDevices: [
    { name: "NAS", isUnnamed: false, ip: "192.0.2.20", ipv6: null },
  ],
};

test("connections helpers parse tabs, protocols, statuses, endpoints, and durations cleanly", () => {
  assert.equal(parseConnectionsTab("history"), "history");
  assert.equal(parseConnectionsTab("ip"), "ip");
  assert.equal(parseConnectionsTab("iface"), "iface");
  assert.equal(parseConnectionsTab("unknown"), "live");
  assert.equal(parseConnectionsTab(null), "live");

  assert.equal(l4ProtoKey(6), "tcp");
  assert.equal(l4ProtoKey(17), "udp");
  assert.equal(l4ProtoKey(1), "icmp");
  assert.equal(l4ProtoKey(58), "icmpv6");
  assert.equal(l4ProtoKey(132), "other:132");

  assert.equal(parseL4ProtoInput("TCP"), 6);
  assert.equal(parseL4ProtoInput("udp"), 17);
  assert.equal(parseL4ProtoInput("icmp"), 1);
  assert.equal(parseL4ProtoInput("icmpv6"), 58);
  assert.equal(parseL4ProtoInput("47"), 47);
  assert.equal(parseL4ProtoInput("999"), undefined);

  assert.equal(normalizeHistoryStatus(1), "active");
  assert.equal(normalizeHistoryStatus(2), "disabled");
  assert.equal(normalizeHistoryStatus(0), "unknow");
  assert.equal(statusKeyToCode("active"), 1);
  assert.equal(statusKeyToCode("closed"), 2);
  assert.equal(statusKeyToCode("unknown"), 0);
  assert.equal(statusKeyToCode("bogus"), undefined);

  assert.equal(formatEndpoint("192.0.2.10", 443, 6), "192.0.2.10:443");
  assert.equal(formatEndpoint("2001:db8::10", 443, 6), "[2001:db8::10]:443");
  assert.equal(formatEndpoint("192.0.2.10", 0, 1), "192.0.2.10");

  assert.deepEqual(decomposeDuration(450), { kind: "subSecond" });
  assert.deepEqual(decomposeDuration(18_500), { kind: "seconds", s: 18 });
  assert.deepEqual(decomposeDuration(185_000), { kind: "minutes", m: 3, s: 5 });
  assert.deepEqual(decomposeDuration(7_500_000), { kind: "hours", h: 2, m: 5 });
  assert.deepEqual(decomposeDuration(90_000_000), { kind: "days", d: 1, h: 1 });
});

test("directory builders never invent synthetic ifindexes in production, resolve fallback only in mock, and preserve flow #0 default", () => {
  // Production mode (default allowSyntheticFallback=false): never guess ifindexes when liveMap is empty.
  assert.deepEqual(buildIfaceDirectory({}, sampleOverview), {});
  assert.deepEqual(buildIfaceDirectory({}, sampleOverview, false), {});

  // Mock mode (allowSyntheticFallback=true): resolves deterministic fallback names.
  const ifaces = buildIfaceDirectory({}, sampleOverview, true);
  assert.deepEqual(ifaces[2], { name: "ppp1", role: "wan" });
  assert.deepEqual(ifaces[3], { name: "enp1s0", role: "wan" });
  assert.deepEqual(ifaces[4], { name: "enp2s0", role: "lan" });

  // Live iface map wins over fallback when populated.
  const liveIfaces = buildIfaceDirectory({ 9: { name: "eth0", role: "wan" } }, sampleOverview, true);
  assert.deepEqual(liveIfaces[9], { name: "eth0", role: "wan" });
  assert.equal(liveIfaces[2], undefined);

  const flows = buildFlowDirectory({}, sampleOverview, "Default");
  assert.equal(flows.get(0)?.label, "Default");
  assert.equal(flows.get(0)?.isDefault, true);
  assert.equal(flows.get(102)?.label, "HK Stream");
  assert.equal(flows.get(102)?.isDefault, false);
  assert.deepEqual(flows.get(102)?.exits, ["mi-01"]);
  assert.equal(flows.get(104)?.label, "Work");

  const devices = buildDeviceNameByIp(sampleOverview);
  assert.equal(devices.get("192.0.2.30"), "Living Room TV");
  assert.equal(devices.get("2001:db8:100::30"), "Living Room TV");
  assert.equal(devices.get("192.0.2.20"), "NAS");
  // Unnamed bare-IP device is not added as a redundant display name.
  assert.equal(devices.get("192.0.2.99"), undefined);
});

test("live and history connection mapping preserves 64-bit IDs, computes global summary honestly, and maps server filters", () => {
  const flows = buildFlowDirectory({}, sampleOverview, "Default");
  const ifaces = buildIfaceDirectory({}, sampleOverview, true);
  const deviceByIp = buildDeviceNameByIp(sampleOverview);
  const ctx = { flows, ifaces, deviceByIp, defaultFlowLabel: "Default" };

  const keyA = { cpu_id: 1, create_time: "18446744073709551610" };
  const keyB = { cpu_id: 2, create_time: "18446744073709551611" };
  const live = mapLiveConnections(
    [
      {
        key: keyA, trace_id: 10, create_time_ms: 1000, last_report_time: 6000,
        src_ip: "192.0.2.30", src_port: 52000, dst_ip: "203.0.113.27", dst_port: 443,
        l3_proto: 0, l4_proto: 6, flow_id: 102, ifindex: 2, gress: 1, status: "active",
        ingress_bps: 12_000_000, egress_bps: 800_000, ingress_pps: 900, egress_pps: 120,
      },
      {
        key: keyB, trace_id: 11, create_time_ms: 2000, last_report_time: 5000,
        src_ip: "192.0.2.20", src_port: 53000, dst_ip: "198.51.100.21", dst_port: 3478,
        l3_proto: 0, l4_proto: 17, flow_id: 0, ifindex: 2, gress: 0, status: "disabled",
        ingress_bps: 999_000, egress_bps: 111_000, ingress_pps: 10, egress_pps: 2,
      },
      {
        key: { cpu_id: 3, create_time: "18446744073709551612" }, trace_id: 12,
        create_time_ms: 1000, last_report_time: 7000,
        src_ip: "192.0.2.20", src_port: 54000, dst_ip: "198.51.100.88", dst_port: 443,
        l3_proto: 0, l4_proto: 17, flow_id: 0, ifindex: 2, gress: 1, status: "active",
        ingress_bps: 0, egress_bps: 0, ingress_pps: 0, egress_pps: 0,
      },
    ],
    ctx,
  );

  assert.equal(live[0].id, connectionRowId({ key: keyA, trace_id: 10 }));
  assert.equal(live[0].srcDeviceName, "Living Room TV");
  assert.equal(live[0].flowLabel, "HK Stream");
  assert.equal(live[0].ifaceName, "ppp1");
  assert.equal(live[0].durationMs, 5000);
  assert.equal(getLiveConnectionHysteresisMetric(live[0], "ingress"), 12_000_000);
  assert.equal(getLiveConnectionHysteresisMetric(live[0], "src"), null);
  assert.ok(LIVE_CONNECTION_COMPARATORS.ingress(live[0], live[1]) > 0);

  // Disabled/closed rows never pollute active protocol counts or active throughput.
  const summary = summarizeLiveConnections(live);
  assert.deepEqual(summary, {
    activeCount: 2,
    endedCount: 1,
    unknownStatusCount: 0,
    inactiveCount: 1,
    totalCount: 3,
    tcpCount: 1,
    udpCount: 1,
    otherCount: 0,
    zeroRateCount: 1,
    totalDownloadBps: 12_000_000,
    totalUploadBps: 800_000,
  });
  assert.equal(summary.tcpCount + summary.udpCount + summary.otherCount, summary.activeCount);
  assert.equal(summarizeLiveConnections(null), null);

  const hist = mapHistoryConnections(
    [
      {
        key: keyA, trace_id: 10, create_time_ms: 1000, last_report_time: 11000,
        src_ip: "192.0.2.30", src_port: 52000, dst_ip: "203.0.113.27", dst_port: 443,
        l3_proto: 0, l4_proto: 6, flow_id: 102, ifindex: 2, gress: 1, status: 2,
        total_ingress_bytes: 5_000_000, total_egress_bytes: 400_000,
        total_ingress_pkts: 4000, total_egress_pkts: 500,
      },
    ],
    ctx,
  );
  assert.equal(hist[0].status, "disabled");
  assert.equal(hist[0].totalBytes, 5_400_000);

  // Deep-link URL parsing and server query building (port_start = src_port, port_end = dst_port).
  const deep = readInitialHistoryFiltersFromParams(new URLSearchParams("tab=history&src=192.0.2.30&proto=tcp&flow=102&range=6h"));
  assert.equal(deep.range, "6h");
  assert.equal(deep.srcIp, "192.0.2.30");
  assert.equal(deep.proto, "6");
  assert.equal(deep.flowId, "102");

  const nowMs = 1_750_000_000_000;
  const query = buildHistoryServerParams({
    filters: { ...EMPTY_HISTORY_FILTERS, range: "15m", srcIp: " 192.0.2.30 ", srcPort: "52000", dstPort: "443", proto: "tcp", flowId: "102", status: "active" },
    sortKey: "ingress",
    sortOrder: "desc",
    limit: 50,
    offset: 100,
    nowMs,
  });
  assert.equal(query.start_time, nowMs - 15 * 60_000);
  assert.equal(query.end_time, nowMs);
  assert.equal(query.src_ip, "192.0.2.30");
  assert.equal(query.port_start, 52000);
  assert.equal(query.port_end, 443);
  assert.equal(query.l4_proto, 6);
  assert.equal(query.flow_id, 102);
  assert.equal(query.status, 1);
  assert.equal(query.limit, 50);
  assert.equal(query.offset, 100);
});

test("connections history deep link round-trips the selected IP direction and exact anchor", () => {
  const filters = { ...EMPTY_HISTORY_FILTERS, range: "6h", dstIp: "2001:db8::30" };
  const anchor = 1_750_000_000_123;
  const original = new URLSearchParams("tab=ip&src=192.0.2.30&proto=tcp");
  const params = writeHistoryLink(original, filters, anchor);
  assert.equal(params.get("tab"), "history");
  assert.equal(params.has("src"), false);
  assert.equal(params.has("proto"), false);
  assert.equal(params.get("dst"), filters.dstIp);
  assert.deepEqual(readInitialHistoryFiltersFromParams(params), filters);
  assert.equal(readHistoryAnchorFromParams(params), anchor);
  assert.equal(readHistoryAnchorFromParams(new URLSearchParams("end=123.5"), 1000), 1000);
  assert.equal(readHistoryAnchorFromParams(new URLSearchParams("end=Infinity"), 1000), 1000);

  const targets = buildConnectionDevicesByIp({ topDevices: [
    { entryId: "dev-alpha", deviceId: "alpha", ip: "192.0.2.20", ipv6: "2001:db8::1" },
    { entryId: "dev-beta", deviceId: null, ip: "192.0.2.20", ipv6: "2001:db8::2" },
  ] });
  assert.equal(targets.has("192.0.2.20"), false);
  assert.equal(targets.get("2001:db8::1")?.deviceId, "alpha");
  assert.equal(targets.get("2001:db8::2")?.entryId, "dev-beta");
});

test("DNS URL codec, filter parsing, server params, and honest composition metrics", () => {
  assert.equal(isValidDnsOutcome("block"), true);
  assert.equal(isValidDnsOutcome("nxdomain"), true);
  assert.equal(isValidDnsOutcome("bogus"), false);
  assert.equal(parseDnsWindow("24h"), "24h");
  assert.equal(parseDnsWindow("invalid"), "5m");
  assert.equal(parseDnsPreset("slow"), "slow");
  assert.equal(parseDnsPreset("invalid"), "all");

  const flows = buildFlowDirectory({}, sampleOverview, "Default");
  assert.equal(resolveFlowTokenToId("102", flows), 102);
  assert.equal(resolveFlowTokenToId("HK Stream", flows), 102);
  assert.equal(resolveFlowTokenToId("nonexistent", flows), undefined);

  const decoded = readDnsStateFromSearchParams(
    new URLSearchParams("domain=example.com&src=192.0.2.30&status=block&flow=102&window=6h&guide=dnsLogStatus"),
  );
  assert.equal(decoded.window, "6h");
  assert.equal(decoded.preset, "block");
  assert.ok(decoded.rawQuery.includes("domain:example.com"));
  assert.ok(decoded.rawQuery.includes("src:192.0.2.30"));
  assert.ok(decoded.rawQuery.includes("flow:102"));

  // Writing back preserves unrelated params like `guide`.
  const encoded = writeDnsStateToSearchParams(new URLSearchParams("guide=dnsLogStatus&domain=old"), decoded);
  assert.equal(encoded.get("guide"), "dnsLogStatus");
  assert.equal(encoded.get("domain"), null);
  assert.equal(encoded.get("window"), "6h");
  assert.equal(encoded.get("preset"), "block");

  // Bare IP free text maps to src_ip; bare domain maps to domain.
  const ipSearch = parseDnsFilters("192.0.2.30 type:aaaa", "slow", flows);
  assert.equal(ipSearch.srcIp, "192.0.2.30");
  assert.equal(ipSearch.queryType, "AAAA");
  assert.equal(ipSearch.minDurationMs, SLOW_QUERY_THRESHOLD_MS);
  assert.equal(ipSearch.domain, undefined);

  const nowMs = 1_750_000_000_000;
  const serverParams = buildDnsHistoryServerParams({
    rawQuery: "netflix.com flow:\"HK Stream\" type:https",
    preset: "hit",
    window: "1h",
    sortKey: "duration",
    sortOrder: "desc",
    limit: 30,
    offset: 60,
    nowMs,
    flows,
  });
  assert.equal(serverParams.domain, "netflix.com");
  assert.equal(serverParams.flow_id, 102);
  assert.equal(serverParams.query_type, "HTTPS");
  assert.equal(serverParams.status, "hit");
  assert.equal(serverParams.limit, 30);
  assert.equal(serverParams.offset, 60);
  assert.equal(serverParams.start_time, nowMs - 3_600_000);

  // Zero-denominator cache hit rate renders "--", never fake "0%".
  const zeroSummary = dnsSummary({
    total_queries: 0, total_effective_queries: 0, cache_hit_count: 0, block_count: 0,
    filter_count: 0, nxdomain_count: 0, error_count: 0, avg_duration_ms: 0, max_duration_ms: 0,
    p50_duration_ms: 0, p95_duration_ms: 0, p99_duration_ms: 0, total_v4: 0, total_v6: 0,
    total_other: 0, hit_count_v4: 0, hit_count_v6: 0, hit_count_other: 0,
    top_clients: [], top_domains: [], top_blocked: [], slowest_domains: [],
  });
  assert.equal(formatDnsCacheHitRate(zeroSummary), "--");
  assert.equal(formatDnsSharePct(0, 0), "0%");

  const activeSummary = dnsSummary({
    total_queries: 1000, total_effective_queries: 800, cache_hit_count: 500, block_count: 100,
    filter_count: 75, nxdomain_count: 40, error_count: 25, avg_duration_ms: 12, max_duration_ms: 340,
    p50_duration_ms: 4, p95_duration_ms: 48, p99_duration_ms: 140, total_v4: 600, total_v6: 300,
    total_other: 100, hit_count_v4: 350, hit_count_v6: 120, hit_count_other: 30,
    top_clients: [], top_domains: [], top_blocked: [], slowest_domains: [],
  });
  assert.equal(formatDnsCacheHitRate(activeSummary), "63%");
  const segments = buildDnsCompositionSegments(activeSummary);
  assert.deepEqual(
    segments.map((s) => [s.key, s.tone, s.value]),
    [
      ["cached", "cache", 500],
      ["forwarded", "dnsMiss", 300],
      ["filtered", "dnsFilter", 75],
      ["blocked", "dnsBlock", 100],
      ["failures", "dnsError", 25],
    ],
  );
});

test("collector isolation, persistence probe states, server offset capping, and DNS status conflict resolution", () => {
  // Aggregate metric status `failed` (e.g. unrelated DPI collector error) never disables connection/DNS modules.
  assert.equal(
    isModuleCollectorDisabled({ moduleEnabled: true, hasMetricConfig: true, aggregateStatus: "failed" }),
    false,
  );
  assert.equal(
    isModuleCollectorDisabled({ moduleEnabled: undefined, hasMetricConfig: false, aggregateStatus: "failed" }),
    false,
  );
  assert.equal(
    isModuleCollectorDisabled({ moduleEnabled: false, hasMetricConfig: true, aggregateStatus: "running" }),
    true,
  );
  assert.equal(
    isModuleCollectorDisabled({ moduleEnabled: undefined, hasMetricConfig: false, aggregateStatus: "disabled" }),
    true,
  );

  // Distinguish pending, transient probe error (503 -> capabilities=null), confirmed absent, and null endpoint.
  assert.equal(
    resolvePersistenceProbeState({
      capabilities: undefined, contextPending: false, contextError: false,
      availabilityEnabled: false, collectorDisabled: false,
    }),
    "pending",
  );
  assert.equal(
    resolvePersistenceProbeState({
      capabilities: null, contextPending: false, contextError: false,
      availabilityEnabled: false, collectorDisabled: false,
    }),
    "probe_error",
  );
  assert.equal(
    resolvePersistenceProbeState({
      capabilities: ["gateway"], contextPending: false, contextError: false,
      availabilityEnabled: false, collectorDisabled: false,
    }),
    "unavailable",
  );
  assert.equal(
    resolvePersistenceProbeState({
      capabilities: ["metric_persistent"], contextPending: false, contextError: false,
      availabilityEnabled: true, collectorDisabled: false, endpointReturnedNull: true,
    }),
    "unavailable",
  );
  assert.equal(
    resolvePersistenceProbeState({
      capabilities: ["metric_persistent"], contextPending: false, contextError: false,
      availabilityEnabled: true, collectorDisabled: false,
    }),
    "available",
  );

  // Server max offset (10,000) clamping and truncation disclosure.
  const mid = computeServerPageBounds({ total: 25_000, offset: 9_950, pageSize: 50, shownCount: 50 });
  assert.equal(mid.hasNext, true);
  assert.equal(mid.nextOffset, MAX_SERVER_OFFSET);
  assert.equal(mid.truncated, true);
  assert.equal(mid.maxReachableItems, 10_050);

  const atCap = computeServerPageBounds({ total: 25_000, offset: 10_000, pageSize: 50, shownCount: 50 });
  assert.equal(atCap.hasNext, false);
  assert.equal(atCap.hasPrev, true);
  assert.equal(atCap.from, 10_001);
  assert.equal(atCap.to, 10_050);

  const nonDivisible = computeServerPageBounds({ total: 10_025, offset: 9_990, pageSize: 30, shownCount: 30 });
  assert.equal(nonDivisible.hasNext, false);
  assert.equal(nonDivisible.maxReachableItems, 10_020);
  assert.equal(nonDivisible.truncated, true);

  const small = computeServerPageBounds({ total: 180, offset: 0, pageSize: 50, shownCount: 50 });
  assert.equal(small.truncated, false);
  assert.equal(small.hasNext, true);

  // DNS outcome presets always replace conflicting `status:` tokens; managed URL slice ignores unrelated params.
  const flows = buildFlowDirectory({}, sampleOverview, "Default");
  assert.equal(stripStatusTokens("domain:example.com status:normal type:A"), "domain:example.com type:A");
  const overridden = parseDnsFilters("status:normal domain:example.com", "block", flows);
  assert.equal(overridden.status, "block");
  assert.equal(overridden.domain, "example.com");

  const sliceA = extractManagedDnsSearchSlice(new URLSearchParams("guide=dnsLogStatus&preset=block&q=foo"));
  const sliceB = extractManagedDnsSearchSlice(new URLSearchParams("mockCaps=503&preset=block&q=foo"));
  assert.equal(sliceA, sliceB);
});

test("live connections scatter projection, grid clustering, zero-rate separation, and quadrant/bucket filters", () => {
  assert.equal(protoShape(6), "circle");
  assert.equal(protoShape(17), "square");
  assert.equal(protoShape(1), "triangle");
  assert.equal(protoShape(58), "triangle");
  assert.equal(protoShape(47), "diamond");

  // Strict fixed-threshold quadrant boundaries (1 Mbps, 5 min) + zero-rate isolation.
  assert.equal(classifyScatterRegion({ totalBps: 0, durationMs: 600_000 }), "zero");
  assert.equal(classifyScatterRegion({ totalBps: SCATTER_HIGH_BPS_THRESHOLD, durationMs: SCATTER_LONG_DURATION_MS - 1 }), "short-high");
  assert.equal(classifyScatterRegion({ totalBps: SCATTER_HIGH_BPS_THRESHOLD, durationMs: SCATTER_LONG_DURATION_MS }), "long-high");
  assert.equal(classifyScatterRegion({ totalBps: SCATTER_HIGH_BPS_THRESHOLD - 1, durationMs: SCATTER_LONG_DURATION_MS - 1 }), "short-low");
  assert.equal(classifyScatterRegion({ totalBps: SCATTER_HIGH_BPS_THRESHOLD - 1, durationMs: SCATTER_LONG_DURATION_MS }), "long-low");
  assert.equal(matchesScatterRegion({ totalBps: 0, durationMs: 1000 }, "zero"), true);
  assert.equal(matchesScatterRegion({ totalBps: 500, durationMs: 1000 }, "zero"), false);

  assert.equal(classifyDurationBucket(12_000), "lt1m");
  assert.equal(classifyDurationBucket(180_000), "1m-5m");
  assert.equal(classifyDurationBucket(900_000), "5m-30m");
  assert.equal(classifyDurationBucket(3_600_000), "30m-2h");
  assert.equal(classifyDurationBucket(10_800_000), "gt2h");
  assert.equal(matchesDurationBucket({ durationMs: 180_000 }, "1m-5m"), true);

  // Monotonic log1p projection bounded to [0, 1].
  assert.equal(projectLogCoord(0, 1000, 100_000), 0);
  assert.equal(projectLogCoord(100_000, 1000, 100_000), 1);
  assert.ok(projectLogCoord(10_000, 1000, 100_000) > projectLogCoord(2_000, 1000, 100_000));

  const flows = buildFlowDirectory({}, sampleOverview, "Default");
  const ifaces = buildIfaceDirectory({}, sampleOverview, true);
  const deviceByIp = buildDeviceNameByIp(sampleOverview);
  const ctx = { flows, ifaces, deviceByIp, defaultFlowLabel: "Default" };

  const mkRow = (id, durationMs, bps, flowId, l4Proto) => ({
    key: { cpu_id: 0, create_time: String(1_000_000 + id) },
    trace_id: id,
    create_time_ms: 10_000_000 - durationMs,
    last_report_time: 10_000_000,
    src_ip: "192.0.2.30",
    src_port: 40_000 + id,
    dst_ip: "203.0.113.27",
    dst_port: 443,
    l3_proto: 0,
    l4_proto: l4Proto,
    flow_id: flowId,
    ifindex: 2,
    gress: 1,
    status: "active",
    ingress_bps: bps,
    egress_bps: 0,
    ingress_pps: bps > 0 ? 10 : 0,
    egress_pps: 0,
  });

  // Two overlapping points with different flows cluster into one neutral-slate bubble;
  // zero-rate sessions separate cleanly into bottom density bins without being dropped.
  const rows = mapLiveConnections(
    [
      mkRow(1, 30_000, 5_000_000, 102, 6), // short-high (flow 102)
      mkRow(2, 31_000, 5_100_000, 104, 17), // overlaps #1 with flow 104 -> mixedFlow neutral slate
      mkRow(3, 600_000, 8_000_000, 102, 6), // long-high (single flow 102)
      mkRow(4, 25_000, 40_000, 0, 6), // short-low
      mkRow(5, 900_000, 50_000, 0, 1), // long-low (ICMP triangle)
      mkRow(6, 45_000, 0, 0, 6), // zero-rate
      mkRow(7, 1_200_000, 0, 102, 17), // zero-rate
    ],
    ctx,
  );

  const model = buildConnectionsScatterModel(rows, { width: 640, height: 180, cellPx: 14 });
  assert.equal(model.positiveCount, 5);
  assert.equal(model.zeroRateCount, 2);
  assert.deepEqual(model.quadrantCounts, {
    "short-high": 2,
    "long-high": 1,
    "short-low": 1,
    "long-low": 1,
    zero: 2,
  });

  // Zero-rate rows are preserved in zeroBins (total count matches zeroRateCount).
  assert.equal(model.zeroBins.reduce((sum, b) => sum + b.count, 0), 2);
  assert.equal(model.clusters.reduce((sum, c) => sum + c.count, 0), 5);

  const mixedCluster = model.clusters.find((c) => c.count === 2);
  assert.ok(mixedCluster, "Expected overlapping short-high points to aggregate into a cluster");
  assert.equal(mixedCluster.mixedFlow, true);
  assert.equal(mixedCluster.color, "var(--vista-flow-slate)");
  assert.ok(mixedCluster.radius > 3.2, "Cluster radius should scale above single-point radius");
  assert.equal(mixedCluster.protoBreakdown.tcp, 1);
  assert.equal(mixedCluster.protoBreakdown.udp, 1);

  const singleFlowPoint = model.clusters.find((c) => c.count === 1 && c.region === "long-high");
  assert.ok(singleFlowPoint);
  assert.equal(singleFlowPoint.mixedFlow, false);
  assert.notEqual(singleFlowPoint.color, "var(--vista-flow-slate)");

  // Pointer hit-test returns nearest cluster cleanly.
  const hit = findNearestScatterCluster(model.clusters, mixedCluster.x + 1, mixedCluster.y - 1);
  assert.equal(hit?.id, mixedCluster.id);
  assert.equal(findNearestScatterCluster(model.clusters, -200, -200), null);
});

test("DNS 5-branch river proportions, tiny-stream guide strokes, 5m pulses, latency buckets, and log ruler", () => {
  const realWorldSummary = dnsSummary({
    total_queries: 37_805,
    total_effective_queries: 37_000,
    cache_hit_count: 25_160,
    block_count: 186,
    filter_count: 614,
    nxdomain_count: 123,
    error_count: 5,
    avg_duration_ms: 4,
    max_duration_ms: 620,
    p50_duration_ms: 2,
    p95_duration_ms: 11,
    p99_duration_ms: 32,
    total_v4: 24_000,
    total_v6: 10_000,
    total_other: 3_805,
    hit_count_v4: 16_000,
    hit_count_v6: 7_000,
    hit_count_other: 2_160,
    top_clients: [],
    top_domains: [],
    top_blocked: [],
    slowest_domains: [],
  });

  const river = buildDnsRiverModel(realWorldSummary, { width: 200, height: 196 });
  assert.equal(river.branches.length, 5);
  assert.deepEqual(
    river.branches.map((b) => [b.key, b.value]),
    [
      ["cached", 25_160],
      ["uncached", 11_840],
      ["filtered", 614],
      ["blocked", 186],
      ["failures", 5],
    ],
  );

  // 5 / 37,805 stays strictly proportional in ribbon thickness while carrying an honest 1.5px guide stroke.
  const failureBranch = river.branches.find((b) => b.key === "failures");
  const cachedBranch = river.branches.find((b) => b.key === "cached");
  assert.ok(failureBranch && cachedBranch);
  assert.equal(failureBranch.hasGuideStroke, true);
  assert.ok(failureBranch.ribbonThickness < 0.25, "Tiny error branch must stay proportional, never artificially inflated");
  assert.ok(cachedBranch.ribbonThickness > failureBranch.ribbonThickness * 1000);

  // Zero-value error branch keeps hasGuideStroke=false so it stays quiet gray.
  const zeroErrSummary = dnsSummary({
    total_queries: 100,
    total_effective_queries: 100,
    cache_hit_count: 60,
    block_count: 0,
    filter_count: 0,
    nxdomain_count: 0,
    error_count: 0,
    avg_duration_ms: 5,
    max_duration_ms: 25,
    p50_duration_ms: 3,
    p95_duration_ms: 14,
    p99_duration_ms: 22,
    total_v4: 100,
    total_v6: 0,
    total_other: 0,
    hit_count_v4: 60,
    hit_count_v6: 0,
    hit_count_other: 0,
    top_clients: [],
    top_domains: [],
    top_blocked: [],
    slowest_domains: [],
  });
  const calmRiver = buildDnsRiverModel(zeroErrSummary);
  assert.equal(calmRiver.branches.find((b) => b.key === "failures")?.hasGuideStroke, false);
  assert.equal(calmRiver.branches.find((b) => b.key === "blocked")?.hasGuideStroke, false);

  // Discrete 5-minute pulses sort chronologically and preserve error ratios.
  const pulses = buildDnsMinutePulses([
    { start_ms: 300_000, queries: 100, hits: 70, blocks: 2, errors: 10 },
    { start_ms: 180_000, queries: 50, hits: 40, blocks: 1, errors: 0 },
  ]);
  assert.equal(pulses[0].startMs, 180_000);
  assert.equal(pulses[1].heightPct, 100);
  assert.equal(pulses[1].errorRatio, 0.1);

  // Categorical latency buckets place null overflow tail last and keep non-zero tail visibly capped.
  const buckets = normalizeLatencyBuckets([
    { upperMs: null, count: 3 },
    { upperMs: 50, count: 200 },
    { upperMs: 5, count: 10_000 },
    { upperMs: 200, count: 50 },
    { upperMs: 20, count: 1_500 },
  ]);
  assert.deepEqual(
    buckets.map((b) => b.label),
    ["≤5ms", "≤20ms", "≤50ms", "≤200ms", ">200ms"],
  );
  const tailBucket = buckets[4];
  assert.ok(tailBucket);
  assert.equal(tailBucket.isTail, true);
  assert.equal(tailBucket.isSlow, true);
  assert.ok(tailBucket.heightPct >= 7, "Non-zero slow tail bucket must stay visible");

  // Continuous log1p latency ruler separates P50/Avg/P95/P99/(Max) cleanly.
  assert.equal(positionOnLogRuler(0, 500), 0);
  assert.equal(positionOnLogRuler(500, 500), 1);
  assert.ok(positionOnLogRuler(20, 500) > positionOnLogRuler(5, 500));

  const liveRuler = buildLatencyRuler({
    averageMs: 4, p50Ms: 2, p95Ms: 11, p99Ms: 32, maxMs: 620, includeMax: false, hasSamples: true,
  });
  assert.equal(liveRuler.markers.some((m) => m.id === "max"), false);
  assert.equal(liveRuler.markers.find((m) => m.id === "avg")?.shape, "diamond");

  const histRuler = buildLatencyRuler({
    averageMs: 84, p50Ms: 38, p95Ms: 216, p99Ms: 389, maxMs: 920, includeMax: true, hasSamples: true,
  });
  assert.equal(histRuler.markers.some((m) => m.id === "max"), true);
  assert.equal(histRuler.markers.find((m) => m.id === "p95")?.elevated, true);

  const emptyRuler = buildLatencyRuler({
    averageMs: 0, p50Ms: 0, p95Ms: 0, p99Ms: 0, hasSamples: false,
  });
  assert.equal(emptyRuler.hasSamples, false);
  assert.equal(emptyRuler.markers.length, 0);

  // Identical percentile values merge into a single marker instead of colliding labels.
  const identicalRuler = buildLatencyRuler({
    averageMs: 3, p50Ms: 3, p95Ms: 3, p99Ms: 3, maxMs: 3, includeMax: true, hasSamples: true,
  });
  assert.equal(identicalRuler.markers.length, 1);
  assert.deepEqual(identicalRuler.markers[0].ids, ["p50", "avg", "p95", "p99", "max"]);

  // Pixel-grid scatter clustering must never merge connections across quadrant boundaries.
  const boundaryModel = buildConnectionsScatterModel(
    [
      {
        id: "below-1m",
        srcIp: "192.0.2.10",
        srcPort: 40001,
        dstIp: "203.0.113.10",
        dstPort: 443,
        l3Proto: 4,
        l4Proto: 6,
        protoKey: "tcp",
        flowId: 0,
        flowLabel: "Default",
        flowColor: "var(--vista-flow-slate)",
        ifaceName: "ppp1",
        ifindex: 2,
        gressKey: "egress",
        status: "active",
        ingressBps: 990_000,
        egressBps: 0,
        totalBps: 990_000,
        ingressPps: 100,
        egressPps: 10,
        createTimeMs: 1_000,
        lastReportTime: 11_000,
        durationMs: 10_000,
        srcDeviceName: null,
      },
      {
        id: "above-1m",
        srcIp: "192.0.2.11",
        srcPort: 40002,
        dstIp: "203.0.113.11",
        dstPort: 443,
        l3Proto: 4,
        l4Proto: 6,
        protoKey: "tcp",
        flowId: 0,
        flowLabel: "Default",
        flowColor: "var(--vista-flow-slate)",
        ifaceName: "ppp1",
        ifindex: 2,
        gressKey: "egress",
        status: "active",
        ingressBps: 1_010_000,
        egressBps: 0,
        totalBps: 1_010_000,
        ingressPps: 100,
        egressPps: 10,
        createTimeMs: 1_000,
        lastReportTime: 11_000,
        durationMs: 10_000,
        srcDeviceName: null,
      },
    ],
    { width: 960, height: 124, cellPx: 12 },
  );
  assert.equal(boundaryModel.clusters.length, 2);
  assert.deepEqual(
    boundaryModel.clusters.map((c) => c.region).sort(),
    ["short-high", "short-low"],
  );
});
