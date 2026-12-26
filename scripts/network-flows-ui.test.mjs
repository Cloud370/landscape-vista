import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildExitCrossbar,
  buildFlowsContextIndex,
  buildRedirectGraph,
  computeExitAllocations,
  countDistinctPortTuples,
  dstRuleKey,
  formatKbpsRate,
  laneMatchesExitFilter,
  parseDstIpList,
  resolveVerdictHighlight,
  suggestNextDstRuleIndex,
  suggestNextFlowId,
  summarizeFlowsWorkbench,
} from "../src/features/network/flows/flows-workbench-model.ts";
import { buildFlowsBundle } from "../src/lib/domain/flows.ts";

const WAN_FIBER = "00000000-0000-4000-8000-000000000001";
const WAN_5G = "00000000-0000-4000-8000-000000000002";

const SAMPLE_ROUTING = {
  ipv4_wan: [
    {
      owner: { Link: WAN_FIBER },
      health: "healthy",
      info: {
        ifindex: 12,
        weight: 1,
        is_docker: false,
        default_route: true,
        iface_name: "ppp1",
        iface_ip: "203.0.113.8",
        gateway_ip: "203.0.113.1",
      },
    },
    {
      owner: { Link: WAN_5G },
      health: "unhealthy",
      info: {
        ifindex: 14,
        weight: 1,
        is_docker: false,
        default_route: false,
        iface_name: "wwan0",
        iface_ip: "198.51.100.18",
        gateway_ip: "198.51.100.1",
      },
    },
    {
      owner: { Netns: "stream-exit" },
      health: "healthy",
      info: {
        ifindex: 41,
        weight: 1,
        is_docker: true,
        default_route: false,
        iface_name: "veth-stream",
        iface_ip: "192.0.2.250",
        gateway_ip: "192.0.2.250",
      },
    },
  ],
  ipv6_wan: [],
  ipv4_lan: [],
  ipv6_lan: [],
};

function makeBundleWithAllFiveStates() {
  return buildFlowsBundle({
    flows: [
      {
        id: "f-102",
        flow_id: 102,
        enable: true,
        name: "Media Stream",
        remark: "Media Stream",
        balance_mode: { t: "dst_ip" },
        flow_match_rules: [],
        flow_targets: [
          { target: { t: "netns", container_name: "stream-exit" }, weight: 3 },
          { target: { t: "interface", link_id: WAN_FIBER }, weight: 1 },
        ],
        update_at: 10.5,
      },
      {
        id: "f-104",
        flow_id: 104,
        enable: true,
        name: "Work Failover",
        remark: "Work Failover",
        balance_mode: { t: "failover" },
        flow_match_rules: [],
        flow_targets: [
          { target: { t: "interface", link_id: WAN_FIBER }, weight: 1 },
          { target: { t: "interface", link_id: WAN_5G }, weight: 1 },
        ],
        update_at: 11.5,
      },
      {
        id: "f-106",
        flow_id: 106,
        enable: true,
        name: "Blocked IoT",
        remark: "Blocked IoT",
        balance_mode: { t: "dst_ip" },
        flow_match_rules: [],
        flow_targets: [],
        update_at: 12.5,
      },
      {
        id: "f-108",
        flow_id: 108,
        enable: false,
        name: "Disabled Staging",
        remark: "Disabled Staging",
        balance_mode: { t: "five_tuple" },
        flow_match_rules: [],
        flow_targets: [{ target: { t: "interface", link_id: WAN_FIBER }, weight: 1 }],
        update_at: 13.5,
      },
    ],
    destinations: [
      {
        id: "d-0-10",
        flow_id: 0,
        index: 10,
        enable: true,
        override_dns: false,
        qos: null,
        remark: "Redirect to Media",
        mark: { action: { t: "redirect" }, flow_id: 102, allow_reuse_port: false },
        source: [{ t: "config", ip: "203.0.113.0", prefix: 26 }],
        update_at: 20.5,
      },
      {
        id: "d-102-20",
        flow_id: 102,
        index: 20,
        enable: true,
        override_dns: true,
        qos: "voice",
        remark: "Escalate to Work",
        mark: { action: { t: "redirect" }, flow_id: 104, allow_reuse_port: false },
        source: [{ t: "port", protocol: "udp", start_port: 3478, end_port: 3479 }],
        update_at: 21.5,
      },
      {
        id: "d-102-30",
        flow_id: 102,
        index: 30,
        enable: false,
        override_dns: false,
        qos: null,
        remark: "Dangling Redirect",
        mark: { action: { t: "redirect" }, flow_id: 222, allow_reuse_port: false },
        source: [],
        update_at: 22.5,
      },
      {
        id: "d-199-10",
        flow_id: 199,
        index: 10,
        enable: true,
        override_dns: false,
        qos: null,
        remark: "Orphaned Rule",
        mark: { action: { t: "direct" }, flow_id: 0, allow_reuse_port: false },
        source: [{ t: "config", ip: "198.51.100.0", prefix: 24 }],
        update_at: 23.5,
      },
    ],
    shapers: [
      {
        id: "s-fiber",
        link_id: WAN_FIBER,
        enable: true,
        egress_kbps: 50_000,
        diffserv: "diffserv4",
        overhead: 18,
        mpu: 64,
        ack_filter: true,
        wash: false,
        update_at: 30.5,
      },
    ],
    routing: SAMPLE_ROUTING,
  });
}

