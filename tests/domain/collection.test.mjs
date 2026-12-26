import assert from "node:assert/strict";
import { test } from "node:test";
import {
  applyLiveOrderLock,
  compareNaturalName,
  computeEmptyRecovery,
  computeFacetCounts,
  extractActiveTokenDraft,
  extractQueryPrefixDraft,
  formatQueryToken,
  insertQueryTokenPrefix,
  ipv4ToSortableNumber,
  matchesIp,
  matchesMac,
  matchesRowTerm,
  matchesText,
  normalizeMacForSearch,
  parseQuery,
  readCollectionFromSearchParams,
  removeQueryText,
  removeQueryToken,
  serializeQuery,
  sortCollectionItems,
  stripActiveTokenDraft,
  upsertQueryToken,
  writeCollectionToSearchParams,
} from "../../src/lib/domain/collection/index.ts";
import {
  buildAttributionCatalog,
  partitionHistoryLongTail,
  projectAttributionGroup,
  resolveActiveSubRowFocus,
  resolveReadableFlowToken,
  rowMatchesFlowNeedle,
} from "../../src/features/insights/traffic-attribution-model.ts";
import { mapLiveOverview } from "../../src/lib/domain/overview-live.ts";
import {
  createLiveTrafficSmootherState,
  stepLiveTrafficSmoothing,
} from "../../src/lib/domain/traffic-flow.ts";

test("parseQuery and serializer handle free text, quoted Unicode tokens, and preserve IPv6/MAC colons", () => {
  const allowed = new Set(["flow", "exit", "source", "ip"]);

  const parsed = parseQuery('Apple flow:"测试 openai" source:lan 2001:db8::12 02:83:e7', allowed);
  assert.deepEqual(parsed.terms, ["Apple", "2001:db8::12", "02:83:e7"]);
  assert.equal(parsed.text, "Apple 2001:db8::12 02:83:e7");
  assert.deepEqual(
    parsed.tokens.map((t) => [t.key, t.value]),
    [
      ["flow", "测试 openai"],
      ["source", "lan"],
    ],
  );

  // Round-trip serialization quotes values with whitespace and preserves plain tokens
  assert.equal(formatQueryToken("flow", "测试 openai"), 'flow:"测试 openai"');
  assert.equal(formatQueryToken("source", "lan"), "source:lan");
  const serialized = serializeQuery({ tokens: parsed.tokens, terms: parsed.terms });
  const reparsed = parseQuery(serialized, allowed);
  assert.deepEqual(reparsed.terms, parsed.terms);
  assert.deepEqual(
    reparsed.tokens.map((t) => [t.key, t.value]),
    parsed.tokens.map((t) => [t.key, t.value]),
  );

  // Token upsert replaces trailing incomplete prefix and avoids duplicates
  const upserted = upsertQueryToken("Apple flow:hk", "flow", "HK Stream", allowed);
  assert.equal(upserted, 'flow:"HK Stream" Apple');
  const deduped = upsertQueryToken(upserted, "flow", "hk stream", allowed);
  assert.equal(deduped, 'flow:"HK Stream" Apple');

  // Token removal and free-text removal leave other segments intact
  assert.equal(removeQueryToken(upserted, "flow", "HK Stream", allowed), "Apple");
  assert.equal(removeQueryText(upserted, allowed), 'flow:"HK Stream"');

  // Active token draft detection & exact [start, end] replacement (including unclosed quoted drafts)
  const unquotedDraft = extractActiveTokenDraft("mac flow:hk", allowed);
  assert.ok(unquotedDraft);
  assert.equal(unquotedDraft.key, "flow");
  assert.equal(unquotedDraft.partial, "hk");

  const quotedDraft = extractActiveTokenDraft('mac flow:"HK St', allowed);
  assert.ok(quotedDraft);
  assert.equal(quotedDraft.key, "flow");
  assert.equal(quotedDraft.partial, "HK St");
  assert.equal(quotedDraft.start, 4);
  assert.equal(quotedDraft.end, 'mac flow:"HK St'.length);
  // Replacing a quoted draft never leaves broken quote remnants
  assert.equal(
    upsertQueryToken('mac flow:"HK St', "flow", "HK Stream", allowed),
    'flow:"HK Stream" mac',
  );
  // Incomplete drafts (`flow:` and unclosed `flow:"HK St`) never self-filter committed parseQuery or candidates
  assert.deepEqual(parseQuery("flow:", allowed).tokens, []);
  assert.deepEqual(parseQuery('source:lan flow:"HK St', allowed).tokens.map((t) => [t.key, t.value]), [
    ["source", "lan"],
  ]);
  assert.equal(stripActiveTokenDraft('source:lan flow:"HK St', allowed), "source:lan");
  assert.equal(extractActiveTokenDraft("2001:db8::12", allowed), null);
});

test("autocomplete replaces the partial prefix and preserves earlier query terms", () => {
  const allowed = new Set(["flow", "source"]);
  const draft = "flo";
  assert.equal(extractQueryPrefixDraft(draft), "flo");
  const prefix = insertQueryTokenPrefix(draft, "flow");
  assert.equal(prefix, "flow:");
  assert.equal(upsertQueryToken(prefix, "flow", "42", allowed), "flow:42");

  const existing = 'source:lan "work laptop" FLO';
  assert.equal(extractQueryPrefixDraft(existing), "FLO");
  const next = insertQueryTokenPrefix(existing, "flow");
  assert.equal(next, 'source:lan "work laptop" flow:');
  assert.equal(upsertQueryToken(next, "flow", "42", allowed), 'source:lan flow:42 "work laptop"');
  assert.equal(insertQueryTokenPrefix("laptop ", "flow"), "laptop flow:");
});

test("URL search params codec supports deep-link ?ip=/?flow= injection and preserves unrelated params", () => {
  const allowedTokens = new Set(["flow", "exit", "source", "ip"]);
  const incoming = new URLSearchParams(
    "guide=trafficAttribution&ip=192.0.2.30&flow=HK%20Stream&route=route:flow:102&sort=download:asc&preset=all",
  );
  const state = readCollectionFromSearchParams(incoming, {
    facetKeys: ["route", "exit", "source"],
    allowedTokenKeys: allowedTokens,
    externalTokenParams: ["ip", "flow"],
    allowedSortKeys: ["device", "download", "upload", "share"],
    allowedPresets: ["active", "all", "unattributed", "router"],
  });

  assert.equal(state.q, 'ip:192.0.2.30 flow:"HK Stream"');
  assert.deepEqual(state.facets, { route: ["route:flow:102"] });
  assert.equal(state.preset, "all");
  assert.deepEqual(state.sort, { key: "download", dir: "asc" });

  // Writing back preserves unrelated `guide` param and omits default preset/sort
  const writtenDefault = writeCollectionToSearchParams(
    incoming,
    { q: "", facets: {}, preset: "active", sort: { key: "share", dir: "desc" } },
    {
      facetKeys: ["route", "exit", "source"],
      externalTokenParams: ["ip", "flow"],
      defaultPreset: "active",
      defaultSort: { key: "share", dir: "desc" },
    },
  );
  assert.equal(writtenDefault.toString(), "guide=trafficAttribution");
});

