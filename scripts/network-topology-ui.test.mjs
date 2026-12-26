import fs from "node:fs";
import assert from "node:assert/strict";
import { test } from "node:test";
import { parseIpv6ToBigInt } from "../src/lib/domain/policy.ts";
import { buildTopology } from "../src/lib/domain/topology.ts";
import {
  buildIpv6PdMatrix,
  formatBigIntToIpv6,
  ipv6PrefixContains,
  parseIpv6Cidr,
} from "../src/features/network/topology/ipv6-prefix-model.ts";
import {
  buildImpactOverlay,
  buildLogicalFabricLayout,
  buildTopologyKpis,
  formatCoresToCpuMask,
  orderPhysicalPortRoles,
  parseCpuMaskToCores,
  sortPhysicalPorts,
  summarizeCallerPath,
  topologyEdgeKey,
} from "../src/features/network/topology/topology-workbench-model.ts";

const RUNNING = { t: "running" };
const makeStatus = (index, iface_name, opts = {}) => ({
  index,
  iface_name,
  dev_type: opts.dev_type ?? "ethernet",
  dev_kind: opts.dev_kind ?? "unknow",
  carrier: opts.carrier ?? (opts.up ?? true),
  dev_status: { t: (opts.up ?? true) ? "up" : "down" },
  mac: opts.mac ?? `02:00:5e:00:00:${index.toString(16).padStart(2, "0")}`,
  controller_id: opts.controller_id,
  peer_link_id: opts.peer_link_id,
  vlan_id: opts.vlan_id,
});

function buildSampleTopology({ secondBridgeMemberUp = false, caller = { iface_name: "br0", ip: "198.51.100.10", mac: "02:00:5e:99:00:10", source: "dhcp_v4" } } = {}) {
  return buildTopology({
    ifaces: {
      managed: [
        { config: { name: "eth10", zone_type: "lan", enable_in_boot: true }, status: makeStatus(10, "eth10") },
        { config: { name: "eth2", zone_type: "lan", controller_name: "br0", enable_in_boot: true }, status: makeStatus(2, "eth2", { controller_id: 7 }) },
        { config: { name: "eth3", zone_type: "lan", controller_name: "br0", enable_in_boot: false }, status: makeStatus(3, "eth3", { controller_id: 7, up: secondBridgeMemberUp }) },
        { config: { name: "br0", zone_type: "lan", create_dev_type: { t: "bridge" } }, status: makeStatus(7, "br0", { dev_kind: "bridge" }) },
        { config: { name: "eth0", zone_type: "wan", enable_in_boot: true }, status: makeStatus(1, "eth0") },
        { config: { name: "eth0.35", zone_type: "wan", create_dev_type: { t: "vlan", parent_iface_name: "eth0", vlan_id: 35 } }, status: makeStatus(11, "eth0.35", { dev_kind: "vlan", vlan_id: 35, peer_link_id: 1 }) },
        { config: { name: "eth1", zone_type: "wan", enable_in_boot: true }, status: makeStatus(4, "eth1") },
      ],
      unmanaged: [
        { status: makeStatus(8, "eth8", { up: false }) },
        { status: makeStatus(9, "ppp0", { dev_type: "ppp" }) },
      ],
    },
    lan: {
      networks: [
        { id: "home", name: "Core LAN", mode: { t: "interface", iface_name: "br0", create_bridge: true }, update_at: 1 },
        { id: "office", name: "Office", mode: { t: "vlan_filtering", vid: 20 }, update_at: 2 },
        { id: "guest", name: "Guest", mode: { t: "vlan_filtering", vid: 30 }, update_at: 3 },
      ],
      members: [
        { iface_name: "eth10", lan_network_id: "office", tagged: true, update_at: 4 },
        { iface_name: "eth10", lan_network_id: "guest", tagged: false, update_at: 5 },
      ],
    },
    switchStatus: {
      pending: false,
      missing_ifaces: [],
      svis: [{ vid: 20, up: true }, { vid: 30, up: true }],
      ifaces: [{ iface_name: "eth10", ifindex: 10, up: true, routed_vids: [20, 30] }],
    },
    links: [
      {
        id: "fiber",
        name: "Primary Fiber",
        attach_iface_name: "eth0.35",
        session: { kind: { t: "pppd", ppp_iface_name: "ppp0", password: "secret" }, v4: { enable: true, model: { t: "ipcp", default_router: true } }, pd: { enable: true } },
        vlan: { t: "none" },
      },
      {
        id: "backup",
        name: "5G Backup",
        attach_iface_name: "eth1",
        session: { kind: { t: "ethernet" }, v4: { enable: true, model: { t: "dhcp_client" } }, pd: { enable: true } },
        vlan: { t: "single", vid: 100 },
      },
    ],
    statuses: {
      fiber: { state: "running", session: RUNNING, ipv4: RUNNING, pd: RUNNING },
      backup: { state: "running", session: RUNNING, ipv4: RUNNING, pd: RUNNING },
    },
    prefixStatuses: {
      fiber: {
        actual_prefix: { prefix_ip: "2001:db8:100::", prefix_len: 56, preferred_lifetime: 3600, valid_lifetime: 7200, last_update_time: 1000 },
        expected_pd_len: 56,
        meets_expected_pd_len: true,
      },
      backup: {
        actual_prefix: { prefix_ip: "2001:db8:200::", prefix_len: 60, preferred_lifetime: 1800, valid_lifetime: 3600, last_update_time: 1000 },
        expected_pd_len: 56,
        meets_expected_pd_len: false,
      },
    },
    dhcp: { home: RUNNING, office: RUNNING, guest: { t: "stop" } },
    lanIpv6: { home: RUNNING, office: RUNNING, guest: { t: "disabled" } },
    routing: {
      ipv4_wan: [{ owner: { Link: "fiber" }, info: { ifindex: 9, default_route: true, iface_ip: "192.0.2.10" } }],
      ipv6_wan: [],
      ipv4_lan: [{ owner: "br0", info: { iface_name: "br0", iface_ip: "198.51.100.1", prefix: 24 } }],
      ipv6_lan: [
        { key: { iface_name: "br0", subnet: "2001:db8:100::", prefix_len: 64 } },
        { key: { iface_name: "ld_sw.20", subnet: "2001:db8:100:ff::", prefix_len: 64 } },
        { key: { iface_name: "ld_sw.20", subnet: "2001:db8:200:a::", prefix_len: 64 } },
        { key: { iface_name: "ld_sw.30", subnet: "fd00:1234::", prefix_len: 64 } },
      ],
    },
    caller,
  });
}

