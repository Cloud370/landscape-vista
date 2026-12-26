import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { environmentManager, QueryClient, QueryObserver } from "@tanstack/react-query";
import {
  createOverviewSamples, OVERVIEW_POLL_MS, overviewPollInterval, SESSION_RING_CAPACITY,
} from "../../src/lib/api/overview-samples.ts";
import { mapLiveOverview } from "../../src/lib/domain/overview-live.ts";
import { overviewDevicePath } from "../../src/features/overview/device-link.ts";
import { measureTopologyRows, selectTopologyRows } from "../../src/features/overview/topology-strip-model.ts";
import { selectTrafficView, summarizeRouteDistribution, summarizeTrafficStats, summarizeWanLinkCounts } from "../../src/lib/domain/overview.ts";
import { dnsBreakdown, mapDnsMetrics } from "../../src/lib/domain/telemetry.ts";
import {
  buildWatershedModel,
  computeWatershedGeometry,
  formatContainerDisplayNames,
  middleEllipsis,
  resolveRouteExits,
  sortDevicesByRouteBarycenter,
  stripCommonContainerPrefix,
  stripLanSuffix,
} from "../../src/lib/domain/watershed.ts";

const running = { t: "running" };
const stopped = { t: "stop" };
const at = Date.UTC(2026, 0, 1);
const stat = (ifindex, ingress_bps, egress_bps) => ({ ifindex, stats: { ingress_bps, egress_bps } });
const connection = (src_ip, flow_id, l4_proto, ingress_bps, egress_bps) =>
  ({ src_ip, flow_id, l4_proto, ingress_bps, egress_bps });

test("Overview caps 20 interfaces and prioritizes faults before traffic", () => {
  const wans = Array.from({ length: 10 }, (_, i) => ({
    id: `wan-${i}`,
    state: i === 8 ? "offline" : i === 9 ? "degraded" : "online",
    role: i === 0 ? "primary" : "secondary",
    downloadBps: i === 6 ? 1_000_000 : 0,
    uploadBps: i === 7 ? 2_000_000 : 0,
  }));
  const lans = Array.from({ length: 10 }, (_, i) => ({
    ifaceName: `lan-${i}`,
    dhcp: i === 9 ? "stopped" : "running",
    online: 0,
    downloadBps: i >= 6 && i < 9 ? i * 10_000 : 0,
    uploadBps: 0,
  }));

  const desktop = selectTopologyRows(wans, lans, false);
  assert.deepEqual(desktop.visibleWans.map(({ id }) => id), ["wan-8", "wan-9", "wan-7", "wan-6"]);
  assert.deepEqual(desktop.visibleLans.map(({ ifaceName }) => ifaceName), ["lan-9", "lan-8", "lan-7", "lan-6"]);
  assert.equal(desktop.hiddenCount, 12);
  assert.equal(desktop.wans.length + desktop.lans.length, 20);
  assert.equal(measureTopologyRows(Math.max(desktop.visibleWans.length, desktop.visibleLans.length)), 240);

  const mobile = selectTopologyRows(wans, lans, true);
  assert.deepEqual(mobile.visibleWans.map(({ id }) => id), ["wan-8", "wan-9"]);
  assert.deepEqual(mobile.visibleLans.map(({ ifaceName }) => ifaceName), ["lan-9", "lan-8"]);
  assert.equal(mobile.hiddenCount, 16);
  assert.equal(measureTopologyRows(mobile.visibleWans.length) + measureTopologyRows(mobile.visibleLans.length), 232);
});

test("Overview device links use the enrolled ID or the exact observation ID", () => {
  assert.equal(overviewDevicePath({ deviceId: "dev-1", entryId: "obs-1" }), "/devices?device=dev-1");
  assert.equal(overviewDevicePath({ deviceId: null, entryId: "obs:1+2" }), "/devices?device=obs%3A1%2B2");
});

function payload() {
  return {
    system: {
      cpus: [{ brand: " CPU ", usage: 10.6, frequency: 1200 }, { brand: "CPU", usage: 30, frequency: null }],
      global_cpu_info: 20.3, global_cpu_temp: null, uptime: 7300, load_avg: { one: 1, five: 2, fifteen: 3 },
      mem: { total_mem: 4096, used_mem: 1024, total_swap: 0, used_swap: 0 },
    },
    links: [{
      id: "uplink", name: "Office", attach_iface_name: "eth0",
      session: {
        kind: { t: "pppd", ppp_iface_name: "ppp1", password: "fixture-only" },
        v4: { enable: true, model: { t: "ipcp", default_router: true } }, pd: { enable: true },
      },
      health_check: { enable: true }, mss: { enable: true, clamp_size: 1452 }, nat: { enable: true },
    }],
    statuses: { uplink: {
      state: "running", session: running, ipv4: running, pd: running, nat4: running, nat6: stopped,
      firewall: stopped, mss: running, health_check: running, health_check_v6: stopped,
    } },
    runtimes: { uplink: {
      health_check: { running: { state: "healthy", rtt_ewma_ms: 12.5, probes: [{ target: "192.0.2.1", rtt_ms: 12 }] } },
      health_check_v6: "stopped",
      v4: { t: "pppd", online: { local_ip: "192.0.2.2" } },
      pd: { renewing: { prefix_ip: "2001:db8:1::", prefix_len: 56 } },
    } },
    routing: {
      ipv4_wan: [
        { owner: { Netns: "uplink" }, info: { ifindex: 9, iface_ip: "192.0.2.100" } },
        { owner: { Link: "uplink" }, info: { ifindex: 7, default_route: true, iface_ip: "192.0.2.2" }, health: "healthy" },
      ], ipv6_wan: [],
    },
    ifaces: {
      managed: [
        { config: { name: "eth0", zone_type: "wan" }, status: { iface_name: "eth0", index: 1 } },
        { config: { name: "br0", zone_type: "lan" }, status: { iface_name: "br0", index: 2 } },
      ],
      unmanaged: [{ status: { iface_name: "ppp1", index: 7 } }],
    },
    networks: [{ id: "lan-id", iface_name: "br0" }], dhcp: { "lan-id": running },
    devices: [
      { entry_id: "a", display_name: "Desk", device_id: "bound", iface_name: "br0", online: true,
        ipv4: { ip: "192.0.2.3" }, ipv6_addrs: [{ ip: "2001:db8::a" }, { ip: "2001:db8::b" }] },
      { entry_id: "b", hostname: "Phone", online: true, ipv4: { ip: "192.0.2.4" }, ipv6_addrs: [] },
      { entry_id: "c", online: false, ipv4: { ip: "192.0.2.5" }, ipv6_addrs: [] },
    ],
    metricStatus: running,
    metricConfig: { connect: { enabled: true }, dns: { enabled: true } },
    ifaceStats: [stat(1, 99, 99), stat(7, 5_000_000, 125_000), stat(2, 100, 50)],
    connections: [
      connection("192.0.2.3", 101, 6, 800, 40), connection("2001:db8::b", 0, 17, 10, 50),
      connection("192.0.2.4", 0, 6, 80, 20), connection("192.0.2.5", 0, 1, 201, 52),
    ],
    flows: [{ enable: true, flow_id: 101, name: "Work" }, { enable: false, flow_id: 102 }],
    rules: [{ enable: true }, { enable: false }],
    dnsStatus: { phase: "running" },
    dnsSummary: {
      total_queries: 600, total_effective_queries: 500, cache_hit_count: 250,
      filter_count: 60, block_count: 30, error_count: 10, nxdomain_count: 5,
      avg_duration_ms: 7, p50_duration_ms: 4, p95_duration_ms: 15, p99_duration_ms: 18,
    },
  };
}