test("matchers handle IPv4/IPv6 prefix & substring, separator-agnostic MAC, CJK/Latin text, and numeric IPv4", () => {
  assert.equal(matchesIp("192.0.2.30", "192.0.2."), true);
  assert.equal(matchesIp("192.0.2.30", ".30"), true);
  assert.equal(matchesIp("2001:db8:100::12/64", "2001:DB8:100"), true);
  assert.equal(matchesIp("192.0.2.30", "10.0.0."), false);

  assert.equal(normalizeMacForSearch("02-83:E7.29 11:04"), "0283e7291104");
  assert.equal(matchesMac("02:83:e7:29:11:04", "02-83-e7"), true);
  assert.equal(matchesMac("02:83:e7:29:11:04", "0283.e729"), true);
  assert.equal(matchesMac("02:83:e7:29:11:04", "E72911"), true);
  assert.equal(matchesMac("02:83:e7:29:11:04", "g"), false);

  assert.equal(matchesText("客厅 Apple TV", "apple"), true);
  assert.equal(matchesText("分流-家宽", "家宽"), true);
  assert.equal(
    matchesRowTerm(
      { texts: ["Synology NAS", "Work"], ips: ["192.0.2.2"], macs: ["02:11:32:aa:90:12"] },
      "1132aa",
    ),
    true,
  );

  assert.equal(ipv4ToSortableNumber("192.0.2.2"), 3221225986);
  assert.ok(ipv4ToSortableNumber("192.0.2.2") < ipv4ToSortableNumber("192.0.2.12"));
  assert.ok(ipv4ToSortableNumber("192.0.2.12") < ipv4ToSortableNumber("192.0.2.30"));
  assert.equal(ipv4ToSortableNumber("999.0.2.1"), null);
  assert.equal(ipv4ToSortableNumber("2001:db8::1"), null);
});

test("computeFacetCounts computes cross-faceted counts, auto-hides single-option facets, and attributes empty recovery", () => {
  const rows = [
    { id: "1", name: "TV", flow: "HK Stream", exit: "mi-01", source: "lan" },
    { id: "2", name: "Mac", flow: "Work", exit: "xray", source: "lan" },
    { id: "3", name: "NAS", flow: "Default", exit: "Fiber", source: "lan" },
    { id: "4", name: "Router", flow: "Default", exit: "Fiber", source: "router" },
  ];
  const specs = [
    { id: "flow", label: "Flow", getValues: (r) => [r.flow] },
    { id: "exit", label: "Exit", getValues: (r) => [r.exit] },
    { id: "source", label: "Source", getValues: (r) => [r.source] },
  ];

  // Selecting flow=Default filters exit & source counts, while flow still reports sibling counts across all rows
  const facets = computeFacetCounts(rows, specs, { flow: ["Default"] });
  const flowFacet = facets.find((f) => f.id === "flow");
  const exitFacet = facets.find((f) => f.id === "exit");
  const sourceFacet = facets.find((f) => f.id === "source");
  assert.deepEqual(
    flowFacet.options.map((o) => [o.value, o.count]),
    [
      ["Default", 2],
      ["HK Stream", 1],
      ["Work", 1],
    ],
  );
  // Under flow=Default, only exit=Fiber exists (<= 1 distinct option, unselected) -> auto-hidden!
  assert.equal(exitFacet.options.length, 1);
  assert.equal(exitFacet.hidden, true);
  assert.deepEqual(
    sourceFacet.options.map((o) => [o.value, o.count]),
    [
      ["lan", 1],
      ["router", 1],
    ],
  );
  assert.equal(sourceFacet.hidden, false);

  // Over-filtered empty recovery ranks dropping the condition that restores the most rows
  const conditions = [
    { id: "flow:Work", kind: "facet", key: "flow", value: "Work", label: "Flow", valueLabel: "Work" },
    { id: "source:router", kind: "facet", key: "source", value: "router", label: "Source", valueLabel: "Router" },
  ];
  const hints = computeEmptyRecovery(conditions, (excludedId) => {
    if (excludedId === "flow:Work") return 1; // source:router alone matches 1 row
    if (excludedId === "source:router") return 1; // flow:Work alone matches 1 row
    return 0;
  });
  assert.equal(hints.length, 2);
  assert.equal(hints[0].recoveredCount, 1);

  // When one condition recovers strictly more rows, it ranks first
  const asymmetric = computeEmptyRecovery(
    [
      { id: "a", kind: "facet", key: "flow", label: "Flow", valueLabel: "Work" },
      { id: "b", kind: "text", key: "q", label: "Search", valueLabel: "none" },
      { id: "c", kind: "facet", key: "source", label: "Source", valueLabel: "LAN" },
    ],
    (excludedId) => (excludedId === "b" ? 3 : excludedId === "a" ? 1 : 0),
  );
  assert.deepEqual(
    asymmetric.map((h) => [h.condition.id, h.recoveredCount]),
    [
      ["b", 3],
      ["a", 1],
    ],
  );
});

test("compareNaturalName puts named devices before bare IPv4 sorted numerically, and applyLiveOrderLock freezes & guards jitter", () => {
  const namedAndBare = [
    { id: "ip30", name: "192.0.2.30", isUnnamed: true, ip: "192.0.2.30" },
    { id: "node10", name: "Node 10", isUnnamed: false, ip: "192.0.2.10" },
    { id: "ip2", name: "192.0.2.2", isUnnamed: true, ip: "192.0.2.2" },
    { id: "node2", name: "Node 2", isUnnamed: false, ip: "192.0.2.20" },
    { id: "ip12", name: "192.0.2.12", isUnnamed: true, ip: "192.0.2.12" },
  ];
  const sortedNames = sortCollectionItems(
    namedAndBare,
    { key: "device", dir: "asc" },
    { device: compareNaturalName },
    (item) => item.id,
  );
  assert.deepEqual(
    sortedNames.map((item) => item.name),
    ["Node 2", "Node 10", "192.0.2.2", "192.0.2.12", "192.0.2.30"],
  );

  // Live order lock: frozen pins existing order, updates values in place, appends newcomers at tail
  const comparators = { rate: (a, b) => a.rate - b.rate };
  const frame1 = [
    { id: "a", rate: 100 },
    { id: "b", rate: 80 },
  ];
  const step1 = applyLiveOrderLock({
    items: frame1,
    getId: (x) => x.id,
    sort: { key: "rate", dir: "desc" },
    comparators,
    frozen: false,
    prevOrder: null,
  });
  assert.deepEqual(step1.items.map((x) => x.id), ["a", "b"]);
  assert.equal(step1.pendingReorderCount, 0);

  // While frozen: `b` overtakes `a` and `c` enters with highest rate -> order stays [a, b, c], values update
  // Ideal is [c, b, a], so 2 rows (`a` and `c`) occupy a different index while `b` stays at index 1.
  const frame2 = [
    { id: "a", rate: 60 },
    { id: "b", rate: 120 },
    { id: "c", rate: 200 },
  ];
  const frozenStep = applyLiveOrderLock({
    items: frame2,
    getId: (x) => x.id,
    sort: { key: "rate", dir: "desc" },
    comparators,
    frozen: true,
    prevOrder: step1.nextOrder,
  });
  assert.deepEqual(frozenStep.items.map((x) => [x.id, x.rate]), [
    ["a", 60],
    ["b", 120],
    ["c", 200],
  ]);
  assert.equal(frozenStep.pendingReorderCount, 2);

  // When all 3 rows would move (`ideal` = [b, c, a]), pendingReorderCount === 3
  const frozenAllMoved = applyLiveOrderLock({
    items: [
      { id: "a", rate: 60 },
      { id: "b", rate: 220 },
      { id: "c", rate: 150 },
    ],
    getId: (x) => x.id,
    sort: { key: "rate", dir: "desc" },
    comparators,
    frozen: true,
    prevOrder: frozenStep.nextOrder,
  });
  assert.equal(frozenAllMoved.pendingReorderCount, 3);

  // Changing sort direction while frozen immediately applies the new sort order
  const resortedWhileFrozen = applyLiveOrderLock({
    items: frame2,
    getId: (x) => x.id,
    sort: { key: "rate", dir: "asc" },
    comparators,
    frozen: true,
    prevOrder: frozenStep.nextOrder,
  });
  assert.deepEqual(resortedWhileFrozen.items.map((x) => x.id), ["a", "b", "c"]);
  assert.equal(resortedWhileFrozen.pendingReorderCount, 0);

  // Non-frozen hysteresis prevents 5% jitter swap, promotes >= 1.15x overtake,
  // and NEVER lets primary metric hysteresis overwrite sorting on another column (e.g. upload or name).
  const jitterFrame = [
    { id: "a", rate: 100 },
    { id: "b", rate: 105 },
  ];
  const held = applyLiveOrderLock({
    items: jitterFrame,
    getId: (x) => x.id,
    sort: { key: "rate", dir: "desc" },
    comparators,
    frozen: false,
    prevOrder: step1.nextOrder,
    hysteresisRatio: 1.15,
    getHysteresisMetric: (x, key) => (key === "rate" ? x.rate : null),
  });
  assert.deepEqual(held.items.map((x) => x.id), ["a", "b"]);

  const decisiveFrame = [
    { id: "a", rate: 100 },
    { id: "b", rate: 120 },
  ];
  const promoted = applyLiveOrderLock({
    items: decisiveFrame,
    getId: (x) => x.id,
    sort: { key: "rate", dir: "desc" },
    comparators,
    frozen: false,
    prevOrder: held.nextOrder,
    hysteresisRatio: 1.15,
    getHysteresisMetric: (x, key) => (key === "rate" ? x.rate : null),
  });
  assert.deepEqual(promoted.items.map((x) => x.id), ["b", "a"]);

  // Sorting by upload desc must NOT be overridden by total metricValue hysteresis on next poll
  const multiMetricComparators = {
    share: (a, b) => a.total - b.total,
    upload: (a, b) => a.upload - b.upload,
    device: (a, b) => a.name.localeCompare(b.name),
  };
  const getColMetric = (item, key) =>
    key === "share" ? item.total : key === "upload" ? item.upload : null;
  const poll1 = [
    { id: "dl-heavy", name: "Alpha", total: 900, upload: 10 },
    { id: "ul-heavy", name: "Beta", total: 100, upload: 80 },
  ];
  const ulOrder1 = applyLiveOrderLock({
    items: poll1,
    getId: (x) => x.id,
    sort: { key: "upload", dir: "desc" },
    comparators: multiMetricComparators,
    frozen: false,
    prevOrder: null,
    hysteresisRatio: 1.15,
    getHysteresisMetric: getColMetric,
  });
  assert.deepEqual(ulOrder1.items.map((x) => x.id), ["ul-heavy", "dl-heavy"]);
  // Next poll: dl-heavy still has 10x total traffic, ul-heavy still leads upload -> stays ul-heavy first!
  const ulOrder2 = applyLiveOrderLock({
    items: [
      { id: "dl-heavy", name: "Alpha", total: 1200, upload: 12 },
      { id: "ul-heavy", name: "Beta", total: 110, upload: 85 },
    ],
    getId: (x) => x.id,
    sort: { key: "upload", dir: "desc" },
    comparators: multiMetricComparators,
    frozen: false,
    prevOrder: ulOrder1.nextOrder,
    hysteresisRatio: 1.15,
    getHysteresisMetric: getColMetric,
  });
  assert.deepEqual(ulOrder2.items.map((x) => x.id), ["ul-heavy", "dl-heavy"]);

  // Descending name sort skips numeric hysteresis (returns null) and updates immediately
  const nameOrder1 = applyLiveOrderLock({
    items: poll1,
    getId: (x) => x.id,
    sort: { key: "device", dir: "desc" },
    comparators: multiMetricComparators,
    frozen: false,
    prevOrder: null,
    hysteresisRatio: 1.15,
    getHysteresisMetric: getColMetric,
  });
  assert.deepEqual(nameOrder1.items.map((x) => x.id), ["ul-heavy", "dl-heavy"]);
  const nameOrder2 = applyLiveOrderLock({
    items: [
      { id: "dl-heavy", name: "Zeta", total: 10, upload: 1 },
      { id: "ul-heavy", name: "Beta", total: 900, upload: 90 },
    ],
    getId: (x) => x.id,
    sort: { key: "device", dir: "desc" },
    comparators: multiMetricComparators,
    frozen: false,
    prevOrder: nameOrder1.nextOrder,
    hysteresisRatio: 1.15,
    getHysteresisMetric: getColMetric,
  });
  assert.deepEqual(nameOrder2.items.map((x) => x.id), ["dl-heavy", "ul-heavy"]);
});

