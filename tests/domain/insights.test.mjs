import assert from "node:assert/strict";
import { test } from "node:test";
import {
  connectionQuery, dnsQuery, historyWindow, ipHistoryQuery, memorySnapshot, memoryTrend, realtimeConnections,
} from "../../src/lib/domain/insights.ts";
import { interceptRouter, loadApi } from "../helpers/sdk-test.mjs";

const { apiHttp, api } = await loadApi(() => import("../../src/lib/api/insights.ts"));
const insights = api.createInsightsApi(["mem_track", "metric_persistent"]);
const key = { cpu_id: 0, create_time: "18446744073709551610" };
const connection = {
  key, create_time_ms: 1, last_report_time: 40, flow_id: 0, l3_proto: 0, l4_proto: 6, src_ip: "10.2.0.1",
  dst_ip: "192.0.2.1", src_port: 51000, dst_port: 443, status: "active", ingress_bps: 45, egress_bps: 5,
};
const summary = {
  total_queries: 19, total_effective_queries: 10, cache_hit_count: 7, block_count: 5, filter_count: 1,
  nxdomain_count: 3, error_count: 3, avg_duration_ms: 6, max_duration_ms: 33, p50_duration_ms: 4,
  p95_duration_ms: 20, p99_duration_ms: 22, top_domains: [{ name: "example.com", count: 4 }],
};
const times = { start_time: 2000, end_time: 1000 };

test("query normalization preserves zero filters and port equality, while limit zero means all only for connections", () => {
  const params = { ...times, flow_id: 0, status: 0, port_start: 51000, port_end: 443, src_ip: " 10. ", offset: 12000, limit: 0 };
  const normalized = connectionQuery(params);
  assert.deepEqual(normalized, {
    ...params, start_time: 1000, end_time: 2000, src_ip: "10.", dst_ip: undefined, offset: 10000,
  });
  assert.equal(connectionQuery({ limit: -1 }).limit, 1);
  assert.equal(connectionQuery({ limit: 500 }).limit, 200);
  assert.equal(connectionQuery({}).limit, 100);
  assert.equal(ipHistoryQuery({ limit: 0 }).limit, 1);
  assert.equal(ipHistoryQuery({}).limit, 10);
  assert.equal(dnsQuery({}).limit, 20);
  const dns = dnsQuery({ limit: 0, domain: " ExAmple ", query_type: " aaaa ", min_duration_ms: 250, max_duration_ms: 0 });
  assert.deepEqual([dns.limit, dns.domain, dns.query_type, dns.min_duration_ms, dns.max_duration_ms], [1, "example", "AAAA", 0, 250]);
  assert.deepEqual(historyWindow({ start_time: 3600, end_time: 0 }), { start_time: 3600, end_time: 0 });
});

test("live filters run locally on all matches before sorting and paging, retaining exact 64-bit chart keys", () => {
  const rows = [connection, { ...connection, ingress_bps: 300 }, { ...connection, flow_id: 1 }, { ...connection, dst_port: 80 }];
  const filter = { flow_id: 0, l3_proto: 0, port_start: 51000, port_end: 443, status: 1, sort_key: "ingress", limit: 1 };
  const first = realtimeConnections(rows, filter);
  assert.equal(first.total, 2);
  assert.equal(first.items[0].ingress_bps, 300);
  assert.equal(first.items[0].key.create_time, key.create_time);
  assert.deepEqual(realtimeConnections(rows, { ...filter, offset: 1 }).items, [connection]);
  assert.equal(realtimeConnections(rows, { limit: 0 }).items.length, 4);
  assert.equal(realtimeConnections(rows, { status: 0 }).total, 0);
  assert.equal(rows[0], connection);
});

test("IP rankings separate live rates from totals of returned history rows, with source and destination paths", async (t) => {
  const stats = { ingress_bps: 9, egress_bps: 0, active_conns: 2, ingress_pps: 3, egress_pps: 0 };
  const past = { total_ingress_bytes: 23, total_egress_bytes: 5, total_ingress_pkts: 4, total_egress_pkts: 2, connect_count: 3 };
  const requests = interceptRouter(t, apiHttp, ({ url }) => url.includes("/history/")
    ? [{ ip: "b", ...past }, { ip: "a", ...past, total_egress_bytes: 8 }]
    : [{ ip: "a", stats }, { ip: "b", stats: { ...stats, ingress_bps: 10 } }]);
  for (const direction of ["source", "destination"]) {
    const suffix = direction === "source" ? "/src_ip_stats" : "/dst_ip_stats";
    const live = await insights.liveIpStats(direction);
    assert.equal(live.unit, "bps");
    assert.equal(live.items[0].ip, "b");
    assert.deepEqual(live.totals, { ingress: 19, egress: 0, count: 4, ingressPackets: 6, egressPackets: 0 });
    assert.equal(requests.at(-1).url, "/api/v1/metrics/connections" + suffix);
    const result = await insights.historicalIpStats(direction, { sort_key: "egress", sort_order: "asc", flow_id: 0, offset: 3 });
    assert.equal(result.unit, "bytes");
    assert.equal(result.items[0].ip, "b");
    assert.equal(result.totals.egress, 13);
    assert.equal(requests.at(-1).params.flow_id, 0);
    assert.equal("offset" in requests.at(-1).params, false);
    assert.equal(requests.at(-1).url, "/api/v1/metrics/connections/history" + suffix);
  }
});

