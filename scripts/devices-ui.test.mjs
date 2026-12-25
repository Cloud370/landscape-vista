import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildDeviceRows,
  classifyPreservedDhcpOption,
  formatLeaseDuration,
  formatMacTail,
  formatRelativeTime,
  resolveDeviceIdentity,
  resolveDeviceIpSource,
  resolveInitialLanNetworkId,
  summarizePresence,
  validateAdvancedDhcpFields,
  validateDhcpFilterCode,
} from "../src/features/devices/devices-model.ts";
import {
  buildDeviceSuggestionGroups,
  createDeviceComparators,
  findDeepLinkedDevice,
  getDeviceHysteresisMetric,
  matchesDeviceToken,
} from "../src/features/devices/devices-query-model.ts";
import {
  buildSubnetSwimlanes,
  computeLeaseRemainingRatio,
  computeRateBarSegments,
  computeSubnetPresencePulse,
  formatChipShortName,
  summarizeDevicesStage,
} from "../src/features/devices/devices-stage-model.ts";
import { sortCollectionItems } from "../src/lib/domain/collection/index.ts";
import { buildDeviceInventory, prepareDeviceBinding } from "../src/lib/domain/devices.ts";

const NOW = 1_735_000_000_000;
const LAN_HOME = "10000000-aaaa-4ddd-bbbb-000000000001";
const LAN_GUEST = "10000000-aaaa-4ddd-bbbb-000000000002";

function sampleInventory(trafficEnabled = true) {
  const discovered = [
    {
      entry_id: "ent-match",
      device_id: "dev-match",
      display_name: "MacBook-Pro",
      hostname: "macbook-pro",
      mac: "02:aa:bb:00:01:01",
      iface_name: "br0",
      ipv4: { ip: "192.0.2.10", source: "static" },
      ipv6_addrs: [{ ip: "2001:db8::10", source: "dhcpv6" }],
      arp_presence: Array.from({ length: 24 }, () => true),
      last_active: NOW - 15_000,
      online: true,
    },
    {
      entry_id: "ent-mismatch",
      device_id: "dev-mismatch",
      display_name: "Living Room TV",
      hostname: "AppleTV-4K-A1B2",
      mac: "02:aa:bb:00:01:02",
      iface_name: "br0",
      ipv4: { ip: "192.0.2.30", source: "lease" },
      dhcp_lease: { ip: "192.0.2.30", last_request: NOW - 3_600_000, expires: NOW + 7_500_000 },
      ipv6_addrs: [{ ip: "2001:db8::30", source: "slaac" }],
      arp_presence: Array.from({ length: 24 }, (_, idx) => idx >= 6),
      last_active: NOW - 30_000,
      online: true,
    },
    {
      entry_id: "ent-host-only",
      hostname: "android-9f8e7d6c5b4a3210-pixel",
      mac: "02:aa:bb:00:01:03",
      iface_name: "ld_sw.20",
      ipv4: { ip: "198.51.100.14", source: "lease" },
      dhcp_lease: { ip: "198.51.100.14", last_request: NOW - 600_000, expires: NOW + 1_800_000 },
      ipv6_addrs: [],
      arp_presence: Array.from({ length: 24 }, (_, idx) => idx % 2 === 0),
      last_active: NOW - 120_000,
      online: true,
    },
    {
      entry_id: "ent-unnamed",
      mac: "02:aa:bb:00:01:04",
      iface_name: "br0",
      ipv4: { ip: "192.0.2.2", source: "arp" },
      ipv6_addrs: [],
      arp_presence: [],
      last_active: NOW - 300_000,
      online: true,
    },
  ];

  const enrolled = [
    {
      id: "dev-match",
      name: "MacBook-Pro",
      mac: "02:aa:bb:00:01:01",
      ipv4: "192.0.2.10",
      lan_network_id: LAN_HOME,
      tag_ids: ["tag-work"],
      update_at: 100.5,
    },
    {
      id: "dev-mismatch",
      name: "Living Room TV",
      mac: "02:aa:bb:00:01:02",
      lan_network_id: LAN_HOME,
      tag_ids: ["tag-media"],
      dhcp_custom_options: [{ TFTPServerName: "192.0.2.5" }],
      dhcp_filter_options: [3, 6],
      update_at: 101.5,
    },
    {
      id: "dev-offline",
      name: "Cold Backup",
      mac: "02:aa:bb:00:01:99",
      ipv4: "192.0.2.99",
      lan_network_id: LAN_HOME,
      tag_ids: [],
      update_at: 102.5,
    },
  ];

  const networks = [
    { id: LAN_HOME, name: "Home LAN", mode: { t: "interface", iface_name: "br0" } },
    { id: LAN_GUEST, name: "Guest VLAN", mode: { t: "vlan_filtering", vid: 20 } },
  ];

  const tags = [
    { id: "tag-work", name: "Work", color: "#2f5be0", update_at: 1 },
    { id: "tag-media", name: "Media", color: "#0e98a6", update_at: 2 },
  ];

  const stats = [
    { ip: "192.0.2.10", stats: { ingress_bps: 12_000_000, egress_bps: 3_000_000, active_conns: 40 } },
    { ip: "192.0.2.30", stats: { ingress_bps: 50_000_000, egress_bps: 1_000_000, active_conns: 18 } },
    { ip: "198.51.100.14", stats: { ingress_bps: 0, egress_bps: 0, active_conns: 5 } },
    { ip: "192.0.2.2", stats: { ingress_bps: 0, egress_bps: 0, active_conns: 0 } },
  ];

  return buildDeviceInventory({
    discovered,
    enrolled,
    networks,
    tags,
    stats: trafficEnabled ? stats : null,
    metricStatus: { t: trafficEnabled ? "running" : "stop" },
    metricConfig: { connect: { enabled: trafficEnabled } },
  });
}