test("0.29.x joins link UUIDs, PPP interface indices, LAN network IDs and router vitals", () => {
  const snapshot = mapLiveOverview(payload(), at);
  assert.equal(snapshot.needsInitialSetup, false);
  assert.equal("scenarioId" in snapshot, false);
  assert.ok(!JSON.stringify(snapshot).includes("fixture-only"));
  assert.equal(snapshot.totalDownloadBps, 5_000_000);
  assert.equal(snapshot.totalUploadBps, 125_000);
  assert.equal(snapshot.primaryLatencyMs, 12.5);
  const [wan] = snapshot.wanLinks;
  assert.equal(wan.ifaceName, "ppp1");
  assert.deepEqual(wan.session, { kind: "PPPoE", physicalIface: "eth0" });
  assert.equal(wan.state, "online");
  assert.equal(wan.ipv4, "192.0.2.2");
  assert.equal(wan.ipv6Prefix, "2001:db8:1::/56");
  assert.equal(wan.services.nat, "running");
  assert.equal(wan.services.mssValue, 1452);
  assert.equal(wan.services.firewall, "disabled");
  assert.equal(wan.packetLossPct, null);
  assert.equal(wan.lastProbeSecondsAgo, null);
  assert.deepEqual(snapshot.lan, {
    online: 2, discovered: 3, bound: 1, unassignedOnline: 1, unassignedCount: 2, ports: [
      { ifaceName: "br0", dhcp: "running", online: 1, discovered: 1, downloadBps: 100, uploadBps: 50 },
    ],
  });
  const { vitals, kpis } = snapshot;
  assert.deepEqual([vitals.cpuPct, vitals.memoryPct, vitals.temperatureC, vitals.uptimeHours], [20, 25, null, 2]);
  assert.deepEqual(vitals.hardware.coreFrequencyMHz, [1200, null]);
  assert.equal(vitals.dnsStatus, "running");
  assert.deepEqual([kpis.dns.cacheHitPct, kpis.dns.qps, kpis.dns.p95Ms], [50, 2, 15]);
  assert.deepEqual([kpis.tcpConnections, kpis.udpConnections, kpis.otherConnections], [2, 1, 1]);
  assert.deepEqual([kpis.activeFlowsCount, kpis.matchedRulesCount], [1, 1]);
});

test("live IPv4 and IPv6 rates count once per online device and split across observed flows", () => {
  const input = payload();
  input.flows[0].flow_targets = [{ target: { t: "netns", container_name: "xray" } }];
  const reading = mapLiveOverview(input, at);
  assert.deepEqual(reading.topDevices.map((d) => [d.name, d.downloadBps, d.uploadBps, d.sharePct]), [
    ["Desk", 810, 90, 90], ["Phone", 80, 20, 10],
  ]);
  assert.deepEqual(reading.topDevices[0].routeShares, [
    { flowId: 101, routeLabel: "Work", downloadBps: 800, uploadBps: 40, connectCount: 1 },
    { flowId: 0, isDefault: true, routeLabel: "", downloadBps: 10, uploadBps: 50, connectCount: 1 },
  ]);
  assert.deepEqual(reading.topDevices[1].routeShares, [
    { flowId: 0, isDefault: true, routeLabel: "", downloadBps: 80, uploadBps: 20, connectCount: 1 },
  ]);
  assert.deepEqual(summarizeRouteDistribution(reading).map((r) =>
    [r.flowId, r.routeLabel, r.deviceCount, r.totalBps, r.sharePct]), [
    [101, "Work", 1, 840, 84], [0, "", 2, 160, 16],
  ]);
  // Live routes retain config order (default flow 0 first, then ascending flow_id)
  assert.deepEqual(reading.routes?.map((r) => [r.flowId, r.isDefault, r.routeLabel]), [
    [0, true, ""],
    [101, false, "Work"],
  ]);
  const workRoute = reading.routes?.find((r) => r.flowId === 101);
  assert.deepEqual(workRoute?.exits, [{ kind: "netns", id: "xray" }]);
});

