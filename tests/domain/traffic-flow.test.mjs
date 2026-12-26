import assert from "node:assert/strict";
import { test } from "node:test";
import { projectTrafficDiagram } from "../../src/features/insights/traffic-diagram-model.ts";
import { mapLiveOverview } from "../../src/lib/domain/overview-live.ts";
import {
  buildHistoricalTrafficFlow,
  createLiveTrafficSmootherState,
  resolveTrafficHistoryAvailability,
  resolveTrafficWindowSelection,
  stepLiveTrafficSmoothing,
} from "../../src/lib/domain/traffic-flow.ts";
import {
  buildWatershedModel,
  centerOutwardOrder,
  computeWatershedGeometry,
  orderRoutesCenterOutward,
} from "../../src/lib/domain/watershed.ts";
import { interceptRouter, loadApi } from "../helpers/sdk-test.mjs";

const running = { t: "running" };
const at = Date.UTC(2026, 11, 25, 10, 0, 0);

function baseSnapshot(overrides = {}) {
  const reading = mapLiveOverview({
    system: {
      cpus: [{ brand: "Ryzen", usage: 18, frequency: 3200 }],
      global_cpu_info: 18,
      global_cpu_temp: 44,
      uptime: 86_400,
      load_avg: { one: 0.4, five: 0.3, fifteen: 0.2 },
      mem: { total_mem: 8_192, used_mem: 2_048, total_swap: 0, used_swap: 0 },
    },
    links: [
      {
        id: "wan-primary",
        name: "Fiber",
        attach_iface_name: "eth0",
        session: {
          kind: { t: "pppd", ppp_iface_name: "ppp1" },
          v4: { enable: true, model: { t: "ipcp", default_router: true } },
          pd: { enable: true },
        },
        health_check: { enable: true },
        nat: { enable: true },
      },
      {
        id: "wan-unconfigured",
        name: "enp1s0",
        attach_iface_name: "enp1s0",
        session: {
          kind: { t: "ethernet" },
          v4: { enable: false },
          pd: { enable: false },
        },
      },
      {
        id: "wan-secondary",
        name: "5G Backup",
        attach_iface_name: "enp5s0",
        session: {
          kind: { t: "ethernet" },
          v4: { enable: true, model: { t: "static", ip: "198.51.100.2" } },
        },
        nat: { enable: true },
      },
    ],
    statuses: {
      "wan-primary": { state: "running", session: running, ipv4: running, pd: running, nat4: running, health_check: running },
      "wan-unconfigured": { state: "idle" },
      "wan-secondary": { state: "running", session: running, ipv4: running, nat4: running },
    },
    runtimes: {
      "wan-primary": {
        health_check: { running: { state: "healthy", rtt_ewma_ms: 8, probes: [{ target: "192.0.2.1", rtt_ms: 8 }] } },
        v4: { t: "pppd", online: { local_ip: "203.0.113.8" } },
      },
    },
    routing: {
      ipv4_wan: [
        { owner: { Link: "wan-primary" }, info: { ifindex: 7, default_route: true, iface_ip: "203.0.113.8" }, health: "healthy" },
        { owner: { Link: "wan-secondary" }, info: { ifindex: 9, default_route: false, iface_ip: "198.51.100.2" } },
      ],
      ipv6_wan: [],
    },
    ifaces: {
      managed: [
        { config: { name: "eth0", zone_type: "wan" }, status: { iface_name: "eth0", index: 1 } },
        { config: { name: "enp1s0", zone_type: "wan" }, status: { iface_name: "enp1s0", index: 2 } },
        { config: { name: "enp5s0", zone_type: "wan" }, status: { iface_name: "enp5s0", index: 9 } },
        { config: { name: "br0", zone_type: "lan" }, status: { iface_name: "br0", index: 3 } },
      ],
      unmanaged: [{ status: { iface_name: "ppp1", index: 7 } }],
    },
    networks: [{ id: "lan-1", iface_name: "br0" }],
    dhcp: { "lan-1": running },
    devices: [
      { entry_id: "dev-tv", display_name: "Living Room TV", device_id: "enr-tv", iface_name: "br0", online: true,
        ipv4: { ip: "192.0.2.30" }, ipv6_addrs: [{ ip: "2001:db8:100::30" }] },
      { entry_id: "dev-mac", hostname: "MacBook-Host", device_id: "enr-mac", iface_name: "br0", online: true,
        ipv4: { ip: "192.0.2.12" }, ipv6_addrs: [{ ip: "2001:db8:100::12" }] },
      { entry_id: "dev-nas", hostname: "NAS.lan", iface_name: "br0", online: false,
        ipv4: { ip: "192.0.2.2" }, ipv6_addrs: [{ ip: "2001:db8:100::2" }] },
      { entry_id: "dev-raw", iface_name: "br0", online: true,
        ipv4: { ip: "192.0.2.88" }, ipv6_addrs: [] },
    ],
    enrolledDevices: [
      { id: "enr-tv", name: "Living Room TV", fake_name: "TVFakeLoses", mac: "02:00:00:00:00:30", tag_ids: [] },
      { id: "enr-mac", name: "", fake_name: "Work MacBook", mac: "02:00:00:00:00:12", tag_ids: [] },
    ],
    metricStatus: running,
    metricConfig: { connect: { enabled: true }, dns: { enabled: true } },
    ifaceStats: [
      { ifindex: 7, stats: { ingress_bps: 80_000_000, egress_bps: 12_000_000 } },
      { ifindex: 9, stats: { ingress_bps: 2_000_000, egress_bps: 500_000 } },
    ],
    connections: [
      { src_ip: "192.0.2.30", flow_id: 102, l4_proto: 6, ingress_bps: 45_000_000, egress_bps: 1_000_000 },
      { src_ip: "192.0.2.12", flow_id: 104, l4_proto: 6, ingress_bps: 20_000_000, egress_bps: 6_000_000 },
      { src_ip: "192.0.2.12", flow_id: 0, l4_proto: 6, ingress_bps: 5_000_000, egress_bps: 1_500_000 },
      { src_ip: "192.0.2.88", flow_id: 0, l4_proto: 17, ingress_bps: 25, egress_bps: 12 },
    ],
    flows: [
      { enable: true, flow_id: 104, name: "Work", flow_targets: [{ target: { t: "netns", container_name: "xray" } }] },
      { enable: true, flow_id: 102, name: "HK Stream", flow_targets: [{ target: { t: "netns", container_name: "mi-01" } }] },
    ],
    rules: [{ enable: true }],
  }, at);

  return {
    ...reading,
    seriesByRange: { sample: { all: [], byWan: {} } },
    ...overrides,
  };
}

test("filtered traffic diagram uses the same device and flow rows as attribution", () => {
  const { view } = stepLiveTrafficSmoothing(createLiveTrafficSmootherState(), baseSnapshot(), {
    direction: "total", resetKey: "test", maxDevices: 10, maxRoutes: 10, maxIdleExits: 6, noiseFloorBps: 128,
  });
  const rows = view.attributionRows.filter((row) => row.flowId === 104 && row.metricValue > 0);
  assert.ok(rows.length > 0);
  const diagram = projectTrafficDiagram(view.model, rows, view.collapsedDeviceIds, view.collapsedRouteIds);
  assert.equal(diagram.mode, "active");
  assert.deepEqual(diagram.routes.map((route) => route.flowId), [104]);
  assert.deepEqual(diagram.devices.map((device) => device.id).sort(), [...new Set(rows.map((row) => row.deviceId))].sort());
  assert.equal(diagram.totalFlowValue, rows.reduce((sum, row) => sum + row.metricValue, 0));
  assert.equal(diagram.ribbons.reduce((sum, edge) => sum + edge.metricValue, 0), diagram.totalFlowValue);
  assert.deepEqual(new Set(diagram.exitEdges.map((edge) => edge.exitId)), new Set(rows.flatMap((row) => row.exits.map((exit) => exit.id))));
  const empty = projectTrafficDiagram(view.model, [], view.collapsedDeviceIds, view.collapsedRouteIds);
  assert.equal(empty.mode, "zero");
  assert.equal(empty.ribbons.length, 0);
});