test("resolves all four identity rules without fabricating device types", () => {
  const { devices, trafficAvailable } = sampleInventory(true);
  const rows = buildDeviceRows(devices, trafficAvailable, NOW);
  const byId = new Map(rows.map((row) => [row.id, row]));

  assert.equal(byId.get("device:dev-match").identityKind, "registered-match");
  assert.equal(byId.get("device:dev-mismatch").identityKind, "registered-mismatch");
  assert.equal(byId.get("device:dev-mismatch").observedHostname, "AppleTV-4K-A1B2");
  assert.equal(byId.get("entry:ent-host-only").identityKind, "hostname-only");
  assert.equal(byId.get("entry:ent-unnamed").identityKind, "unnamed");
  assert.equal(byId.get("device:dev-offline").identityKind, "registered-match");

  // Direct identity helper check for case-insensitive match
  const matchRecord = devices.find((d) => d.id === "device:dev-match");
  assert.equal(resolveDeviceIdentity(matchRecord).kind, "registered-match");
});

test("classifies IPv4 sources, lease countdowns, presence ribbons, and rate states honestly", () => {
  const { devices, trafficAvailable } = sampleInventory(true);
  const rows = buildDeviceRows(devices, trafficAvailable, NOW);
  const byId = new Map(rows.map((row) => [row.id, row]));

  assert.equal(byId.get("device:dev-match").ipSource, "static");
  assert.equal(byId.get("device:dev-mismatch").ipSource, "lease");
  assert.equal(byId.get("device:dev-mismatch").hasStaticIp, false);
  assert.equal(byId.get("device:dev-mismatch").leaseRemainingMs, 7_500_000);
  assert.equal(byId.get("entry:ent-unnamed").ipSource, "arp");
  assert.equal(byId.get("device:dev-offline").ipSource, "static");
  assert.equal(byId.get("device:dev-offline").hasStaticIp, true);
  assert.equal(resolveDeviceIpSource({ ...devices[0], observation: null, binding: null }), "none");

  assert.deepEqual(summarizePresence(null), { slots: [], known: false, activeCount: 0, totalCount: 0 });
  assert.equal(byId.get("device:dev-match").presence.activeCount, 24);
  assert.equal(byId.get("device:dev-mismatch").presence.activeCount, 18);
  assert.equal(byId.get("entry:ent-unnamed").presence.known, false);
  assert.equal(byId.get("device:dev-offline").presence.known, false);

  assert.equal(byId.get("device:dev-mismatch").rateState, "active");
  assert.equal(byId.get("entry:ent-host-only").rateState, "silent");
  assert.equal(byId.get("entry:ent-unnamed").rateState, "idle");
  assert.equal(byId.get("device:dev-offline").rateState, "unavailable");

  const offlineMetrics = sampleInventory(false);
  const unavailableRows = buildDeviceRows(offlineMetrics.devices, offlineMetrics.trafficAvailable, NOW);
  assert.ok(unavailableRows.every((row) => row.rateState === "unavailable" && row.totalBps === null));
});