test("128-bit BigInt IPv6 parsing, canonical RFC 5952 formatting, and exact prefix containment", () => {
  assert.equal(parseIpv6ToBigInt("::"), 0n);
  assert.equal(parseIpv6ToBigInt("::1"), 1n);
  assert.equal(parseIpv6ToBigInt("ffff:ffff:ffff:ffff:ffff:ffff:ffff:ffff"), (1n << 128n) - 1n);
  assert.equal(parseIpv6ToBigInt("2001:db8::1::2"), null);
  assert.equal(parseIpv6ToBigInt("2001:db8::zzzz"), null);
  assert.equal(parseIpv6ToBigInt("2001:db8::1%eth0"), null);
  assert.equal(parseIpv6ToBigInt("1:2:3:4:5:6:7:8:9"), null);

  assert.equal(formatBigIntToIpv6(parseIpv6ToBigInt("2001:0db8:0000:0000:0000:0000:0000:0001")), "2001:db8::1");
  assert.equal(formatBigIntToIpv6(0n), "::");

  const p56 = parseIpv6Cidr("2001:db8:100:ab::1/56");
  assert.equal(p56.canonical, "2001:db8:100::/56");
  assert.equal(ipv6PrefixContains("2001:db8:100::/56", "2001:db8:100:ff::/64"), true);
  assert.equal(ipv6PrefixContains("2001:db8:100::/56", "2001:db8:101::/64"), false);
  assert.equal(ipv6PrefixContains("2001:db8:200::/60", "2001:db8:200:f::/64"), true);
  assert.equal(ipv6PrefixContains("2001:db8:200::/60", "2001:db8:200:10::/64"), false);
  assert.equal(ipv6PrefixContains("2001:db8:100::/64", "2001:db8:100::/56"), false);
  assert.equal(parseIpv6Cidr("2001:db8::/129"), null);
});

