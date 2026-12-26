import assert from "node:assert/strict";
import { test } from "node:test";
import { buildGeoOverview } from "../../src/lib/domain/geo.ts";
import {
  buildLookupHighlightMap,
  classifyProbeInput,
  deriveCacheKeyState,
  deriveSourceHealthStatus,
  deriveTaskProgressView,
  describeSourceOrigin,
  filterAndSortGeoSources,
  formatCidrLines,
  parseCidrLines,
  parseCommaKeys,
  sourceCardKey,
  summarizeGeoStage,
} from "../../src/features/network/geo/geo-workbench-model.ts";

const siteA = {
  id: "site-a",
  name: "geosite-main",
  enable: true,
  update_at: 100,
  source: {
    t: "url",
    url: "https://lists.example.org/geosite.dat",
    next_update_at: 1_800_000_000,
    geo_keys: ["STREAMING", "DEV"],
  },
};

const siteB = {
  id: "site-b",
  name: "shared-name",
  enable: false,
  update_at: 101,
  source: {
    t: "adguard_home",
    url: "https://filters.example.net/adguard.txt",
    next_update_at: 0,
    key: "ADS",
  },
};

const ipA = {
  id: "ip-a",
  name: "shared-name",
  enable: true,
  update_at: 200,
  source: {
    t: "url",
    url: "https://lists.example.org/geoip.txt",
    next_update_at: 0,
    format: "txt",
    txt_key: "CLOUD",
  },
};

const ipDirect = {
  id: "ip-b",
  name: "office-direct",
  enable: true,
  update_at: 201,
  source: {
    t: "direct",
    data: [{ key: "OFFICE", values: [{ ip: "192.0.2.0", prefix: 24 }, { ip: "2001:db8::", prefix: 48 }] }],
  },
};

test("classifyProbeInput distinguishes IPv4, IPv6, domains, invalid inputs, and explicit mode overrides", () => {
  assert.deepEqual(classifyProbeInput("198.51.100.42", "auto"), {
    trimmed: "198.51.100.42",
    normalized: "198.51.100.42",
    resolvedKind: "ip",
    detectedKind: "ip",
  });
  assert.deepEqual(classifyProbeInput("[2001:db8::42]", "auto"), {
    trimmed: "[2001:db8::42]",
    normalized: "2001:db8::42",
    resolvedKind: "ip",
    detectedKind: "ip",
  });
  assert.deepEqual(classifyProbeInput("::ffff:192.0.2.10", "auto"), {
    trimmed: "::ffff:192.0.2.10",
    normalized: "::ffff:192.0.2.10",
    resolvedKind: "ip",
    detectedKind: "ip",
  });
  assert.deepEqual(classifyProbeInput("Video.Example.COM.", "auto"), {
    trimmed: "Video.Example.COM.",
    normalized: "video.example.com",
    resolvedKind: "domain",
    detectedKind: "domain",
  });

  // Invalid IPv4 octet > 255 must not classify as IP.
  assert.equal(classifyProbeInput("256.0.0.1", "ip").resolvedKind, "invalid");
  assert.equal(classifyProbeInput("198.51.100.0/24", "auto").resolvedKind, "invalid");
  assert.equal(classifyProbeInput("   ", "auto").resolvedKind, "invalid");

  // Explicit mode overrides reject mismatched kind honestly.
  assert.equal(classifyProbeInput("198.51.100.42", "domain").resolvedKind, "invalid");
  assert.equal(classifyProbeInput("video.example.com", "ip").resolvedKind, "invalid");
  assert.equal(classifyProbeInput("video.example.com", "domain").resolvedKind, "domain");
});

test("summarizeGeoStage and deriveCacheKeyState strictly distinguish null (unavailable) from empty []", () => {
  const overviewUnknown = buildGeoOverview({
    sites: [siteA, siteB],
    ips: [ipA, ipDirect],
    siteKeys: null,
    ipKeys: [],
    siteTasks: null,
    ipTasks: null,
  });

  const summary = summarizeGeoStage(overviewUnknown);
  assert.equal(summary.totalSources, 4);
  assert.equal(summary.enabledSources, 3);
  assert.equal(summary.siteKeysCount, null);
  assert.equal(summary.ipKeysCount, 0);
  assert.equal(summary.activeTaskCount, null);
  assert.equal(summary.tasksPartiallyUnavailable, false);

  assert.deepEqual(deriveCacheKeyState(null), { kind: "unavailable" });
  assert.deepEqual(deriveCacheKeyState([]), { kind: "empty" });

  // Ready state floats matched keys to the front of preview and preserves exact overflow count.
  const ready = deriveCacheKeyState(
    ["A", "B", "C", "D", "E", "F", "G", "H"],
    ["G", "H"],
    4,
  );
  assert.equal(ready.kind, "ready");
  assert.deepEqual(ready.preview, ["G", "H", "A", "B"]);
  assert.equal(ready.overflowCount, 4);
  assert.deepEqual(ready.matchedKeys, ["G", "H"]);
});