test("tokenized search, natural sorting, hysteresis, and deep-link matching behave accurately", () => {
  const { devices, trafficAvailable } = sampleInventory(true);
  const rows = buildDeviceRows(devices, trafficAvailable, NOW);

  assert.equal(rows.filter((r) => matchesDeviceToken(r, "iface", "ld_sw.20")).length, 1);
  assert.equal(rows.filter((r) => matchesDeviceToken(r, "iface", "Guest")).length, 1);
  assert.equal(rows.filter((r) => matchesDeviceToken(r, "source", "arp")).length, 1);
  assert.equal(rows.filter((r) => matchesDeviceToken(r, "source", "static")).length, 2);
  assert.equal(rows.filter((r) => matchesDeviceToken(r, "tag", "media")).length, 1);
  assert.equal(rows.filter((r) => matchesDeviceToken(r, "status", "mismatch")).length, 1);
  assert.equal(rows.filter((r) => matchesDeviceToken(r, "status", "unnamed")).length, 1);
  assert.equal(rows.filter((r) => matchesDeviceToken(r, "status", "offline")).length, 1);
  assert.equal(rows.filter((r) => matchesDeviceToken(r, "ip", "192.0.2.30")).length, 1);
  assert.equal(rows.filter((r) => matchesDeviceToken(r, "mac", "000104")).length, 1);

  const comparators = createDeviceComparators("Unnamed device");
  const byIpAsc = sortCollectionItems(rows, { key: "ipv4", dir: "asc" }, comparators, (r) => r.id);
  assert.equal(byIpAsc[0].ipv4, "192.0.2.2");
  assert.equal(byIpAsc[1].ipv4, "192.0.2.10");

  const byDeviceAsc = sortCollectionItems(rows, { key: "device", dir: "asc" }, comparators, (r) => r.id);
  assert.equal(byDeviceAsc.at(-1).identityKind, "unnamed");

  const byRateDesc = sortCollectionItems(rows, { key: "rate", dir: "desc" }, comparators, (r) => r.id);
  assert.equal(byRateDesc[0].id, "device:dev-mismatch");
  assert.equal(getDeviceHysteresisMetric(byRateDesc[0], "rate"), 51_000_000);
  assert.equal(getDeviceHysteresisMetric(byRateDesc[0], "device"), null);

  assert.equal(findDeepLinkedDevice(rows, "dev-mismatch")?.id, "device:dev-mismatch");
  assert.equal(findDeepLinkedDevice(rows, "02-AA-BB-00-01-04")?.id, "entry:ent-unnamed");
  assert.equal(findDeepLinkedDevice(rows, "198.51.100.14")?.id, "entry:ent-host-only");
  assert.equal(findDeepLinkedDevice(rows, "not-found"), null);

  const suggestions = buildDeviceSuggestionGroups(rows, {
    tokens: { iface: "Interface", source: "Source", tag: "Tag", status: "Status", ip: "IP", mac: "MAC" },
    sourceLabels: { static: "Static", lease: "Lease", arp: "ARP only", none: "No IP" },
    statusLabels: { online: "Online", offline: "Offline" },
    unassignedIfaceLabel: "Unassigned",
  });
  assert.deepEqual(suggestions.map((g) => g.key), ["iface", "source", "tag", "status", "ip", "mac"]);
});

test("MAC tail, lease duration, and relative time formatting helpers cover edge cases", () => {
  assert.equal(formatMacTail("02-AA-BB-00-01-04"), "··00:01:04");
  assert.equal(formatMacTail(null), null);

  assert.deepEqual(formatLeaseDuration(-1000), { expired: true, days: 0, hours: 0, minutes: 0 });
  assert.deepEqual(formatLeaseDuration(2 * 3_600_000 + 15 * 60_000), { expired: false, days: 0, hours: 2, minutes: 15 });
  assert.equal(formatLeaseDuration(null), null);

  assert.deepEqual(formatRelativeTime(null, NOW), { unit: "never", count: 0 });
  assert.deepEqual(formatRelativeTime(NOW - 20_000, NOW), { unit: "justNow", count: 0 });
  assert.deepEqual(formatRelativeTime(NOW - 12 * 60_000, NOW), { unit: "minutes", count: 12 });
  assert.deepEqual(formatRelativeTime(NOW - 3 * 3_600_000, NOW), { unit: "hours", count: 3 });
  assert.deepEqual(formatRelativeTime(NOW - 48 * 3_600_000, NOW), { unit: "days", count: 2 });
});