test("unsupported storage and disabled collectors do not turn default-empty responses into measured values", async (t) => {
  const requests = interceptRouter(t, apiHttp, () => []);
  const ram = api.createInsightsApi([]);
  const memoryOnly = api.createInsightsApi(["metric_persistent", "mem_track"], {
    connect: { store: { backend: "memory" } }, dns: { enabled: false, store: { backend: "sqlite" } },
  }, { history_enabled: false });
  for (const client of [ram, memoryOnly]) {
    for (const result of await Promise.all([
      client.connectionHistory(), client.connectionChart({ key, resolution: "minute" }), client.globalStats(),
      client.historicalIpStats("source"), client.dnsHistory(), client.dnsSummary(times), client.memoryHistory(times),
    ])) assert.equal(result, null);
  }
  assert.equal(await memoryOnly.dnsDashboard(), null);
  assert.equal(await ram.memorySeries(), null);
  assert.equal(await ram.memorySnapshot(), null);
  assert.equal(requests.length, 0);
  assert.deepEqual(await ram.connectionChart({ key, resolution: "second" }), []);
  assert.deepEqual(requests[0].body, { key, resolution: "second" });
  assert.equal(requests[0].method, "post");
  assert.equal(requests[0].url, "/api/v1/metrics/connections/chart");
});

test("the real SDK passes connection pagination to history only, and DNS logs and dashboard use the correct units", async (t) => {
  const signal = new AbortController().signal;
  const data = {
    status: { t: "running" }, connections: [connection], "connections/history": { items: [], total: 80 },
    "connections/global_stats": { total_connect_count: 400 }, "connections/iface_stats": [],
    "dns/live": { summary, minutes: [{ start_ms: 60000 }, { start_ms: 0 }], latency: [{ count: 2 }] },
    "dns/summary": summary, "dns/history": { items: [{
      domain: "example.com", report_time: 123, flow_id: 0, duration_ms: 0, status: "hit", answers: ["192.0.2.1"],
    }], total: 9 },
  };
  const requests = interceptRouter(t, apiHttp, ({ url }) => data[url.replace("/api/v1/metrics/", "")]);
  assert.equal((await insights.status(signal)).t, "running");
  assert.equal((await insights.connections({ flow_id: 0 }, signal)).total, 1);
  assert.equal(requests.at(-1).params, undefined);
  assert.equal((await insights.connectionHistory({ ...times, limit: 11 }, signal)).total, 80);
  assert.equal(requests.at(-1).params.limit, 11);
  assert.equal((await insights.globalStats(true, signal)).total_connect_count, 400);
  assert.equal(requests.at(-1).params.force_refresh, true);
  assert.deepEqual(await insights.interfaceStats(signal), []);
  const live = await insights.dnsDashboard({ flow_id: 0 }, signal);
  assert.equal(live.summary.cacheHitPct, 70);
  assert.equal(live.minutes[0].start_ms, 0);
  assert.deepEqual(live.latency, [{ upperMs: null, count: 2 }]);
  assert.equal(requests.at(-1).params.flow_id, 0);
  const logs = await insights.dnsHistory({ domain: " example.com ", min_duration_ms: 0 }, signal);
  assert.equal(logs.total, 9);
  assert.equal(logs.items[0].timestampMs, 123);
  assert.equal(logs.items[0].durationMs, 0);
  assert.equal(logs.items[0].outcome, "hit");
  assert.deepEqual((await insights.dnsSummary(times, signal)).domains, summary.top_domains);
  assert.deepEqual(requests.at(-1).params, { start_time: 1000, end_time: 2000 });
  assert.ok(requests.every((r) => r.signal === signal));
});