test("historical stats merge IPv4 + IPv6 per device, respect enrolled naming priority, and localize flow_id 0 as default", () => {
  const snapshot = baseSnapshot();
  const lanDevices = [
    { entry_id: "dev-tv", display_name: "Living Room TV", device_id: "enr-tv", iface_name: "br0", online: true,
      ipv4: { ip: "192.0.2.30" }, ipv6_addrs: [{ ip: "2001:db8:100::30" }] },
    { entry_id: "dev-mac", hostname: "MacBook-Host", device_id: "enr-mac", iface_name: "br0", online: true,
      ipv4: { ip: "192.0.2.12" }, ipv6_addrs: [{ ip: "2001:db8:100::12" }] },
    // Offline device still resolved cleanly in historical windows
    { entry_id: "dev-nas", hostname: "NAS.lan", iface_name: "br0", online: false,
      ipv4: { ip: "192.0.2.2" }, ipv6_addrs: [{ ip: "2001:db8:100::2" }] },
    { entry_id: "dev-raw", iface_name: "br0", online: true,
      ipv4: { ip: "192.0.2.88" }, ipv6_addrs: [] },
  ];
  const enrolledDevices = [
    { id: "enr-tv", name: "Living Room TV", fake_name: "FakeLoses", mac: "02:00:00:00:00:30", tag_ids: [] },
    { id: "enr-mac", name: "", fake_name: "Work MacBook", mac: "02:00:00:00:00:12", tag_ids: [] },
  ];
  const flows = [
    { enable: true, flow_id: 102, name: "HK Stream", flow_targets: [{ target: { t: "netns", container_name: "mi-01" } }] },
    { enable: true, flow_id: 104, name: "Work", flow_targets: [{ target: { t: "netns", container_name: "xray" } }] },
  ];

  const stats = [
    // TV split across IPv4 and IPv6 on flow 102
    { ip: "192.0.2.30", flow_id: 102, total_ingress_bytes: 700_000_000, total_egress_bytes: 20_000_000, total_ingress_pkts: 5000, total_egress_pkts: 400, connect_count: 80 },
    { ip: "2001:db8:100::30", flow_id: 102, total_ingress_bytes: 300_000_000, total_egress_bytes: 10_000_000, total_ingress_pkts: 2000, total_egress_pkts: 200, connect_count: 40 },
    // MacBook (fake_name wins over hostname) split across flow 104 and flow 0
    { ip: "192.0.2.12", flow_id: 104, total_ingress_bytes: 400_000_000, total_egress_bytes: 100_000_000, total_ingress_pkts: 3000, total_egress_pkts: 900, connect_count: 150 },
    { ip: "2001:db8:100::12", flow_id: 0, total_ingress_bytes: 150_000_000, total_egress_bytes: 50_000_000, total_ingress_pkts: 1200, total_egress_pkts: 500, connect_count: 60 },
    // Offline NAS (hostname wins, .lan stripped) upload-heavy on flow 0
    { ip: "192.0.2.2", flow_id: 0, total_ingress_bytes: 50_000_000, total_egress_bytes: 500_000_000, total_ingress_pkts: 400, total_egress_pkts: 4000, connect_count: 35 },
    { ip: "2001:db8:100::2", flow_id: 0, total_ingress_bytes: 10_000_000, total_egress_bytes: 150_000_000, total_ingress_pkts: 100, total_egress_pkts: 1000, connect_count: 15 },
    // Unnamed bare IP device
    { ip: "192.0.2.88", flow_id: 0, total_ingress_bytes: 25_000_000, total_egress_bytes: 5_000_000, total_ingress_pkts: 200, total_egress_pkts: 40, connect_count: 12 },
  ];

  const totalView = buildHistoricalTrafficFlow({
    stats,
    snapshot,
    lanDevices,
    enrolledDevices,
    flows,
    direction: "total",
  });

  assert.equal(totalView.unitMode, "bytes");
  assert.equal(totalView.model.unitMode, "bytes");
  assert.equal(totalView.totalConnectCount, 392);
  assert.equal(totalView.totalDownload, 1_635_000_000);
  assert.equal(totalView.totalUpload, 835_000_000);

  // Merged TV IPv4 + IPv6 into one single device node with summed bytes & connect_count
  const tvNode = totalView.model.devices.find((d) => d.entryId === "dev-tv");
  assert.ok(tvNode);
  assert.equal(tvNode.displayName, "Living Room TV");
  assert.equal(tvNode.downloadBps, 1_000_000_000);
  assert.equal(tvNode.uploadBps, 30_000_000);
  assert.equal(tvNode.connectCount, 120);

  // Naming priority: display_name > fake_name > hostname (with .lan stripped) > IP
  const macNode = totalView.model.devices.find((d) => d.entryId === "dev-mac");
  const nasNode = totalView.model.devices.find((d) => d.entryId === "dev-nas");
  const rawNode = totalView.model.devices.find((d) => d.entryId === "dev-raw");
  assert.equal(macNode?.displayName, "Work MacBook");
  assert.equal(nasNode?.displayName, "NAS");
  assert.equal(nasNode?.uploadBps, 650_000_000);
  assert.equal(nasNode?.connectCount, 50);
  assert.equal(rawNode?.displayName, "192.0.2.88");
  // Historical drawer device summary keeps honest live speed (0 bps for offline NAS, never cumulative bytes)
  assert.equal(nasNode?.device?.downloadBps, 0);
  assert.equal(nasNode?.device?.uploadBps, 0);

  // flow_id === 0 marked isDefault: true, empty routeLabel for localization, slate color, routed to primary WAN
  const defaultRoute = totalView.model.routes.find((r) => r.flowId === 0);
  assert.ok(defaultRoute);
  assert.equal(defaultRoute.isDefault, true);
  assert.equal(defaultRoute.routeLabel, "");
  assert.equal(defaultRoute.colorKey, "slate");
  assert.deepEqual(defaultRoute.exitIds, ["wan:wan-primary"]);

  // Center-outward ordering places the heaviest flow (HK Stream 1.03 GB) dead-center:
  // Descending [HK Stream, Default, Work] -> Center-outward [Default, HK Stream, Work]
  assert.deepEqual(totalView.model.routes.map((r) => r.flowId), [0, 102, 104]);
  // Deterministic mineral palette: HK Stream (102) = "0", Work (104) = "1", Default (0) = "slate"
  assert.equal(totalView.model.routes.find((r) => r.flowId === 102)?.colorKey, "2");
  assert.equal(totalView.model.routes.find((r) => r.flowId === 104)?.colorKey, "4");
  assert.equal(totalView.model.routes.find((r) => r.flowId === 0)?.colorKey, "slate");
  // Connected exits align with centered routes (main trunk mi-01 dead-center, zero crossings), idle WAN at bottom
  assert.deepEqual(totalView.model.exits.map((e) => e.id), [
    "wan:wan-primary",
    "container:mi-01",
    "container:xray",
    "wan:wan-secondary",
  ]);
  // Unconfigured WAN (enp1s0) is completely hidden from exits
  assert.ok(totalView.model.exits.every((e) => e.id !== "wan:wan-unconfigured" && e.name !== "enp1s0"));

  // Direction switching: upload puts NAS (650 MB UL) at top of attribution & Default (705 MB UL) dead-center of flows
  const uploadView = buildHistoricalTrafficFlow({
    stats,
    snapshot,
    lanDevices,
    enrolledDevices,
    flows,
    direction: "upload",
  });
  assert.equal(uploadView.attributionRows[0]?.deviceDisplayName, "NAS");
  assert.equal(uploadView.attributionRows[0]?.metricValue, 650_000_000);
  // Descending upload routes: [Default (705M), Work (100M), HK Stream (30M)] -> Center-outward [Work, Default, HK Stream]
  assert.deepEqual(uploadView.model.routes.map((r) => r.flowId), [104, 0, 102]);
  assert.equal(uploadView.model.totalFlowValue, 835_000_000);

  // Direction switching: download puts TV (1.0 GB DL) at top of attribution & HK Stream (1.0 GB DL) dead-center
  const downloadView = buildHistoricalTrafficFlow({
    stats,
    snapshot,
    lanDevices,
    enrolledDevices,
    flows,
    direction: "download",
  });
  assert.equal(downloadView.attributionRows[0]?.deviceDisplayName, "Living Room TV");
  assert.equal(downloadView.attributionRows[0]?.metricValue, 1_000_000_000);
  assert.equal(downloadView.model.routes[1]?.flowId, 102);
});

