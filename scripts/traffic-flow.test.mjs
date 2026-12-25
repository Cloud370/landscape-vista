import assert from "node:assert/strict";
import { test } from "node:test";
import { mapLiveOverview } from "../src/lib/domain/overview-live.ts";
import {
  buildHistoricalTrafficFlow,
  createLiveTrafficSmootherState,
  resolveTrafficHistoryAvailability,
  stepLiveTrafficSmoothing,
} from "../src/lib/domain/traffic-flow.ts";
import {
  buildWatershedModel,
  centerOutwardOrder,
  computeWatershedGeometry,
  orderRoutesCenterOutward,
} from "../src/lib/domain/watershed.ts";
import { interceptRouter, loadApi } from "./sdk-test.mjs";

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
  assert.equal(totalView.model.routes.find((r) => r.flowId === 102)?.colorKey, "0");
  assert.equal(totalView.model.routes.find((r) => r.flowId === 104)?.colorKey, "1");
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
  assert.equal(s1.view.model.routes.find((r) => r.flowId === 102)?.colorKey, "0");
  assert.equal(s1.view.model.routes.find((r) => r.flowId === 104)?.colorKey, "1");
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

  const { apiHttp, api } = await loadApi(() => import("../src/lib/api/traffic-flow.ts"));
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
