import assert from "node:assert/strict";
import { test } from "node:test";
import {
  classifyLinkFlowTier,
  createOverviewSmootherState,
  createTopDevicesHysteresisState,
  DEVICE_HISTORY_LIMIT,
  EMA_ALPHA,
  emaStep,
  flowStableKey,
  formatBitRateWithUnit,
  formatStableBitRate,
  niceScaleTicks,
  NOISE_FLOOR_BPS,
  selectRateUnit,
  stepFlowsSmoothing,
  stepOverviewSmoothing,
  stepTopDevicesHysteresis,
  stepYAxisHysteresis,
  TOP_DEVICES_CONFIRM_SAMPLES,
  TOP_DEVICES_ENTRY_RATIO,
  TOP_DEVICES_LIMIT,
  TOP_DEVICES_REORDER_INTERVAL_MS,
  UNIT_DOWNGRADE_RATIO,
  Y_AXIS_DROP_CONFIRM_SAMPLES,
  Y_AXIS_DROP_RATIO,
} from "../../src/lib/domain/overview-smoothing.ts";

function makeDevice(id, downloadBps, uploadBps = 0, overrides = {}) {
  return {
    entryId: id,
    deviceId: null,
    name: id,
    kind: "unknown",
    ip: null,
    ipv6: null,
    mac: null,
    ifaceName: "enp2s0",
    routeLabel: "",
    downloadBps,
    uploadBps,
    sharePct: 0,
    online: true,
    ...overrides,
  };
}

test("EMA smoothing adopts raw on first frame, blends with 0.35/0.65 afterwards, and preserves nulls", () => {
  assert.equal(EMA_ALPHA, 0.35);
  assert.equal(emaStep(null, 500), null);
  assert.equal(emaStep(10_000, undefined), 10_000);
  assert.equal(emaStep(10_000, null), 10_000);
  // 0.35 * 20_000 + 0.65 * 10_000 = 13_500
  assert.equal(emaStep(20_000, 10_000), 13_500);
  // Back to 0 decays smoothly instead of snapping
  assert.equal(emaStep(0, 10_000), 6_500);
});

test("unit hysteresis upgrades at 1.0x and downgrades only below 0.9x across bps/Kbps/Mbps/Gbps", () => {
  assert.equal(UNIT_DOWNGRADE_RATIO, 0.9);
  assert.equal(selectRateUnit(null, "Mbps"), "");
  assert.equal(selectRateUnit(999_000, "Kbps"), "Kbps");
  assert.equal(selectRateUnit(1_000_000, "Kbps"), "Mbps");
  // Stays in Mbps between 0.90 Mbps and 1.00 Mbps
  assert.equal(selectRateUnit(950_000, "Mbps"), "Mbps");
  assert.equal(selectRateUnit(900_000, "Mbps"), "Mbps");
  // Drops back to Kbps strictly below 0.90 Mbps
  assert.equal(selectRateUnit(899_999, "Mbps"), "Kbps");
  // Gbps boundary
  assert.equal(selectRateUnit(1_000_000_000, "Mbps"), "Gbps");
  assert.equal(selectRateUnit(920_000_000, "Gbps"), "Gbps");
  assert.equal(selectRateUnit(899_000_000, "Gbps"), "Mbps");
  // Multi-tier drop to bps
  assert.equal(selectRateUnit(500, "Mbps"), "bps");

  assert.deepEqual(formatStableBitRate(950_000, "Mbps"), { value: "0.95", unit: "Mbps" });
  assert.deepEqual(formatBitRateWithUnit(1_250_000_000, "Gbps"), { value: "1.25", unit: "Gbps" });
  assert.deepEqual(formatBitRateWithUnit(null, "Mbps"), { value: "--", unit: "" });
});