test("centerOutwardOrder places largest weight at center and fans smaller items symmetrically with folded remainder pinned at bottom", () => {
  assert.deepEqual(centerOutwardOrder([]), []);
  assert.deepEqual(centerOutwardOrder(["r0"]), ["r0"]);
  assert.deepEqual(centerOutwardOrder(["r0", "r1"]), ["r0", "r1"]);
  assert.deepEqual(centerOutwardOrder(["r0", "r1", "r2"]), ["r1", "r0", "r2"]);
  assert.deepEqual(centerOutwardOrder(["r0", "r1", "r2", "r3"]), ["r2", "r0", "r1", "r3"]);
  assert.deepEqual(centerOutwardOrder(["r0", "r1", "r2", "r3", "r4"]), ["r3", "r1", "r0", "r2", "r4"]);
  assert.deepEqual(centerOutwardOrder(["r0", "r1", "r2", "r3", "r4", "r5"]), ["r4", "r2", "r0", "r1", "r3", "r5"]);

  const withOther = orderRoutesCenterOutward([
    { id: "r0" },
    { id: "r1" },
    { id: "r2" },
    { id: "r3" },
    { id: "r4" },
    { id: "route:other", isOtherRoutes: true },
  ]);
  assert.deepEqual(withOther.map((r) => r.id), ["r3", "r1", "r0", "r2", "r4", "route:other"]);
});

test("right-side exits and live flows center the main trunk with strong hysteresis & fixed slots, and filter unconfigured WANs", () => {
  const frame1 = baseSnapshot({ updatedAtIso: new Date(at).toISOString() });
  // buildWatershedModel centers heaviest flow (HK Stream 46M) -> [Work, HK Stream, Default] and aligns exits without unconfigured WANs
  const plainModel = buildWatershedModel(frame1);
  assert.ok(plainModel.exits.every((e) => e.wanLink?.state !== "unconfigured"));
  assert.deepEqual(plainModel.routes.map((r) => r.flowId), [104, 102, 0]);
  assert.deepEqual(plainModel.exits.map((e) => e.id), [
    "container:xray",
    "container:mi-01",
    "wan:wan-primary",
    "wan:wan-secondary",
  ]);

  // Step 1: HK Stream heavy (46M), Work mid (26M), Default light (6.5M) -> HK Stream centered at index 1
  // Also verifies no ghost duplicate default route when seeded default routeLabel is ""
  const s1 = stepLiveTrafficSmoothing(createLiveTrafficSmootherState(), frame1, { resetKey: "s" });
  const geo1 = computeWatershedGeometry(s1.view.model);
  assert.deepEqual(s1.view.model.routes.map((r) => r.flowId), [104, 102, 0]);
  assert.equal(s1.view.model.routes.filter((r) => r.flowId === 0).length, 1);
  assert.equal(s1.view.model.routes.find((r) => r.flowId === 102)?.colorKey, "2");
  assert.equal(s1.view.model.routes.find((r) => r.flowId === 104)?.colorKey, "4");
  assert.equal(s1.view.model.routes.find((r) => r.flowId === 0)?.colorKey, "slate");
  assert.deepEqual(s1.view.model.exits.map((e) => e.id), [
    "container:xray",
    "container:mi-01",
    "wan:wan-primary",
    "wan:wan-secondary",
  ]);

  // Step 2 (+5s): Massive traffic inversion — Work spikes 10x, HK Stream drops near zero, heartbeat 37 bps stays noisy
  const invertedDevices = [
    {
      ...frame1.topDevices[1],
      downloadBps: 250_000_000,
      uploadBps: 30_000_000,
      routeShares: [
        { flowId: 104, routeLabel: "Work", downloadBps: 240_000_000, uploadBps: 28_000_000 },
        { flowId: 0, isDefault: true, routeLabel: "", downloadBps: 10_000_000, uploadBps: 2_000_000 },
      ],
    },
    {
      ...frame1.topDevices[0],
      downloadBps: 500,
      uploadBps: 100,
      routeShares: [
        { flowId: 102, routeLabel: "HK Stream", downloadBps: 500, uploadBps: 100 },
      ],
    },
    // 37 bps heartbeat device must never claim a top device row
    {
      entryId: "dev-raw",
      deviceId: null,
      kind: "unknown",
      name: "192.0.2.88",
      isUnnamed: true,
      ip: "192.0.2.88",
      ipv6: null,
      mac: null,
      ifaceName: "br0",
      routeLabel: "",
      routeShares: [{ flowId: 0, isDefault: true, routeLabel: "", downloadBps: 25, uploadBps: 12 }],
      downloadBps: 25,
      uploadBps: 12,
      sharePct: 0,
      online: true,
    },
  ];
  const frame2 = baseSnapshot({
    updatedAtIso: new Date(at + 5_000).toISOString(),
    topDevices: invertedDevices,
  });
  const s2 = stepLiveTrafficSmoothing(s1.state, frame2, { resetKey: "s" });
  const geo2 = computeWatershedGeometry(s2.view.model);

  // Heartbeat 37 bps device never appears as an individual row
  assert.ok(s1.view.model.devices.every((d) => d.entryId !== "dev-raw"));
  assert.ok(s2.view.model.devices.every((d) => d.entryId !== "dev-raw"));

  // Within the 30s route hysteresis cooldown, BOTH flow order AND exit order AND vertical Y coordinates stay 100% invariant
  assert.deepEqual(s2.view.model.routes.map((r) => r.flowId), [104, 102, 0]);
  assert.deepEqual(s1.view.model.exits.map((e) => e.id), s2.view.model.exits.map((e) => e.id));
  for (const exit of s1.view.model.exits) {
    assert.equal(geo1.exitSlots.get(exit.id)?.y, geo2.exitSlots.get(exit.id)?.y);
  }
  for (const route of s1.view.model.routes) {
    assert.equal(geo1.routeSlots.get(route.id)?.y, geo2.routeSlots.get(route.id)?.y);
  }

  // After sustained >30s dominance (2 confirmations), center anchor smoothly shifts to Work (104)
  const frame3 = baseSnapshot({ updatedAtIso: new Date(at + 35_000).toISOString(), topDevices: invertedDevices });
  const s3 = stepLiveTrafficSmoothing(s2.state, frame3, { resetKey: "s" });
  assert.equal(s3.view.model.routes[1]?.flowId, 102); // 1st confirmation still holds steady
  const frame4 = baseSnapshot({ updatedAtIso: new Date(at + 40_000).toISOString(), topDevices: invertedDevices });
  const s4 = stepLiveTrafficSmoothing(s3.state, frame4, { resetKey: "s" });
  assert.equal(s4.view.model.routes[1]?.flowId, 104); // 2nd confirmation promotes Work to vertical center

  // Idle / below-noise-floor live frame still preserves configured flows & exits on the right
  const idleFrame = baseSnapshot({
    updatedAtIso: new Date(at + 10_000).toISOString(),
    topDevices: [
      {
        entryId: "dev-raw",
        deviceId: null,
        kind: "unknown",
        name: "192.0.2.88",
        isUnnamed: true,
        ip: "192.0.2.88",
        ipv6: null,
        mac: null,
        ifaceName: "br0",
        routeLabel: "",
        routeShares: [{ flowId: 0, isDefault: true, routeLabel: "", downloadBps: 25, uploadBps: 12 }],
        downloadBps: 25,
        uploadBps: 12,
        sharePct: 100,
        online: true,
      },
    ],
  });
  const idleStep = stepLiveTrafficSmoothing(createLiveTrafficSmootherState(), idleFrame, { resetKey: "idle" });
  assert.equal(idleStep.view.model.mode, "zero");
  assert.equal(idleStep.view.model.devices.length, 0);
  assert.equal(idleStep.view.model.routes.length, 3);
  assert.equal(idleStep.view.model.exits.length, 4);
  assert.ok(idleStep.view.model.exits.every((e) => e.wanLink?.state !== "unconfigured"));
  const idleGeo = computeWatershedGeometry(idleStep.view.model);
  assert.equal(idleGeo.exitLines.length, 3);
  assert.ok(idleGeo.exitLines.every((line) => line.isDashed));
});

