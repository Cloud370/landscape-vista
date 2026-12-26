import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { Root } from "@radix-ui/react-dialog";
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
  defaultFlowMatchDeviceId,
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
import { dnsRuleMatch, ipRuleMatch, routeExit, flowLaneKey, laneIncoming, laneOutgoing, isDefaultDnsRule, matchingRules, routeOptions, routeReferences } from "../../src/features/network/flows/flow-directory-model.ts";
import {
  compareTrace,
  retainTraceAddress,
  traceCandidates,
  traceFacts,
  tracePortQuery,
  traceQueryHints,
  verdictCatalogState,
  verdictPorts,
  priorityScale,
} from "../../src/features/network/flows/verdict-model.ts";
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

test("destination GeoIP sources always emit supported positive defaults without inverse or attribute_key", () => {
  assert.deepEqual(makeDstGeoSource("geoip.dat", "us"), {
    t: "geo_key", name: "geoip.dat", key: "us", inverse: false, attribute_key: null,
  });
  assert.deepEqual(makeDstGeoSource("geoip.dat", "cn"), {
    t: "geo_key", name: "geoip.dat", key: "cn", inverse: false, attribute_key: null,
  });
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

test("cards and exit details separate DNS availability, route presence and probe evidence", async () => {
  const server = await createServer({ mode: "test", server: { middlewareMode: true, ws: false } });
  try {
    const { setAppLocale } = await server.ssrLoadModule("/src/i18n/index.ts");
    const { TooltipProvider } = await server.ssrLoadModule("/src/components/ui/tooltip.tsx");
    const { FlowDirectory } = await server.ssrLoadModule("/src/features/network/flows/FlowDirectory.tsx");
    const { RedirectTable } = await server.ssrLoadModule("/src/features/network/flows/RedirectTable.tsx");
    const { FlowRulebook } = await server.ssrLoadModule("/src/features/network/flows/FlowRulebook.tsx");
    const { FlowExitRoutes } = await server.ssrLoadModule("/src/features/network/flows/FlowExitRoutes.tsx");
    const bundle = makeFlowDirectory();
    const routing = { ...SAMPLE_ROUTING, ipv6_wan: [{ ...SAMPLE_ROUTING.ipv4_wan[0], health: "unhealthy" }] };
    const contextIndex = buildFlowsContextIndex([]);
    const exits = buildExitCrossbar({ ...bundle, routing }, contextIndex);
    const render = (Component, id, dnsRead = "ready", ruleStatus = "", readings = exits, lanes = bundle.lanes) => renderToStaticMarkup(createElement(MemoryRouter, null,
      createElement(TooltipProvider, null, createElement(Root, { open: true }, createElement(Component, {
        id, ruleStatus, lanes: lanes.filter((lane) => lane.flowId === id), contextIndex,
        initial: { id, tab: "priority" }, busy: new Set(),
        context: {
          references: routeReferences(bundle.lanes, new Map(bundle.lanes.map(lane => [lane.flowId, lane.flow?.name || (lane.flowId === 0 ? "Default" : "")]))),
          lanes, names: new Map([[0, "Default"]]), graph: buildRedirectGraph(bundle.lanes),
          dnsRead, dnsStatusUnavailable: false, exits: new Map(readings.map((exit) => [exit.exitKey, exit])),
          defaultExits: readings.filter((exit) => exit.isDefaultRoute), routingRead: true,
        },
      }))),
    ));
    setAppLocale("en-US");
    assert.match(render(FlowDirectory, 0), /IPv6 probe failed/);
    const dualStack = [SAMPLE_ROUTING.ipv4_wan[0]];
    const healthy = buildExitCrossbar({ ...bundle, routing: { ...routing, ipv4_wan: dualStack, ipv6_wan: dualStack } });
    assert.match(render(FlowDirectory, 0, "ready", "", healthy), /data-slot="flow-exit-health"[^>]*bg-healthy/);
    const partial = buildExitCrossbar({ ...bundle, routing: { ...routing, ipv4_wan: dualStack, ipv6_wan: [] } });
    assert.match(render(FlowDirectory, 0, "ready", "", partial), /data-slot="flow-exit-health"[^>]*border-hint/);
    const partiallyObserved = buildExitCrossbar({
      ...bundle, routing: { ...routing, ipv4_wan: [dualStack[0], SAMPLE_ROUTING.ipv4_wan[2]], ipv6_wan: dualStack },
    });
    assert.doesNotMatch(render(FlowDirectory, 102, "ready", "", partiallyObserved), /data-slot="flow-exit-health"[^>]*bg-healthy/);
    const unknown = dualStack.map((route) => ({ ...route, health: "unknown" }));
    const unprobed = buildExitCrossbar({ ...bundle, routing: { ...routing, ipv4_wan: unknown, ipv6_wan: unknown } });
    assert.match(render(FlowDirectory, 0, "ready", "", unprobed), /data-slot="flow-exit-health"[^>]*border-hint/);
    assert.doesNotMatch(render(FlowDirectory, 0, "ready", "", unprobed), /data-slot="flow-exit-health"[^>]*bg-healthy/);
    assert.match(render(FlowExitRoutes, 0), /Probe failed/);
    assert.match(render(FlowExitRoutes, 0), /Probe passed/);
    assert.doesNotMatch(render(FlowDirectory, 104), /inspect-exit-redirects|data-action="incoming"/);
    assert.match(render(FlowExitRoutes, 104), /inspect-exit-redirects/);
    assert.match(render(FlowExitRoutes, 104, "error"), /inspect-exit-redirects/);
    const unavailable = render(FlowDirectory, 102, "error");
    assert.match(unavailable, /inspect-dns[^>]*>.*?DNS<\/span><strong[^>]*>\?<\/strong>/);
    assert.match(unavailable, /inspect-destination[^>]*>.*?Dest. IP<\/span><strong[^>]*>2<\/strong>/);
    assert.doesNotMatch(unavailable, /#222/);
    assert.match(unavailable, /data-target-flow-id="104"/);
    const disabled = render(FlowDirectory, 102, "ready", "disabled");
    assert.match(disabled, /data-target-flow-id="222"/);
    assert.doesNotMatch(disabled, /data-target-flow-id="104"/);
    const allRedirects = render(RedirectTable, 102);
    assert.match(allRedirects, /data-redirect-target="222"/);
    assert.match(allRedirects, /1 disabled/);
    assert.doesNotMatch(render(RedirectTable, 102, "ready", "enabled"), /data-redirect-target="222"/);
    assert.match(render(RedirectTable, 102, "ready", "disabled"), /data-redirect-target="222"/);
    const orderedLane = bundle.lanes.find(({ flowId }) => flowId === 102);
    const [destination] = orderedLane.destinations;
    const dns = { ...destination, id: "fallback", name: "Default catcher", source: [], index: 10000 };
    const ordered = render(FlowRulebook, 102, "ready", "", exits, [{
      ...orderedLane, dnsRules: [dns], destinations: [{ ...destination, id: "later", index: 20000 }],
    }]);
    assert.deepEqual([...ordered.matchAll(/data-rule-key="([^"]+)"/g)].map(([, key]) => key), ["dns-fallback", "later"]);
    setAppLocale("zh-CN");
    assert.match(render(FlowDirectory, 0), /IPv6 探测异常/);
    assert.match(render(FlowDirectory, 106), /禁止外网/);
    assert.match(render(FlowDirectory, 222), /补建/);
    assert.doesNotMatch(render(FlowDirectory, 106), /text-danger/);
  } finally {
    await server.close();
  }
});

test("GeoSite matches keep the complete text searchable and summarize extra entries", () => {
  const source = [{ t: "config", value: "example.org" },
    ...["DOCKER", "GITHUB", "GOOGLE"].map(key => ({ t: "geo_key", name: "L", key }))];
  assert.deepEqual(dnsRuleMatch({ source }, () => "、"), {
    text: "example.org、L/DOCKER、L/GITHUB、L/GOOGLE", preview: "example.org、L/DOCKER", remaining: 2,
  });
  assert.equal(ipRuleMatch({ source: source.slice(1) }, () => ", ").text, "L/DOCKER, L/GITHUB, L/GOOGLE");
});

test("single-family summaries name the observed route and retain failures", () => {
  const observed = { state: "observed" };
  const absent = { state: "not_observed" };
  const describe = (ipv4Route, ipv6Route) => {
    const exit = { exitKey: "sample", ipv4Route, ipv6Route };
    return routeExit({ state: "default", flow: null, targets: [] },
      { routingRead: true, defaultExits: [exit], exits: new Map([[exit.exitKey, exit]]) },
      (key, params) => [key, params?.family]);
  };
  assert.deepEqual(describe(observed, absent).status, ["networkFlows.ui.onlyRoute", "IPv4"]);
  assert.deepEqual(describe(absent, observed).status, ["networkFlows.ui.onlyRoute", "IPv6"]);
  assert.equal(describe(observed, { ...observed, health: "unhealthy" }).fault, true);
  assert.equal(describe(absent, absent).healthy, false);
});

test("route names disambiguate duplicates and unconfigured IDs without requiring a number for unique names", () => {
  const names = new Map([[0, "Default"], [1, "Home"], [10, "Fiber"], [20, "fiber"], [13, "Unconfigured"], [15, "No name"]]);
  const lanes = Array.from(names, ([flowId, name]) => ({
    flowId, flow: flowId === 0 || flowId === 13 ? null : { name: flowId === 15 ? "" : name },
  }));
  const references = routeReferences(lanes, names);
  assert.deepEqual([...references.values()], ["Default", "Home", "Fiber #10", "fiber #20", "Unconfigured #13", "No name #15"]);
  assert.deepEqual(routeOptions(references)[1], { value: "1", label: "Home", searchText: "#1" });
});

test("redirect subsets retain disabled rules separately and never duplicate shared IDs", () => {
  const { lanes } = makeFlowDirectory();
  const source = lanes.find((lane) => lane.flowId === 102);
  const scope = { id: 102, tab: "priority" };
  assert.equal(matchingRules(lanes, scope).length, 2);
  assert.equal(matchingRules(lanes, { ...scope, enabled: true, target: 222 }).length, 0);
  assert.equal(matchingRules(lanes, { ...scope, enabled: false, target: 222 }).length, 1);
  assert.deepEqual(matchingRules([...lanes, source], { id: 104, incoming: true }).map(({ key }) => key), ["d-102-20"]);
  assert.deepEqual(matchingRules(lanes, { ...scope, candidates: ["d-102-20"] }).map(({ key }) => key), ["d-102-20"]);
});

test("rulebook preserves ascending priority and labels only an empty DNS rule at 10000 as the fallback", () => {
  const lane = makeFlowDirectory().lanes.find(({ flowId }) => flowId === 102);
  const [destination] = lane.destinations;
  const dns = { ...destination, name: "Catch-all", index: 10000, source: [] };
  const rules = matchingRules([{
    ...lane,
    dnsRules: [dns, { ...dns, index: 20000 }],
    destinations: [{ ...destination, index: 10000 }],
  }], { id: 102, tab: "priority" });
  assert.deepEqual(rules.map(({ rule }) => rule.index), [10000, 10000, 20000]);
  assert.deepEqual(rules.map(isDefaultDnsRule), [false, true, false]);
  assert.equal(isDefaultDnsRule({ kind: "dns", rule: { ...dns, source: [{ t: "config" }] } }), false);
});

const mark = { action: { t: "redirect" }, flow_id: 104, allow_reuse_port: false };
const matched = { priority: 20, mark };
const selected = { iface_name: "ppp1", ifindex: 2 };
const trace = (overrides = {}) => ({
  entry: 102, verdict: { dst_ip: "203.0.113.1", effective_rule_source: "ip_rule", effective_mark: mark,
    ip_rule_match: matched, dns_rule_match: matched, cache_consistent: true, has_cache: true,
    egress: { target_flow_id: 104, candidates: [selected], selected_target: selected }, ...overrides },
});

test("the runtime source resolves equal priorities, including port precedence, and zero is a real reading", () => {
  assert.equal(traceFacts(trace()).winner, "destination");
  assert.equal(traceFacts(trace({ effective_rule_source: "dns_rule" })).winner, "dns");
  assert.equal(traceFacts(trace()).tie, true);
  const single = traceFacts(trace({ dns_rule_match: null, ip_rule_match: { ...matched, priority: 0 } }));
  assert.equal(single.match.priority, 0);
  assert.equal(single.dns, null);
  assert.deepEqual(priorityScale([3, 9]), { step: 3, max: 12 });
  assert.ok(priorityScale([65535]).max > 65535);
  const none = traceFacts(trace({ effective_rule_source: "default", effective_mark: { action: { t: "keep_going" } },
    ip_rule_match: null, dns_rule_match: null, egress: null }));
  assert.equal(none.target, 102);
  assert.equal(none.match, null);
});

test("LAN outcomes short-circuit WAN competition, even with both matches present", () => {
  for (const kind of ["local_host", "lan_direct", "lan_next_hop"]) {
    const facts = traceFacts(trace({ lan_route: { kind, ifindex: 3 } }));
    assert.equal(facts.egress.route.kind, kind);
    assert.equal(facts.match, null);
    assert.equal(facts.target, undefined);
    assert.equal(facts.ip, null);
    assert.equal(facts.dns, null);
  }
});

test("selected, absent, dropped and indeterminate exits stay distinct, cache checks require a same-family source", () => {
  assert.equal(traceFacts(trace({ effective_mark: { action: { t: "drop" } } })).target, undefined);
  assert.equal(traceFacts(trace({ egress: { candidates: [] } })).egress.kind, "drop");
  assert.equal(traceFacts(trace({ egress: null })).egress.kind, "unknown");
  assert.equal(traceFacts(trace({ egress: { candidates: [selected] } })).egress.kind, "undetermined");
  assert.equal(traceFacts(trace()).cache, "cacheUnchecked");
  assert.equal(traceFacts({ ...trace(), source: "2001:db8::2" }).cache, "cacheUnchecked");
  assert.equal(traceFacts({ ...trace(), source: "192.0.2.2" }).cache, "cacheHit");
  assert.equal(traceFacts({ ...trace({ cache_consistent: false }), source: "192.0.2.2" }).cache, "cacheDrift");
});

test("trace candidates require kind, priority, action, redirect target and enabled configuration", () => {
  const lane = makeFlowDirectory().lanes.find((lane) => lane.flowId === 102);
  const rule = lane.destinations[0];
  assert.equal(traceCandidates(lane, trace()).length, 1);
  const variants = [{ enable: false }, { index: 21 }, { mark: { ...mark, flow_id: 108 } },
    { mark: { ...mark, action: { t: "direct" } } }, { id: "second" }];
  const destinations = [rule, ...variants.map((patch) => ({ ...rule, ...patch }))];
  assert.deepEqual(traceCandidates({ ...lane, destinations }, trace()).map(({ key }) => key), [rule.id, "second"]);
  assert.equal(traceCandidates(lane, trace({ effective_rule_source: "dns_rule" })).length, 0);
});

test("retests retain the selected normalized IP and flag only an address that disappeared", () => {
  const a = trace({ dst_ip: "203.0.113.1" });
  const b = trace({ dst_ip: "2001:0DB8:0:0::42" });
  const reordered = [trace({ dst_ip: "2001:db8::42" }), a];
  const retained = retainTraceAddress(reordered, [a, b], "2001:db8::42");
  assert.equal(retained.address, "2001:db8::42");
  assert.equal(retained.lastByIp.get(retained.address), b);
  assert.equal(retained.addressChangedFrom, undefined);
  assert.equal(compareTrace(b, reordered[0]), "compared");
  const changed = retainTraceAddress([a], [a, b], retained.address);
  assert.equal(changed.address, "203.0.113.1");
  assert.equal(changed.addressChangedFrom, b);
});

test("retesting distinguishes DNS address changes, changed redirects and physical exit changes", () => {
  const current = trace();
  assert.equal(compareTrace(current, trace({ dst_ip: "203.0.113.2" })), "addressChanged");
  assert.equal(compareTrace(current, trace({ egress: { ...current.verdict.egress, target_flow_id: 20 } })), "redirectChanged");
  assert.equal(compareTrace(current, trace({ egress: { ...current.verdict.egress, selected_target: { ...selected, ifindex: 3 } } })), "exitChanged");
  assert.equal(compareTrace(current, current), "compared");
});

test("the priority ruler plots only observed matches and omits the axis for a miss", async () => {
  const server = await createServer({ mode: "test", server: { middlewareMode: true, ws: false } });
  try {
    const { setAppLocale } = await server.ssrLoadModule("/src/i18n/index.ts");
    const { PriorityRuler } = await server.ssrLoadModule("/src/features/network/flows/PriorityRuler.tsx");
    setAppLocale("zh-CN");
    const render = (verdict) => renderToStaticMarkup(createElement(PriorityRuler, { reading: trace(verdict) }));
    const tied = render({});
    assert.equal(tied.match(/data-priority="20"/g)?.length, 2);
    assert.match(tied, /端口/);
    assert.doesNotMatch(tied, /preserveAspectRatio="none"/);
    const single = render({ dns_rule_match: null });
    assert.equal(single.match(/data-priority=/g)?.length, 1);
    assert.match(single, /未读到路由标记/);
    const miss = render({ effective_rule_source: "default", ip_rule_match: null, dns_rule_match: null });
    assert.doesNotMatch(miss, /priority-ruler|data-priority=/);
  } finally {
    await server.close();
  }
});

test("verdict ports are omitted for an unspecified protocol even when inputs retain values", () => {
  assert.deepEqual(verdictPorts("any", "1234", "443"), {});
  assert.deepEqual(verdictPorts("tcp", "", "443"), { src_port: undefined, dst_port: 443 });
  assert.deepEqual(verdictPorts("udp", "1234", ""), { src_port: 1234, dst_port: undefined });
  assert.equal(tracePortQuery("any", verdictPorts("any", "1234", "443")), "scan");
  assert.equal(tracePortQuery("tcp", verdictPorts("tcp", "1234", "443")), "exact");
  assert.equal(tracePortQuery("tcp", verdictPorts("tcp", "", "443")), "simulated");
  assert.equal(tracePortQuery("udp", verdictPorts("udp", "1234", "")), "simulated");
});

test("query hints separate unspecified-protocol scans, port-forced L2 lookups, and five-tuple hashing", () => {
  const bundle = makeFlowDirectory();
  const portLane = bundle.lanes.find(({ flowId }) => flowId === 102);
  const fiveTupleLane = bundle.lanes.find(({ flowId }) => flowId === 108);
  const second = { iface_name: "wwan0", ifindex: 14 };
  const multiFiveTuple = trace({
    has_cache: false,
    egress: { balance_mode: { t: "five_tuple" }, candidates: [selected, second], selected_target: selected, target_flow_id: 108 },
  });
  const withSource = { ...multiFiveTuple, entry: 108, source: "192.0.2.2" };

  // Unspecified protocol scans L2 by IP pair without port-0 simulation.
  assert.deepEqual(traceQueryHints(withSource, fiveTupleLane, "scan"), {
    egressSimulated: false, l2Simulated: false, cacheLabel: "cacheMiss",
  });
  // Five-tuple TCP missing a port simulates both egress hash and L2 lookup.
  assert.deepEqual(traceQueryHints(withSource, fiveTupleLane, "simulated"), {
    egressSimulated: true, l2Simulated: true, cacheLabel: "cacheMissSimulated",
  });
  // Complete five-tuple ports do not simulate.
  assert.deepEqual(traceQueryHints(withSource, fiveTupleLane, "exact"), {
    egressSimulated: false, l2Simulated: false, cacheLabel: "cacheMiss",
  });
  // Single-target five-tuple does not hash egress, but still simulates L2 lookup.
  const singleFiveTuple = {
    ...withSource,
    verdict: { ...withSource.verdict, egress: { ...withSource.verdict.egress, candidates: [selected] } },
  };
  assert.deepEqual(traceQueryHints(singleFiveTuple, fiveTupleLane, "simulated"), {
    egressSimulated: false, l2Simulated: true, cacheLabel: "cacheMissSimulated",
  });
  // Destination-IP balanced flow with an enabled port rule at priority 20 forces L2 lookup.
  const portHit = {
    entry: 102,
    source: "192.0.2.2",
    verdict: {
      ...trace({ has_cache: false, dns_rule_match: null }).verdict,
      egress: { balance_mode: { t: "dst_ip" }, candidates: [selected, second], selected_target: selected, target_flow_id: 102 },
    },
  };
  assert.deepEqual(traceQueryHints(portHit, portLane, "simulated"), {
    egressSimulated: false, l2Simulated: true, cacheLabel: "cacheMissSimulated",
  });
  // Earlier DNS rule (priority 10 < port rule priority 20) keeps L1 lookup on dst_ip balance.
  const earlierDns = {
    ...portHit,
    verdict: {
      ...portHit.verdict,
      effective_rule_source: "dns_rule",
      ip_rule_match: null,
      dns_rule_match: { priority: 10, mark },
    },
  };
  assert.deepEqual(traceQueryHints(earlierDns, portLane, "simulated"), {
    egressSimulated: false, l2Simulated: false, cacheLabel: "cacheMiss",
  });
  // Drop action triggered by a port rule skips egress simulation but still simulates L2 cache lookup when a source IP is given.
  const dropMark = { action: { t: "drop" }, flow_id: 0, allow_reuse_port: false };
  const dropPortHit = {
    entry: 102,
    source: "192.0.2.2",
    verdict: {
      ...trace({ has_cache: false, dns_rule_match: null }).verdict,
      effective_mark: dropMark,
      ip_rule_match: { priority: 20, mark: dropMark },
      egress: null,
    },
  };
  assert.deepEqual(traceQueryHints(dropPortHit, portLane, "simulated"), {
    egressSimulated: false, l2Simulated: true, cacheLabel: "cacheMissSimulated",
  });
  assert.deepEqual(traceQueryHints({ ...dropPortHit, source: undefined }, portLane, "simulated"), {
    egressSimulated: false, l2Simulated: true, cacheLabel: "cacheUnchecked",
  });
  assert.deepEqual(traceQueryHints(dropPortHit, portLane, "exact"), {
    egressSimulated: false, l2Simulated: false, cacheLabel: "cacheMiss",
  });
  assert.deepEqual(traceQueryHints(dropPortHit, portLane, "scan"), {
    egressSimulated: false, l2Simulated: false, cacheLabel: "cacheMiss",
  });
  // When flows catalog refresh failed, conservatively mark incomplete-port cache misses as simulated without touching exact/hit/unchecked.
  const noPortLane = { ...portLane, destinations: [] };
  assert.deepEqual(traceQueryHints(dropPortHit, noPortLane, "simulated", true), {
    egressSimulated: false, l2Simulated: true, cacheLabel: "cacheMissSimulated",
  });
  assert.deepEqual(traceQueryHints({ ...dropPortHit, verdict: { ...dropPortHit.verdict, has_cache: true } }, noPortLane, "simulated", true), {
    egressSimulated: false, l2Simulated: true, cacheLabel: "cacheHit",
  });
  assert.deepEqual(traceQueryHints({ ...dropPortHit, source: undefined }, noPortLane, "simulated", true), {
    egressSimulated: false, l2Simulated: true, cacheLabel: "cacheUnchecked",
  });
  assert.deepEqual(traceQueryHints(dropPortHit, noPortLane, "exact", true), {
    egressSimulated: false, l2Simulated: false, cacheLabel: "cacheMiss",
  });
});

test("stale catalog tracking blocks rule/exit edits during refetch failure and recovers after retry", async () => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: 1, retryDelay: 0 } },
  });
  let flowsAttempt = 0;
  let dnsAttempt = 0;
  let failFlows = false;
  let failDns = false;
  let serverRuleIp = "203.0.113.9";

  const flowsObserver = new QueryObserver(client, {
    queryKey: ["flows", "test"],
    queryFn: async () => {
      flowsAttempt++;
      if (failFlows) throw new Error("flows refetch failed");
      return { ip: serverRuleIp, attempt: flowsAttempt };
    },
  });
  const dnsObserver = new QueryObserver(client, {
    queryKey: ["dns", "test"],
    queryFn: async () => {
      dnsAttempt++;
      if (failDns) throw new Error("dns refetch failed");
      return { attempt: dnsAttempt };
    },
  });
  const unsubFlows = flowsObserver.subscribe(() => {});
  const unsubDns = dnsObserver.subscribe(() => {});
  try {
    await Promise.all([flowsObserver.refetch(), dnsObserver.refetch()]);
    assert.equal(flowsObserver.getCurrentResult().data?.ip, "203.0.113.9");
    assert.equal(flowsObserver.getCurrentResult().isRefetchError, false);

    // Save changes router rule to 203.0.113.10, but background refetch + 1 retry both fail.
    serverRuleIp = "203.0.113.10";
    failFlows = true;
    const beforeAttempts = flowsAttempt;
    await flowsObserver.refetch();
    const failedFlows = flowsObserver.getCurrentResult();
    assert.equal(flowsAttempt - beforeAttempts, 2);
    assert.equal(failedFlows.isFetching, false);
    assert.equal(failedFlows.isRefetchError, true);
    assert.equal(failedFlows.data?.ip, "203.0.113.9");

    const ipVerdict = trace({ dst_ip: "203.0.113.10", effective_rule_source: "ip_rule" });
    const dnsVerdict = trace({ dst_ip: "203.0.113.10", effective_rule_source: "dns_rule" });
    assert.deepEqual(verdictCatalogState(ipVerdict, { flows: failedFlows.isRefetchError, dns: false }), {
      ruleStale: true, exitStale: true, anyStale: true,
    });
    // DNS-only refetch failure blocks DNS verdict rule edits without blocking IP rule edits.
    failFlows = false;
    failDns = true;
    await Promise.all([flowsObserver.refetch(), dnsObserver.refetch()]);
    const recoveredFlows = flowsObserver.getCurrentResult();
    const failedDns = dnsObserver.getCurrentResult();
    assert.equal(recoveredFlows.isRefetchError, false);
    assert.equal(recoveredFlows.data?.ip, "203.0.113.10");
    assert.equal(failedDns.isRefetchError, true);
    assert.deepEqual(verdictCatalogState(dnsVerdict, { flows: recoveredFlows.isRefetchError, dns: failedDns.isRefetchError }), {
      ruleStale: true, exitStale: false, anyStale: true,
    });
    assert.deepEqual(verdictCatalogState(ipVerdict, { flows: recoveredFlows.isRefetchError, dns: failedDns.isRefetchError }), {
      ruleStale: false, exitStale: false, anyStale: true,
    });

    // Active or paused background sync also disables catalog-linked rule and exit actions without showing a failure banner.
    assert.deepEqual(verdictCatalogState(ipVerdict, { flows: false, dns: false }, true), {
      ruleStale: true, exitStale: true, anyStale: false,
    });

    // Full recovery clears stale flags.
    failDns = false;
    await dnsObserver.refetch();
    assert.deepEqual(verdictCatalogState(dnsVerdict, {
      flows: flowsObserver.getCurrentResult().isRefetchError,
      dns: dnsObserver.getCurrentResult().isRefetchError,
    }), { ruleStale: false, exitStale: false, anyStale: false });
  } finally {
    unsubFlows();
    unsubDns();
    client.clear();
  }
});

