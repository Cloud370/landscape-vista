import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildExposureStageSummary,
  buildSecurityContextIndex,
  collapseIpv6Ports,
  collapseNatV4Pairs,
  facetSecurityRules,
  groupSecurityRules,
  securityRules,
  filterNatV4Spans,
  filterSecurityBundle,
  isUnspecifiedIpv6,
  parseCidrInput,
  parseGeoKeyInput,
  replaceNatV4Pair,
  resolveNatV4Target,
  resolveNatV6Targets,
  resolveWanLink,
  summarizeProtocols,
} from "../../src/features/network/security/security-workbench-model.ts";
import { buildSecurityBundle, natV4PortRange } from "../../src/lib/domain/security.ts";

const WAN_FIBER = "11111111-1111-4111-8111-111111111101";
const WAN_5G = "11111111-1111-4111-8111-111111111102";
const DEV_NAS = "22222222-2222-4222-8222-222222222201";
const DEV_WORKSTATION = "22222222-2222-4222-8222-222222222202";
const DEV_CONSOLE = "22222222-2222-4222-8222-222222222203";

function sampleContext() {
  return buildSecurityContextIndex(
    [
      { id: WAN_FIBER, name: "Fiber", ifaceName: "ppp1", ipv4: "203.0.113.8", ipv6Prefix: "2001:db8:100::/56" },
      { id: WAN_5G, name: "5G Backup", ifaceName: "enp4s0", ipv4: "198.51.100.12" },
    ],
    [
      {
        deviceId: DEV_NAS,
        name: "Home NAS",
        ipv4: "192.0.2.20",
        ipv6: ["2001:db8:300::20", "fe80::20"],
        online: true,
      },
      {
        deviceId: DEV_WORKSTATION,
        name: "Build-Workstation",
        ipv4: "192.0.2.15",
        ipv6: ["2001:db8:300::15"],
        online: true,
      },
      {
        deviceId: DEV_CONSOLE,
        name: "Game Console",
        ipv4: "192.0.2.42",
        ipv6: [],
        online: false,
      },
    ],
  );
}

function sampleBundle() {
  return buildSecurityBundle({
    blacklists: [
      {
        id: "bl-1",
        enable: true,
        remark: "Botnet Shield",
        source: [
          { t: "config", ip: "198.51.100.0", prefix: 24 },
          { t: "config", ip: "2001:db8:bad::", prefix: 48 },
          { t: "geo_key", name: "geoip", key: "botnet", inverse: false, attribute_key: null },
        ],
        update_at: 100.5,
      },
      {
        id: "bl-2",
        enable: false,
        remark: "Paused Staging List",
        source: [{ t: "config", ip: "203.0.113.0", prefix: 24 }],
        update_at: 101.5,
      },
    ],
    nat4: [
      {
        id: "nat4-nas",
        enable: true,
        remark: "NAS HTTPS",
        wan_link_id: WAN_FIBER,
        l4_protocols: [6],
        lan_target: { t: "address", ipv4: "192.0.2.20" },
        mapping_pair_ports: [
          { wan_port: 80, lan_port: 80 },
          { wan_port: 443, lan_port: 443 },
          { wan_port: 8443, lan_port: 443 },
        ],
        update_at: 200.5,
      },
      {
        id: "nat4-console",
        enable: true,
        remark: "Console Lobby",
        wan_link_id: WAN_FIBER,
        l4_protocols: [6, 17],
        lan_target: { t: "device", device_id: DEV_CONSOLE },
        mapping_pair_ports: natV4PortRange(25565, 25575, 25565),
        update_at: 201.5,
      },
      {
        id: "nat4-local-wg",
        enable: true,
        remark: "WireGuard",
        wan_link_id: null,
        l4_protocols: [17],
        lan_target: { t: "local" },
        mapping_pair_ports: [{ wan_port: 51820, lan_port: 51820 }],
        update_at: 202.5,
      },
      {
        id: "nat4-raw-disabled",
        enable: false,
        remark: "Paused Raw Host",
        wan_link_id: WAN_5G,
        l4_protocols: [6],
        lan_target: { t: "address", ipv4: "192.0.2.88" },
        mapping_pair_ports: [{ wan_port: 9090, lan_port: 8080 }],
        update_at: 203.5,
      },
    ],
    nat6: [
      {
        id: "nat6-nas",
        enable: true,
        remark: "NAS IPv6 Direct",
        wan_link_id: WAN_FIBER,
        l4_protocols: [6, 17],
        lan_target: { t: "device", device_ids: [DEV_NAS] },
        port_config: { mode: "ports", ports: [443, 8443] },
        update_at: 300.5,
      },
      {
        id: "nat6-workstation-all",
        enable: true,
        remark: "Workstation All Ports",
        wan_link_id: WAN_FIBER,
        l4_protocols: [6],
        lan_target: { t: "device", device_ids: [DEV_WORKSTATION] },
        port_config: { mode: "all" },
        update_at: 301.5,
      },
      {
        id: "nat6-disabled-all",
        enable: false,
        remark: "Disabled Wide Open Rule",
        wan_link_id: WAN_5G,
        l4_protocols: [17],
        lan_target: { t: "address", ipv6: "2001:db8:400::55" },
        port_config: { mode: "all" },
        update_at: 302.5,
      },
    ],
  });
}