test("live silent devices (0 bps with active connections) flow into attributionRows without polluting Watershed Sankey", () => {
  const running = { t: "running" };
  const at = Date.UTC(2026, 11, 25, 10, 0, 0);
  const reading = mapLiveOverview(
    {
      system: {
        cpus: [{ brand: "CPU", usage: 12, frequency: 2400 }],
        global_cpu_info: 12,
        global_cpu_temp: 40,
        uptime: 3600,
        load_avg: { one: 0.2, five: 0.2, fifteen: 0.1 },
        mem: { total_mem: 4096, used_mem: 1024, total_swap: 0, used_swap: 0 },
      },
      links: [
        {
          id: "wan-1",
          name: "Fiber",
          attach_iface_name: "eth0",
          session: { kind: { t: "ethernet" }, v4: { enable: true, model: { t: "dhcp_client", default_router: true } } },
          nat: { enable: true },
        },
      ],
      statuses: { "wan-1": { state: "running", session: running, ipv4: running } },
      runtimes: {},
      routing: { ipv4_wan: [{ owner: { Link: "wan-1" }, info: { ifindex: 7, default_route: true } }], ipv6_wan: [] },
      ifaces: {
        managed: [
          { config: { name: "eth0", zone_type: "wan" }, status: { iface_name: "eth0", index: 7 } },
          { config: { name: "br0", zone_type: "lan" }, status: { iface_name: "br0", index: 3 } },
        ],
        unmanaged: [],
      },
      networks: [{ id: "lan-1", iface_name: "br0" }],
      dhcp: { "lan-1": running },
      devices: [
        { entry_id: "d-active", display_name: "Work Laptop", iface_name: "br0", online: true, ipv4: { ip: "192.0.2.10" }, ipv6_addrs: [] },
        { entry_id: "d-silent", iface_name: "br0", online: true, ipv4: { ip: "192.0.2.71" }, ipv6_addrs: [] },
      ],
      metricStatus: running,
      metricConfig: { connect: { enabled: true }, dns: { enabled: true } },
      ifaceStats: [{ ifindex: 7, stats: { ingress_bps: 10_000_000, egress_bps: 1_000_000 } }],
      connections: [
        { src_ip: "192.0.2.10", flow_id: 0, l4_proto: 6, ingress_bps: 10_000_000, egress_bps: 1_000_000 },
        { src_ip: "192.0.2.71", flow_id: 0, l4_proto: 6, ingress_bps: 0, egress_bps: 0 },
        { src_ip: "192.0.2.71", flow_id: 0, l4_proto: 17, ingress_bps: 0, egress_bps: 0 },
      ],
      srcIpStats: [
        { ip: "192.0.2.10", stats: { ingress_bps: 10_000_000, egress_bps: 1_000_000, active_conns: 1 } },
        { ip: "192.0.2.71", stats: { ingress_bps: 0, egress_bps: 0, active_conns: 2 } },
      ],
      flows: [],
      rules: [],
    },
    at,
  );

  assert.equal(reading.topDevices.length, 1);
  assert.equal(reading.liveSilentDevices?.length, 1);
  assert.equal(reading.liveSilentDevices?.[0]?.name, "192.0.2.71");
  assert.equal(reading.liveSilentDevices?.[0]?.connectCount, 2);

  const snapshot = { ...reading, seriesByRange: { sample: { all: [], byWan: {} } } };
  const liveStep = stepLiveTrafficSmoothing(createLiveTrafficSmootherState(), snapshot, { resetKey: "silent" });

  // Watershed Sankey keeps strictly active devices
  assert.equal(liveStep.view.model.devices.length, 1);
  assert.equal(liveStep.view.model.devices[0]?.entryId, "d-active");

  // Attribution table includes both the active device and the silent device with connectCount === 2
  const silentRow = liveStep.view.attributionRows.find((r) => r.deviceId === "dev:d-silent");
  assert.ok(silentRow);
  assert.equal(silentRow.download, 0);
  assert.equal(silentRow.upload, 0);
  assert.equal(silentRow.connectCount, 2);
  assert.equal(silentRow.deviceUnnamed, true);
});