test("Y-axis scale hysteresis upgrades immediately and downgrades only after 12 consecutive samples below 40%", () => {
  assert.equal(Y_AXIS_DROP_RATIO, 0.4);
  assert.equal(Y_AXIS_DROP_CONFIRM_SAMPLES, 12);
  assert.deepEqual(niceScaleTicks(95, 4), [0, 25, 50, 75, 100]);

  let step = stepYAxisHysteresis(null, 95);
  assert.equal(step.ceiling, 100);
  assert.deepEqual(step.ticks, [0, 25, 50, 75, 100]);

  // Immediate upgrade above ceiling
  step = stepYAxisHysteresis(step.state, 180);
  assert.equal(step.ceiling, 200);

  // 11 samples below 40% (< 80) must NOT downgrade yet
  for (let i = 0; i < 11; i++) {
    step = stepYAxisHysteresis(step.state, 30);
    assert.equal(step.ceiling, 200, `must hold ceiling on sample ${i + 1}`);
  }
  // A single sample >= 40% resets the low streak
  step = stepYAxisHysteresis(step.state, 85);
  assert.equal(step.ceiling, 200);
  assert.equal(step.state.lowStreak, 0);

  // 12 consecutive samples below 40% triggers downgrade
  for (let i = 0; i < 11; i++) {
    step = stepYAxisHysteresis(step.state, 30);
    assert.equal(step.ceiling, 200);
  }
  step = stepYAxisHysteresis(step.state, 30);
  assert.equal(step.ceiling, 40);
  assert.equal(step.state.lowStreak, 0);
});

test("topology link flow tier maps smoothed bps into 4 discrete tiers and 3 stroke widths", () => {
  assert.deepEqual(classifyLinkFlowTier(null), { tier: 0, durationSec: null, strokeWidth: 1.5, animated: false });
  assert.deepEqual(classifyLinkFlowTier(0), { tier: 0, durationSec: null, strokeWidth: 1.5, animated: false });
  assert.deepEqual(classifyLinkFlowTier(999), { tier: 0, durationSec: null, strokeWidth: 1.5, animated: false });

  assert.deepEqual(classifyLinkFlowTier(1_000), { tier: 1, durationSec: 4, strokeWidth: 1.5, animated: true });
  assert.deepEqual(classifyLinkFlowTier(999_999), { tier: 1, durationSec: 4, strokeWidth: 1.5, animated: true });

  assert.deepEqual(classifyLinkFlowTier(1_000_000), { tier: 2, durationSec: 2.2, strokeWidth: 2.5, animated: true });
  assert.deepEqual(classifyLinkFlowTier(50_000_000), { tier: 2, durationSec: 2.2, strokeWidth: 2.5, animated: true });

  assert.deepEqual(classifyLinkFlowTier(50_000_001), { tier: 3, durationSec: 1.4, strokeWidth: 3.5, animated: true });
  assert.deepEqual(classifyLinkFlowTier(1_000_000_000), { tier: 3, durationSec: 1.4, strokeWidth: 3.5, animated: true });
});