test("all 5 honest lane states and workbench summary KPIs are accurately categorized", () => {
  const bundle = makeBundleWithAllFiveStates();
  const context = buildFlowsContextIndex([
    { id: WAN_FIBER, name: "Fiber", ifaceName: "ppp1", media: "fiber", state: "online", defaultRoute: true },
    { id: WAN_5G, name: "5G Backup", ifaceName: "wwan0", media: "cellular", state: "offline", defaultRoute: false },
  ]);
  const crossbar = buildExitCrossbar(bundle, context);
  const summary = summarizeFlowsWorkbench(bundle, crossbar);

  assert.deepEqual(
    bundle.lanes.map((lane) => [lane.flowId, lane.state]),
    [
      [0, "default"],
      [102, "routed"],
      [104, "routed"],
      [106, "blocked"],
      [108, "disabled"],
      [199, "unknown"],
    ],
  );

  assert.equal(summary.totalCustomFlows, 4);
  assert.equal(summary.routedFlows, 2);
  assert.equal(summary.blockedFlows, 1);
  assert.equal(summary.disabledFlows, 1);
  assert.equal(summary.orphanLanes, 1);
  assert.equal(summary.totalDstRules, 4);
  assert.equal(summary.enabledDstRules, 3);
  assert.equal(summary.configuredShapers, 1);
  assert.equal(summary.activeShapers, 1);
  assert.equal(summary.wanExitsCount, 2);
  assert.equal(summary.netnsExitsCount, 1);
  assert.equal(summary.availableExitsTotal, 3);
});