test("consecutive live snapshots preserve 64 bps recoveries, drop stale EMA on return to silent, keep multi-flow silent shares without mutating routes, and preserve mixed/non-LAN sources", () => {
  const running = { t: "running" };
  const baseAt = Date.UTC(2026, 11, 25, 11, 0, 0);
  const mkReading = (offsetMs, connections, srcIpStats) => {
    const reading = mapLiveOverview(
      {
        system: {
          cpus: [{ brand: "CPU", usage: 10, frequency: 2400 }],
          global_cpu_info: 10,
          global_cpu_temp: 40,
          uptime: 3600,
          load_avg: { one: 0.2, five: 0.2, fifteen: 0.1 },
          mem: { total_mem: 4096, used_mem: 1024, total_swap: 0, used_swap: 0 },
        },
        links: [
          {
            id: "wan-1",
            name: "Fiber",
            attach_iface_name: "eth0",
            session: { kind: { t: "ethernet" }, v4: { enable: true, model: { t: "static", ipv4: "203.0.113.8" } } },
            nat: { enable: true },
          },
        ],
        statuses: { "wan-1": { state: "running", session: running, ipv4: running } },
        runtimes: { "wan-1": { v4: { t: "ethernet", online: { local_ip: "203.0.113.8" } } } },
        routing: {
          ipv4_wan: [{ owner: { Link: "wan-1" }, info: { ifindex: 7, default_route: true, iface_ip: "203.0.113.8" } }],
          ipv6_wan: [],
        },
        ifaces: {
          managed: [
            { config: { name: "eth0", zone_type: "wan" }, status: { iface_name: "eth0", index: 7 } },
            { config: { name: "br0", zone_type: "lan" }, status: { iface_name: "br0", index: 3 } },
          ],
          unmanaged: [],
        },
        networks: [{ id: "lan-1", iface_name: "br0" }],
        dhcp: { "lan-1": running },
        devices: [
          { entry_id: "d-active", display_name: "ActiveBox", iface_name: "br0", online: true, ipv4: { ip: "192.0.2.10" }, ipv6_addrs: [] },
          { entry_id: "d-recover", display_name: "LowRateBox", iface_name: "br0", online: true, ipv4: { ip: "192.0.2.20" }, ipv6_addrs: [] },
          { entry_id: "d-mixed", display_name: "MixedBox", iface_name: "br0", online: true, ipv4: { ip: "192.0.2.30" }, ipv6_addrs: [] },
        ],
        metricStatus: running,
        metricConfig: { connect: { enabled: true }, dns: { enabled: true } },
        ifaceStats: [{ ifindex: 7, stats: { ingress_bps: 1_500_000, egress_bps: 200_000 } }],
        connections,
        srcIpStats,
        flows: [
          { enable: true, flow_id: 10, name: "FastLine", flow_targets: [{ target: { t: "interface", link_id: "wan-1" } }] },
          { enable: false, flow_id: 201, name: "DisabledSilentFlow", flow_targets: [] },
        ],
        rules: [],
      },
      baseAt + offsetMs,
    );
    return { ...reading, seriesByRange: { sample: { all: [], byWan: {} } } };
  };

  // Frame 1:
  // - d-active is active at 1 Mbps (1 conn)
  // - d-recover is silent across TWO flows (flow 0 with 2 conns + disabled flow 201 with 1 conn)
  // - d-mixed has 0 bps in connections, but positive 500 kbps in srcIpStats (must be active, NOT silent!)
  // - router WAN IP (203.0.113.8) is silent with 2 conns; external IP (198.51.100.77) is silent with 1 conn
  const snap1 = mkReading(
    0,
    [
      { src_ip: "192.0.2.10", flow_id: 10, l4_proto: 6, ingress_bps: 1_000_000, egress_bps: 0 },
      { src_ip: "192.0.2.20", flow_id: 0, l4_proto: 6, ingress_bps: 0, egress_bps: 0 },
      { src_ip: "192.0.2.20", flow_id: 0, l4_proto: 17, ingress_bps: 0, egress_bps: 0 },
      { src_ip: "192.0.2.20", flow_id: 201, l4_proto: 6, ingress_bps: 0, egress_bps: 0 },
      { src_ip: "192.0.2.30", flow_id: 0, l4_proto: 6, ingress_bps: 0, egress_bps: 0 },
      { src_ip: "203.0.113.8", flow_id: 0, l4_proto: 6, ingress_bps: 0, egress_bps: 0 },
      { src_ip: "203.0.113.8", flow_id: 0, l4_proto: 17, ingress_bps: 0, egress_bps: 0 },
      { src_ip: "198.51.100.77", flow_id: 0, l4_proto: 6, ingress_bps: 0, egress_bps: 0 },
    ],
    [
      { ip: "192.0.2.10", stats: { ingress_bps: 1_000_000, egress_bps: 0, active_conns: 1 } },
      { ip: "192.0.2.20", stats: { ingress_bps: 0, egress_bps: 0, active_conns: 3 } },
      { ip: "192.0.2.30", stats: { ingress_bps: 500_000, egress_bps: 0, active_conns: 2 } },
      { ip: "203.0.113.8", stats: { ingress_bps: 0, egress_bps: 0, active_conns: 2 } },
      { ip: "198.51.100.77", stats: { ingress_bps: 0, egress_bps: 0, active_conns: 1 } },
    ],
  );

  // Disabled flow 201 on silent device MUST NOT pollute Overview/Sankey routes!
  assert.ok(snap1.routes?.every((r) => r.flowId !== 201));
  // MixedBox with 500 kbps in srcIpStats is active in topDevices, NOT misclassified into liveSilentDevices!
  assert.ok(snap1.topDevices.some((d) => d.entryId === "d-mixed" && d.downloadBps === 500_000));
  assert.ok(snap1.liveSilentDevices?.every((d) => d.entryId !== "d-mixed"));

  const step1 = stepLiveTrafficSmoothing(createLiveTrafficSmootherState(), snap1, {
    resetKey: "seq",
    noiseFloorBps: 128,
  });

  // Multi-flow silent device keeps BOTH flow 0 (2 conns) and flow 201 (1 conn) in attributionRows
  const recoverSilentRows = step1.view.attributionRows.filter((r) => r.deviceId === "dev:d-recover");
  assert.deepEqual(
    recoverSilentRows.map((r) => [r.flowId, r.connectCount]).sort((a, b) => a[0] - b[0]),
    [
      [0, 2],
      [201, 1],
    ],
  );
  // Non-LAN silent router & external sources are preserved in attributionRows with accurate sourceKind
  const routerRow = step1.view.attributionRows.find((r) => r.sourceKind === "router");
  const externalRow = step1.view.attributionRows.find((r) => r.sourceKind === "external");
  assert.ok(routerRow && routerRow.connectCount === 2 && routerRow.download === 0);
  assert.ok(externalRow && externalRow.connectCount === 1 && externalRow.download === 0);

  // Frame 2 (+5s):
  // - d-active drops from 1 Mbps / 1 conn -> 0 bps / 3 conns (must immediately show 0 bps & 3 conns, NO stale EMA 650 kbps / 1 conn!)
  // - d-recover wakes up with 64 bps on flow 0 + 64 bps on flow 10 (each < 128 bps Sankey floor, MUST stay visible in attributionRows!)
  const snap2 = mkReading(
    5_000,
    [
      { src_ip: "192.0.2.10", flow_id: 10, l4_proto: 6, ingress_bps: 0, egress_bps: 0 },
      { src_ip: "192.0.2.10", flow_id: 10, l4_proto: 6, ingress_bps: 0, egress_bps: 0 },
      { src_ip: "192.0.2.10", flow_id: 10, l4_proto: 17, ingress_bps: 0, egress_bps: 0 },
      { src_ip: "192.0.2.20", flow_id: 0, l4_proto: 6, ingress_bps: 64, egress_bps: 0 },
      { src_ip: "192.0.2.20", flow_id: 10, l4_proto: 6, ingress_bps: 64, egress_bps: 0 },
    ],
    [
      { ip: "192.0.2.10", stats: { ingress_bps: 0, egress_bps: 0, active_conns: 3 } },
      { ip: "192.0.2.20", stats: { ingress_bps: 128, egress_bps: 0, active_conns: 2 } },
    ],
  );
  const step2 = stepLiveTrafficSmoothing(step1.state, snap2, {
    resetKey: "seq",
    noiseFloorBps: 128,
  });

  const activeDropped = step2.view.attributionRows.find((r) => r.deviceId === "dev:d-active");
  assert.ok(activeDropped);
  assert.equal(activeDropped.download, 0);
  assert.equal(activeDropped.upload, 0);
  assert.equal(activeDropped.connectCount, 3);

  const recoveredLowRows = step2.view.attributionRows.filter((r) => r.deviceId === "dev:d-recover");
  assert.equal(recoveredLowRows.length, 2);
  assert.deepEqual(
    recoveredLowRows.map((r) => [r.flowId, r.download]).sort((a, b) => a[0] - b[0]),
    [
      [0, 64],
      [10, 64],
    ],
  );
});