test("0.29.x aggregates LAN speeds from srcIpStats when ifaceStats lacks LAN counters, and stays null when metrics off", () => {
  const input = payload();
  // Remove br0 (ifindex 2) from ifaceStats so LAN has no direct ifaceStats reading.
  input.ifaceStats = [stat(1, 99, 99), stat(7, 5_000_000, 125_000)];
  input.srcIpStats = [
    { ip: "192.0.2.3", stats: { ingress_bps: 3_000_000, egress_bps: 500_000, active_conns: 4 } },
    { ip: "2001:db8::a", stats: { ingress_bps: 400_000, egress_bps: 100_000, active_conns: 1 } },
    // Offline device IP must be ignored by onlineAddressOwners
    { ip: "192.0.2.5", stats: { ingress_bps: 999_999, egress_bps: 999_999, active_conns: 1 } },
  ];
  const reading = mapLiveOverview(input, at);
  assert.equal(reading.lan.ports.length, 1);
  assert.equal(reading.lan.ports[0].ifaceName, "br0");
  assert.equal(reading.lan.ports[0].downloadBps, 3_400_000);
  assert.equal(reading.lan.ports[0].uploadBps, 600_000);

  // When metrics are disabled or srcIpStats is absent, LAN rates honestly remain null.
  const withoutSrc = mapLiveOverview({ ...input, srcIpStats: null }, at);
  assert.equal(withoutSrc.lan.ports[0].downloadBps, null);
  assert.equal(withoutSrc.lan.ports[0].uploadBps, null);

  const metricsDisabled = mapLiveOverview({ ...input, metricConfig: { connect: { enabled: false } } }, at);
  assert.equal(metricsDisabled.lan.ports[0].downloadBps, null);
  assert.equal(metricsDisabled.lan.ports[0].uploadBps, null);
});

test("enrolledDevices joins offline bindings back to real LAN ports without fabricating unknown ports", () => {
  const input = payload();
  input.devices = [
    { entry_id: "a", display_name: "Desk", device_id: "bound-1", iface_name: "br0", online: true,
      ipv4: { ip: "192.0.2.3" }, ipv6_addrs: [] },
    // Offline enrolled device with missing iface_name matched by device_id
    { entry_id: "b", device_id: "bound-2", online: false, mac: "aa:bb:cc:dd:ee:02",
      ipv4: { ip: "192.0.2.4" }, ipv6_addrs: [] },
    // Offline enrolled device with missing iface_name and device_id matched by MAC
    { entry_id: "c", online: false, mac: "AA-BB-CC-DD-EE-03",
      ipv4: { ip: "192.0.2.5" }, ipv6_addrs: [] },
    // Truly unassigned online device (never gets a fake port in lan.ports)
    { entry_id: "d", online: true, ipv4: { ip: "192.0.2.6" }, ipv6_addrs: [] },
  ];
  input.enrolledDevices = [
    { id: "bound-2", name: "Printer", mac: "aa:bb:cc:dd:ee:02", lan_network_id: "lan-id", tag_ids: [] },
    { id: "bound-3", name: "NAS", fake_name: "AliasNAS", mac: "aa:bb:cc:dd:ee:03", lan_network_id: "lan-id", tag_ids: [] },
  ];
  const reading = mapLiveOverview(input, at);
  assert.equal(reading.lan.ports.length, 1);
  assert.equal(reading.lan.ports[0].ifaceName, "br0");
  assert.equal(reading.lan.ports[0].online, 1);
  assert.equal(reading.lan.ports[0].discovered, 3);
  assert.equal(reading.lan.bound, 3);
  assert.equal(reading.lan.unassignedCount, 1);
  assert.equal(reading.lan.unassignedOnline, 1);
  assert.ok(reading.lan.ports.every((p) => p.ifaceName !== null));
});

test("config-driven flows keep ascending order with idle 0 bps entries and never format default flow as #0", () => {
  const input = payload();
  input.flows = [
    { enable: true, flow_id: 200, name: "Streaming", flow_targets: [{ target: { t: "netns", container_name: "hk" } }] },
    { enable: true, flow_id: 50, name: "Work", flow_targets: [{ target: { t: "interface", link_id: "uplink" } }] },
    { enable: false, flow_id: 10, name: "Disabled" },
  ];
  input.connections = [];
  const reading = mapLiveOverview(input, at);
  assert.deepEqual(reading.routes?.map((r) => [r.flowId, r.isDefault, r.routeLabel, r.downloadBps, r.uploadBps]), [
    [0, true, "", 0, 0],
    [50, false, "Work", 0, 0],
    [200, false, "Streaming", 0, 0],
  ]);
  assert.equal(reading.events, null);
});

test("device name priority follows display_name > fake_name > hostname > bare IP (isUnnamed) and srcIpStats backs up initial 0-bps connections", () => {
  const input = payload();
  input.devices = [
    { entry_id: "d1", display_name: "DisplayWins", hostname: "Host", device_id: "e1", iface_name: "br0", online: true,
      ipv4: { ip: "192.0.2.10" }, ipv6_addrs: [] },
    { entry_id: "d2", hostname: "HostLoses", device_id: "e2", iface_name: "br0", online: true,
      ipv4: { ip: "192.0.2.11" }, ipv6_addrs: [] },
    { entry_id: "d3", hostname: "HostWins", iface_name: "br0", online: true,
      ipv4: { ip: "192.0.2.12" }, ipv6_addrs: [] },
    { entry_id: "d4", iface_name: "br0", online: true,
      ipv4: { ip: "192.0.2.13" }, ipv6_addrs: [] },
  ];
  input.enrolledDevices = [
    { id: "e1", name: "DisplayWins", fake_name: "FakeLoses", mac: "02:00:00:00:00:01", tag_ids: [] },
    { id: "e2", name: "", fake_name: "FakeWins", mac: "02:00:00:00:00:02", tag_ids: [] },
  ];
  // First-frame connections report 0 bps delta, while srcIpStats already has live speeds.
  input.connections = [
    connection("192.0.2.10", 0, 6, 0, 0),
    connection("192.0.2.13", 0, 6, 0, 0),
  ];
  input.srcIpStats = [
    { ip: "192.0.2.10", stats: { ingress_bps: 400_000, egress_bps: 100_000, active_conns: 2 } },
    { ip: "192.0.2.11", stats: { ingress_bps: 300_000, egress_bps: 50_000, active_conns: 1 } },
    { ip: "192.0.2.12", stats: { ingress_bps: 200_000, egress_bps: 20_000, active_conns: 1 } },
    { ip: "192.0.2.13", stats: { ingress_bps: 100_000, egress_bps: 10_000, active_conns: 1 } },
  ];
  const reading = mapLiveOverview(input, at);
  assert.deepEqual(reading.topDevices.map((d) => [d.name, d.isUnnamed, d.downloadBps]), [
    ["DisplayWins", false, 400_000],
    ["FakeWins", false, 300_000],
    ["HostWins", false, 200_000],
    ["192.0.2.13", true, 100_000],
  ]);
});