test("regression: prepareDeviceBinding omits empty hostname and resolveInitialLanNetworkId preserves unassigned LAN", () => {
  const existing = {
    id: "dev-1",
    name: "Living Room TV",
    mac: "02:aa:bb:00:01:02",
    tag_ids: [],
    update_at: 1735000001.5,
  };
  const renamed = prepareDeviceBinding(existing, { name: "Lounge TV", hostname: "   " }).device;
  assert.equal(Object.hasOwn(renamed, "hostname"), false);

  const cleared = prepareDeviceBinding({ ...existing, hostname: "old-host" }, { hostname: "" }).device;
  assert.equal(Object.hasOwn(cleared, "hostname"), false);

  const kept = prepareDeviceBinding(existing, { hostname: "  lounge-tv  " }).device;
  assert.equal(kept.hostname, "lounge-tv");

  // Existing enrolled device without lan_network_id must stay unassigned (""), never infer from observation
  assert.equal(resolveInitialLanNetworkId(existing, LAN_HOME), "");
  assert.equal(resolveInitialLanNetworkId({ ...existing, lan_network_id: LAN_GUEST }, LAN_HOME), LAN_GUEST);
  // New registration (no binding) infers observed LAN network as default
  assert.equal(resolveInitialLanNetworkId(null, LAN_HOME), LAN_HOME);
  assert.equal(resolveInitialLanNetworkId(null, null), "");
});

test("regression: status:registered never matches Unregistered in English and supports pinned alias", () => {
  const { devices, trafficAvailable } = sampleInventory(true);
  const rows = buildDeviceRows(devices, trafficAvailable, NOW);
  const enStatusLabels = {
    online: "Online",
    offline: "Offline",
    registered: "Registered",
    unregistered: "Unregistered",
    static: "Static IP",
    unnamed: "Unnamed",
    mismatch: "Name mismatch",
  };

  const registered = rows.filter((r) => matchesDeviceToken(r, "status", "registered", { statusLabels: enStatusLabels }));
  assert.equal(registered.length, 3);
  assert.ok(registered.every((r) => r.bound));

  const unregistered = rows.filter((r) => matchesDeviceToken(r, "status", "unregistered", { statusLabels: enStatusLabels }));
  assert.equal(unregistered.length, 2);
  assert.ok(unregistered.every((r) => !r.bound));

  const prefixReg = rows.filter((r) => matchesDeviceToken(r, "status", "reg", { statusLabels: enStatusLabels }));
  assert.equal(prefixReg.length, 3);
  assert.ok(prefixReg.every((r) => r.bound));

  const pinned = rows.filter((r) => matchesDeviceToken(r, "status", "pinned", { statusLabels: enStatusLabels }));
  assert.equal(pinned.length, 2);
  assert.ok(pinned.every((r) => r.hasStaticIp));
});

test("regression: DHCP filter/vendor validation and Option 42 NTP vs Option 162 DNR classification", () => {
  for (const code of [0, 255]) {
    const res = validateDhcpFilterCode(code);
    assert.equal(res.ok, false);
    assert.equal(res.reason, "protocol_reserved");
  }
  for (const code of [1, 3, 6, 51, 53, 54]) {
    const res = validateDhcpFilterCode(code);
    assert.equal(res.ok, false);
    assert.equal(res.reason, "server_managed");
  }
  assert.deepEqual(validateDhcpFilterCode("15"), { ok: true, code: 15 });
  assert.deepEqual(validateDhcpFilterCode("256"), { ok: false, reason: "range" });

  const invalidAdv = validateAdvancedDhcpFields({
    tftpServer: "非法中文",
    bootfileName: "a".repeat(256),
    vendorExtensions: "abc",
    filterOptions: [3],
  });
  assert.equal(invalidAdv.tftpServer?.reason, "customOptionAscii");
  assert.equal(invalidAdv.bootfileName?.reason, "customOptionAscii");
  assert.equal(invalidAdv.vendorExtensions?.reason, "vendorHex");
  assert.equal(invalidAdv.filterOptions?.reason, "filterCodeServerManaged");

  const validAdv = validateAdvancedDhcpFields({
    tftpServer: "192.0.2.5",
    bootfileName: "ipxe.kpxe",
    vendorExtensions: "ff0001",
    filterOptions: [15, 66],
  });
  assert.deepEqual(validAdv, {});

  assert.deepEqual(classifyPreservedDhcpOption({ NtpServers: { mode: "local" } }), { kind: "ntp" });
  assert.deepEqual(classifyPreservedDhcpOption({ RelayAgentInformation: {} }), { kind: "relay" });
  assert.deepEqual(classifyPreservedDhcpOption({ Dnr: { mode: "local" } }), { kind: "dnr" });
  assert.deepEqual(classifyPreservedDhcpOption({ FutureCustomOpt: "v1" }), { kind: "unknown", key: "FutureCustomOpt" });
});