test("deriveTaskProgressView never invents percentages when bytes_total is missing or zero", () => {
  const overview = buildGeoOverview({
    sites: [siteA, siteB],
    ips: [ipA],
    siteKeys: [{ name: "geosite-main", key: "DEV" }],
    ipKeys: [{ name: "shared-name", key: "CLOUD" }],
    siteTasks: [
      {
        source_id: "site-a",
        kind: "site",
        phase: "downloading",
        bytes_done: 1_887_437,
        bytes_total: 4_718_592,
        started_at: 10,
        updated_at: 20,
      },
      {
        source_id: "site-b",
        kind: "site",
        phase: "parsing",
        phase_detail: "indexing rules",
        bytes_done: 512_000,
        bytes_total: 0,
        started_at: 12,
        updated_at: 22,
      },
    ],
    ipTasks: [],
  });

  const determinateView = deriveTaskProgressView(overview.sites.sources[0]);
  assert.ok(determinateView);
  assert.equal(determinateView.determinate, true);
  assert.equal(determinateView.percent, 40);
  assert.equal(determinateView.bytesDone, 1_887_437);
  assert.equal(determinateView.bytesTotal, 4_718_592);

  const indeterminateView = deriveTaskProgressView(overview.sites.sources[1]);
  assert.ok(indeterminateView);
  assert.equal(indeterminateView.determinate, false);
  assert.equal(indeterminateView.percent, null);
  assert.equal(indeterminateView.phase, "parsing");
  assert.equal(indeterminateView.phaseDetail, "indexing rules");
  assert.equal(indeterminateView.bytesDone, 512_000);
  assert.equal(indeterminateView.bytesTotal, null);

  assert.equal(deriveTaskProgressView(overview.ips.sources[0]), null);
  assert.equal(deriveSourceHealthStatus(overview.sites.sources[0]), "syncing");
  assert.equal(deriveSourceHealthStatus(overview.ips.sources[0], true), "failed");
  assert.equal(deriveSourceHealthStatus(overview.ips.sources[0], false), "enabled");
  assert.equal(deriveSourceHealthStatus({ config: siteB, task: null }), "disabled");
});

test("buildLookupHighlightMap scopes matches by kind+name and bubbles matched sources first", () => {
  const overview = buildGeoOverview({
    sites: [siteA, siteB],
    ips: [ipA, ipDirect],
    siteKeys: [
      { name: "geosite-main", key: "STREAMING" },
      { name: "shared-name", key: "ADS" },
    ],
    ipKeys: [
      { name: "shared-name", key: "CLOUD" },
      { name: "office-direct", key: "OFFICE" },
    ],
    siteTasks: [],
    ipTasks: [],
  });

  const ipHighlight = buildLookupHighlightMap({
    kind: "ip",
    query: "198.51.100.42",
    hits: [
      { name: "shared-name", key: "CLOUD", matches: ["198.51.100.0/24"] },
      { name: "shared-name", key: "CLOUD", matches: ["198.51.100.0/24"] },
    ],
  });

  assert.equal(ipHighlight.active, true);
  assert.equal(ipHighlight.matchedSourceKeys.has(sourceCardKey("ip", "shared-name")), true);
  assert.equal(ipHighlight.matchedSourceKeys.has(sourceCardKey("site", "shared-name")), false);
  assert.deepEqual(ipHighlight.bySourceKey.get(sourceCardKey("ip", "shared-name")), ["CLOUD"]);

  const sorted = filterAndSortGeoSources(overview, {
    kindFilter: "all",
    query: "",
    highlightMap: ipHighlight,
  });
  assert.equal(sorted[0].kind, "ip");
  assert.equal(sorted[0].config.name, "shared-name");

  // Search filtering matches key names and format metadata.
  const onlyTxt = filterAndSortGeoSources(overview, { kindFilter: "ip", query: "txt" });
  assert.deepEqual(onlyTxt.map((s) => s.config.name), ["shared-name"]);

  const metaDirect = describeSourceOrigin(overview.ips.sources.find((s) => s.config.name === "office-direct"));
  assert.equal(metaDirect.originType, "direct");
  assert.equal(metaDirect.directGroupCount, 1);
  assert.equal(metaDirect.directEntryCount, 2);
});

test("parseCidrLines and parseCommaKeys parse valid entries and surface invalid CIDRs", () => {
  const parsed = parseCidrLines("192.0.2.0/24\n# comment\n2001:db8::/48\n192.0.2.0/33\nnot-a-cidr\n");
  assert.deepEqual(parsed.valid, [
    { ip: "192.0.2.0", prefix: 24 },
    { ip: "2001:db8::", prefix: 48 },
  ]);
  assert.deepEqual(parsed.invalidLines, ["192.0.2.0/33", "not-a-cidr"]);
  assert.equal(formatCidrLines(parsed.valid), "192.0.2.0/24\n2001:db8::/48");
  assert.deepEqual(parseCommaKeys("CN, STREAMING\nCN  DEV"), ["CN", "STREAMING", "DEV"]);
});