test("buildIpv6PdMatrix renders /56 as 16x16 (256 cells), /60 as 4x4 (16 cells), flags mismatch, and labels unobserved honestly", () => {
  const topology = buildSampleTopology();
  const report = buildIpv6PdMatrix(topology);

  assert.equal(report.totalActiveDelegations, 2);
  assert.equal(report.mismatchCount, 1);

  const fiber = report.delegations.find((d) => d.wanLinkId === "fiber");
  assert.equal(fiber.layout, "grid-16x16");
  assert.equal(fiber.rows, 16);
  assert.equal(fiber.cols, 16);
  assert.equal(fiber.slots.length, 256);
  assert.equal(fiber.meetsExpectedPdLen, true);
  assert.equal(fiber.observedSlotCount, 2);
  assert.equal(fiber.unobservedSlotCount, 254);
  assert.equal(fiber.slots[0].status, "observed");
  assert.equal(fiber.slots[0].observedLans[0].lanName, "Core LAN");
  assert.equal(fiber.slots[255].status, "observed");
  assert.equal(fiber.slots[255].hexId, "FF");
  assert.equal(fiber.slots[255].cidr, "2001:db8:100:ff::/64");
  assert.equal(fiber.slots[1].status, "unobserved");

  const backup = report.delegations.find((d) => d.wanLinkId === "backup");
  assert.equal(backup.layout, "grid-4x4");
  assert.equal(backup.rows, 4);
  assert.equal(backup.cols, 4);
  assert.equal(backup.slots.length, 16);
  assert.equal(backup.meetsExpectedPdLen, false);
  assert.equal(backup.expectedPdLen, 56);
  assert.equal(backup.slots[10].status, "observed");
  assert.equal(backup.slots[10].hexId, "A");
  assert.equal(backup.slots[0].status, "unobserved");

  // ULA prefix outside both WAN PD delegations is surfaced under unmatchedLanSubnets.
  assert.equal(report.unmatchedLanSubnets.length, 1);
  assert.equal(report.unmatchedLanSubnets[0].cidr, "fd00:1234::/64");
});

test("caller path classification distinguishes critical, high possible bridge members, and unknown caller", () => {
  const criticalSummary = summarizeCallerPath(buildSampleTopology({ secondBridgeMemberUp: false }));
  assert.equal(criticalSummary.status, "critical");
  assert.equal(criticalSummary.hasCriticalNodes, true);
  assert.equal(criticalSummary.hasPossibleMembers, false);
  assert.equal(criticalSummary.nodeLevels.get("iface:eth2"), "critical");
  assert.equal(criticalSummary.nodeLevels.get("iface:br0"), "critical");

  const highSummary = summarizeCallerPath(buildSampleTopology({ secondBridgeMemberUp: true }));
  assert.equal(highSummary.status, "high");
  assert.equal(highSummary.hasPossibleMembers, true);
  assert.equal(highSummary.nodeLevels.get("iface:eth2"), "high");
  assert.equal(highSummary.nodeLevels.get("iface:eth3"), "high");
  assert.equal(highSummary.nodeLevels.get("iface:br0"), "critical");

  const unknownSummary = summarizeCallerPath(buildSampleTopology({ caller: null }));
  assert.equal(unknownSummary.status, "unknown");
  assert.equal(unknownSummary.nodeLevels.size, 0);
});

test("impact overlay dims unaffected nodes and strictly never propagates across Router Core", () => {
  const topology = buildSampleTopology();

  // Disabling critical LAN bridge member eth2 impacts eth2 -> br0 -> lan:home only, never WAN side.
  const lanOverlay = buildImpactOverlay(topology, { kind: "disable", ifaceName: "eth2" });
  assert.equal(lanOverlay.assessment.level, "critical");
  assert.deepEqual(lanOverlay.assessment.affectedServices, ["dhcpv4", "lan-ipv6"]);
  assert.ok(lanOverlay.impactedNodeIds.has("iface:eth2"));
  assert.ok(lanOverlay.impactedNodeIds.has("iface:br0"));
  assert.ok(lanOverlay.impactedNodeIds.has("lan:home"));
  assert.ok(!lanOverlay.impactedNodeIds.has("router-core"));
  assert.ok(!lanOverlay.impactedNodeIds.has("wan:fiber"));
  assert.ok(!lanOverlay.impactedNodeIds.has("iface:eth0"));
  assert.ok(lanOverlay.dimmedNodeIds.has("wan:fiber"));
  assert.ok(lanOverlay.dimmedNodeIds.has("iface:eth0"));
  assert.ok(!lanOverlay.dimmedNodeIds.has("router-core"));

  // Disabling WAN physical port eth0 impacts eth0 -> eth0.35 -> wan:fiber only, never LAN side.
  const wanOverlay = buildImpactOverlay(topology, { kind: "disable", ifaceName: "eth0" });
  assert.ok(wanOverlay.impactedNodeIds.has("iface:eth0"));
  assert.ok(wanOverlay.impactedNodeIds.has("iface:eth0.35"));
  assert.ok(wanOverlay.impactedNodeIds.has("wan:fiber"));
  assert.deepEqual(wanOverlay.assessment.affectedServices, ["wan-link", "ipv6-pd"]);
  assert.ok(!wanOverlay.impactedNodeIds.has("lan:home"));
  assert.ok(!wanOverlay.impactedNodeIds.has("iface:br0"));
  assert.ok(wanOverlay.dimmedNodeIds.has("lan:home"));

  // Removing one LAN from trunk eth10 highlights ONLY that single membership edge, leaving sibling LAN dimmed.
  const memberOverlay = buildImpactOverlay(topology, {
    kind: "remove-from-lan",
    ifaceName: "eth10",
    lanNetworkId: "office",
  });
  assert.ok(memberOverlay.impactedNodeIds.has("iface:eth10"));
  assert.ok(memberOverlay.impactedNodeIds.has("lan:office"));
  assert.ok(!memberOverlay.impactedNodeIds.has("lan:guest"));
  assert.ok(memberOverlay.dimmedNodeIds.has("lan:guest"));
  assert.ok(
    memberOverlay.impactedEdgeKeys.has(
      topologyEdgeKey({ from: "iface:eth10", to: "lan:office", kind: "member-tagged" }),
    ),
  );
  assert.ok(
    !memberOverlay.impactedEdgeKeys.has(
      topologyEdgeKey({ from: "iface:eth10", to: "lan:guest", kind: "member-untagged" }),
    ),
  );
});