test("stage swimlanes aggregate subnets stably, sort online before offline, and keep rates honest", () => {
  const { devices, networks, trafficAvailable } = sampleInventory(true);
  const rows = buildDeviceRows(devices, trafficAvailable, NOW);
  // Reverse configured networks order to prove swimlane ordering follows router config, not traffic.
  const reversedNetworks = [...networks].reverse();
  const lanes = buildSubnetSwimlanes(rows, reversedNetworks, trafficAvailable, "Unassigned");

  assert.deepEqual(lanes.map((lane) => lane.name), ["Guest VLAN", "Home LAN"]);

  const homeLane = lanes.find((lane) => lane.name === "Home LAN");
  const guestLane = lanes.find((lane) => lane.name === "Guest VLAN");
  assert.ok(homeLane && guestLane);

  assert.equal(homeLane.totalCount, 4);
  assert.equal(homeLane.onlineCount, 3);
  assert.equal(homeLane.offlineCount, 1);
  assert.equal(homeLane.downloadBps, 62_000_000);
  assert.equal(homeLane.uploadBps, 4_000_000);
  // Online named chips come first, unnamed online chip next, offline ghost chip at the tail.
  assert.equal(homeLane.devices.at(-1).id, "device:dev-offline");
  assert.equal(homeLane.devices.at(-1).online, false);
  assert.equal(homeLane.devices.at(-2).identityKind, "unnamed");

  const summary = summarizeDevicesStage(rows, lanes, trafficAvailable);
  assert.equal(summary.onlineCount, 4);
  assert.equal(summary.totalCount, 5);
  assert.equal(summary.totalDownloadBps, 62_000_000);
  assert.equal(summary.totalUploadBps, 4_000_000);
  assert.equal(summary.maxDeviceRateBps, 51_000_000);
  assert.equal(summary.maxSubnetRateBps, 66_000_000);

  // Unassigned enrolled devices always sort into a trailing unassigned lane, and disabled metrics stay null.
  const offlineMetrics = sampleInventory(false);
  const rowsWithUnassigned = buildDeviceRows(
    [
      ...offlineMetrics.devices,
      {
        id: "device:dev-unassigned",
        name: "Spare Switch",
        mac: "02:aa:bb:00:09:99",
        hostname: null,
        ipv4: null,
        ipv6: [],
        ifaceName: null,
        lanNetworkId: null,
        lanName: null,
        tags: [],
        online: false,
        bound: true,
        lastActive: null,
        downloadBps: null,
        uploadBps: null,
        activeConnections: null,
        observation: null,
        binding: { id: "dev-unassigned", name: "Spare Switch", mac: "02:aa:bb:00:09:99", tag_ids: [] },
      },
    ],
    false,
    NOW,
  );
  const noTrafficLanes = buildSubnetSwimlanes(rowsWithUnassigned, networks, false, "Unassigned");
  assert.equal(noTrafficLanes.at(-1).isUnassigned, true);
  assert.equal(noTrafficLanes.at(-1).name, "Unassigned");
  assert.ok(noTrafficLanes.every((lane) => lane.downloadBps === null && lane.uploadBps === null));
});

