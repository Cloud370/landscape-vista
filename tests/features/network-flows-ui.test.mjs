import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { createServer } from "vite";
import {
  buildExitCrossbar,
  buildFlowsContextIndex,
  buildRedirectGraph,
  computeExitAllocations,
  dstRuleKey,
  dnsFlowRuleKey,
  formatKbpsRate,
  laneMatchesExitFilter,
  parseDstIpList,
  resolveVerdictHighlight,
  resolveFlowExitScope,
  resolveVerdictEgress,
  suggestNextDstRuleIndex,
  suggestNextFlowId,
  summarizeFlowsWorkbench,
} from "../../src/features/network/flows/flows-workbench-model.ts";
import { flowLaneKey, laneIncoming, laneOutgoing } from "../../src/features/network/flows/flow-directory-model.ts";
import { parsePrefixLength } from "../../src/lib/domain/policy.ts";
import { buildFlowsBundle, countFlowPorts, FLOW_PORT_LIMIT, makeDstGeoSource, prepareDstIpRule, prepareFlowRule } from "../../src/lib/domain/flows.ts";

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

function makeFlowDirectory() {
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

test("Flow directory states and workbench summary KPIs are accurately categorized", () => {
  const bundle = makeFlowDirectory();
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
      [102, "configured"],
      [104, "configured"],
      [106, "blocked"],
      [108, "disabled"],
      [199, "rules_only"],
      [222, "referenced_only"],
    ],
  );

  assert.equal(summary.totalCustomFlows, 4);
  assert.equal(summary.routedFlows, 2);
  assert.equal(summary.blockedFlows, 1);
  assert.equal(summary.disabledFlows, 1);
  assert.equal(summary.totalDstRules, 4);
  assert.equal(summary.enabledDstRules, 3);
  assert.equal(summary.configuredShapers, 1);
  assert.equal(summary.activeShapers, 1);
  assert.equal(summary.wanExitsCount, 2);
  assert.equal(summary.netnsExitsCount, 1);
  assert.equal(summary.configuredExitsTotal, 3);
});