test("sessionStorage ring buffer caps at 60 numeric points, isolates by sessionId, handles clock rollback, stores no secrets, and clears on sign-out", () => {
  const store = new Map();
  const storage = {
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => { store.set(k, String(v)); },
    removeItem: (k) => { store.delete(k); },
  };
  const base = mapLiveOverview(payload(), at);
  const ring1 = createOverviewSamples(1, { storage, sessionId: "sess-a" });
  for (let i = 0; i < 75; i++) {
    ring1.record(1, {
      ...base,
      updatedAtIso: new Date(at + i * 5_000).toISOString(),
      totalDownloadBps: (i + 1) * 1_000_000,
    });
  }

  const serialized = Array.from(store.values())[0];
  assert.ok(serialized);
  const parsed = JSON.parse(serialized);
  assert.equal(parsed.sessionId, "sess-a");
  assert.equal(parsed.samples.length, SESSION_RING_CAPACITY);
  // Ensure no IPs, device names, or credentials ever leak into sessionStorage
  assert.ok(!serialized.includes("192.0.2"));
  assert.ok(!serialized.includes("Desk"));
  assert.ok(!serialized.includes("Phone"));
  assert.ok(!serialized.includes("fixture-only"));

  // Simulated reload in the SAME session hydrates 60 points immediately
  const ring2 = createOverviewSamples(0, { storage, sessionId: "sess-a" });
  ring2.syncGeneration(1, "sess-a");
  const afterReload = ring2.record(1, {
    ...base,
    updatedAtIso: new Date(at + 75 * 5_000).toISOString(),
    totalDownloadBps: 76_000_000,
  });
  assert.equal(afterReload.seriesByRange.sample.all.length, SESSION_RING_CAPACITY + 1);
  assert.equal(afterReload.seriesByRange.sample.all[0].downloadMbps, 16);
  assert.equal(afterReload.seriesByRange.sample.all.at(-1).downloadMbps, 76);

  // Different sessionId rejects stale ring from session A instead of contaminating session B
  const ringOtherSession = createOverviewSamples(0, { storage, sessionId: "sess-b" });
  ringOtherSession.syncGeneration(1, "sess-b");
  const freshB = ringOtherSession.record(1, {
    ...base,
    updatedAtIso: new Date(at + 76 * 5_000).toISOString(),
    totalDownloadBps: 10_000_000,
  });
  assert.equal(freshB.seriesByRange.sample.all.length, 1);

  // Client clock rollback resets future points so history.minutes never goes negative
  const afterRollback = ring2.record(1, {
    ...base,
    updatedAtIso: new Date(at - 60_000).toISOString(),
    totalDownloadBps: 5_000_000,
  });
  assert.equal(afterRollback.seriesByRange.sample.all.length, 1);
  assert.equal(afterRollback.vitals.history, undefined);
  const afterSecond = ring2.record(1, {
    ...base,
    updatedAtIso: new Date(at - 55_000).toISOString(),
    totalDownloadBps: 6_000_000,
  });
  assert.ok((afterSecond.vitals.history?.minutes ?? -1) >= 0);

  // Sign-out / account switch immediately clears sessionStorage
  ring2.reset(2, null);
  assert.equal(store.size, 0);
});

test("zero-weight flow targets are excluded, unassigned LAN srcIpStats prevents fake 0 bps, and srcIpStats-only fallback stays unattributed", () => {
  const input = payload();
  input.flows = [
    {
      enable: true,
      flow_id: 101,
      name: "Multi",
      flow_targets: [
        { weight: 0, target: { t: "netns", container_name: "disabled-node" } },
        { weight: 2, target: { t: "netns", container_name: "active-a" } },
        { target: { t: "interface", link_id: "uplink" } },
      ],
    },
    {
      enable: true,
      flow_id: 102,
      name: "AllZero",
      flow_targets: [
        { weight: 0, target: { t: "netns", container_name: "only-zero" } },
      ],
    },
  ];
  // Add a second LAN port lacking direct ifaceStats and an unassigned online IP with active srcIpStats.
  input.ifaces.managed.push({ config: { name: "br1", zone_type: "lan" }, status: { iface_name: "br1", index: 4 } });
  input.networks.push({ id: "lan-2", iface_name: "br1" });
  input.ifaceStats = [stat(1, 99, 99), stat(7, 5_000_000, 125_000)];
  input.connections = null;
  input.srcIpStats = [
    // Device "a" is on br0
    { ip: "192.0.2.3", stats: { ingress_bps: 2_000_000, egress_bps: 300_000, active_conns: 2 } },
    // Device "b" is online with NO iface_name (unassigned)
    { ip: "192.0.2.4", stats: { ingress_bps: 1_500_000, egress_bps: 100_000, active_conns: 1 } },
  ];

  const reading = mapLiveOverview(input, at);
  // Zero-weight targets excluded; omitted weight defaults to active
  const multi = reading.routes?.find((r) => r.flowId === 101);
  assert.deepEqual(multi?.exits, [
    { kind: "netns", id: "active-a" },
    { kind: "interface", id: "uplink" },
  ]);
  const allZero = reading.routes?.find((r) => r.flowId === 102);
  assert.equal(allZero?.blocked, true);
  assert.deepEqual(allZero?.exits, []);

  // br0 gets attributed traffic from device "a", while br1 stays null (not fake 0 bps) due to unassigned active traffic
  const br0 = reading.lan.ports.find((p) => p.ifaceName === "br0");
  const br1 = reading.lan.ports.find((p) => p.ifaceName === "br1");
  assert.equal(br0?.downloadBps, 2_000_000);
  assert.equal(br1?.downloadBps, null);
  assert.equal(br1?.uploadBps, null);

  // When connections=null and srcIpStats supplies live speeds, devices & routes mark traffic as unattributed (NOT flow 0)
  assert.equal(reading.topDevices.length, 2);
  assert.ok(reading.topDevices.every((d) => d.routeShares?.[0]?.isUnattributed === true && d.routeShares?.[0]?.flowId === undefined));
  const defaultRoute = reading.routes?.find((r) => r.flowId === 0);
  assert.equal(defaultRoute?.downloadBps, 0);
  const unattributedRoute = reading.routes?.find((r) => r.isUnattributed);
  assert.ok(unattributedRoute);
  assert.equal(unattributedRoute.downloadBps, 3_500_000);
});

