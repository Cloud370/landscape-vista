import assert from "node:assert/strict";
import { test } from "node:test";
import {
  computeServerPageBounds,
  isModuleCollectorDisabled,
  MAX_SERVER_OFFSET,
  resolvePersistenceProbeState,
} from "../src/features/insights/connections/guards.ts";
import {
  buildDeviceNameByIp,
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
  statusKeyToCode,
  summarizeLiveConnections,
} from "../src/features/insights/connections/model.ts";
import {
  buildDnsCompositionSegments,
  buildDnsHistoryServerParams,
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
} from "../src/features/insights/dns/model.ts";
import { dnsSummary } from "../src/lib/domain/insights.ts";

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

  const summary = summarizeLiveConnections(live);
  assert.deepEqual(summary, {
    activeCount: 1, totalCount: 2, tcpCount: 1, udpCount: 1, otherCount: 0,
    totalDownloadBps: 12_000_000, totalUploadBps: 800_000,
  });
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