test("collapseNatV4Pairs collapses contiguous equal and shifted +1 spans while separating offset shifts and gaps", () => {
  assert.deepEqual(collapseNatV4Pairs([]), []);

  const raw = [
    { wan_port: 82, lan_port: 82 },
    { wan_port: 80, lan_port: 80 },
    { wan_port: 81, lan_port: 81 },
    { wan_port: 443, lan_port: 443 },
    { wan_port: 8443, lan_port: 443 },
    { wan_port: 18080, lan_port: 8080 },
    { wan_port: 18081, lan_port: 8081 },
    { wan_port: 18082, lan_port: 8082 },
    // Same WAN progression (18083) but shifted LAN port breaks contiguity:
    { wan_port: 18083, lan_port: 9090 },
    { wan_port: 18084, lan_port: 9091 },
  ];
  const snapshot = raw.map((p) => ({ ...p }));
  const spans = collapseNatV4Pairs(raw);

  // Input array is never mutated
  assert.deepEqual(raw, snapshot);

  assert.deepEqual(
    spans.map((s) => ({
      wanLabel: s.wanLabel,
      lanLabel: s.lanLabel,
      pairLabel: s.pairLabel,
      count: s.count,
      translated: s.translated,
    })),
    [
      { wanLabel: "80-82", lanLabel: "80-82", pairLabel: "80-82", count: 3, translated: false },
      { wanLabel: "443", lanLabel: "443", pairLabel: "443", count: 1, translated: false },
      { wanLabel: "8443", lanLabel: "443", pairLabel: "8443 -> 443", count: 1, translated: true },
      {
        wanLabel: "18080-18082",
        lanLabel: "8080-8082",
        pairLabel: "18080-18082 -> 8080-8082",
        count: 3,
        translated: true,
      },
      {
        wanLabel: "18083-18084",
        lanLabel: "9090-9091",
        pairLabel: "18083-18084 -> 9090-9091",
        count: 2,
        translated: true,
      },
    ],
  );
});

test("summarizeProtocols and target/WAN resolution classify all variants cleanly", () => {
  assert.deepEqual(summarizeProtocols([6]), { tcp: true, udp: false, kind: "tcp" });
  assert.deepEqual(summarizeProtocols([17]), { tcp: false, udp: true, kind: "udp" });
  assert.deepEqual(summarizeProtocols([6, 17]), { tcp: true, udp: true, kind: "both" });
  assert.deepEqual(summarizeProtocols([]), { tcp: false, udp: false, kind: "none" });

  const ctx = sampleContext();
  assert.equal(resolveWanLink(WAN_FIBER.toUpperCase(), ctx)?.name, "Fiber");
  assert.equal(resolveWanLink(null, ctx), null);

  // IPv4 address matching unique enrolled device resolves to that device
  const nasViaIp = resolveNatV4Target({ t: "address", ipv4: "192.0.2.20" }, ctx);
  assert.equal(nasViaIp.kind, "device");
  assert.equal(nasViaIp.key, `device:${DEV_NAS}`);
  assert.equal(nasViaIp.label, "Home NAS");

  // Unknown raw IPv4 stays raw ipv4 target
  const rawV4 = resolveNatV4Target({ t: "address", ipv4: "192.0.2.88" }, ctx);
  assert.equal(rawV4.kind, "ipv4");
  assert.equal(rawV4.key, "ipv4:192.0.2.88");

  // Router Local resolves cleanly
  assert.equal(resolveNatV4Target({ t: "local" }, ctx).kind, "local");

  // Multi-device IPv6 target resolves each enrolled device and preserves unknown IDs
  const missingId = "33333333-3333-4333-8333-333333333399";
  const v6Targets = resolveNatV6Targets(
    { t: "device", device_ids: [DEV_NAS, missingId] },
    ctx,
  );
  assert.equal(v6Targets.length, 2);
  assert.equal(v6Targets[0]?.label, "Home NAS");
  assert.equal(v6Targets[0]?.address, "2001:db8:300::20");
  assert.equal(v6Targets[1]?.unresolvedDeviceId, missingId);
});