test("Top 5 hysteresis enforces noise floor, 1.2x x 2-sample entry, 15s reorder interval, and 24-point history", () => {
  assert.equal(NOISE_FLOOR_BPS, 1_000);
  assert.equal(TOP_DEVICES_LIMIT, 5);
  assert.equal(TOP_DEVICES_ENTRY_RATIO, 1.2);
  assert.equal(TOP_DEVICES_CONFIRM_SAMPLES, 2);
  assert.equal(TOP_DEVICES_REORDER_INTERVAL_MS, 15_000);
  assert.equal(DEVICE_HISTORY_LIMIT, 24);

  const t0 = 1_700_000_000_000;
  let state = createTopDevicesHysteresisState();

  // Frame 0: 5 active + 2 below noise floor (<1000 bps)
  let step = stepTopDevicesHysteresis(state, [
    makeDevice("a", 50_000),
    makeDevice("b", 40_000),
    makeDevice("c", 30_000),
    makeDevice("d", 20_000),
    makeDevice("e", 10_000),
    makeDevice("quiet1", 800),
    makeDevice("quiet2", 400),
  ], t0);
  state = step.state;
  assert.deepEqual(step.result.items.map((x) => x.device.entryId), ["a", "b", "c", "d", "e"]);
  assert.equal(step.result.idleDeviceCount, 2);
  assert.equal(step.result.activeDeviceCount, 5);

  // Frame 1 (+5s): b surges above a (no reorder yet because <15s), challenger f beats e by >1.2x (1st sample only)
  step = stepTopDevicesHysteresis(state, [
    makeDevice("a", 50_000),
    makeDevice("b", 120_000),
    makeDevice("c", 30_000),
    makeDevice("d", 20_000),
    makeDevice("e", 10_000),
    makeDevice("f", 15_000),
  ], t0 + 5_000);
  state = step.state;
  assert.deepEqual(step.result.items.map((x) => x.device.entryId), ["a", "b", "c", "d", "e"]);

  // Frame 2 (+10s): f beats e by >1.2x for 2nd consecutive sample -> f enters in slot 5; still <15s so a stays before b
  step = stepTopDevicesHysteresis(state, [
    makeDevice("a", 50_000),
    makeDevice("b", 120_000),
    makeDevice("c", 30_000),
    makeDevice("d", 20_000),
    makeDevice("e", 10_000),
    makeDevice("f", 15_000),
  ], t0 + 10_000);
  state = step.state;
  assert.deepEqual(step.result.items.map((x) => x.device.entryId), ["a", "b", "c", "d", "f"]);

  // Frame 3 (+15s): reorder cooldown reached -> b moves ahead of a
  step = stepTopDevicesHysteresis(state, [
    makeDevice("a", 50_000),
    makeDevice("b", 120_000),
    makeDevice("c", 30_000),
    makeDevice("d", 20_000),
    makeDevice("f", 15_000),
  ], t0 + 15_000);
  state = step.state;
  assert.deepEqual(step.result.items.map((x) => x.device.entryId), ["b", "a", "c", "d", "f"]);

  // Verify history caps at 24 points
  for (let i = 4; i < 30; i++) {
    step = stepTopDevicesHysteresis(state, [makeDevice("b", 120_000)], t0 + i * 5_000);
    state = step.state;
  }
  assert.equal(step.result.items[0].historyBps.length, DEVICE_HISTORY_LIMIT);
});

test("flows smoothing preserves config order and flags <1 Kbps flows as idle without removing them", () => {
  const routes = [
    { flowId: 0, isDefault: true, routeLabel: "", deviceCount: 1, downloadBps: 500, uploadBps: 200 },
    { flowId: 101, isDefault: false, routeLabel: "Work", deviceCount: 2, downloadBps: 10_000_000, uploadBps: 2_000_000 },
    { flowId: 102, isDefault: false, routeLabel: "Media", deviceCount: 0, downloadBps: 0, uploadBps: 0 },
  ];
  assert.equal(flowStableKey(routes[0]), "flow:0");

  const first = stepFlowsSmoothing(new Map(), routes);
  assert.deepEqual(first.items.map((x) => [x.route.flowId, x.isIdle, x.sharePct]), [
    [0, true, 0],
    [101, false, 100],
    [102, true, 0],
  ]);

  // Second frame: Work drops raw to 0 -> EMA holds 65% of previous rate, order unchanged
  const second = stepFlowsSmoothing(first.rates, [
    routes[0],
    { ...routes[1], downloadBps: 0, uploadBps: 0 },
    routes[2],
  ]);
  assert.deepEqual(second.items.map((x) => x.route.flowId), [0, 101, 102]);
  assert.equal(second.items[1].rawDownloadBps, 0);
  assert.equal(second.items[1].smoothedDownloadBps, 6_500_000);
  assert.equal(second.items[1].isIdle, false);
});