test("traffic-attribution-model filters flows before device aggregation, keeps top 8 in history long-tail, and resolves readable flow IDs", () => {
  const mkRow = (id, deviceId, name, flowId, routeLabel, exitId, exitName, bytes, conns = 1) => ({
    id,
    deviceId,
    device: null,
    sourceKind: "lan",
    deviceKind: "laptop",
    deviceName: name,
    deviceDisplayName: name,
    deviceIp: "192.0.2.10",
    deviceUnnamed: false,
    routeId: `route:flow:${flowId}`,
    flowId,
    isDefault: flowId === 0,
    isUnattributed: false,
    routeLabel,
    routeColorKey: flowId === 0 ? "slate" : "0",
    sampleDomain: "example.com",
    exitId,
    exitKind: "wan",
    exitName,
    exitDisplayName: exitName,
    exits: [{ id: exitId, kind: "wan", name: exitName, displayName: exitName }],
    download: bytes,
    upload: 0,
    metricValue: bytes,
    sharePct: 0,
    connectCount: conns,
  });

  const rows = [
    mkRow("a::1", "dev:a", "Device A", 10, "FastLine", "wan:1", "Fiber", 900, 9),
    mkRow("a::2", "dev:a", "Device A", 20, "WorkLine", "container:xray", "xray", 100, 1),
    mkRow("b::2", "dev:b", "Device B", 20, "WorkLine", "container:xray", "xray", 300, 3),
  ];

  const catalog = buildAttributionCatalog(rows, "bytes", {
    formatFlow: (r) => r.routeLabel || "Default",
    defaultExitLabel: "Default exit",
    unknownExitLabel: "--",
    blockedExitLabel: "Blocked",
  });
  assert.equal(catalog.totalAllMetric, 1300);

  // Selecting Flow 20 projects Device A down to ONLY Flow 20 (100 bytes, 1 conn) instead of 1000 bytes!
  const devA = catalog.allGroups.find((g) => g.deviceId === "dev:a");
  const devB = catalog.allGroups.find((g) => g.deviceId === "dev:b");
  const projectedA = projectAttributionGroup(
    devA,
    {
      selectedRouteId: "route:flow:20",
      collapsedRouteIds: new Set(),
      parsedQuery: { text: "", terms: [], tokens: [] },
      flowMetaMap: catalog.flowMetaMap,
      exitLabelMap: catalog.exitLabelMap,
    },
    "bytes",
  );
  const projectedB = projectAttributionGroup(
    devB,
    {
      selectedRouteId: "route:flow:20",
      collapsedRouteIds: new Set(),
      parsedQuery: { text: "", terms: [], tokens: [] },
      flowMetaMap: catalog.flowMetaMap,
      exitLabelMap: catalog.exitLabelMap,
    },
    "bytes",
  );
  assert.ok(projectedA && projectedB);
  assert.equal(projectedA.rows.length, 1);
  assert.equal(projectedA.metricValue, 100);
  assert.equal(projectedA.connectCount, 1);
  assert.ok(projectedB.metricValue > projectedA.metricValue);

  // Cross-row conflict: Device A has (Flow 20 -> xray) and (Flow 10 -> Fiber), never (Flow 20 -> Fiber) -> null!
  const crossConflict = projectAttributionGroup(
    devA,
    {
      collapsedRouteIds: new Set(),
      selectedRouteFacets: ["route:flow:20"],
      selectedExitFacets: ["wan:1"],
      parsedQuery: { text: "", terms: [], tokens: [] },
      flowMetaMap: catalog.flowMetaMap,
      exitLabelMap: catalog.exitLabelMap,
    },
    "bytes",
  );
  assert.equal(crossConflict, null);

  // Readable flow token resolution for `?flow=10` and `?flow=0`
  assert.equal(resolveReadableFlowToken("10", catalog.flowMetaMap, "Default"), "FastLine");
  assert.equal(resolveReadableFlowToken("#20", catalog.flowMetaMap, "Default"), "WorkLine");
  assert.equal(resolveReadableFlowToken("0", catalog.flowMetaMap, "Default"), "Default");
  assert.equal(resolveReadableFlowToken("999", catalog.flowMetaMap, "Default"), "999");

  // Historical long-tail keeps at least top 8 devices in main even when ranks 3..8 are < 1 MiB
  const histRows = Array.from({ length: 12 }, (_, idx) => {
    const bytes = idx < 2 ? 10 * 1024 * 1024 : (12 - idx) * 80 * 1024; // ranks 2..11 are 800KB..80KB (< 1 MiB)
    return mkRow(`d${idx}::0`, `dev:d${idx}`, `Host ${idx}`, 0, "", "wan:1", "Fiber", bytes, 2);
  });
  const histCatalog = buildAttributionCatalog(histRows, "bytes", {
    formatFlow: () => "Default",
    defaultExitLabel: "Default exit",
    unknownExitLabel: "--",
    blockedExitLabel: "Blocked",
  });
  const ordered = [...histCatalog.allGroups].sort((a, b) => b.metricValue - a.metricValue);
  const { main, longTail } = partitionHistoryLongTail(ordered, histCatalog.totalAllMetric);
  assert.equal(main.length, 8);
  assert.equal(longTail.length, 4);
  assert.equal(histCatalog.primaryHistoryDeviceIds.size, 8);
});

test("numeric flow deep-links match flowId exactly without substring bleed into #101", () => {
  const mkRow = (id, flowId, routeLabel, bps) => ({
    id,
    deviceId: "dev:a",
    device: null,
    sourceKind: "lan",
    deviceKind: "laptop",
    deviceName: "Device A",
    deviceDisplayName: "Device A",
    deviceIp: "192.0.2.10",
    deviceUnnamed: false,
    routeId: `route:flow:${flowId}`,
    flowId,
    isDefault: flowId === 0,
    isUnattributed: false,
    routeLabel,
    routeColorKey: "0",
    sampleDomain: "example.com",
    exitId: "wan:1",
    exitKind: "wan",
    exitName: "Fiber",
    exitDisplayName: "Fiber",
    exits: [{ id: "wan:1", kind: "wan", name: "Fiber", displayName: "Fiber" }],
    download: bps,
    upload: 0,
    metricValue: bps,
    sharePct: 0,
    connectCount: 1,
  });

  const rows = [
    mkRow("a::10", 10, "FastLine", 500),
    mkRow("a::101", 101, "#101", 200),
  ];
  const catalog = buildAttributionCatalog(rows, "bps", {
    formatFlow: (r) => r.routeLabel || `#${r.flowId}`,
    defaultExitLabel: "Default exit",
    unknownExitLabel: "--",
    blockedExitLabel: "Blocked",
  });
  const devA = catalog.allGroups[0];

  assert.equal(rowMatchesFlowNeedle(rows[0], "10", catalog.flowMetaMap), true);
  assert.equal(rowMatchesFlowNeedle(rows[1], "10", catalog.flowMetaMap), false);
  assert.equal(rowMatchesFlowNeedle(rows[1], "#10", catalog.flowMetaMap), false);
  assert.equal(rowMatchesFlowNeedle(rows[1], "101", catalog.flowMetaMap), true);
  assert.equal(rowMatchesFlowNeedle(rows[0], "fast", catalog.flowMetaMap), true);

  const projected = projectAttributionGroup(
    devA,
    {
      collapsedRouteIds: new Set(),
      parsedQuery: parseQuery("flow:10", new Set(["flow"])),
      flowMetaMap: catalog.flowMetaMap,
      exitLabelMap: catalog.exitLabelMap,
    },
    "bps",
  );
  assert.ok(projected);
  assert.equal(projected.rows.length, 1);
  assert.equal(projected.rows[0].flowId, 10);
  assert.equal(projected.metricValue, 500);
});