test("FlowRuleModal default device selection skips LAN-less devices while retaining legacy warnings, and VerdictProbeBar surfaces stale catalog notices", async () => {
  const server = await createServer({ mode: "test", server: { middlewareMode: true, ws: false } });
  try {
    const { setAppLocale } = await server.ssrLoadModule("/src/i18n/index.ts");
    const { ToastProvider } = await server.ssrLoadModule("/src/components/ui/toast.tsx");
    const { TooltipProvider } = await server.ssrLoadModule("/src/components/ui/tooltip.tsx");
    const { FlowRuleModal } = await server.ssrLoadModule("/src/features/network/flows/FlowRuleModal.tsx");
    const { VerdictProbeBar } = await server.ssrLoadModule("/src/features/network/flows/VerdictProbeBar.tsx");
    const bundle = makeFlowDirectory();
    const noLanDevice = { id: "d1", deviceId: "dev-no-lan", name: "Orphan Host", mac: null, ipv4: null, ipv6: null, online: false, hasAssignedLan: false, icon: null };
    const lanDevice = { id: "d2", deviceId: "dev-lan", name: "Workstation", mac: null, ipv4: "192.0.2.5", ipv6: null, online: true, hasAssignedLan: true, icon: null };

    assert.equal(defaultFlowMatchDeviceId([noLanDevice]), "");
    assert.equal(defaultFlowMatchDeviceId([noLanDevice, lanDevice]), "dev-lan");

    setAppLocale("zh-CN");
    const flowWithMatches = {
      ...bundle.lanes.find(({ flowId }) => flowId === 102).flow,
      flow_match_rules: [
        { mode: { t: "ip", ip: "192.0.2.5", prefix_len: 32 }, qos: null },
        { mode: { t: "device", device_id: "dev-no-lan" }, qos: null },
      ],
    };
    const modalHtml = renderToStaticMarkup(createElement(MemoryRouter, null,
      createElement(ToastProvider, null, createElement(TooltipProvider, null, createElement(Root, { open: true }, createElement(FlowRuleModal, {
        open: true,
        flow: flowWithMatches,
        lanes: bundle.lanes,
        enrolledDevices: [noLanDevice],
        crossbarExits: [],
        onOpenChange: () => {},
        onSaved: () => {},
        onReload: async () => {},
        isSaving: () => false,
        save: async () => ({ kind: "error" }),
      })))),
    ));
    assert.match(modalHtml, /未分配 LAN，路由器会忽略此设备匹配项/);

    const contextIndex = buildFlowsContextIndex([]);
    const exits = buildExitCrossbar(bundle, contextIndex);
    const probeHtml = renderToStaticMarkup(createElement(MemoryRouter, null,
      createElement(TooltipProvider, null, createElement(Root, { open: true }, createElement(VerdictProbeBar, {
        id: 102,
        devices: [],
        policyVersion: "1:100:100",
        staleCatalog: { flows: true, dns: false },
        onRetryCatalog: () => {},
        push: () => {},
        highlight: () => {},
        reset: () => {},
        context: {
          references: routeReferences(bundle.lanes, new Map([[0, "Default"], [102, "Media Stream"]])),
          lanes: bundle.lanes, names: new Map([[0, "Default"]]), graph: buildRedirectGraph(bundle.lanes),
          dnsRead: "ready", dnsStatusUnavailable: false, exits: new Map(exits.map((exit) => [exit.exitKey, exit])),
          defaultExits: exits.filter((exit) => exit.isDefaultRoute), routingRead: true, shapersRead: true,
        },
      }))),
    ));
    assert.match(probeHtml, /data-slot="verdict-catalog-stale"/);
    assert.match(probeHtml, /data-action="retry-flows-catalog"/);
  } finally {
    await server.close();
  }
});