test("buildExposureStageSummary counts active exposures, IPv6 all-ports alerts, and unified target reverse-filter pills", () => {
  const ctx = sampleContext();
  const bundle = sampleBundle();
  const summary = buildExposureStageSummary(bundle, ctx);

  // Active IPv4: 3 enabled (3 + 11 + 1 = 15 ports), 4 total
  assert.equal(summary.activeNatV4Rules, 3);
  assert.equal(summary.totalNatV4Rules, 4);
  assert.equal(summary.exposedNatV4PortCount, 15);

  // Active IPv6: 2 enabled (1 discrete with 2 ports, 1 enabled all-ports), 3 total (2 total all-ports)
  assert.equal(summary.activeNatV6Rules, 2);
  assert.equal(summary.totalNatV6Rules, 3);
  assert.equal(summary.exposedNatV6PortCount, 2);
  assert.equal(summary.activeV6AllPortsCount, 1);
  assert.equal(summary.totalV6AllPortsCount, 2);

  // Active Blacklists: 1 enabled (2 CIDR + 1 GeoIP = 3 entries), 2 total
  assert.equal(summary.activeBlacklistRules, 1);
  assert.equal(summary.totalBlacklistRules, 2);
  assert.equal(summary.activeCidrCount, 2);
  assert.equal(summary.activeGeoCount, 1);
  assert.equal(summary.totalActiveBlockEntries, 3);

  // Target with active IPv6 all-ports exposure sorts first for immediate operator attention
  assert.equal(summary.exposedTargets[0]?.key, `device:${DEV_WORKSTATION}`);
  assert.equal(summary.exposedTargets[0]?.hasActiveV6AllPorts, true);

  // Home NAS unifies its IPv4 (via IP match) and IPv6 (via device_id) rules under one target pill
  const nasTarget = summary.exposedTargets.find((t) => t.key === `device:${DEV_NAS}`);
  assert.ok(nasTarget);
  assert.deepEqual(nasTarget.v4RuleIds, ["nat4-nas"]);
  assert.deepEqual(nasTarget.v6RuleIds, ["nat6-nas"]);
  assert.equal(nasTarget.activeRuleCount, 2);
  assert.equal(nasTarget.hasActiveV6AllPorts, false);
});

test("filterSecurityBundle reverse-filters IPv4/IPv6 rules by internal target, tabs, and multi-token search", () => {
  const ctx = sampleContext();
  const bundle = sampleBundle();

  // Reverse-filter by Home NAS: returns both IPv4 & IPv6 rules exposing Home NAS, hides global blacklists
  const nasFiltered = filterSecurityBundle(bundle, ctx, {
    tab: "all",
    search: "",
    targetKey: `device:${DEV_NAS}`,
  });
  assert.deepEqual(nasFiltered.nat4.map((r) => r.config.id), ["nat4-nas"]);
  assert.deepEqual(nasFiltered.nat6.map((r) => r.config.id), ["nat6-nas"]);
  assert.equal(nasFiltered.blacklists.length, 0);
  assert.equal(nasFiltered.totalMatched, 2);

  // Search by translated range / port + protocol (also retains UDP all-port IPv6 rules)
  const portSearch = filterSecurityBundle(bundle, ctx, {
    tab: "all",
    search: "25565 udp",
    targetKey: null,
  });
  assert.deepEqual(portSearch.nat4.map((r) => r.config.id), ["nat4-console"]);
  assert.deepEqual(portSearch.nat6.map((r) => r.config.id), ["nat6-disabled-all"]);

  // Search GeoIP reference in blacklist tab
  const geoSearch = filterSecurityBundle(bundle, ctx, {
    tab: "blacklist",
    search: "geoip:botnet",
    targetKey: null,
  });
  assert.deepEqual(geoSearch.blacklists.map((r) => r.config.id), ["bl-1"]);
  assert.equal(geoSearch.nat4.length, 0);
});

test("CIDR, GeoIP, and unspecified IPv6 input parsers enforce strict boundaries", () => {
  assert.deepEqual(parseCidrInput("198.51.100.0/24"), { ip: "198.51.100.0", prefix: 24 });
  assert.deepEqual(parseCidrInput("2001:db8:bad::/48"), { ip: "2001:db8:bad::", prefix: 48 });
  assert.equal(parseCidrInput("198.51.100.0/33"), null);
  assert.equal(parseCidrInput("2001:db8::/129"), null);
  assert.equal(parseCidrInput("198.51.100.999/24"), null);
  assert.equal(parseCidrInput("not-a-cidr"), null);

  assert.deepEqual(parseGeoKeyInput("geoip:botnet"), { name: "geoip", key: "botnet" });
  assert.equal(parseGeoKeyInput("geoip:"), null);
  assert.equal(parseGeoKeyInput(":botnet"), null);

  assert.equal(isUnspecifiedIpv6("::"), true);
  assert.equal(isUnspecifiedIpv6("0:0:0:0:0:0:0:0"), true);
  assert.equal(isUnspecifiedIpv6("2001:db8::1"), false);
});