test("capability degradation and retention narrowing control available windows honestly", () => {
  // Unknown capabilities -> wait cleanly in live mode
  assert.deepEqual(resolveTrafficHistoryAvailability(null), {
    historySupported: false,
    unknown: true,
    windows: ["live"],
    defaultWindow: "live",
    retentionNarrowed: false,
  });

  // No metric_persistent capability -> live only, no fake history
  assert.deepEqual(resolveTrafficHistoryAvailability(["gateway", "container"]), {
    historySupported: false,
    unknown: false,
    windows: ["live"],
    defaultWindow: "live",
    retentionNarrowed: false,
  });

  // Memory backend -> live only
  assert.deepEqual(
    resolveTrafficHistoryAvailability(["metric_persistent"], {
      connect: { enabled: true, store: { backend: "memory" } },
      dns: { enabled: true, store: { backend: "sqlite" } },
    }),
    {
      historySupported: false,
      unknown: false,
      windows: ["live"],
      defaultWindow: "live",
      retentionNarrowed: false,
    },
  );

  // Persistent sqlite with 7-day retention -> default 5m, includes 24h
  assert.deepEqual(
    resolveTrafficHistoryAvailability(["metric_persistent"], {
      connect: { enabled: true, store: { backend: "sqlite" }, summary_retention_days: 7 },
      dns: { enabled: true, store: { backend: "sqlite" } },
    }),
    {
      historySupported: true,
      unknown: false,
      windows: ["live", "5m", "15m", "1h", "24h"],
      defaultWindow: "5m",
      retentionNarrowed: false,
    },
  );

  // summary_retention_days === 0 -> honestly narrows out 24h while keeping 5m / 15m / 1h
  assert.deepEqual(
    resolveTrafficHistoryAvailability(["metric_persistent"], {
      connect: { enabled: true, store: { backend: "sqlite" }, summary_retention_days: 0 },
      dns: { enabled: true, store: { backend: "sqlite" } },
    }),
    {
      historySupported: true,
      unknown: false,
      windows: ["live", "5m", "15m", "1h"],
      defaultWindow: "5m",
      retentionNarrowed: true,
    },
  );
});

test("fetchTrafficFlowHistory queries 0.29.x per configured flow_id and restores flow attribution even when SQLite returns flow_id 0", async (t) => {
  globalThis.__VISTA_MOCK__ = false;
  t.after(() => {
    delete globalThis.__VISTA_MOCK__;
  });

  const { apiHttp, api } = await loadApi(() => import("../../src/lib/api/traffic-flow.ts"));
  const requests = interceptRouter(t, apiHttp, ({ url, params }) => {
    if (url === "/api/v1/services/lan_devices") return [];
    if (url === "/api/v1/devices/all") return [];
    if (url === "/api/v1/services/lan/networks") return [];
    if (url === "/api/v1/flow/rules") {
      return [
        { enable: true, flow_id: 102, name: "HK Stream" },
        { enable: true, flow_id: 104, name: "Work" },
      ];
    }
    if (url === "/api/v1/metrics/connections/history/src_ip_stats") {
      // Simulate real 0.29.2 SQLite behavior: filters by params.flow_id, but hardcodes flow_id: 0 in response!
      if (params?.flow_id === 102) {
        return [{ ip: "192.0.2.30", flow_id: 0, total_ingress_bytes: 900, total_egress_bytes: 100, total_ingress_pkts: 10, total_egress_pkts: 2, connect_count: 5 }];
      }
      if (params?.flow_id === 104) {
        return [{ ip: "192.0.2.12", flow_id: 0, total_ingress_bytes: 500, total_egress_bytes: 200, total_ingress_pkts: 8, total_egress_pkts: 4, connect_count: 9 }];
      }
      return [{ ip: "192.0.2.12", flow_id: 0, total_ingress_bytes: 120, total_egress_bytes: 30, total_ingress_pkts: 3, total_egress_pkts: 1, connect_count: 2 }];
    }
    return [];
  });

  const payload = await api.fetchTrafficFlowHistory({ window: "5m", direction: "total" });
  assert.equal(payload.supported, true);
  assert.equal(payload.window, "5m");
  assert.equal(payload.partial, false);
  assert.deepEqual(payload.partialReasons, []);
  assert.deepEqual(
    payload.stats.map((row) => [row.ip, row.flow_id, row.total_ingress_bytes]),
    [
      ["192.0.2.12", 0, 120],
      ["192.0.2.30", 102, 900],
      ["192.0.2.12", 104, 500],
    ],
  );
  const statCalls = requests.filter((r) => r.url === "/api/v1/metrics/connections/history/src_ip_stats");
  assert.deepEqual(statCalls.map((r) => r.params.flow_id), [0, 102, 104]);
  assert.ok(statCalls.every((r) => r.params.limit === 200 && r.params.start_time > 0));

  // Missing historical endpoint (404) degrades cleanly without throwing
  interceptRouter(t, apiHttp, ({ url }) => {
    if (url === "/api/v1/metrics/connections/history/src_ip_stats") {
      throw { response: { status: 404 } };
    }
    return [];
  });
  const missing = await api.fetchTrafficFlowHistory({ window: "5m", direction: "total" });
  assert.equal(missing.supported, false);
  assert.deepEqual(missing.stats, []);
});