test("exit crossbar computes exact CAKE shared-flow blast radius and keeps netns shaper null", () => {
  const bundle = makeBundleWithAllFiveStates();
  const context = buildFlowsContextIndex([
    { id: WAN_FIBER, name: "Fiber", ifaceName: "ppp1", media: "fiber", state: "online", defaultRoute: true },
    { id: WAN_5G, name: "5G Backup", ifaceName: "wwan0", media: "cellular", state: "offline", defaultRoute: false },
  ]);
  const crossbar = buildExitCrossbar(bundle, context);
  const byKey = new Map(crossbar.map((item) => [item.exitKey, item]));

  // Fiber is default_route (Flow 0) + actively targeted by Flow 102 and Flow 104 (Flow 108 is disabled -> excluded from active blast radius)
  const fiber = byKey.get(`interface:${WAN_FIBER}`);
  assert.ok(fiber);
  assert.equal(fiber.shaperConfigured, true);
  assert.equal(fiber.shaperEnabled, true);
  assert.deepEqual(fiber.customFlowIds, [102, 104]);
  assert.deepEqual(fiber.sharedFlowIds, [0, 102, 104]);
  assert.equal(fiber.sharedFlowCount, 3);
  assert.deepEqual(fiber.referencingFlowIds, [102, 104, 108]);

  // 5G Backup is targeted only by Flow 104, has no shaper, and reports unhealthy -> offline
  const backup = byKey.get(`interface:${WAN_5G}`);
  assert.ok(backup);
  assert.equal(backup.health, "offline");
  assert.equal(backup.shaper, null);
  assert.equal(backup.shaperConfigured, false);
  assert.deepEqual(backup.sharedFlowIds, [104]);
  assert.equal(backup.sharedFlowCount, 1);

  // Netns container never attaches a CAKE shaper
  const netns = byKey.get("netns:stream-exit");
  assert.ok(netns);
  assert.equal(netns.kind, "netns");
  assert.equal(netns.shaper, null);
  assert.deepEqual(netns.sharedFlowIds, [102]);
  assert.equal(netns.sharedFlowCount, 1);

  // Exit filter matches Flow 0 when filtering on default-route WAN, plus targeted custom lanes
  const matchedFiberLanes = bundle.lanes
    .filter((lane) => laneMatchesExitFilter(lane, `interface:${WAN_FIBER}`, byKey))
    .map((lane) => lane.flowId);
  assert.deepEqual(matchedFiberLanes, [0, 102, 104, 108]);
});

test("exit allocations normalize weighted shares to 100%, exclude zero weights, and preserve failover order", () => {
  const bundle = makeBundleWithAllFiveStates();
  const context = buildFlowsContextIndex([
    { id: WAN_FIBER, name: "Fiber", ifaceName: "ppp1", media: "fiber", state: "online" },
    { id: WAN_5G, name: "5G Backup", ifaceName: "wwan0", media: "cellular", state: "online" },
  ]);
  const crossbarByKey = new Map(buildExitCrossbar(bundle, context).map((item) => [item.exitKey, item]));

  // 3:1 weighted split -> exact 75% / 25%
  const weighted = computeExitAllocations(
    [
      { target: { t: "netns", container_name: "stream-exit" }, weight: 3, shaper: null },
      { target: { t: "interface", link_id: WAN_FIBER }, weight: 1, shaper: null },
      { target: { t: "interface", link_id: WAN_5G }, weight: 0, shaper: null },
    ],
    "dst_ip",
    crossbarByKey,
  );
  assert.deepEqual(
    weighted.map((w) => [w.label, w.sharePct, w.excluded, w.failoverRank]),
    [
      ["stream-exit", 75, false, null],
      ["Fiber", 25, false, null],
      ["5G Backup", 0, true, null],
    ],
  );
  assert.equal(weighted.reduce((sum, w) => sum + w.dotCount, 0), 10);

  // 1:1:1 weighted split -> largest-remainder sums strictly to 100%
  const thirds = computeExitAllocations(
    [
      { target: { t: "interface", link_id: WAN_FIBER }, weight: 1, shaper: null },
      { target: { t: "interface", link_id: WAN_5G }, weight: 1, shaper: null },
      { target: { t: "netns", container_name: "stream-exit" }, weight: 1, shaper: null },
    ],
    "five_tuple",
    crossbarByKey,
  );
  assert.equal(thirds.reduce((sum, item) => sum + (item.sharePct ?? 0), 0), 100);
  assert.deepEqual(thirds.map((item) => item.sharePct), [34, 33, 33]);

  // Failover preserves exact sequential priority order and leaves sharePct null
  const failover = computeExitAllocations(
    [
      { target: { t: "interface", link_id: WAN_FIBER }, weight: 1, shaper: null },
      { target: { t: "interface", link_id: WAN_5G }, weight: 0, shaper: null },
      { target: { t: "netns", container_name: "stream-exit" }, weight: 1, shaper: null },
    ],
    "failover",
    crossbarByKey,
  );
  assert.deepEqual(
    failover.map((f) => [f.label, f.failoverRank, f.excluded, f.sharePct]),
    [
      ["Fiber", 1, false, null],
      ["5G Backup", null, true, null],
      ["stream-exit", 2, false, null],
    ],
  );
});