test("per-flow live connectCounts sum uniformly for LAN, non-LAN, and srcIpStats fallback, and offline dual-stack LAN devices merge all addresses", () => {
  const running = { t: "running" };
  const at = Date.UTC(2026, 11, 25, 12, 0, 0);
  const reading = mapLiveOverview(
    {
      system: {
        cpus: [{ brand: "CPU", usage: 10, frequency: 2400 }],
        global_cpu_info: 10,
        global_cpu_temp: 40,
        uptime: 3600,
        load_avg: { one: 0.2, five: 0.2, fifteen: 0.1 },
        mem: { total_mem: 4096, used_mem: 1024, total_swap: 0, used_swap: 0 },
      },
      links: [
        {
          id: "wan-1",
          name: "Fiber",
          attach_iface_name: "eth0",
          session: { kind: { t: "ethernet" }, v4: { enable: true, model: { t: "static", ipv4: "203.0.113.8" } } },
          nat: { enable: true },
        },
      ],
      statuses: { "wan-1": { state: "running", session: running, ipv4: running } },
      runtimes: { "wan-1": { v4: { t: "ethernet", online: { local_ip: "203.0.113.8" } } } },
      routing: {
        ipv4_wan: [{ owner: { Link: "wan-1" }, info: { ifindex: 7, default_route: true, iface_ip: "203.0.113.8" } }],
        ipv6_wan: [],
      },
      ifaces: {
        managed: [
          { config: { name: "eth0", zone_type: "wan" }, status: { iface_name: "eth0", index: 7 } },
          { config: { name: "br0", zone_type: "lan" }, status: { iface_name: "br0", index: 3 } },
        ],
        unmanaged: [],
      },
      networks: [{ id: "lan-1", iface_name: "br0" }],
      dhcp: { "lan-1": running },
      devices: [
        { entry_id: "d-lan", display_name: "MultiFlowLan", iface_name: "br0", online: true, ipv4: { ip: "192.0.2.10" }, ipv6_addrs: [] },
        { entry_id: "d-src", display_name: "SrcOnlyLan", iface_name: "br0", online: true, ipv4: { ip: "192.0.2.15" }, ipv6_addrs: [] },
        {
          entry_id: "d-offline-dual",
          display_name: "OfflineDual",
          iface_name: "br0",
          online: false,
          ipv4: { ip: "192.0.2.50" },
          ipv6_addrs: [{ ip: "2001:db8::50" }],
        },
        {
          entry_id: "d-offline-silent",
          display_name: "OfflineSilentDual",
          iface_name: "br0",
          online: false,
          ipv4: { ip: "192.0.2.51" },
          ipv6_addrs: [{ ip: "2001:db8::51" }],
        },
      ],
      metricStatus: running,
      metricConfig: { connect: { enabled: true }, dns: { enabled: true } },
      ifaceStats: [{ ifindex: 7, stats: { ingress_bps: 2_000_000, egress_bps: 200_000 } }],
      connections: [
        // Online LAN device: Flow 10 (1 conn, 500 bps) + Flow 0 (2 conns, 100 bps) -> total 3 conns
        { src_ip: "192.0.2.10", flow_id: 10, l4_proto: 6, ingress_bps: 500, egress_bps: 0 },
        { src_ip: "192.0.2.10", flow_id: 0, l4_proto: 6, ingress_bps: 60, egress_bps: 0 },
        { src_ip: "192.0.2.10", flow_id: 0, l4_proto: 17, ingress_bps: 40, egress_bps: 0 },
        // External IP: Flow 10 (1 conn, 500 bps) + Flow 0 (2 conns, 100 bps) -> total 3 conns
        { src_ip: "198.51.100.77", flow_id: 10, l4_proto: 6, ingress_bps: 500, egress_bps: 0 },
        { src_ip: "198.51.100.77", flow_id: 0, l4_proto: 6, ingress_bps: 60, egress_bps: 0 },
        { src_ip: "198.51.100.77", flow_id: 0, l4_proto: 17, ingress_bps: 40, egress_bps: 0 },
        // Offline dual-stack LAN active: IPv4 (100 bps, Flow 10, 1 conn) + IPv6 (64 bps, Flow 0, 2 conns)
        { src_ip: "192.0.2.50", flow_id: 10, l4_proto: 6, ingress_bps: 100, egress_bps: 0 },
        { src_ip: "2001:db8::50", flow_id: 0, l4_proto: 6, ingress_bps: 40, egress_bps: 0 },
        { src_ip: "2001:db8::50", flow_id: 0, l4_proto: 17, ingress_bps: 24, egress_bps: 0 },
        // Offline dual-stack LAN silent: IPv4 (0 bps, Flow 10, 1 conn) + IPv6 (0 bps, Flow 0, 2 conns)
        { src_ip: "192.0.2.51", flow_id: 10, l4_proto: 6, ingress_bps: 0, egress_bps: 0 },
        { src_ip: "2001:db8::51", flow_id: 0, l4_proto: 6, ingress_bps: 0, egress_bps: 0 },
        { src_ip: "2001:db8::51", flow_id: 0, l4_proto: 17, ingress_bps: 0, egress_bps: 0 },
      ],
      srcIpStats: [
        { ip: "192.0.2.15", stats: { ingress_bps: 300, egress_bps: 0, active_conns: 4 } },
      ],
      flows: [
        { enable: true, flow_id: 10, name: "FastLine", flow_targets: [{ target: { t: "interface", link_id: "wan-1" } }] },
      ],
      rules: [],
    },
    at,
  );

  const snapshot = { ...reading, seriesByRange: { sample: { all: [], byWan: {} } } };
  const liveStep = stepLiveTrafficSmoothing(createLiveTrafficSmootherState(), snapshot, { resetKey: "conns" });
  const catalog = buildAttributionCatalog(liveStep.view.attributionRows, "bps", {
    formatFlow: (r) => r.routeLabel || "Default",
    defaultExitLabel: "Default exit",
    unknownExitLabel: "--",
    blockedExitLabel: "Blocked",
  });

  // Online LAN: unfiltered sum = 3, Flow 10 projection = 1, Flow 0 projection = 2
  const lanGroup = catalog.allGroups.find((g) => g.deviceId === "dev:d-lan");
  assert.ok(lanGroup);
  assert.equal(lanGroup.connectCount, 3);
  const lanFlow10 = projectAttributionGroup(
    lanGroup,
    {
      selectedRouteId: "route:flow:10",
      collapsedRouteIds: new Set(),
      parsedQuery: { text: "", terms: [], tokens: [] },
      flowMetaMap: catalog.flowMetaMap,
      exitLabelMap: catalog.exitLabelMap,
    },
    "bps",
  );
  assert.equal(lanFlow10?.connectCount, 1);

  // External multi-flow: unfiltered sum = 3 (not max=2!), Flow 10 projection = 1
  const extGroup = catalog.allGroups.find((g) => g.sourceKind === "external");
  assert.ok(extGroup);
  assert.equal(extGroup.connectCount, 3);
  const extFlow10 = projectAttributionGroup(
    extGroup,
    {
      selectedRouteId: "route:flow:10",
      collapsedRouteIds: new Set(),
      parsedQuery: { text: "", terms: [], tokens: [] },
      flowMetaMap: catalog.flowMetaMap,
      exitLabelMap: catalog.exitLabelMap,
    },
    "bps",
  );
  assert.equal(extFlow10?.connectCount, 1);

  // srcIpStats-only single-share device keeps its 4 connections
  const srcGroup = catalog.allGroups.find((g) => g.deviceId === "dev:d-src");
  assert.equal(srcGroup?.connectCount, 4);

  // Offline dual-stack LAN active device merges IPv4 (100 bps, Flow 10) + IPv6 (64 bps, Flow 0) -> 164 bps, 3 conns
  const offlineDual = catalog.allGroups.find((g) => g.deviceId === "dev:d-offline-dual");
  assert.ok(offlineDual);
  assert.equal(offlineDual.download, 164);
  assert.equal(offlineDual.connectCount, 3);
  assert.equal(offlineDual.rows.length, 2);

  // Offline dual-stack LAN silent device merges BOTH silent flows (Flow 10: 1 conn + Flow 0: 2 conns -> 3 conns)
  const offlineSilent = catalog.allGroups.find((g) => g.deviceId === "dev:d-offline-silent");
  assert.ok(offlineSilent);
  assert.equal(offlineSilent.isSilent, true);
  assert.equal(offlineSilent.connectCount, 3);
  assert.equal(offlineSilent.rows.length, 2);

  // Direct snapshot caller passing two duplicate entryId records in liveExtraSources also merges both addresses
  const duplicateExtraStep = stepLiveTrafficSmoothing(
    createLiveTrafficSmootherState(),
    {
      ...snapshot,
      topDevices: [],
      liveSilentDevices: [],
      liveExtraSources: [
        {
          entryId: "dup-offline",
          deviceId: null,
          kind: "unknown",
          name: "OfflineDup",
          ip: "192.0.2.90",
          ipv6: null,
          mac: null,
          ifaceName: "br0",
          online: false,
          downloadBps: 100,
          uploadBps: 0,
          routeLabel: "FastLine",
          routeShares: [{ flowId: 10, routeLabel: "FastLine", downloadBps: 100, uploadBps: 0, connectCount: 1 }],
          sharePct: 0,
          connectCount: 1,
          sourceKind: "lan",
        },
        {
          entryId: "dup-offline",
          deviceId: null,
          kind: "unknown",
          name: "OfflineDup",
          ip: null,
          ipv6: "2001:db8::90",
          mac: null,
          ifaceName: "br0",
          online: false,
          downloadBps: 64,
          uploadBps: 0,
          routeLabel: "",
          routeShares: [{ flowId: 0, isDefault: true, routeLabel: "", downloadBps: 64, uploadBps: 0, connectCount: 2 }],
          sharePct: 0,
          connectCount: 2,
          sourceKind: "lan",
        },
      ],
    },
    { resetKey: "dup-extra" },
  );
  const dupRows = duplicateExtraStep.view.attributionRows.filter((r) => r.deviceId === "dev:dup-offline");
  assert.equal(dupRows.length, 2);
  assert.equal(dupRows.reduce((s, r) => s + r.download, 0), 164);
  assert.equal(dupRows.reduce((s, r) => s + (r.connectCount ?? 0), 0), 3);
});