test("fetchTrafficFlowHistory passes explicit flow_id=0 for single-flow, queues >20 flows without truncation, and flags partial reasons", async (t) => {
  globalThis.__VISTA_MOCK__ = false;
  t.after(() => {
    delete globalThis.__VISTA_MOCK__;
  });

  const { apiHttp, api } = await loadApi(() => import("../../src/lib/api/traffic-flow.ts"));

  // 1. Single-flow (only default 0): MUST still send explicit flow_id: 0 (never unfiltered)
  const singleReqs = interceptRouter(t, apiHttp, ({ url }) => {
    if (url === "/api/v1/flow/rules") return [];
    if (url === "/api/v1/metrics/connections/history/src_ip_stats") {
      return [{ ip: "192.0.2.10", flow_id: 0, total_ingress_bytes: 500, total_egress_bytes: 50, total_ingress_pkts: 5, total_egress_pkts: 1, connect_count: 1 }];
    }
    return [];
  });
  const singleRes = await api.fetchTrafficFlowHistory({ window: "15m", direction: "total" });
  assert.equal(singleRes.supported, true);
  assert.equal(singleRes.window, "15m");
  assert.equal(singleRes.partial, false);
  const singleStatCalls = singleReqs.filter((r) => r.url === "/api/v1/metrics/connections/history/src_ip_stats");
  assert.equal(singleStatCalls.length, 1);
  assert.equal(singleStatCalls[0].params.flow_id, 0);

  // 2. >20 configured flows (24 custom + default 0 = 25) all queried via concurrency queue without 20-flow truncation
  const manyFlows = Array.from({ length: 24 }, (_, idx) => ({ enable: true, flow_id: idx + 1, name: `Flow-${idx + 1}` }));
  const manyReqs = interceptRouter(t, apiHttp, ({ url, params }) => {
    if (url === "/api/v1/flow/rules") return manyFlows;
    if (url === "/api/v1/metrics/connections/history/src_ip_stats") {
      if (params?.flow_id === 24) {
        return [{ ip: "192.0.2.99", flow_id: 0, total_ingress_bytes: 777, total_egress_bytes: 33, total_ingress_pkts: 4, total_egress_pkts: 1, connect_count: 2 }];
      }
      return [];
    }
    return [];
  });
  const manyRes = await api.fetchTrafficFlowHistory({ window: "1h", direction: "total" });
  const queriedIds = manyReqs
    .filter((r) => r.url === "/api/v1/metrics/connections/history/src_ip_stats")
    .map((r) => r.params.flow_id);
  assert.equal(queriedIds.length, 25);
  assert.equal(queriedIds[0], 0);
  assert.equal(queriedIds.at(-1), 24);
  assert.equal(manyRes.stats.length, 1);
  assert.equal(manyRes.stats[0].flow_id, 24);

  // 3. Partial flags: getFlowRules failure + 200-row cap + per-flow error while other flow succeeds
  interceptRouter(t, apiHttp, ({ url, params }) => {
    if (url === "/api/v1/flow/rules") {
      throw { response: { status: 500 } };
    }
    if (url === "/api/v1/metrics/connections/history/src_ip_stats") {
      if (params?.flow_id === 102) {
        throw { response: { status: 500 } };
      }
      // Return exactly 200 rows for flow_id 0 to trigger row_limit
      return Array.from({ length: 200 }, (_, i) => ({
        ip: `192.0.2.${i + 1}`,
        flow_id: 0,
        total_ingress_bytes: 1000 - i,
        total_egress_bytes: 100,
        total_ingress_pkts: 10,
        total_egress_pkts: 2,
        connect_count: 1,
      }));
    }
    return [];
  });
  const partialRes = await api.fetchTrafficFlowHistory({
    window: "24h",
    direction: "total",
    fallbackFlowIds: [0, 102],
  });
  assert.equal(partialRes.supported, true);
  assert.equal(partialRes.partial, true);
  assert.deepEqual(partialRes.partialReasons, ["flows_unavailable", "row_limit", "partial_failure"]);
});

test("distinct flowIds sharing a name never merge, non-zero 'Direct' is not coerced to default, unattributed stays without fake WAN, and multi-exit preserves all active candidates", () => {
  const snapshot = baseSnapshot({
    routes: [
      { flowId: 0, isDefault: true, routeLabel: "", deviceCount: 0, downloadBps: 0, uploadBps: 0 },
      { flowId: 101, isDefault: false, routeLabel: "Paris", deviceCount: 1, downloadBps: 20_000_000, uploadBps: 1_000_000, exits: [{ kind: "netns", id: "paris-a" }] },
      { flowId: 102, isDefault: false, routeLabel: "Paris", deviceCount: 1, downloadBps: 15_000_000, uploadBps: 1_000_000, exits: [{ kind: "netns", id: "paris-b" }] },
      { flowId: 105, isDefault: false, routeLabel: "Direct", deviceCount: 1, downloadBps: 10_000_000, uploadBps: 500_000, exits: [{ kind: "netns", id: "custom-direct" }] },
    ],
    topDevices: [
      {
        entryId: "dev-1",
        deviceId: null,
        kind: "laptop",
        name: "Laptop",
        ip: "192.0.2.10",
        ipv6: null,
        mac: null,
        ifaceName: "br0",
        online: true,
        routeLabel: "Paris",
        downloadBps: 45_000_000,
        uploadBps: 2_500_000,
        sharePct: 100,
        routeShares: [
          { flowId: 101, routeLabel: "Paris", downloadBps: 20_000_000, uploadBps: 1_000_000 },
          { flowId: 102, routeLabel: "Paris", downloadBps: 15_000_000, uploadBps: 1_000_000 },
          { flowId: 105, routeLabel: "Direct", downloadBps: 10_000_000, uploadBps: 500_000 },
        ],
      },
    ],
  });

  // Live smoother keeps both "Paris" flows distinct and never treats flow 105 "Direct" as default/slate
  const liveStep = stepLiveTrafficSmoothing(createLiveTrafficSmootherState(), snapshot, { resetKey: "identity" });
  const parisRoutes = liveStep.view.model.routes.filter((r) => r.routeLabel === "Paris");
  assert.equal(parisRoutes.length, 2);
  assert.deepEqual(parisRoutes.map((r) => r.flowId).sort((a, b) => a - b), [101, 102]);
  assert.notEqual(parisRoutes[0].colorKey, parisRoutes[1].colorKey);

  const nonZeroDirect = liveStep.view.model.routes.find((r) => r.flowId === 105);
  assert.ok(nonZeroDirect);
  assert.equal(nonZeroDirect.isDefault, false);
  assert.equal(nonZeroDirect.routeLabel, "Direct");
  assert.notEqual(nonZeroDirect.colorKey, "slate");
  assert.deepEqual(nonZeroDirect.exitIds, ["container:custom-direct"]);

  // Plain buildWatershedModel also keeps same-name flows distinct
  const plainModel = buildWatershedModel(snapshot);
  assert.equal(plainModel.routes.filter((r) => r.routeLabel === "Paris").length, 2);
  assert.equal(plainModel.routes.find((r) => r.flowId === 105)?.isDefault, false);

  // Unattributed live fallback (connections=null, srcIpStats only) never fabricates flow 0 or WAN exit
  const unattributedSnap = baseSnapshot({
    routes: [
      { flowId: 0, isDefault: true, routeLabel: "", deviceCount: 0, downloadBps: 0, uploadBps: 0 },
      { isUnattributed: true, routeLabel: "", deviceCount: 1, downloadBps: 12_000_000, uploadBps: 2_000_000 },
    ],
    topDevices: [
      {
        entryId: "dev-raw",
        deviceId: null,
        kind: "unknown",
        name: "192.0.2.88",
        isUnnamed: true,
        ip: "192.0.2.88",
        ipv6: null,
        mac: null,
        ifaceName: "br0",
        online: true,
        routeLabel: "",
        routeShares: [{ isUnattributed: true, routeLabel: "", downloadBps: 12_000_000, uploadBps: 2_000_000 }],
        downloadBps: 12_000_000,
        uploadBps: 2_000_000,
        sharePct: 100,
      },
    ],
  });
  const unattrStep = stepLiveTrafficSmoothing(createLiveTrafficSmootherState(), unattributedSnap, { resetKey: "unattr" });
  const unattrRoute = unattrStep.view.model.routes.find((r) => r.isUnattributed);
  assert.ok(unattrRoute);
  assert.equal(unattrRoute.flowId, undefined);
  assert.equal(unattrRoute.isDefault, false);
  assert.deepEqual(unattrRoute.exitIds, []);
  assert.equal(unattrStep.view.model.routes.find((r) => r.flowId === 0)?.downloadBps, 0);
  assert.equal(unattrStep.view.attributionRows[0]?.isUnattributed, true);
  assert.deepEqual(unattrStep.view.attributionRows[0]?.exits, []);

  // Multi-exit flow with weight===0 target excluded and remaining active candidates preserved
  const flows = [
    {
      enable: true,
      flow_id: 200,
      name: "Balanced",
      flow_targets: [
        { weight: 0, target: { t: "netns", container_name: "disabled-exit" } },
        { weight: 2, target: { t: "interface", link_id: "wan-primary" } },
        { weight: 1, target: { t: "interface", link_id: "wan-secondary" } },
      ],
    },
  ];
  const histView = buildHistoricalTrafficFlow({
    stats: [
      { ip: "192.0.2.30", flow_id: 200, total_ingress_bytes: 500_000, total_egress_bytes: 100_000, total_ingress_pkts: 50, total_egress_pkts: 10, connect_count: 4 },
    ],
    snapshot: baseSnapshot(),
    flows,
    direction: "total",
  });
  assert.equal(histView.attributionRows.length, 1);
  assert.deepEqual(
    histView.attributionRows[0].exits.map((e) => e.id),
    ["wan:wan-primary", "wan:wan-secondary"],
  );
  assert.ok(histView.model.exits.every((e) => e.id !== "container:disabled-exit"));
});