test("watershed model preserves independent WAN rates, merges overflow/residual devices, and handles empty/off states", () => {
  const input = payload();
  input.flows[0].flow_targets = [{ target: { t: "netns", container_name: "xray" } }];
  const liveSnapshot = { ...mapLiveOverview(input, at), seriesByRange: { sample: { all: [], byWan: {} } } };
  const liveModel = buildWatershedModel(liveSnapshot);
  assert.equal(liveModel.mode, "active");
  assert.equal(liveModel.devices.length, 2);
  assert.equal(liveModel.ribbons.length, 3);
  assert.ok(liveModel.exits.some((exit) => exit.kind === "container" && exit.containerName === "xray"));
  const wanExit = liveModel.exits.find((exit) => exit.kind === "wan");
  assert.equal(wanExit?.downloadBps, 5_000_000);
  assert.equal(wanExit?.uploadBps, 125_000);

  const geo = computeWatershedGeometry(liveModel);
  assert.equal(geo.ribbons.length, 3);
  for (const r of geo.ribbons) {
    assert.ok(r.thickness >= 2);
    assert.ok(r.srcY1 > r.srcY0 && r.dstY1 > r.dstY0);
  }
  const orderedDevices = liveModel.devices.map((d) => geo.deviceSlots.get(d.id));
  for (let i = 1; i < orderedDevices.length; i++) {
    assert.ok(orderedDevices[i - 1].y + orderedDevices[i - 1].h <= orderedDevices[i].y);
  }
  assert.ok(geo.height >= 176);

  // Capture-style residual devices + independent WAN rates + fallback default exit
  const sampleLike = {
    ...liveSnapshot,
    routes: undefined,
    capture: {
      minutes: 5, version: "0.26.3", idleLinks: 1, netns: 3, interfaces: 2, blocked: 1, dnsRules: 18,
      routes: [{ routeLabel: "Flow 03", deviceCount: 4, downloadBps: 1200, uploadBps: 800 }],
    },
    topDevices: [
      { ...liveSnapshot.topDevices[0], routeLabel: "Flow 03", routeShares: undefined, downloadBps: 900, uploadBps: 600 },
      { ...liveSnapshot.topDevices[1], routeLabel: "Flow 03", routeShares: undefined, downloadBps: 200, uploadBps: 100 },
    ],
  };
  const sampleModel = buildWatershedModel(sampleLike);
  assert.equal(sampleModel.devices.length, 3);
  assert.equal(sampleModel.devices[2].kind, "other");
  assert.equal(sampleModel.devices[2].otherCount, 2);
  assert.equal(sampleModel.devices[2].totalBps, 200);
  assert.equal(sampleModel.routes[0].totalBps, 2000);
  assert.ok(sampleModel.exits.some((exit) => exit.kind === "default"));
  assert.equal(sampleModel.exits.find((exit) => exit.kind === "wan")?.downloadBps, 5_000_000);

  // Zero-traffic and metrics-off produce zero ribbons while retaining WAN exits
  const zeroModel = buildWatershedModel({ ...liveSnapshot, topDevices: [], routes: [] });
  assert.equal(zeroModel.mode, "zero");
  assert.equal(zeroModel.ribbons.length, 0);
  assert.equal(zeroModel.exits.length, 1);

  const metricsOffModel = buildWatershedModel({
    ...liveSnapshot, topDevices: [], routes: [],
    kpis: { ...liveSnapshot.kpis, tcpConnections: null, udpConnections: null },
  });
  assert.equal(metricsOffModel.mode, "metricsOff");
  assert.equal(metricsOffModel.ribbons.length, 0);
  assert.equal(metricsOffModel.exits.length, 1);
});

test("watershed pure helpers strip .lan suffixes, deduplicate container prefixes, and middle-truncate long names", () => {
  assert.equal(stripLanSuffix("DESKTOP-7K9P2Q1.lan"), "DESKTOP-7K9P2Q1");
  assert.equal(stripLanSuffix("printer.LAN"), "printer");
  assert.equal(stripLanSuffix("MacBook Pro"), "MacBook Pro");
  assert.equal(stripLanSuffix(".lan"), ".lan");

  const stripped = stripCommonContainerPrefix([
    "landscape-proxy-hk-01",
    "landscape-proxy-jp-02",
    "landscape-proxy-sg-03",
  ]);
  assert.equal(stripped.get("landscape-proxy-hk-01"), "hk-01");
  assert.equal(stripped.get("landscape-proxy-jp-02"), "jp-02");
  assert.equal(stripped.get("landscape-proxy-sg-03"), "sg-03");

  // Short prefixes that would leave bare numbers remain intact
  const kept = stripCommonContainerPrefix(["mi-01", "mi-02"]);
  assert.equal(kept.get("mi-01"), "mi-01");
  assert.equal(kept.get("mi-02"), "mi-02");

  // Middle ellipsis preserves head and tail context without em-dash
  const longName = "landscape-singbox-edge-hk-01";
  const shortened = middleEllipsis(longName, 17);
  assert.equal(shortened.length, 17);
  assert.ok(shortened.startsWith("landscape-"));
  assert.ok(shortened.endsWith("-hk-01"));
  assert.ok(shortened.includes("\u2026"));

  const singleFormatted = formatContainerDisplayNames([longName], 17);
  assert.equal(singleFormatted.get(longName), shortened);
});