test("exit crossbar computes exact CAKE shared-flow blast radius and keeps netns shaper null", () => {
  const bundle = makeFlowDirectory();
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

test("exit allocations normalize weighted shares to 100%, exclude zero weights, and rank failover by descending priority with stable ties", () => {
  const bundle = makeFlowDirectory();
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

  const failover = computeExitAllocations(
    [
      { target: { t: "interface", link_id: WAN_FIBER }, weight: 1, shaper: null },
      { target: { t: "netns", container_name: "wg-office" }, weight: 0, shaper: null },
      { target: { t: "interface", link_id: WAN_5G }, weight: 5, shaper: null },
      { target: { t: "netns", container_name: "stream-exit" }, weight: 5, shaper: null },
    ],
    "failover",
    crossbarByKey,
  );
  assert.deepEqual(failover.map((target) => [target.label, target.failoverRank, target.excluded, target.sharePct]), [
    ["5G Backup", 1, false, null],
    ["stream-exit", 2, false, null],
    ["Fiber", 3, false, null],
    ["wg-office", null, true, null],
  ]);

});

test("redirect graph tracks rule targets, incoming lanes, and dangling non-existent targets", () => {
  const bundle = makeFlowDirectory();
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

test("DNS rules, runtime records and both redirect kinds share a directory without hiding missing configuration", () => {
  const core = makeFlowDirectory();
  const dnsRule = (id, flow_id, target, enable) => ({
    id, flow_id, name: id, index: 10, enable, filter: "unfiltered", qos: null, source: [],
    upstream_id: "resolver", mark: { action: { t: "redirect" }, flow_id: target },
  });
  const dns = [
    dnsRule("from-default", 0, 104, true),
    dnsRule("from-orphan", 201, 202, true),
    dnsRule("disabled-redirect", 201, 222, false),
  ];
  const sdkBundle = buildFlowsBundle({
    flows: core.lanes.flatMap(({ flow }) => flow ? [flow] : []),
    destinations: [{ ...core.lanes.find(({ flowId }) => flowId === 102).destinations[0], id: "ip-redirect",
      mark: { action: { t: "redirect" }, flow_id: 202 } }],
    shapers: null, routing: SAMPLE_ROUTING,
  }, { rules: dns, flowStatuses: [{ flow_id: 203, phase: "running" }] });
  const rows = new Map(sdkBundle.lanes.map((lane) => [lane.flowId, lane]));
  assert.equal(rows.get(0).destinations.length, 0);
  assert.equal(rows.get(0).dnsRules.length, 1);
  assert.equal(rows.get(201).state, "rules_only");
  assert.equal(rows.get(202).state, "referenced_only");
  assert.equal(rows.get(203).dnsStatus.phase, "running");
  assert.equal(rows.get(222).state, "referenced_only");
  assert.notEqual(suggestNextFlowId(sdkBundle.lanes), 222);

  const graph = buildRedirectGraph(sdkBundle.lanes);
  assert.equal(graph.targetByRuleKey.get(dnsFlowRuleKey(dns[0])), 104);
  assert.deepEqual(graph.incomingByFlowId.get(202).map(({ sourceFlowId, kind, enabled }) => [sourceFlowId, kind, enabled]),
    [[102, "destination", true], [201, "dns", true]]);
  assert.equal(graph.incomingByFlowId.get(222)[0].enabled, false);
  assert.ok(graph.danglingRuleKeys.has(dnsFlowRuleKey(dns[1])));
  assert.ok(graph.danglingRuleKeys.has("ip-redirect"));

  const fiber = (bundle) => buildExitCrossbar(bundle).find(({ id }) => id === WAN_FIBER);
  assert.deepEqual(fiber(sdkBundle).ipv4Route, { state: "observed", isDefault: true, health: "healthy" });
  assert.equal(fiber(sdkBundle).ipv6Route.state, "not_observed");
  assert.equal(fiber({ ...sdkBundle, routing: null }).ipv6Route.state, "read_failed");
  assert.equal(fiber({ ...sdkBundle, routing: { ipv4_wan: SAMPLE_ROUTING.ipv4_wan } }).ipv6Route.state, "missing");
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

test("formatting and draft suggestion helpers handle rates, IP lists, and flow IDs", () => {
  assert.equal(formatKbpsRate(50_000), "50 Mbps");
  assert.equal(formatKbpsRate(1_500_000), "1.5 Gbps");
  assert.equal(formatKbpsRate(750), "750 Kbps");
  assert.equal(formatKbpsRate(0), "--");

  assert.deepEqual(parseDstIpList("203.0.113.1, 198.51.100.2\n2001:db8::9"), [
    "203.0.113.1",
    "198.51.100.2",
    "2001:db8::9",
  ]);

  const bundle = makeFlowDirectory();
  assert.equal(suggestNextFlowId(bundle.lanes), 224);
  assert.equal(suggestNextDstRuleIndex([{ index: 10 }, { index: 20 }]), 30);
  assert.equal(suggestNextDstRuleIndex([{ index: 65530 }], true), 10);

});

test("the 32-entry limit counts enabled distinct protocol and range tuples across rules", () => {
  const ports = Array.from({ length: FLOW_PORT_LIMIT }, (_, index) => ({
    t: "port", protocol: "tcp", start_port: 1000 + index, end_port: 1000 + index,
  }));
  const first = { enable: true, source: ports.slice(0, 20) };
  const second = { enable: true, source: ports.slice(15) };
  const extra = { t: "port", protocol: "udp", start_port: 1000, end_port: 1000 };
  assert.equal(countFlowPorts([first, second, { enable: false, source: [extra] }]), 32);
  assert.equal(countFlowPorts([first, second, { enable: true, source: [extra] }]), 33);
});

test("editing a destination rule preserves override_dns and permits an inert empty source list", () => {
  const rule = makeFlowDirectory().lanes.find((lane) => lane.flowId === 102).destinations[0];
  const edit = prepareDstIpRule(rule, { source: [] });
  assert.equal(edit.kind, "update");
  assert.equal(edit.data.override_dns, true);
  assert.deepEqual(edit.data.source, []);
});

test("null selected_target leaves all candidates unchecked and an unnamed LAN route still routes locally", () => {
  const mark = { action: { t: "keep_going" }, flow_id: 102, allow_reuse_port: false };
  const candidate = { iface_name: "ppp1", ifindex: 12, selected: false, is_docker: false, link_chain_id: 1, weight_bps: 10000 };
  const verdict = {
    dst_ip: "203.0.113.20", effective_mark: mark, expected_cache_mark: 102,
    cache_consistent: true, has_cache: false,
    egress: { balance_mode: { t: "five_tuple" }, candidates: [candidate], selected_target: null, target_flow_id: 102 },
  };
  assert.deepEqual(resolveVerdictEgress(verdict), { kind: "undetermined", candidates: [candidate] });
  assert.equal(resolveVerdictHighlight(102, { verdicts: [verdict] }).selectedExitIfaces.size, 0);

  const local = { ...verdict, dst_ip: "2001:db8::1", egress: null, lan_route: { kind: "lan_direct", ifindex: 8 } };
  assert.deepEqual(resolveVerdictEgress(local), { kind: "lan", route: local.lan_route });
  const highlight = resolveVerdictHighlight(102, { verdicts: [verdict, local] }, {
    effective_flow_id_v4: 102, effective_flow_id_v6: 104,
  });
  assert.deepEqual([...highlight.entryFlowIds], [102, 104]);
});

test("CIDR prefix fields require an explicit integer, including deliberate /0", () => {
  for (const ip of ["192.0.2.12", "2001:db8::1"]) {
    assert.equal(parsePrefixLength(ip, ""), null);
    assert.equal(parsePrefixLength(ip, "  "), null);
    assert.equal(parsePrefixLength(ip, " 0 "), 0);
    assert.equal(parsePrefixLength(ip, "0x0"), null);
  }
  assert.equal(parsePrefixLength("192.0.2.12", "33"), null);
  assert.equal(parsePrefixLength("2001:db8::1", "128"), 128);
});

test("destination GeoIP sources preserve legacy metadata without creating new negations", () => {
  const legacy = { t: "geo_key", name: "geoip.dat", key: "cn", inverse: true, attribute_key: "legacy" };
  assert.deepEqual(makeDstGeoSource("geoip.dat", "us", legacy), { ...legacy, key: "us" });
  assert.deepEqual(makeDstGeoSource("geoip.dat", "cn"), { ...legacy, inverse: false, attribute_key: null });
});

test("existing flow IDs are immutable and the name is independent of an updated remark", () => {
  const flow = makeFlowDirectory().lanes.find((lane) => lane.flowId === 102).flow;
  assert.deepEqual(prepareFlowRule(flow, { flow_id: 112 }), { kind: "validation", error: { issues: ["flow_id"] } });
  const edited = prepareFlowRule(flow, { remark: "changed remark" });
  assert.equal(edited.kind, "update");
  assert.equal(edited.data.name, flow.name);
  assert.equal(edited.data.remark, "changed remark");
});

test("LAN short-circuit keeps only the ingress highlight even when the computed mark redirects", () => {
  const mark = { action: { t: "redirect" }, flow_id: 106, allow_reuse_port: false };
  const highlight = resolveVerdictHighlight(102, { verdicts: [{
    dst_ip: "192.0.2.2", effective_mark: mark, effective_rule_source: "ip_rule",
    ip_rule_match: { mark, priority: 20 },
    lan_route: { ifindex: 2, kind: "lan_direct" }, egress: null,
  }] });
  assert.deepEqual([...highlight.highlightedFlowIds], [102]);
  assert.equal(highlight.finalFlowIds.size, 0);
  assert.equal(highlight.matchedPrioritiesByFlowId.size, 0);
  assert.equal(highlight.selectedExitIfaces.size, 0);
});

test("WAN exit health preserves unprobed running and degrades conflicting family readings", () => {
  const context = buildFlowsContextIndex([
    { id: WAN_FIBER, name: "Fiber", ifaceName: "ppp1", media: "fiber", state: "running", probeEnabled: false },
  ]);
  const bundle = makeFlowDirectory();
  const fiber = (result) => result.find((exit) => exit.id === WAN_FIBER).health;
  assert.equal(fiber(buildExitCrossbar(bundle, context)), "running");
  const failedV6 = { ...SAMPLE_ROUTING.ipv4_wan[0], health: "unhealthy" };
  const mixed = { ...bundle, routing: { ...bundle.routing, ipv6_wan: [failedV6] } };
  assert.equal(fiber(buildExitCrossbar(mixed)), "degraded");
  assert.equal(fiber(buildExitCrossbar(bundle)), "online");
  const failed = { ...bundle, routing: { ...bundle.routing, ipv4_wan: [failedV6] } };
  assert.equal(fiber(buildExitCrossbar(failed)), "offline");
  assert.equal(fiber(buildExitCrossbar({ ...bundle, routing: null })), "unknown");
});

test("exit links resolve configured names, WAN interfaces and namespaced identities", () => {
  const exits = buildExitCrossbar(makeFlowDirectory());
  assert.equal(resolveFlowExitScope("stream-exit", exits), "netns:stream-exit");
  assert.equal(resolveFlowExitScope("netns:stream-exit", exits), "netns:stream-exit");
  assert.equal(resolveFlowExitScope("ppp1", exits), `interface:${WAN_FIBER}`);
  assert.equal(resolveFlowExitScope("unavailable", exits), "unavailable");
  assert.equal(resolveFlowExitScope(" ", exits), null);
});

for (const count of [11, 25]) {
  test(`a new verdict reveals the matched flow at the end of a ${count}-flow ledger`, () => {
    const flowId = count - 1;
    const mark = { action: { t: "redirect" }, flow_id: 4, allow_reuse_port: false };
    const verdict = resolveVerdictHighlight(flowId, { verdicts: [{
      dst_ip: "203.0.113.27", effective_mark: mark, effective_rule_source: "dns_rule",
      dns_rule_match: { mark, priority: 30 },
    }] });
    assert.deepEqual([...verdict.highlightedFlowIds], [flowId, 4]);
    assert.deepEqual([...verdict.matchedDnsPrioritiesByFlowId.get(flowId)], [30]);
    assert.equal(verdict.matchedPrioritiesByFlowId.size, 0);
  });
}

test("the directory keeps duplicate identities, active forward targets and disabled incoming references", () => {
  const bundle = makeFlowDirectory();
  const lane = bundle.lanes.find(({ flowId }) => flowId === 102);
  assert.equal(flowLaneKey(lane), "f-102");
  assert.equal(flowLaneKey({ ...lane, flow: { ...lane.flow, id: "f-102-copy" } }), "f-102-copy");
  assert.deepEqual(laneOutgoing(lane, true), [{ id: 104, from: { tab: "destination", ruleKey: "d-102-20" } }]);
  const graph = buildRedirectGraph(bundle.lanes);
  const orphan = bundle.lanes.find(({ flowId }) => flowId === 222);
  assert.equal(flowLaneKey(orphan), "flow-222");
  assert.deepEqual(laneIncoming(orphan, graph, true).map(({ enabled }) => enabled), [false]);
});

test("smart routes never link to the separate DNS workspace", async () => {
  const directory = new URL("../../src/features/network/flows/", import.meta.url);
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (entry.isFile()) {
      assert.doesNotMatch(await readFile(new URL(entry.name, directory), "utf8"), /["`']\/network\/dns/);
    }
  }
});

test("the directory and inspector keep family health and unavailable DNS readings independent", async () => {
  const server = await createServer({ mode: "test", server: { middlewareMode: true, ws: false } });
  try {
    const { setAppLocale } = await server.ssrLoadModule("/src/i18n/index.ts");
    const { TooltipProvider } = await server.ssrLoadModule("/src/components/ui/tooltip.tsx");
    const { FlowDirectory } = await server.ssrLoadModule("/src/features/network/flows/FlowDirectory.tsx");
    const { FlowInspector } = await server.ssrLoadModule("/src/features/network/flows/FlowInspector.tsx");
    const bundle = makeFlowDirectory();
    const routing = {
      ...SAMPLE_ROUTING,
      ipv6_wan: [{ ...SAMPLE_ROUTING.ipv4_wan[0], health: "unhealthy" }],
    };
    const contextIndex = buildFlowsContextIndex([]);
    const exits = buildExitCrossbar({ ...bundle, routing }, contextIndex);
    const controls = { busyFlowKeys: new Set() };
    const rules = { busyDnsIds: new Set(), busyIpKeys: new Set() };
    const noOp = () => {};
    const render = (Component, lane, dnsRead, tab = "source") => renderToStaticMarkup(createElement(MemoryRouter, null,
      createElement(TooltipProvider, null, createElement(Component, {
        lane, lanes: [lane], docked: true, controls, rules, onClose: noOp, onRetryDns: noOp,
        location: { laneKey: flowLaneKey(lane), flowId: lane.flowId, tab },
        contextIndex,
        context: {
          names: new Map([[0, "Default"]]),
          graph: buildRedirectGraph(bundle.lanes),
          dnsRead, dnsStatusUnavailable: false,
          exits: new Map(exits.map((exit) => [exit.exitKey, exit])),
          defaultExits: exits.filter((exit) => exit.isDefaultRoute),
          routingRead: true,
        },
      })),
    ));
    const channel = (flowId) => bundle.lanes.find((lane) => lane.flowId === flowId);
    const runtime = buildFlowsBundle(
      { flows: [], destinations: [], shapers: null, routing: null },
      { rules: null, flowStatuses: [{ flow_id: 215, status: { t: "running" } }] },
    ).lanes.find(({ flowId }) => flowId === 215);

    setAppLocale("en-US");
    const healthy = render(FlowInspector, channel(0), "ready", "exit");
    assert.match(healthy, /data-family="ipv4" data-route-state="observed"[^>]*>IPv4 default route<\/span>/);
    assert.match(healthy, /data-family="ipv6" data-route-state="observed" class="text-danger"[^>]*>IPv6 default route · Unhealthy<\/span>/);
    assert.doesNotMatch(healthy, /type="button" role="switch"/);
    const unavailable = render(FlowDirectory, channel(102), "error");
    assert.match(unavailable, /DNS \?/);
    assert.match(unavailable, /IP 2/);
    assert.doesNotMatch(unavailable, /DNS 0/);
    assert.match(render(FlowInspector, channel(102), "error"), /Incoming DNS redirects unknown/);
    assert.match(render(FlowInspector, channel(102), "error", "dns"), /DNS rules could not be read/);
    assert.match(render(FlowDirectory, runtime, "error"), /DNS status · rules unknown/);

    setAppLocale("zh-CN");
    assert.match(render(FlowInspector, channel(0), "ready", "exit"), /IPv6 默认路由 · 状态异常/);
    assert.match(render(FlowInspector, channel(106), "error"), /DNS 转入未知/);
    assert.match(render(FlowDirectory, runtime, "error"), /有 DNS 状态 · 规则未知/);
  } finally {
    await server.close();
  }
});