test("live direction switch keeps top-device slots consistent with EMA shares, and >6 flows stay hysteretically stable", () => {
  // 1. Direction switch consistency: Device A has high upload, Device B has high download
  const snap1 = baseSnapshot({
    updatedAtIso: new Date(at).toISOString(),
    topDevices: [
      {
        entryId: "dev-dl",
        deviceId: null,
        kind: "tv",
        name: "Downloader",
        ip: "192.0.2.30",
        ipv6: null,
        mac: null,
        ifaceName: "br0",
        online: true,
        routeLabel: "HK Stream",
        downloadBps: 80_000_000,
        uploadBps: 200,
        sharePct: 70,
        routeShares: [{ flowId: 102, routeLabel: "HK Stream", downloadBps: 80_000_000, uploadBps: 200 }],
      },
      {
        entryId: "dev-ul",
        deviceId: null,
        kind: "nas",
        name: "Uploader",
        ip: "192.0.2.2",
        ipv6: null,
        mac: null,
        ifaceName: "br0",
        online: true,
        routeLabel: "Work",
        downloadBps: 500,
        uploadBps: 40_000_000,
        sharePct: 30,
        routeShares: [{ flowId: 104, routeLabel: "Work", downloadBps: 500, uploadBps: 40_000_000 }],
      },
    ],
  });
  const totalStep = stepLiveTrafficSmoothing(createLiveTrafficSmootherState(), snap1, {
    direction: "total",
    resetKey: "dir",
  });
  // Next frame: Uploader drops to 0 raw upload, but EMA still carries ~26 Mbps upload in nextDeviceShares!
  const snap2 = baseSnapshot({
    updatedAtIso: new Date(at + 5_000).toISOString(),
    topDevices: [
      snap1.topDevices[0],
      {
        ...snap1.topDevices[1],
        downloadBps: 0,
        uploadBps: 0,
        routeShares: [{ flowId: 104, routeLabel: "Work", downloadBps: 0, uploadBps: 0 }],
      },
    ],
  });
  const totalStep2 = stepLiveTrafficSmoothing(totalStep.state, snap2, {
    direction: "total",
    resetKey: "dir",
  });
  // Switch to upload on the exact same snapshot: Uploader STILL carries ~26 Mbps EMA upload,
  // so it MUST remain a visible top device rather than vanishing into an empty top slot!
  const uploadStep = stepLiveTrafficSmoothing(totalStep2.state, snap2, {
    direction: "upload",
    resetKey: "dir",
  });
  const ulDev = uploadStep.view.model.devices.find((d) => d.entryId === "dev-ul");
  assert.ok(ulDev, "expected Uploader with active EMA upload to claim a visible top device slot");
  assert.ok((ulDev.metricValue ?? 0) > 20_000_000);
  assert.ok(uploadStep.view.model.devices.every((d) => d.entryId !== "dev-dl"));

  // 2. >6 flows hysteresis stability: 7 flows where flow #5 and flow #6 oscillate across 5s polls
  const make7FlowSnap = (offsetMs, f5Bps, f6Bps) => {
    const rates = [
      [1, 70_000_000],
      [2, 60_000_000],
      [3, 50_000_000],
      [4, 40_000_000],
      [5, f5Bps],
      [6, f6Bps],
      [7, 5_000_000],
    ];
    return baseSnapshot({
      updatedAtIso: new Date(at + offsetMs).toISOString(),
      routes: rates.map(([id, bps]) => ({
        flowId: id,
        isDefault: false,
        routeLabel: `Flow-${id}`,
        deviceCount: 1,
        downloadBps: bps,
        uploadBps: 0,
        exits: [{ kind: "netns", id: `node-${id}` }],
      })),
      topDevices: [
        {
          entryId: "dev-multi",
          deviceId: null,
          kind: "desktop",
          name: "Workstation",
          ip: "192.0.2.50",
          ipv6: null,
          mac: null,
          ifaceName: "br0",
          online: true,
          routeLabel: "Flow-1",
          downloadBps: rates.reduce((sum, [, bps]) => sum + bps, 0),
          uploadBps: 0,
          sharePct: 100,
          routeShares: rates.map(([id, bps]) => ({
            flowId: id,
            routeLabel: `Flow-${id}`,
            downloadBps: bps,
            uploadBps: 0,
          })),
        },
      ],
    });
  };

  // Frame 1: top 5 are [1, 2, 3, 4, 5], centered as [4, 2, 1, 3, 5], plus route:other
  const m1 = stepLiveTrafficSmoothing(createLiveTrafficSmootherState(), make7FlowSnap(0, 20_000_000, 10_000_000), {
    resetKey: "many",
  });
  const initialOrder = m1.view.model.routes.map((r) => (r.isOtherRoutes ? "other" : r.flowId));
  assert.deepEqual(initialOrder, [4, 2, 1, 3, 5, "other"]);

  // Frame 2 (+5s): Flow-6 surges past Flow-5 inside 30s cooldown -> MUST NOT flip visible top-5!
  const m2 = stepLiveTrafficSmoothing(m1.state, make7FlowSnap(5_000, 10_000_000, 35_000_000), {
    resetKey: "many",
  });
  assert.deepEqual(
    m2.view.model.routes.map((r) => (r.isOtherRoutes ? "other" : r.flowId)),
    initialOrder,
  );

  // Frame 3 (+35s): Flow-6 sustains >1.5x over Flow-5 -> 1st confirmation, still holds
  const m3 = stepLiveTrafficSmoothing(m2.state, make7FlowSnap(35_000, 5_000_000, 35_000_000), {
    resetKey: "many",
  });
  assert.deepEqual(
    m3.view.model.routes.map((r) => (r.isOtherRoutes ? "other" : r.flowId)),
    initialOrder,
  );

  // Frame 4 (+40s): 2nd confirmation promotes Flow-6 smoothly into visible top-5
  const m4 = stepLiveTrafficSmoothing(m3.state, make7FlowSnap(40_000, 5_000_000, 35_000_000), {
    resetKey: "many",
  });
  const promotedOrder = m4.view.model.routes.map((r) => (r.isOtherRoutes ? "other" : r.flowId));
  assert.ok(promotedOrder.includes(6));
  assert.ok(!promotedOrder.includes(5));
  assert.equal(promotedOrder.at(-1), "other");
});