test("watershed barycenter sorting reduces crossings, folds >6 flows into slate remainder, and folds >2 idle exits", () => {
  // Barycenter ordering: routes ordered [R0, R1, R2]; devices initially inverted so ribbons would cross.
  const sorted = sortDevicesByRouteBarycenter(
    [
      { id: "d-bottom", kind: "desktop", totalBps: 500 },
      { id: "d-other", kind: "other", totalBps: 900 },
      { id: "d-top", kind: "laptop", totalBps: 400 },
      { id: "d-mid", kind: "phone", totalBps: 300 },
    ],
    [{ id: "r0" }, { id: "r1" }, { id: "r2" }],
    [
      { deviceId: "d-bottom", routeId: "r2", totalBps: 500 },
      { deviceId: "d-top", routeId: "r0", totalBps: 400 },
      { deviceId: "d-mid", routeId: "r1", totalBps: 300 },
      { deviceId: "d-other", routeId: "r0", totalBps: 900 },
    ],
  );
  assert.deepEqual(sorted.map((d) => d.id), ["d-top", "d-mid", "d-bottom", "d-other"]);

  // Build snapshot with 7 active flows + 3 idle WAN exits
  const base = mapLiveOverview(payload(), at);
  const baseLink = base.wanLinks[0];
  const makeFlow = (idx, bps) => ({
    flowId: 200 + idx,
    routeLabel: `Flow-${idx}`,
    downloadBps: bps,
    uploadBps: Math.round(bps * 0.2),
    exits: [{ kind: "netns", id: `landscape-edge-node-${idx}` }],
  });
  const manyRoutes = [1, 2, 3, 4, 5, 6, 7].map((idx) => makeFlow(idx, (8 - idx) * 1_000_000));
  const manySnapshot = {
    ...base,
    seriesByRange: { sample: { all: [], byWan: {} } },
    routes: manyRoutes,
    wanLinks: [
      { ...baseLink, id: "wan-idle-1", name: "Idle WAN 1", role: "primary", state: "online" },
      { ...baseLink, id: "wan-idle-2", name: "Idle WAN 2", role: "backup", state: "online" },
      { ...baseLink, id: "wan-idle-3", name: "Idle WAN 3", role: "secondary", state: "online" },
    ],
    topDevices: [
      {
        ...base.topDevices[0],
        entryId: "d1",
        name: "WORKSTATION.lan",
        downloadBps: 28_000_000,
        uploadBps: 5_600_000,
        routeShares: manyRoutes.map((r) => ({
          flowId: r.flowId,
          routeLabel: r.routeLabel,
          downloadBps: r.downloadBps,
          uploadBps: r.uploadBps,
        })),
      },
    ],
  };

  const model = buildWatershedModel(manySnapshot);
  // Device .lan suffix stripped in displayName
  assert.equal(model.devices[0].displayName, "WORKSTATION");
  // >6 flows folded into top 5 + 1 slate "other 2 flows"
  assert.equal(model.routes.length, 6);
  const foldedRoute = model.routes[5];
  assert.equal(foldedRoute.isOtherRoutes, true);
  assert.equal(foldedRoute.otherRoutesCount, 2);
  assert.equal(foldedRoute.colorKey, "slate");
  // Shared container prefix stripped on container exits
  const containerExits = model.exits.filter((e) => e.kind === "container");
  assert.ok(containerExits.every((e) => !e.displayName.startsWith("landscape-edge-")));
  // >2 idle exits collapsed into a single idle-group row at the bottom of exits
  const lastExit = model.exits.at(-1);
  assert.equal(lastExit.kind, "idle-group");
  assert.equal(lastExit.otherCount, 3);
  assert.equal(lastExit.collapsedExits.length, 3);
});

test("no active acquisition requests setup, including idle native PPPoE with PD retained", () => {
  const input = payload();
  const empty = mapLiveOverview({ ...input, links: [], statuses: {} }, at);
  assert.equal(empty.needsInitialSetup, true);
  assert.equal(empty.totalDownloadBps, null);
  input.links[0].session = { kind: { t: "pppoe_native" }, v4: { enable: false }, pd: { enable: true } };
  assert.equal(mapLiveOverview(input, at).needsInitialSetup, true);
  input.links[0].session.kind = { t: "ethernet" };
  assert.equal(mapLiveOverview(input, at).needsInitialSetup, false);
  input.statuses.uplink.state = "failed";
  const failed = mapLiveOverview(input, at);
  assert.equal(failed.needsInitialSetup, false);
  assert.equal(failed.wanLinks[0].state, "offline");
});

test("mixed WAN family health is degraded even when the healthy family has no RTT in this snapshot", () => {
  const input = payload();
  input.runtimes.uplink.health_check.running.probes[0].rtt_ms = null;
  input.runtimes.uplink.health_check_v6 = {
    ...input.runtimes.uplink.health_check,
    running: { ...input.runtimes.uplink.health_check.running, state: "unhealthy", probes: [] },
  };
  const [link] = mapLiveOverview(input, at).wanLinks;
  assert.equal(link.state, "degraded");
  assert.equal(link.latencyMs, null);
});

test("disabled checks ignore stale probe and route data, and a timeout never reuses the previous EWMA", () => {
  const input = payload();
  input.links[0].health_check.enable = false;
  const [link] = mapLiveOverview(input, at).wanLinks;
  assert.equal(link.state, "running");
  assert.equal(link.services.healthCheck, "disabled");
  assert.equal(link.latencyMs, null);
  assert.equal(link.packetLossPct, null);
  input.links[0].health_check.enable = true;
  input.runtimes.uplink.health_check.running.probes[0].rtt_ms = null;
  assert.equal(mapLiveOverview(input, at).wanLinks[0].state, "running");
  assert.equal(mapLiveOverview(input, at).primaryLatencyMs, null);
  input.runtimes.uplink.health_check.running.state = "unhealthy";
  assert.equal(mapLiveOverview(input, at).wanLinks[0].state, "offline");
});

test("WAN link totals distinguish confirmed, running, stale and unconfigured links", () => {
  const [link] = mapLiveOverview(payload(), at).wanLinks;
  assert.equal(link.state, "online");
  const states = ["online", "degraded", "running", "unknown", "stale", "offline", "unconfigured"];
  assert.deepEqual(summarizeWanLinkCounts(states.map((state) => ({ ...link, state }))), {
    online: 1, degraded: 1, running: 1, unknown: 2, offline: 1, configured: 6,
  });
});