test("regression: numeric port search includes IPv6 all-port exposures", () => {
  const bundle = buildSecurityBundle({
    blacklists: [],
    nat4: [],
    nat6: [
      {
        id: "v6-all",
        enable: true,
        remark: "Open Workstation",
        l4_protocols: [6, 17],
        wan_link_id: null,
        lan_target: { t: "address", ipv6: "2001:db8:300::15" },
        port_config: { mode: "all" },
      },
      {
        id: "v6-443",
        enable: true,
        remark: "Web Only",
        l4_protocols: [6],
        wan_link_id: null,
        lan_target: { t: "address", ipv6: "2001:db8:300::20" },
        port_config: { mode: "ports", ports: [443] },
      },
    ],
  });
  const ctx = buildSecurityContextIndex([], []);
  const res = filterSecurityBundle(bundle, ctx, { tab: "all", search: "22", targetKey: null });
  assert.deepEqual(res.nat6.map((row) => row.config.id), ["v6-all"]);
});

test("IPv4 editor replaces its selected WAN port and rejects collisions", () => {
  const pairs = [{ wan_port: 80, lan_port: 80 }, { wan_port: 443, lan_port: 8443 }];
  assert.deepEqual(replaceNatV4Pair(pairs, 80, { wan_port: 8080, lan_port: 80 }), [
    { wan_port: 443, lan_port: 8443 }, { wan_port: 8080, lan_port: 80 },
  ]);
  assert.equal(replaceNatV4Pair(pairs, 80, { wan_port: 443, lan_port: 443 }), null);
  assert.equal(replaceNatV4Pair(pairs, null, { wan_port: 443, lan_port: 443 }), null);
  assert.deepEqual(replaceNatV4Pair(pairs, 443, { wan_port: 443, lan_port: 443 }), [
    { wan_port: 80, lan_port: 80 }, { wan_port: 443, lan_port: 443 },
  ]);
  assert.equal(pairs[1].lan_port, 8443);
});

test("IPv4 editor finds ports inside both sides of a translated range", () => {
  const spans = collapseNatV4Pairs(natV4PortRange(18080, 18082, 8080));
  assert.deepEqual(filterNatV4Spans(spans, "18081"), spans);
  assert.deepEqual(filterNatV4Spans(spans, " 8081 "), spans);
  assert.deepEqual(filterNatV4Spans(spans, "18083"), []);
  assert.deepEqual(filterNatV4Spans(spans, "808"), []);
  assert.deepEqual(filterNatV4Spans(spans, "18080-18082"), spans);
});

test("quick filters cross-count matching protocols and states without treating an all-port rule as a named service", () => {
  const context = sampleContext();
  const view = filterSecurityBundle(sampleBundle(), context, { tab: "all", search: "", targetKey: null });
  const rules = securityRules(view, context);
  const result = facetSecurityRules(rules, { protocol: "tcp", status: "enabled", port: "web" });
  assert.deepEqual(result.rows.map(({ entry }) => entry.config.id), ["nat4-nas"]);
  assert.deepEqual(result.protocols, { all: 2, tcp: 1, udp: 0, both: 1 });
  assert.deepEqual(result.statuses, { all: 1, enabled: 1, disabled: 0 });
  assert.equal(result.ports.risk, 1);

  const risk = facetSecurityRules(rules, { protocol: "all", status: "disabled", port: "risk" });
  assert.deepEqual(risk.rows.map(({ entry }) => entry.config.id), ["nat6-disabled-all"]);
  assert.deepEqual(risk.statuses, { all: 2, enabled: 1, disabled: 1 });
  assert.deepEqual(collapseIpv6Ports([10002, 443, 10000, 10001, 10002]), ["443", "10000-10002"]);
});

test("device groups join address-based IPv4 mappings and device-based IPv6 rules", () => {
  const context = sampleContext();
  const view = filterSecurityBundle(sampleBundle(), context, { tab: "all", search: "", targetKey: null });
  const rules = securityRules(view, context);
  const groups = groupSecurityRules(rules, null);
  const nas = groups.find(({ key }) => key === `device:${DEV_NAS}`);
  assert.equal(nas.target.address, "192.0.2.20");
  assert.deepEqual(nas.rows.map(({ entry }) => entry.config.id), ["nat4-nas", "nat6-nas"]);
  assert.equal(groups.at(-1).key, "blacklist");
});