test("stepLiveTrafficSmoothing clears mutually exclusive EMA shares across attributed -> unattributed -> recovered polls", () => {
  const mkSnap = (offsetMs, mode) => {
    const share = mode === "unattributed"
      ? { isUnattributed: true, routeLabel: "", downloadBps: 10_000_000, uploadBps: 0 }
      : { flowId: 0, isDefault: true, routeLabel: "", downloadBps: 10_000_000, uploadBps: 0 };
    const routes = mode === "unattributed"
      ? [
          { flowId: 0, isDefault: true, routeLabel: "", deviceCount: 0, downloadBps: 0, uploadBps: 0 },
          { isUnattributed: true, routeLabel: "", deviceCount: 1, downloadBps: 10_000_000, uploadBps: 0 },
        ]
      : [
          { flowId: 0, isDefault: true, routeLabel: "", deviceCount: 1, downloadBps: 10_000_000, uploadBps: 0 },
        ];
    return baseSnapshot({
      updatedAtIso: new Date(at + offsetMs).toISOString(),
      routes,
      topDevices: [
        {
          entryId: "dev-steady",
          deviceId: null,
          kind: "laptop",
          name: "Laptop",
          ip: "192.0.2.10",
          ipv6: null,
          mac: null,
          ifaceName: "br0",
          online: true,
          routeLabel: mode === "unattributed" ? "" : "Direct",
          downloadBps: 10_000_000,
          uploadBps: 0,
          sharePct: 100,
          routeShares: [share],
        },
      ],
    });
  };

  // Round 1: attributed flow 0 at 10 Mbps
  const r1 = stepLiveTrafficSmoothing(createLiveTrafficSmootherState(), mkSnap(0, "attributed"), { resetKey: "degrade" });
  assert.equal(r1.view.model.totalFlowDownloadBps, 10_000_000);
  assert.equal(r1.view.model.routes.find((r) => r.flowId === 0)?.downloadBps, 10_000_000);
  assert.equal(r1.view.model.routes.find((r) => r.isUnattributed), undefined);
  assert.equal(r1.view.attributionRows.length, 1);
  assert.equal(r1.view.attributionRows[0]?.sharePct, 100);

  // Round 2: connections=null degrades to unattributed 10 Mbps — flow total MUST stay 10 Mbps (not 16.5 Mbps)
  const r2 = stepLiveTrafficSmoothing(r1.state, mkSnap(5_000, "unattributed"), { resetKey: "degrade" });
  assert.equal(r2.view.model.totalFlowDownloadBps, 10_000_000);
  assert.equal(r2.view.model.routes.find((r) => r.isUnattributed)?.downloadBps, 10_000_000);
  assert.equal(r2.view.model.routes.find((r) => r.flowId === 0)?.downloadBps ?? 0, 0);
  assert.equal(r2.view.attributionRows.length, 1);
  assert.equal(r2.view.attributionRows[0]?.isUnattributed, true);
  assert.equal(r2.view.attributionRows[0]?.sharePct, 100);

  // Round 3: connections recovers to flow 0 at 10 Mbps — flow total MUST stay 10 Mbps (not 14.225 Mbps)
  const r3 = stepLiveTrafficSmoothing(r2.state, mkSnap(10_000, "attributed"), { resetKey: "degrade" });
  assert.equal(r3.view.model.totalFlowDownloadBps, 10_000_000);
  assert.equal(r3.view.model.routes.find((r) => r.flowId === 0)?.downloadBps, 10_000_000);
  assert.equal(r3.view.model.routes.find((r) => r.isUnattributed), undefined);
  assert.equal(r3.view.attributionRows.length, 1);
  assert.equal(r3.view.attributionRows[0]?.flowId, 0);
  assert.equal(r3.view.attributionRows[0]?.sharePct, 100);
});

test("fetchTrafficFlowHistory unions fallbackFlowIds with configured flows and flags mixed unsupported queries as partial", async (t) => {
  globalThis.__VISTA_MOCK__ = false;
  t.after(() => {
    delete globalThis.__VISTA_MOCK__;
  });

  const { apiHttp, api } = await loadApi(() => import("../../src/lib/api/traffic-flow.ts"));

  // Configured flows 1..24 PLUS live-observed fallbackFlowIds [0, 102] -> must query all 26 IDs including 102
  const configured = Array.from({ length: 24 }, (_, idx) => ({ enable: true, flow_id: idx + 1, name: `Flow-${idx + 1}` }));
  const unionReqs = interceptRouter(t, apiHttp, ({ url, params }) => {
    if (url === "/api/v1/flow/rules") return configured;
    if (url === "/api/v1/metrics/connections/history/src_ip_stats") {
      if (params?.flow_id === 102) {
        return [{ ip: "192.0.2.77", flow_id: 0, total_ingress_bytes: 1234, total_egress_bytes: 56, total_ingress_pkts: 6, total_egress_pkts: 2, connect_count: 3 }];
      }
      return [];
    }
    return [];
  });

  const unionRes = await api.fetchTrafficFlowHistory({
    window: "15m",
    direction: "total",
    fallbackFlowIds: [0, 102],
  });
  const unionQueried = unionReqs
    .filter((r) => r.url === "/api/v1/metrics/connections/history/src_ip_stats")
    .map((r) => r.params.flow_id);
  assert.equal(unionQueried.length, 26);
  assert.ok(unionQueried.includes(102));
  assert.equal(unionRes.supported, true);
  assert.equal(unionRes.partial, false);
  assert.deepEqual(unionRes.stats.map((r) => [r.ip, r.flow_id]), [["192.0.2.77", 102]]);

  // Mixed outcome: one flow returns 404/501 while others succeed -> supported: true AND partial: true
  interceptRouter(t, apiHttp, ({ url, params }) => {
    if (url === "/api/v1/flow/rules") return [{ enable: true, flow_id: 102, name: "HK Stream" }];
    if (url === "/api/v1/metrics/connections/history/src_ip_stats") {
      if (params?.flow_id === 102) {
        throw { response: { status: 404 } };
      }
      return [{ ip: "192.0.2.10", flow_id: 0, total_ingress_bytes: 500, total_egress_bytes: 10, total_ingress_pkts: 2, total_egress_pkts: 1, connect_count: 1 }];
    }
    return [];
  });
  const mixedRes = await api.fetchTrafficFlowHistory({ window: "5m", direction: "total" });
  assert.equal(mixedRes.supported, true);
  assert.equal(mixedRes.partial, true);
  assert.deepEqual(mixedRes.partialReasons, ["partial_failure"]);
});

test("resolveTrafficWindowSelection resumes live polling when history endpoint falls back to unsupported", () => {
  const availability = resolveTrafficHistoryAvailability(["metric_persistent"], {
    connect: { enabled: true, store: { backend: "sqlite" }, summary_retention_days: 7 },
    dns: { enabled: true, store: { backend: "sqlite" } },
  });

  // Normal historical window pauses 5s live overview polling
  const hist = resolveTrafficWindowSelection({
    availability,
    selectedWindow: null,
    endpointUnsupported: false,
    isCaptureReplay: false,
    pageHidden: false,
    livePaused: false,
  });
  assert.equal(hist.effectiveWindow, "5m");
  assert.equal(hist.isLiveMode, false);
  assert.equal(hist.historyEnabled, true);
  assert.equal(hist.livePollingPaused, true);

  // Endpoint reports supported: false -> falls back to live AND unpauses 5s live polling
  const fallback = resolveTrafficWindowSelection({
    availability,
    selectedWindow: null,
    endpointUnsupported: true,
    isCaptureReplay: false,
    pageHidden: false,
    livePaused: false,
  });
  assert.equal(fallback.effectiveWindow, "live");
  assert.equal(fallback.isLiveMode, true);
  assert.equal(fallback.historyEnabled, false);
  assert.equal(fallback.livePollingPaused, false);

  // Respects manual pause even in fallback live mode
  const fallbackPaused = resolveTrafficWindowSelection({
    availability,
    selectedWindow: null,
    endpointUnsupported: true,
    isCaptureReplay: false,
    pageHidden: false,
    livePaused: true,
  });
  assert.equal(fallbackPaused.livePollingPaused, true);
});