test("optional failures and stopped services stay distinct from measured zeros", () => {
  const input = payload();
  const partial = mapLiveOverview({
    ...input, runtimes: {}, routing: null, dhcp: null, ifaceStats: null, connections: null,
    dnsStatus: null, flows: null, rules: null,
  }, at);
  assert.equal(partial.wanLinks[0].state, "running");
  assert.equal(partial.wanLinks[0].downloadBps, null);
  assert.equal(partial.primaryLatencyMs, null);
  assert.equal(partial.lan.ports[0].dhcp, "unknown");
  assert.equal(partial.vitals.dnsStatus, "unknown");
  assert.deepEqual([partial.kpis.tcpConnections, partial.kpis.dns, partial.kpis.activeFlowsCount,
    partial.kpis.matchedRulesCount], [null, null, null, null]);
  const disabled = mapLiveOverview({ ...input, metricStatus: stopped, dnsStatus: { phase: "stopped" } }, at);
  assert.equal(disabled.totalDownloadBps, null);
  assert.equal(disabled.kpis.dns, null);
  assert.equal(disabled.vitals.dnsStatus, "disabled");
  assert.equal(disabled.kpis.udpConnections, null);
  assert.deepEqual(disabled.topDevices, []);
  const dnsOff = mapLiveOverview({ ...input, metricConfig: { dns: { enabled: false } } }, at);
  assert.equal(dnsOff.kpis.dns, null);
  assert.equal(dnsOff.kpis.tcpConnections, 2);
  const connectionsOff = mapLiveOverview({ ...input, metricConfig: { connect: { enabled: false } } }, at);
  assert.equal(connectionsOff.kpis.dns.queries, 600);
  assert.equal(connectionsOff.totalDownloadBps, null);
  assert.equal(connectionsOff.kpis.tcpConnections, null);
  const zero = mapLiveOverview({
    ...input, connections: [], ifaceStats: [stat(7, 0, 0)],
    dnsSummary: { ...input.dnsSummary, total_queries: 0, total_effective_queries: 0, cache_hit_count: 0 },
  }, at);
  assert.equal(zero.kpis.udpConnections, 0);
  assert.equal(zero.totalDownloadBps, 0);
  assert.equal(zero.kpis.dns.queries, 0);
  const unconfirmedZero = mapLiveOverview({
    ...input, metricConfig: null, connections: [], ifaceStats: [stat(7, 0, 0)],
    dnsSummary: { ...input.dnsSummary, total_queries: 0, total_effective_queries: 0, cache_hit_count: 0 },
  }, at);
  assert.equal(unconfirmedZero.kpis.tcpConnections, null);
  assert.equal(unconfirmedZero.totalDownloadBps, null);
  assert.equal(unconfirmedZero.kpis.dns, null);
  const unconfirmedActive = mapLiveOverview({ ...input, metricConfig: null }, at);
  assert.equal(unconfirmedActive.kpis.tcpConnections, 2);
  assert.equal(unconfirmedActive.kpis.dns.queries, 600);
});

test("shared WAN counters are counted once without attributing them to either link", () => {
  const input = payload();
  input.links.push({ ...input.links[0], id: "other" });
  const reading = mapLiveOverview(input, at);
  assert.equal(reading.totalDownloadBps, 5_000_000);
  const snapshot = createOverviewSamples(0).record(0, reading);
  const view = selectTrafficView(snapshot, "15m", "other");
  assert.equal(view.downloadBps, null);
  assert.equal(summarizeTrafficStats(view.series).peakDownloadMbps, null);
});

test("idle secondary WAN omitted from 0.29.x ifaceStats reads 0 bps instead of nulling total throughput", () => {
  const input = payload();
  input.ifaces.managed.push({
    config: { name: "enp5s0", zone_type: "wan" },
    status: { iface_name: "enp5s0", index: 3 },
  });
  input.links.push({
    id: "backup", name: "enp5s0", attach_iface_name: "enp5s0",
    session: { kind: { t: "ethernet" }, v4: { enable: true, model: { t: "static", ip: "198.51.100.2" } } },
    health_check: { enable: false }, nat: { enable: true },
  });
  input.statuses.backup = { state: "running", session: running, ipv4: running };
  // Real 0.29.2 eBPF ifaceStats only contains active ppp1 (index 7); idle enp5s0 (index 3) is omitted.
  input.ifaceStats = [stat(7, 4_950_000, 1_590_000)];
  const reading = mapLiveOverview(input, at);
  const primary = reading.wanLinks.find((l) => l.id === "uplink");
  const backup = reading.wanLinks.find((l) => l.id === "backup");
  assert.equal(primary?.downloadBps, 4_950_000);
  assert.equal(primary?.uploadBps, 1_590_000);
  assert.equal(backup?.downloadBps, 0);
  assert.equal(backup?.uploadBps, 0);
  assert.equal(reading.totalDownloadBps, 4_950_000);
  assert.equal(reading.totalUploadBps, 1_590_000);
});

test("the poll ring bounds history, preserves nulls and rejects completions from an earlier session", () => {
  const ring = createOverviewSamples(1);
  const base = mapLiveOverview(payload(), at);
  const poll = (i, generation = 1) => ring.record(generation, {
    ...base, updatedAtIso: new Date(at + i * 1000).toISOString(),
    totalDownloadBps: i === 199 ? null : i * 1_000_000,
    vitals: { ...base.vitals, cpuPct: i % 100 },
  });
  assert.equal(poll(0).vitals.history, undefined);
  for (let i = 1; i < 200; i++) poll(i);
  ring.reset(1); // token refresh
  const result = poll(200);
  const series = result.seriesByRange.sample;
  assert.equal(series.all.length, 181);
  assert.equal(series.byWan.uplink.length, 181);
  assert.equal(series.all[0].downloadMbps, 20);
  assert.equal(series.all.at(-2).downloadMbps, null);
  assert.equal(series.all.at(-1).downloadMbps, 200);
  assert.equal(series.byWan.uplink.at(-1).uploadMbps, 0.125);
  assert.equal(result.vitals.history.cpuPct[0], 20);
  assert.equal(result.vitals.history.memoryPct.length, 181);
  ring.reset(2); // sign out
  assert.throws(() => poll(201), { name: "AbortError" });
  ring.reset(3); // new sign in
  assert.equal(poll(202, 3).seriesByRange.sample.all.length, 1);
  assert.equal(poll(1103, 3).vitals.history, undefined);

  // An 8-minute pause between two polls inside the 15-minute window inserts a null gap point
  // so Recharts breaks the curve instead of interpolating a fake arc across missing minutes.
  const gapRing = createOverviewSamples(1, { storage: null });
  gapRing.record(1, { ...base, updatedAtIso: new Date(at).toISOString(), totalDownloadBps: 25_000_000 });
  const afterGap = gapRing.record(1, { ...base, updatedAtIso: new Date(at + 8 * 60_000).toISOString(), totalDownloadBps: 3_000_000 });
  assert.equal(afterGap.seriesByRange.sample.all.length, 3);
  assert.equal(afterGap.seriesByRange.sample.all[0].downloadMbps, 25);
  assert.equal(afterGap.seriesByRange.sample.all[1].downloadMbps, null);
  assert.equal(afterGap.seriesByRange.sample.all[2].downloadMbps, 3);
});