test("physical port sorting, multi-role stripe ordering, KPIs, fabric layout, and RPS/XPS CPU masks", () => {
  const topology = buildSampleTopology();
  const sorted = sortPhysicalPorts([...topology.physicalPorts].reverse());
  assert.deepEqual(sorted.map((p) => p.name), ["eth0", "eth1", "eth2", "eth3", "eth8", "eth10"]);
  assert.ok(sorted.every((p) => p.speedMbps === null && p.duplex === null));

  assert.deepEqual(
    orderPhysicalPortRoles(["vlan-parent", "pppoe", "wan"]),
    ["wan", "pppoe", "vlan-parent"],
  );

  const kpis = buildTopologyKpis(topology);
  assert.equal(kpis.managedTotal, 7);
  assert.equal(kpis.managedUp, 6);
  assert.equal(kpis.wanOnline, 2);
  assert.equal(kpis.wanTotal, 2);
  assert.equal(kpis.lanCount, 3);
  assert.equal(kpis.unmanagedCount, 1);
  assert.equal(kpis.pdActiveCount, 2);
  assert.equal(kpis.pdMismatchCount, 1);

  const fabric = buildLogicalFabricLayout(topology);
  // Native single VLAN on backup WAN does NOT invent an OS VLAN node; only eth0.35 appears in wan-vlan.
  const wanVlanCol = fabric.rightColumns.find((c) => c.role === "wan-vlan");
  assert.deepEqual(wanVlanCol.nodes.map((n) => n.name), ["eth0.35"]);

  // CPU mask parsing & formatting for <=32 cores and >32 cores.
  assert.deepEqual([...parseCpuMaskToCores("f")], [0, 1, 2, 3]);
  assert.deepEqual([...parseCpuMaskToCores("0x05")], [0, 2]);
  assert.equal(formatCoresToCpuMask(new Set([0, 2])), "5");
  assert.equal(formatCoresToCpuMask(new Set()), "0");
  assert.equal(formatCoresToCpuMask(new Set([0, 32])), "1,00000001");
  assert.deepEqual([...parseCpuMaskToCores("1,00000001")], [0, 32]);
});


test("the desktop topology inspector uses an inline landmark and holds the modal sheet for narrow screens", () => {
  const inspector = fs.readFileSync(new URL("../src/features/network/topology/TopologyInspectorDrawer.tsx", import.meta.url), "utf8");
  const workbench = fs.readFileSync(new URL("../src/features/network/topology/TopologyWorkbench.tsx", import.meta.url), "utf8");
  const desktop = inspector.slice(inspector.indexOf("if (docked)"), inspector.indexOf('<ResponsiveDrawer variant="sheet"'));
  assert.match(desktop, /<aside data-slot="topology-docked-inspector"/);
  assert.doesNotMatch(desktop, /glass-veil|glass-surface|backdrop|Dialog|Drawer/);
  assert.match(inspector, /useMediaQuery\("\(min-width: 64rem\)"\)/);
  assert.match(workbench, /grid-cols-\[minmax\(0,1fr\)_384px\]/);
  assert.match(workbench, /<RiskConfirmDialog/);
});