test("historical and live traffic flows distinguish router WAN source and external IPs from LAN devices, and keep blocked flows unlinked", () => {
  const snapshot = baseSnapshot({
    routes: [
      { flowId: 0, isDefault: true, routeLabel: "", deviceCount: 0, downloadBps: 0, uploadBps: 0 },
      { flowId: 102, isDefault: false, routeLabel: "HK Stream", deviceCount: 1, downloadBps: 20_000_000, uploadBps: 1_000_000, exits: [{ kind: "netns", id: "mi-01" }] },
      { flowId: 250, isDefault: false, blocked: true, routeLabel: "Block Net", deviceCount: 0, downloadBps: 0, uploadBps: 0, exits: [] },
    ],
  });
  const lanDevices = [
    { entry_id: "dev-tv", display_name: "Living Room TV", device_id: "enr-tv", iface_name: "br0", online: true,
      ipv4: { ip: "192.0.2.30" }, ipv6_addrs: [] },
  ];
  const flows = [
    { enable: true, flow_id: 102, name: "HK Stream", flow_targets: [{ target: { t: "netns", container_name: "mi-01" } }] },
    { enable: true, flow_id: 250, name: "Block Net", flow_targets: [] },
  ];

  // Router WAN IP (203.0.113.8) carries the largest volume, external IP (198.51.100.99) also present, LAN TV smaller
  const stats = [
    { ip: "203.0.113.8", flow_id: 0, total_ingress_bytes: 900_000_000, total_egress_bytes: 50_000_000, total_ingress_pkts: 5000, total_egress_pkts: 400, connect_count: 120 },
    { ip: "198.51.100.99", flow_id: 0, total_ingress_bytes: 200_000_000, total_egress_bytes: 10_000_000, total_ingress_pkts: 900, total_egress_pkts: 100, connect_count: 15 },
    { ip: "192.0.2.30", flow_id: 102, total_ingress_bytes: 100_000_000, total_egress_bytes: 5_000_000, total_ingress_pkts: 600, total_egress_pkts: 50, connect_count: 20 },
    { ip: "192.0.2.30", flow_id: 250, total_ingress_bytes: 2_000, total_egress_bytes: 1_000, total_ingress_pkts: 5, total_egress_pkts: 3, connect_count: 2 },
  ];

  const hist = buildHistoricalTrafficFlow({
    stats,
    snapshot,
    lanDevices,
    flows,
    direction: "total",
  });

  const routerNode = hist.model.devices.find((d) => d.sourceKind === "router");
  const externalNode = hist.model.devices.find((d) => d.sourceKind === "external");
  const lanNode = hist.model.devices.find((d) => d.entryId === "dev-tv");
  assert.ok(routerNode);
  assert.equal(routerNode.kind, "router");
  assert.equal(routerNode.device, null);
  assert.equal(routerNode.displayName, "203.0.113.8");
  assert.ok(externalNode);
  assert.equal(externalNode.device, null);
  assert.equal(externalNode.displayName, "198.51.100.99");
  assert.ok(lanNode);
  assert.equal(lanNode.sourceKind, "lan");

  // LAN device always ranks ahead of router & external sources in the Watershed left column
  assert.deepEqual(
    hist.model.devices.map((d) => d.sourceKind),
    ["lan", "router", "external"],
  );

  // Blocked flow never falls back to default exit and draws zero outgoing exit edges
  const blockedRoute = hist.model.routes.find((r) => r.flowId === 250);
  assert.ok(blockedRoute);
  assert.equal(blockedRoute.blocked, true);
  assert.equal(blockedRoute.colorKey, "2");
  assert.deepEqual(blockedRoute.exitIds, []);
  assert.ok(hist.model.exitEdges.every((e) => e.routeId !== blockedRoute.id));
  assert.ok(hist.model.exits.every((e) => e.id !== "exit:default"));

  const blockedAttr = hist.attributionRows.find((r) => r.flowId === 250);
  assert.ok(blockedAttr);
  assert.equal(blockedAttr.blocked, true);
  assert.deepEqual(blockedAttr.exits, []);

  const routerAttr = hist.attributionRows.find((r) => r.sourceKind === "router");
  assert.ok(routerAttr);
  assert.equal(routerAttr.deviceKind, "router");
  assert.equal(routerAttr.deviceIp, "203.0.113.8");

  // Live mode also preserves blocked flows without linking them to default exit
  const liveStep = stepLiveTrafficSmoothing(createLiveTrafficSmootherState(), snapshot, { resetKey: "blocked-live" });
  const liveBlocked = liveStep.view.model.routes.find((r) => r.flowId === 250);
  assert.ok(liveBlocked);
  assert.equal(liveBlocked.blocked, true);
  assert.deepEqual(liveBlocked.exitIds, []);
  assert.ok(liveStep.view.model.exitEdges.every((e) => e.routeId !== liveBlocked.id));
});

test("bare-IP LAN devices stay 'lan' with detail drawer in live mode, and missing directory or IP conflict stays 'unidentified' instead of 'external'", () => {
  // 1. Live mode: online LAN device with only a bare IP (no hostname, MAC, ifaceName, or deviceId)
  const bareLanSnap = baseSnapshot({
    topDevices: [
      {
        entryId: "lan-bare-ip",
        deviceId: null,
        kind: "unknown",
        name: "192.0.2.77",
        isUnnamed: true,
        ip: "192.0.2.77",
        ipv6: null,
        mac: null,
        ifaceName: null,
        online: true,
        routeLabel: "HK Stream",
        downloadBps: 5_000_000,
        uploadBps: 500_000,
        sharePct: 100,
        routeShares: [{ flowId: 102, routeLabel: "HK Stream", downloadBps: 5_000_000, uploadBps: 500_000 }],
      },
    ],
  });
  const liveStep = stepLiveTrafficSmoothing(createLiveTrafficSmootherState(), bareLanSnap, { resetKey: "bare-lan" });
  const liveNode = liveStep.view.model.devices.find((d) => d.entryId === "lan-bare-ip");
  const liveRow = liveStep.view.attributionRows.find((r) => r.deviceId === "dev:lan-bare-ip");
  assert.equal(liveNode?.sourceKind, "lan");
  assert.ok(liveNode?.device, "bare-IP LAN device must retain device payload for detail drawer");
  assert.equal(liveRow?.sourceKind, "lan");
  assert.ok(liveRow?.device);

  // 2. Historical mode: same bare-IP LAN device stays 'lan' when present in lanDevices
  const histWithDir = buildHistoricalTrafficFlow({
    stats: [
      { ip: "192.0.2.77", flow_id: 102, total_ingress_bytes: 2_000_000, total_egress_bytes: 100_000, total_ingress_pkts: 10, total_egress_pkts: 2, connect_count: 3 },
      { ip: "192.0.2.2", flow_id: 0, total_ingress_bytes: 1_000_000, total_egress_bytes: 50_000, total_ingress_pkts: 8, total_egress_pkts: 1, connect_count: 2 },
    ],
    snapshot: bareLanSnap,
    lanDevices: [
      { entry_id: "lan-bare-ip", online: true, ipv4: { ip: "192.0.2.77" }, ipv6_addrs: [] },
      { entry_id: "dev-nas", hostname: "NAS.lan", online: false, ipv4: { ip: "192.0.2.2" }, ipv6_addrs: [] },
    ],
    direction: "total",
  });
  assert.equal(histWithDir.model.devices.find((d) => d.entryId === "lan-bare-ip")?.sourceKind, "lan");
  assert.equal(histWithDir.model.devices.find((d) => d.entryId === "dev-nas")?.sourceKind, "lan");

  // 3. Historical mode: when lanDevices directory failed to load (null), unmatched offline NAS is 'unidentified', NOT 'external'
  const histMissingDir = buildHistoricalTrafficFlow({
    stats: [
      { ip: "192.0.2.2", flow_id: 0, total_ingress_bytes: 1_000_000, total_egress_bytes: 50_000, total_ingress_pkts: 8, total_egress_pkts: 1, connect_count: 2 },
    ],
    snapshot: bareLanSnap,
    lanDevices: null,
    direction: "total",
  });
  assert.equal(histMissingDir.model.devices[0]?.sourceKind, "unidentified");
  assert.equal(histMissingDir.attributionRows[0]?.sourceKind, "unidentified");

  // 4. Historical mode: ambiguous LAN IP shared by two conflicting directory records is 'unidentified', NOT 'external'
  const histConflict = buildHistoricalTrafficFlow({
    stats: [
      { ip: "192.0.2.55", flow_id: 0, total_ingress_bytes: 1_000_000, total_egress_bytes: 50_000, total_ingress_pkts: 8, total_egress_pkts: 1, connect_count: 2 },
    ],
    snapshot: bareLanSnap,
    lanDevices: [
      { entry_id: "lan-a", display_name: "Host A", online: true, ipv4: { ip: "192.0.2.55" }, ipv6_addrs: [] },
      { entry_id: "lan-b", display_name: "Host B", online: true, ipv4: { ip: "192.0.2.55" }, ipv6_addrs: [] },
    ],
    direction: "total",
  });
  assert.equal(histConflict.model.devices[0]?.sourceKind, "unidentified");
  assert.equal(histConflict.attributionRows[0]?.sourceKind, "unidentified");
});