test("cross-facet counts apply row-level projection, sub-row focus clears on collapse, and multi-facet URL clear is atomic", () => {
  const mkRow = (id, deviceId, name, flowId, routeLabel, exitId, exitName, bps) => ({
    id,
    deviceId,
    device: null,
    sourceKind: "lan",
    deviceKind: "laptop",
    deviceName: name,
    deviceDisplayName: name,
    deviceIp: "192.0.2.10",
    deviceUnnamed: false,
    routeId: `route:flow:${flowId}`,
    flowId,
    isDefault: flowId === 0,
    isUnattributed: false,
    routeLabel,
    routeColorKey: "0",
    sampleDomain: "example.com",
    exitId,
    exitKind: "wan",
    exitName,
    exitDisplayName: exitName,
    exits: [{ id: exitId, kind: "wan", name: exitName, displayName: exitName }],
    download: bps,
    upload: 0,
    metricValue: bps,
    sharePct: 0,
    connectCount: 1,
  });

  // Device A: Flow 10 -> WAN0, Flow 101 -> WAN1; Device B: Flow 101 -> WAN1
  const catalog = buildAttributionCatalog(
    [
      mkRow("a::10", "dev:a", "Device A", 10, "FastLine", "wan:0", "WAN0", 500),
      mkRow("a::101", "dev:a", "Device A", 101, "AltLine", "wan:1", "WAN1", 200),
      mkRow("b::101", "dev:b", "Device B", 101, "AltLine", "wan:1", "WAN1", 300),
    ],
    "bps",
    {
      formatFlow: (r) => r.routeLabel || "Default",
      defaultExitLabel: "Default exit",
      unknownExitLabel: "--",
      blockedExitLabel: "Blocked",
    },
  );

  const facetSpecs = [
    { id: "route", label: "Flow", getValues: (g) => g.flowIds },
    { id: "exit", label: "Exit", getValues: (g) => g.exitIds },
  ];
  const emptyQuery = { text: "", terms: [], tokens: [] };
  const selected = { route: ["route:flow:10"] };
  const computed = computeFacetCounts(
    catalog.allGroups,
    facetSpecs,
    selected,
    undefined,
    (group, excludeFacetId) =>
      projectAttributionGroup(
        group,
        {
          collapsedRouteIds: new Set(),
          selectedRouteFacets: excludeFacetId === "route" ? undefined : selected.route,
          parsedQuery: emptyQuery,
          flowMetaMap: catalog.flowMetaMap,
          exitLabelMap: catalog.exitLabelMap,
        },
        "bps",
      ),
  );

  // Under Flow 10, Exit facet counts ONLY WAN0 (count=1), NEVER WAN1!
  const exitFacet = computed.find((f) => f.id === "exit");
  assert.deepEqual(
    exitFacet.options.map((o) => [o.value, o.count]),
    [["wan:0", 1]],
  );
  assert.equal(exitFacet.hidden, true);

  // Sibling counts on Flow facet itself still include both Flow 10 (1) and Flow 101 (2)
  const routeFacet = computed.find((f) => f.id === "route");
  assert.deepEqual(
    routeFacet.options.map((o) => [o.value, o.count]),
    [
      ["route:flow:101", 2],
      ["route:flow:10", 1],
    ],
  );

  // Sub-row focus resolves while expanded with >= 2 rows, and clears immediately once device drops to 1 flow
  const devA = catalog.allGroups.find((g) => g.deviceId === "dev:a");
  const focusRef = { deviceId: "dev:a", rowId: "a::101", routeId: "route:flow:101" };
  assert.deepEqual(
    resolveActiveSubRowFocus(focusRef, [devA], new Set(["dev:a"]), new Set()),
    { kind: "route", id: "route:flow:101" },
  );
  assert.deepEqual(
    resolveActiveSubRowFocus(focusRef, [devA], new Set(["dev:a"]), new Set(["route:flow:101"])),
    { kind: "route", id: "route:other" },
  );
  const singleFlowDevA = { ...devA, rows: [devA.rows[0]] };
  assert.equal(
    resolveActiveSubRowFocus(focusRef, [singleFlowDevA], new Set(["dev:a"]), new Set()),
    null,
  );
  assert.equal(
    resolveActiveSubRowFocus(focusRef, [devA], new Set(), new Set()),
    null,
  );

  // Atomic multi-facet clear removes ALL facet params in one pass while keeping unrelated params & search query
  const withTwoFacets = new URLSearchParams(
    "guide=traffic&q=Apple&route=route:flow:10&exit=wan:0&source=lan",
  );
  const afterAtomicClear = writeCollectionToSearchParams(
    withTwoFacets,
    { q: "Apple", facets: {}, preset: null, sort: { key: "share", dir: "desc" } },
    {
      facetKeys: ["route", "exit", "source"],
      externalTokenParams: ["ip", "flow"],
      defaultSort: { key: "share", dir: "desc" },
    },
  );
  assert.equal(afterAtomicClear.toString(), "guide=traffic&q=Apple");
});