test("redirect graph tracks rule targets, incoming lanes, and dangling non-existent targets", () => {
  const bundle = makeBundleWithAllFiveStates();
  const graph = buildRedirectGraph(bundle.lanes);

  assert.equal(graph.targetByRuleKey.get("d-0-10"), 102);
  assert.equal(graph.targetByRuleKey.get("d-102-20"), 104);
  assert.equal(graph.targetByRuleKey.get("d-102-30"), 222);

  assert.deepEqual(graph.outgoingByFlowId.get(0), [102]);
  assert.deepEqual(graph.outgoingByFlowId.get(102), [104, 222]);
  assert.equal(graph.incomingByFlowId.get(102)?.[0]?.sourceFlowId, 0);
  assert.equal(graph.incomingByFlowId.get(104)?.[0]?.sourceFlowId, 102);
  assert.equal(graph.danglingRuleKeys.has("d-102-30"), true);
  assert.equal(graph.danglingRuleKeys.has("d-0-10"), false);
  assert.equal(dstRuleKey({ flow_id: 2, index: 15 }), "flow-2-idx-15");
});

test("verdict highlight lights up entry and redirected target swimlanes using priority only (never fake rule UUID)", () => {
  const highlight = resolveVerdictHighlight(0, {
    verdicts: [
      {
        dst_ip: "203.0.113.27",
        effective_mark: { action: { t: "redirect" }, flow_id: 102, allow_reuse_port: false },
        effective_rule_source: "ip_rule",
        ip_rule_match: {
          priority: 20,
          mark: { action: { t: "redirect" }, flow_id: 102, allow_reuse_port: false },
        },
        dns_rule_match: null,
        egress: {
          balance_mode: { t: "dst_ip" },
          candidates: [
            { iface_name: "veth-stream", ifindex: 41, is_docker: true, link_chain_id: 1, selected: true, weight_bps: 7500 },
          ],
          selected_target: {
            iface_name: "veth-stream",
            ifindex: 41,
            is_docker: true,
            link_chain_id: 1,
            selected: true,
            weight_bps: 7500,
          },
          target_flow_id: 102,
        },
        expected_cache_mark: 102,
        has_cache: true,
        cached_mark: 102,
        cache_consistent: true,
        lan_route: null,
      },
    ],
  });

  assert.equal(highlight.entryFlowId, 0);
  assert.deepEqual([...highlight.highlightedFlowIds].sort((a, b) => a - b), [0, 102]);
  assert.deepEqual([...highlight.finalFlowIds], [102]);
  assert.deepEqual([...(highlight.matchedPrioritiesByFlowId.get(0) ?? [])], [20]);
  assert.deepEqual([...highlight.selectedExitIfaces], ["veth-stream"]);
});

test("formatting and draft suggestion helpers handle rates, IP lists, flow IDs, and port tuple counts", () => {
  assert.equal(formatKbpsRate(50_000), "50 Mbps");
  assert.equal(formatKbpsRate(1_500_000), "1.5 Gbps");
  assert.equal(formatKbpsRate(750), "750 Kbps");
  assert.equal(formatKbpsRate(0), "--");

  assert.deepEqual(parseDstIpList("203.0.113.1, 198.51.100.2\n2001:db8::9"), [
    "203.0.113.1",
    "198.51.100.2",
    "2001:db8::9",
  ]);

  const bundle = makeBundleWithAllFiveStates();
  assert.equal(suggestNextFlowId(bundle.lanes), 201);
  assert.equal(suggestNextDstRuleIndex([{ index: 10 }, { index: 20 }]), 30);
  assert.equal(suggestNextDstRuleIndex([{ index: 65530 }], true), 10);

  assert.equal(
    countDistinctPortTuples([
      { t: "port", protocol: "tcp", start_port: 80, end_port: 443 },
      { t: "port", protocol: "tcp", start_port: 80, end_port: 443 },
      { t: "port", protocol: "udp", start_port: 80, end_port: 443 },
      { t: "config", ip: "203.0.113.0", prefix: 24 },
    ]),
    2,
  );
});