test("composite overview smoother is idempotent on identical snapshot and resets cleanly on resetKey change", () => {
  const makeSnap = (iso, dl) => ({
    needsInitialSetup: false,
    updatedAtIso: iso,
    isStale: false,
    totalDownloadBps: dl,
    totalUploadBps: 1_000_000,
    primaryLatencyMs: 10,
    kpis: { tcpConnections: 10, udpConnections: 5, dns: null, activeFlowsCount: 1, matchedRulesCount: 1 },
    lan: {
      ports: [{ ifaceName: "enp2s0", dhcp: "running", downloadBps: dl, uploadBps: 1_000_000, online: 5, discovered: 8 }],
      online: 5, discovered: 8, bound: 2, unassignedOnline: 0, unassignedCount: 0,
    },
    tracePolicies: [],
    wanLinks: [{
      id: "wan-1", ifaceName: "ppp1", name: "Fiber", role: "primary", media: "fiber", probeEnabled: true,
      session: { kind: "PPPoE", physicalIface: "enp1s0" },
      services: { session: "running", v4: "running", pd: "running", nat: "running", mss: "running", firewall: "running", healthCheck: "running" },
      state: "online", latencyMs: 10, packetLossPct: 0, downloadBps: dl, uploadBps: 1_000_000,
      ipv4: null, ipv6Prefix: null, sparklineMs: [], lastProbeSecondsAgo: 2,
    }],
    seriesByRange: { sample: { all: [], byWan: {} } },
    topDevices: [makeDevice("d1", dl, 1_000_000)],
    routes: [{ flowId: 0, isDefault: true, routeLabel: "", deviceCount: 1, downloadBps: dl, uploadBps: 1_000_000 }],
    events: null,
    vitals: {
      cpuPct: 10, memoryPct: 20, temperatureC: null, uptimeHours: 1, dnsStatus: "running",
      hardware: { cpuModel: "CPU", coreUsagePct: [10], loadAverage: [0.1, 0.1, 0.1], usedMemoryBytes: 1, totalMemoryBytes: 5, usedSwapBytes: 0, totalSwapBytes: 0 },
    },
  });

  const snap1 = makeSnap("2026-01-01T00:00:00.000Z", 10_000_000);
  const s1 = stepOverviewSmoothing(createOverviewSmootherState(), snap1, { resetKey: "power" });
  assert.equal(s1.view.totalDownloadBps, 10_000_000);
  assert.equal(s1.view.topDevices.idleDeviceCount, 4);

  // Re-render with exact same snapshot reference is a no-op
  const s1Again = stepOverviewSmoothing(s1.state, snap1, { resetKey: "power" });
  assert.equal(s1Again.state, s1.state);

  // New timestamp blends with EMA
  const snap2 = makeSnap("2026-01-01T00:00:05.000Z", 20_000_000);
  const s2 = stepOverviewSmoothing(s1.state, snap2, { resetKey: "power" });
  assert.equal(s2.view.totalDownloadBps, 13_500_000);
  assert.equal(s2.view.rawTotalDownloadBps, 20_000_000);

  // Switching resetKey adopts raw immediately without blending
  const snap3 = makeSnap("2026-01-01T00:00:05.000Z", 2_000_000);
  const s3 = stepOverviewSmoothing(s2.state, snap3, { resetKey: "incident" });
  assert.equal(s3.view.totalDownloadBps, 2_000_000);

  // Deduplicates demo tracePolicies (undefined flowId on Direct) with device routeShares (flowId: 0)
  const demoSnap = {
    ...makeSnap("2026-01-01T00:00:00.000Z", 10_000_000),
    routes: undefined,
    tracePolicies: [
      { domains: [], blocked: false, flowName: "Direct", flowId: undefined, exits: [{ kind: "interface", id: "wan-1" }] },
      { domains: ["example.com"], blocked: false, flowName: "Work", flowId: 104, exits: [{ kind: "netns", id: "xray" }] },
    ],
    topDevices: [
      makeDevice("d1", 10_000_000, 1_000_000, {
        routeLabel: "Direct",
        routeShares: [
          { flowId: 0, routeLabel: "Direct", downloadBps: 6_000_000, uploadBps: 500_000 },
          { flowId: 104, routeLabel: "Work", downloadBps: 4_000_000, uploadBps: 500_000 },
        ],
      }),
    ],
  };
  const sDemo = stepOverviewSmoothing(createOverviewSmootherState(), demoSnap, { resetKey: "demo-dedup" });
  assert.deepEqual(
    sDemo.view.flows.map((f) => [f.route.flowId, f.route.routeLabel, f.smoothedTotalBps]),
    [[0, "Direct", 6_500_000], [104, "Work", 4_500_000]],
  );

  // Degrading to unattributed fallback and recovering never double-counts or leaves phantom default share
  const attributedSnap = {
    ...makeSnap("2026-01-01T00:00:00.000Z", 10_000_000),
    routes: [{ flowId: 0, isDefault: true, routeLabel: "", deviceCount: 1, downloadBps: 10_000_000, uploadBps: 0 }],
  };
  const degradedSnap = {
    ...makeSnap("2026-01-01T00:00:05.000Z", 10_000_000),
    routes: [
      { flowId: 0, isDefault: true, routeLabel: "", deviceCount: 0, downloadBps: 0, uploadBps: 0 },
      { isUnattributed: true, routeLabel: "", deviceCount: 1, downloadBps: 10_000_000, uploadBps: 0 },
    ],
  };
  const recoveredSnap = {
    ...makeSnap("2026-01-01T00:00:10.000Z", 10_000_000),
    routes: [{ flowId: 0, isDefault: true, routeLabel: "", deviceCount: 1, downloadBps: 10_000_000, uploadBps: 0 }],
  };
  const steadySnap = {
    ...makeSnap("2026-01-01T00:00:15.000Z", 20_000_000),
    routes: [{ flowId: 0, isDefault: true, routeLabel: "", deviceCount: 1, downloadBps: 20_000_000, uploadBps: 0 }],
  };

  const f1 = stepOverviewSmoothing(createOverviewSmootherState(), attributedSnap, { resetKey: "unattr-switch" });
  assert.equal(f1.view.flows[0].sharePct, 100);
  const f2 = stepOverviewSmoothing(f1.state, degradedSnap, { resetKey: "unattr-switch" });
  assert.deepEqual(
    f2.view.flows.map((f) => [f.key, f.smoothedDownloadBps, f.sharePct, f.isIdle]),
    [["flow:0", 0, 0, true], ["unattributed", 10_000_000, 100, false]],
  );
  const f3 = stepOverviewSmoothing(f2.state, recoveredSnap, { resetKey: "unattr-switch" });
  assert.deepEqual(
    f3.view.flows.map((f) => [f.key, f.smoothedDownloadBps, f.sharePct]),
    [["flow:0", 10_000_000, 100]],
  );
  // Subsequent steady-state attributed sample resumes normal EMA smoothing
  const f4 = stepOverviewSmoothing(f3.state, steadySnap, { resetKey: "unattr-switch" });
  assert.equal(f4.view.flows[0].smoothedDownloadBps, 13_500_000);

  // Blocked flows retain blocked=true and empty exits across smoothing frames
  const blockedSnap = {
    ...makeSnap("2026-01-01T00:00:20.000Z", 10_000_000),
    routes: [
      { flowId: 0, isDefault: true, routeLabel: "", deviceCount: 1, downloadBps: 10_000_000, uploadBps: 0 },
      { flowId: 99, isDefault: false, blocked: true, routeLabel: "Blocked", deviceCount: 0, downloadBps: 0, uploadBps: 0, exits: [] },
    ],
  };
  const bStep = stepOverviewSmoothing(createOverviewSmootherState(), blockedSnap, { resetKey: "blocked" });
  const blockedItem = bStep.view.flows.find((f) => f.route.flowId === 99);
  assert.ok(blockedItem);
  assert.equal(blockedItem.route.blocked, true);
  assert.deepEqual(blockedItem.route.exits, []);
  assert.equal(blockedItem.isIdle, true);
});