test("tracked module shares use live bytes, and memory samples stay aligned with different positional layouts", async (t) => {
  const meta = { total_live_bytes: 20, process_rss_bytes: 500 };
  const snapshot = { timestamp_ms: 50, meta, modules: [{ subsystem: "a", live_bytes: 5 }, { subsystem: "b", live_bytes: 15 }] };
  const series = { timestamps: [10, 50], series: [{ subsystem: "a", points: [[100, 50, 5, 14, 7]] }], meta: [meta] };
  const history = { timestamps: [30000, 90000], series: [{ subsystem: "b", points: [[5, 10, 30, 25], [0, 0, 0, 0]] }], precise: false };
  const requests = interceptRouter(t, apiHttp, ({ url }) => {
    if (url.endsWith("/modules")) return snapshot;
    return url.endsWith("/modules/history") ? series : history;
  });
  assert.equal((await insights.memorySnapshot()).modules[0].share, 0.75);
  assert.equal(memorySnapshot({ ...snapshot, meta: { total_live_bytes: 0 } }).modules[0].share, null);
  const recent = await insights.memorySeries({ limit: 0, subsystem: " a " });
  assert.deepEqual(requests.at(-1).params, { limit: 0, subsystem: "a" });
  assert.equal(recent.series[0].points[0].liveBytes, 5);
  assert.equal(recent.series[0].points[1], null);
  assert.equal(recent.timeline[1].meta, null);
  const past = await insights.memoryHistory({ ...times, limit: 0 });
  assert.equal(requests.at(-1).url, "/api/v1/self-monitor/memory/history");
  assert.equal(past.precise, false);
  assert.deepEqual(past.timeline.map((t) => t.timestampMs), [30000, 90000]);
  assert.deepEqual(past.series[0].points[0], { timestampMs: 30000, avgBytes: 5, maxBytes: 10, allocatedDelta: 30, freedDelta: 25 });
  assert.equal(past.series[0].points[1], null);
  assert.equal(memoryTrend(history, false).series[0].points[0], null);
});

test("capability reads only degrade on missing endpoints, 401s, server failures and aborts propagate", async (t) => {
  let status = 404;
  const controller = new AbortController();
  interceptRouter(t, apiHttp, () => {
    if (status === 0) controller.abort();
    throw { response: { status: status || 404 } };
  });
  assert.equal(await insights.memorySnapshot(), null);
  status = 501;
  assert.equal(await insights.connections(), null);
  for (status of [401, 403, 500]) await assert.rejects(insights.dnsHistory(), { status });
  status = 0;
  await assert.rejects(insights.memorySeries({}, controller.signal));
  await assert.rejects(insights.memorySnapshot(controller.signal), { name: "AbortError" });
});

test("exact history IP drill-down filters single-page responses cleanly and flags substringBleed on every page of multi-page results", async (t) => {
  const row = (srcIp, port) => ({
    src_ip: srcIp,
    dst_ip: "198.51.100.10",
    src_port: port,
    dst_port: 443,
    l3_proto: 4,
    l4_proto: 6,
    flow_id: 0,
    ifindex: 2,
    status: 1,
    create_time: 1000,
    last_report_time: 2000,
    total_ingress_bytes: 100,
    total_egress_bytes: 50,
    total_ingress_pkts: 1,
    total_egress_pkts: 1,
  });
  let mode = "single";
  interceptRouter(t, apiHttp, ({ params }) => {
    if (mode === "single") {
      return {
        items: [row("192.0.2.2", 1001), row("192.0.2.24", 1002), row("192.0.2.2", 1003)],
        total: 3,
      };
    }
    const offset = Number(params?.offset ?? 0);
    if (offset === 0) {
      return { items: Array.from({ length: 50 }, (_, i) => row("192.0.2.2", 2000 + i)), total: 51 };
    }
    return { items: [row("192.0.2.24", 3000)], total: 51 };
  });

  const single = await insights.connectionHistory({ src_ip: "192.0.2.2", exactSrcIp: true, limit: 50, offset: 0 });
  assert.equal(single.total, 2);
  assert.equal(single.items.length, 2);
  assert.equal(single.substringBleed, false);

  mode = "multi";
  const page1 = await insights.connectionHistory({ src_ip: "192.0.2.2", exactSrcIp: true, limit: 50, offset: 0 });
  const page2 = await insights.connectionHistory({ src_ip: "192.0.2.2", exactSrcIp: true, limit: 50, offset: 50 });
  assert.equal(page1.total, 51);
  assert.equal(page1.items.length, 50);
  assert.equal(page1.substringBleed, true);
  assert.equal(page2.total, 51);
  assert.equal(page2.substringBleed, true);
});