test("overview polling stops on error and resumes once a fetch succeeds", async (t) => {
  assert.equal(overviewPollInterval("pending"), OVERVIEW_POLL_MS);
  assert.equal(overviewPollInterval("success"), OVERVIEW_POLL_MS);
  assert.equal(overviewPollInterval("error"), false);

  const prevIsServer = environmentManager.isServer;
  environmentManager.setIsServer(() => false);
  const client = new QueryClient({ defaultOptions: { queries: { networkMode: "always" } } });
  let shouldFail = true;
  let calls = 0;
  const observer = new QueryObserver(client, {
    queryKey: ["overview-poll-test"],
    queryFn: async () => {
      calls++;
      if (shouldFail) throw new Error("router unreachable");
      return calls;
    },
    retry: 0,
    refetchInterval: (query) => overviewPollInterval(query.state.status, 25),
    refetchIntervalInBackground: true,
  });
  const unsubscribe = observer.subscribe(() => {});
  t.after(() => {
    unsubscribe();
    client.clear();
    environmentManager.setIsServer(prevIsServer);
  });

  await new Promise((resolve) => setTimeout(resolve, 110));
  assert.equal(calls, 1);

  shouldFail = false;
  await observer.refetch();
  const afterRecovery = calls;
  await new Promise((resolve) => setTimeout(resolve, 90));
  assert.ok(calls > afterRecovery, `expected polling to resume (${calls} > ${afterRecovery})`);

  shouldFail = true;
  await new Promise((resolve) => setTimeout(resolve, 75));
  const pausedAt = calls;
  await new Promise((resolve) => setTimeout(resolve, 90));
  assert.equal(calls, pausedAt);
});

test("blocked flows (empty or all-zero-weight flow_targets) mark blocked=true with zero exit edges", () => {
  const input = payload();
  input.flows = [
    { enable: true, flow_id: 101, name: "Work", flow_targets: [{ target: { t: "netns", container_name: "xray" } }] },
    { enable: true, flow_id: 205, name: "No Internet", flow_targets: [] },
    { enable: true, flow_id: 206, name: "Zero Weight", flow_targets: [{ weight: 0, target: { t: "interface", link_id: "uplink" } }] },
  ];
  input.connections.push({ src_ip: "192.0.2.4", flow_id: 205, l4_proto: 6, ingress_bps: 1_500, egress_bps: 500 });

  const reading = mapLiveOverview(input, at);
  const blockedRoute = reading.routes.find((r) => r.flowId === 205);
  const zeroWeightRoute = reading.routes.find((r) => r.flowId === 206);
  const normalRoute = reading.routes.find((r) => r.flowId === 101);
  assert.ok(blockedRoute);
  assert.equal(blockedRoute.blocked, true);
  assert.deepEqual(blockedRoute.exits, []);
  assert.ok(zeroWeightRoute);
  assert.equal(zeroWeightRoute.blocked, true);
  assert.deepEqual(zeroWeightRoute.exits, []);
  assert.equal(normalRoute?.blocked, undefined);

  const snapshot = { ...reading, seriesByRange: { sample: { all: [], byWan: {} } } };
  const wanIds = new Set(snapshot.wanLinks.map((w) => w.id));
  assert.deepEqual(resolveRouteExits(blockedRoute, snapshot, wanIds), { targets: [], fallback: false });

  const model = buildWatershedModel(snapshot);
  const wsBlocked = model.routes.find((r) => r.flowId === 205);
  assert.ok(wsBlocked);
  assert.equal(wsBlocked.blocked, true);
  assert.equal(wsBlocked.colorKey, "1");
  assert.deepEqual(wsBlocked.exitIds, []);
  assert.ok(model.exitEdges.every((edge) => edge.routeId !== wsBlocked.id));
  assert.ok(model.exits.every((exit) => exit.id !== "exit:default"));
});

test("DNS breakdown denominator matches total_queries and semantic palette reserves red strictly for errors", () => {
  const dns = mapDnsMetrics({
    total_queries: 1000,
    total_effective_queries: 800,
    cache_hit_count: 320,
    filter_count: 120,
    block_count: 75,
    error_count: 5,
    nxdomain_count: 40,
    avg_duration_ms: 18,
    p50_duration_ms: 9,
    p95_duration_ms: 340,
    p99_duration_ms: 510,
  }, 300);

  assert.equal(dns.cacheHitPct, 40); // 320 / 800 effective queries
  const parts = dnsBreakdown(dns);
  assert.deepEqual(parts, { hits: 320, misses: 480, filtered: 120, blocked: 75, errors: 5 });
  assert.equal(parts.hits + parts.misses + parts.filtered + parts.blocked + parts.errors, dns.queries);

  const css = fs.readFileSync(path.resolve("src/index.css"), "utf8");
  assert.match(css, /--palette-cache:\s*#167342;/);
  assert.match(css, /--palette-dns-miss:\s*#cbd5e1;/);
  assert.match(css, /--palette-dns-filter:\s*#9a5c04;/);
  assert.match(css, /--palette-dns-block:\s*#5d6bc0;/);
  assert.match(css, /--palette-cache:\s*#3bbf78;/);
  assert.match(css, /--palette-dns-miss:\s*#3e4d66;/);
  assert.match(css, /--palette-dns-filter:\s*#e3a23a;/);
  assert.match(css, /--palette-dns-block:\s*#8795e6;/);
});