test("24-scan subnet pulse aggregates per-slot counts, right-aligns shorter trails, and handles unknown state", () => {
  const { devices, networks, trafficAvailable } = sampleInventory(true);
  const rows = buildDeviceRows(devices, trafficAvailable, NOW);
  const homeLane = buildSubnetSwimlanes(rows, networks, trafficAvailable, "Unassigned")
    .find((lane) => lane.name === "Home LAN");

  // Home LAN has 2 devices with known 24-slot presence (dev-match: all 24 true; dev-mismatch: slots 6..23 true)
  assert.equal(homeLane.pulse.known, true);
  assert.equal(homeLane.pulse.slotCount, 24);
  assert.equal(homeLane.pulse.trackedCount, 2);
  assert.equal(homeLane.pulse.counts[0], 1);
  assert.equal(homeLane.pulse.counts[5], 1);
  assert.equal(homeLane.pulse.counts[6], 2);
  assert.equal(homeLane.pulse.counts[23], 2);
  assert.equal(homeLane.pulse.peakCount, 2);
  assert.equal(homeLane.pulse.latestCount, 2);

  // Shorter trail right-aligns to latest scan slot and keeps leading slots unobserved (observedCounts=0)
  const shortTrailDevice = {
    ...rows[0],
    presence: summarizePresence([true, false, true]),
  };
  const alignedPulse = computeSubnetPresencePulse([shortTrailDevice], 6);
  assert.deepEqual(alignedPulse.counts, [0, 0, 0, 1, 0, 1]);
  assert.deepEqual(alignedPulse.observedCounts, [0, 0, 0, 1, 1, 1]);
  assert.equal(alignedPulse.latestCount, 1);

  // Devices without presence data yield honest unknown pulse
  const unknownPulse = computeSubnetPresencePulse([
    rows.find((row) => row.id === "entry:ent-unnamed"),
    rows.find((row) => row.id === "device:dev-offline"),
  ]);
  assert.equal(unknownPulse.known, false);
  assert.equal(unknownPulse.trackedCount, 0);
  assert.deepEqual(unknownPulse.counts, []);
});

test("DHCP lease remaining ratio and dual-tone rate bar scaling cover all boundary conditions", () => {
  // Missing / invalid timestamps or non-positive lease duration -> null (triggers Clock fallback)
  assert.equal(computeLeaseRemainingRatio(null, NOW + 1000, NOW), null);
  assert.equal(computeLeaseRemainingRatio(NOW - 1000, null, NOW), null);
  assert.equal(computeLeaseRemainingRatio(NOW, NOW, NOW), null);
  assert.equal(computeLeaseRemainingRatio(NOW + 5000, NOW, NOW), null);
  assert.equal(computeLeaseRemainingRatio(Number.NaN, NOW + 1000, NOW), null);

  // Expired -> 0, midpoint -> 0.5, clock skew before last_request -> clamped to 1
  assert.equal(computeLeaseRemainingRatio(NOW - 10_000, NOW - 1, NOW), 0);
  assert.equal(computeLeaseRemainingRatio(NOW - 10_000, NOW, NOW), 0);
  assert.equal(computeLeaseRemainingRatio(NOW - 5_000, NOW + 5_000, NOW), 0.5);
  assert.equal(computeLeaseRemainingRatio(NOW + 1_000, NOW + 11_000, NOW), 1);

  // Dual-tone rate bar: zero or invalid stays strictly silent (0%), positive rates scale monotonically
  assert.deepEqual(computeRateBarSegments(0, 0, 100_000_000), { totalPct: 0, downloadPct: 0, uploadPct: 0 });
  assert.deepEqual(computeRateBarSegments(null, null, 100_000_000), { totalPct: 0, downloadPct: 0, uploadPct: 0 });
  assert.deepEqual(computeRateBarSegments(10_000, 5_000, 0), { totalPct: 0, downloadPct: 0, uploadPct: 0 });

  const full = computeRateBarSegments(75_000_000, 25_000_000, 100_000_000);
  assert.equal(Math.round(full.totalPct), 100);
  assert.equal(Math.round(full.downloadPct), 75);
  assert.equal(Math.round(full.uploadPct), 25);

  const trickle = computeRateBarSegments(100, 0, 100_000_000);
  assert.ok(trickle.totalPct >= 6 && trickle.totalPct < full.totalPct);
  assert.equal(trickle.uploadPct, 0);

  // Short chip name keeps long hostnames compact and unnamed devices anchored to last octets
  const { devices, trafficAvailable } = sampleInventory(true);
  const rows = buildDeviceRows(devices, trafficAvailable, NOW);
  const longHost = rows.find((r) => r.id === "entry:ent-host-only");
  const unnamed = rows.find((r) => r.id === "entry:ent-unnamed");
  const shortHost = formatChipShortName(longHost, "Unnamed device");
  assert.ok(shortHost.length <= 13 && shortHost.includes("…"));
  assert.equal(formatChipShortName(unnamed, "Unnamed device"), ".2.2");
});