test("mixed active + silent flows preserve total connections and offline dual-stack srcIpStats fallback never double-counts", () => {
  const at = 1_760_000_000_000;
  const running = { t: "running" };
  const reading = mapLiveOverview(
    {
      system: {
        global_cpu_info: 10,
        cpus: [{ brand: "x86", usage: 10, frequency: 2400 }],
        uptime: 3600,
        load_avg: { one: 0.1, five: 0.1, fifteen: 0.1 },
        mem: { used_mem: 512 * 1024 * 1024, total_mem: 4096 * 1024 * 1024, used_swap: 0, total_swap: 0 },
      },
      links: [
        {
          id: "wan-1",
          name: "Fiber",
          attach_iface_name: "eth0",
          session: { kind: { t: "ethernet" }, v4: { enable: true, model: { t: "static", ipv4: "203.0.113.8" } } },
          nat: { enable: true },
        },
      ],
      statuses: { "wan-1": { state: "running", session: running, ipv4: running } },
      runtimes: { "wan-1": { v4: { t: "ethernet", online: { local_ip: "203.0.113.8" } } } },
      routing: {
        ipv4_wan: [{ owner: { Link: "wan-1" }, info: { ifindex: 7, default_route: true, iface_ip: "203.0.113.8" } }],
        ipv6_wan: [],
      },
      ifaces: {
        managed: [
          { config: { name: "eth0", zone_type: "wan" }, status: { iface_name: "eth0", index: 7 } },
          { config: { name: "br0", zone_type: "lan" }, status: { iface_name: "br0", index: 3 } },
        ],
        unmanaged: [],
      },
      networks: [{ id: "lan-1", iface_name: "br0" }],
      dhcp: { "lan-1": running },
      devices: [
        { entry_id: "d-lan-mix", display_name: "LanMixed", iface_name: "br0", online: true, ipv4: { ip: "192.0.2.21" }, ipv6_addrs: [] },
        {
          entry_id: "d-offline-mix",
          display_name: "OfflineMixed",
          iface_name: "br0",
          online: false,
          ipv4: { ip: "192.0.2.52" },
          ipv6_addrs: [{ ip: "2001:db8::52" }],
        },
        {
          entry_id: "d-offline-fallback",
          display_name: "OfflineFallbackSameFlow",
          iface_name: "br0",
          online: false,
          ipv4: { ip: "192.0.2.53" },
          ipv6_addrs: [{ ip: "2001:db8::53" }],
        },
      ],
      metricStatus: running,
      metricConfig: { connect: { enabled: true }, dns: { enabled: true } },
      ifaceStats: [{ ifindex: 7, stats: { ingress_bps: 2_000_000, egress_bps: 200_000 } }],
      connections: [
        // Online LAN: Flow 10 (1 active conn, 500 bps) + Flow 77 (2 silent conns, 0 bps) -> total 3 conns, no route pollution
        { src_ip: "192.0.2.21", flow_id: 10, l4_proto: 6, ingress_bps: 500, egress_bps: 0 },
        { src_ip: "192.0.2.21", flow_id: 77, l4_proto: 6, ingress_bps: 0, egress_bps: 0 },
        { src_ip: "192.0.2.21", flow_id: 77, l4_proto: 17, ingress_bps: 0, egress_bps: 0 },
        // External IP: Flow 10 (1 active conn, 500 bps) + Flow 0 (2 silent conns, 0 bps) -> total 3 conns
        { src_ip: "198.51.100.88", flow_id: 10, l4_proto: 6, ingress_bps: 500, egress_bps: 0 },
        { src_ip: "198.51.100.88", flow_id: 0, l4_proto: 6, ingress_bps: 0, egress_bps: 0 },
        { src_ip: "198.51.100.88", flow_id: 0, l4_proto: 17, ingress_bps: 0, egress_bps: 0 },
        // Offline dual-stack mixed: IPv4 Flow 10 (1 active conn, 100 bps) + IPv6 Flow 0 (2 silent conns, 0 bps) -> total 3 conns
        { src_ip: "192.0.2.52", flow_id: 10, l4_proto: 6, ingress_bps: 100, egress_bps: 0 },
        { src_ip: "2001:db8::52", flow_id: 0, l4_proto: 6, ingress_bps: 0, egress_bps: 0 },
        { src_ip: "2001:db8::52", flow_id: 0, l4_proto: 17, ingress_bps: 0, egress_bps: 0 },
        // Offline dual-stack same flow with srcIpStats fallback on IPv6: IPv4 active (1 conn, 100 bps) + IPv6 2 silent conns on Flow 10
        { src_ip: "192.0.2.53", flow_id: 10, l4_proto: 6, ingress_bps: 100, egress_bps: 0 },
        { src_ip: "2001:db8::53", flow_id: 10, l4_proto: 6, ingress_bps: 0, egress_bps: 0 },
        { src_ip: "2001:db8::53", flow_id: 10, l4_proto: 17, ingress_bps: 0, egress_bps: 0 },
      ],
      srcIpStats: [
        // IPv6 fallback gives positive rate (64 bps, 2 active_conns) -> total connections must stay 1 + 2 = 3, NEVER 5!
        { ip: "2001:db8::53", stats: { ingress_bps: 64, egress_bps: 0, active_conns: 2 } },
      ],
      flows: [
        { enable: true, flow_id: 10, name: "FastLine", flow_targets: [{ target: { t: "interface", link_id: "wan-1" } }] },
      ],
      rules: [],
    },
    at,
  );

  // Silent Flow 77 must NEVER pollute Overview shared routes
  assert.equal(reading.routes?.some((r) => r.flowId === 77), false);

  const snapshot = { ...reading, seriesByRange: { sample: { all: [], byWan: {} } } };
  const liveStep = stepLiveTrafficSmoothing(createLiveTrafficSmootherState(), snapshot, { resetKey: "mixed-active-silent" });
  // Silent Flow 77 must NEVER appear in Watershed Sankey diagram routes either
  assert.equal(liveStep.view.model.routes.some((r) => r.flowId === 77), false);

  const catalog = buildAttributionCatalog(liveStep.view.attributionRows, "bps", {
    formatFlow: (r) => r.routeLabel || "Default",
    defaultExitLabel: "Default exit",
    unknownExitLabel: "--",
    blockedExitLabel: "Blocked",
  });

  // 1. Online LAN mixed: total 3 conns (Flow 10 -> 1, Flow 77 -> 2)
  const lanMix = catalog.allGroups.find((g) => g.deviceId === "dev:d-lan-mix");
  assert.ok(lanMix);
  assert.equal(lanMix.download, 500);
  assert.equal(lanMix.connectCount, 3);
  const lanMixFlow10 = projectAttributionGroup(
    lanMix,
    { selectedRouteId: "route:flow:10", collapsedRouteIds: new Set(), parsedQuery: { text: "", terms: [], tokens: [] }, flowMetaMap: catalog.flowMetaMap, exitLabelMap: catalog.exitLabelMap },
    "bps",
  );
  assert.equal(lanMixFlow10?.connectCount, 1);

  // 2. External mixed: total 3 conns
  const extMix = catalog.allGroups.find((g) => g.sourceKind === "external");
  assert.ok(extMix);
  assert.equal(extMix.download, 500);
  assert.equal(extMix.connectCount, 3);

  // 3. Offline dual-stack mixed: total 3 conns
  const offlineMix = catalog.allGroups.find((g) => g.deviceId === "dev:d-offline-mix");
  assert.ok(offlineMix);
  assert.equal(offlineMix.download, 100);
  assert.equal(offlineMix.connectCount, 3);

  // 4. Offline dual-stack same Flow with IPv6 srcIpStats fallback: 164 bps and EXACTLY 3 conns (NOT 5!)
  const offlineFb = catalog.allGroups.find((g) => g.deviceId === "dev:d-offline-fallback");
  assert.ok(offlineFb);
  assert.equal(offlineFb.download, 164);
  assert.equal(offlineFb.connectCount, 3);
});
