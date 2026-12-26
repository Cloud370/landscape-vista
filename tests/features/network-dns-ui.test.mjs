import assert from "node:assert/strict";
import { test } from "node:test";
import {
  annotateFlowRules,
  buildDynamicRedirectState,
  buildFlowLanes,
  buildStaticRedirectViews,
  buildUpstreamIndex,
  canonicalSourceSignature,
  classifyRedirectVerdict,
  extractApiErrorId,
  extractProbeSampleDomains,
  EMPTY_DNS_SOURCE_TEXT,
  findEarlierDnsRule,
  filterDnsRules,
  hasDnsRuleIndexConflict,
  resolveDnsFlowScope,
  matchProbeOutcomeToBundle,
  normalizeDnsServiceStatus,
  parseIpListInput,
  suggestNextRuleIndex,
  summarizeDnsWorkbench,
  toggleDnsFlowToken,
  validateDnsRuleDraft,
} from "../../src/features/network/dns/dns-workbench-model.ts";
import { classifyWriteError } from "../../src/lib/domain/concurrency.ts";
import { buildDnsConfigBundle } from "../../src/lib/domain/dns.ts";
import { mapLiveTrace } from "../../src/lib/domain/trace.ts";

const UP_DOH = {
  id: "20000000-0000-4000-8000-000000000001",
  remark: "Cloudflare DoH",
  ips: ["1.1.1.1", "1.0.0.1"],
  port: 443,
  mode: { t: "https", domain: "cloudflare-dns.com", http_endpoint: "/dns-query" },
  enable_ip_validation: true,
  update_at: 10.5,
};

const UP_PLAIN = {
  id: "20000000-0000-4000-8000-000000000002",
  remark: "ISP Plain",
  ips: ["198.51.100.53"],
  port: null,
  mode: { t: "plaintext" },
  bind_config: { bind_addr4: "192.0.2.1" },
  enable_ip_validation: null,
  update_at: 11.5,
};

const UP_UNUSED = {
  id: "20000000-0000-4000-8000-000000000003",
  remark: "Unused DoQ",
  ips: ["203.0.113.53"],
  port: 8853,
  mode: { t: "quic", domain: "dns.example.org" },
  enable_ip_validation: false,
  update_at: 12.5,
};

const BASE_MARK = { action: { t: "keep_going" }, flow_id: 0, allow_reuse_port: false };

function makeRule(overrides) {
  return {
    id: "rule-default",
    name: "Rule",
    enable: true,
    flow_id: 0,
    index: 10,
    filter: "unfilter",
    qos: null,
    upstream_id: UP_DOH.id,
    source: [],
    mark: BASE_MARK,
    update_at: 20.5,
    ...overrides,
  };
}

test("provable shadowing marks only earlier enabled catch-all or exact single-source duplicates within the same flow", () => {
  const bundle = buildDnsConfigBundle({
    upstreams: [UP_DOH, UP_PLAIN],
    rules: [
      // Disabled catch-all at #5 must NEVER shadow anything
      makeRule({ id: "r-disabled-all", name: "Disabled All", enable: false, index: 5, source: [] }),
      // Enabled single domain rule at #10
      makeRule({
        id: "r-domain-1",
        name: "First Domain",
        index: 10,
        source: [{ t: "config", match_type: "domain", value: "Example.COM." }],
      }),
      // Duplicate normalized single-source at #20 -> PROVABLY shadowed by #10
      makeRule({
        id: "r-domain-dup",
        name: "Dup Domain",
        index: 20,
        source: [{ t: "config", match_type: "domain", value: "example.com" }],
      }),
      // Subdomain rule at #25 -> NOT provably shadowed (no overlap guessing)
      makeRule({
        id: "r-subdomain",
        name: "Subdomain",
        index: 25,
        source: [{ t: "config", match_type: "domain", value: "api.example.com" }],
      }),
      // Multi-source rule at #30 containing example.com -> NOT marked shadowed (rule has >1 source)
      makeRule({
        id: "r-multi",
        name: "Multi Source",
        index: 30,
        source: [
          { t: "config", match_type: "domain", value: "example.com" },
          { t: "config", match_type: "domain", value: "other.example.net" },
        ],
      }),
      // GeoSite positive vs inverse -> NOT identical signatures
      makeRule({
        id: "r-geo-pos",
        name: "Geo CN",
        index: 40,
        source: [{ t: "geo_key", name: "geosite.dat", key: "cn", attribute_key: null, inverse: false }],
      }),
      makeRule({
        id: "r-geo-inv",
        name: "Geo Not CN",
        index: 45,
        source: [{ t: "geo_key", name: "geosite.dat", key: "cn", attribute_key: null, inverse: true }],
      }),
      // Regex case sensitivity is preserved
      makeRule({
        id: "r-regex-1",
        name: "Regex Lower",
        index: 50,
        source: [{ t: "config", match_type: "regex", value: "^app\\.example$" }],
      }),
      makeRule({
        id: "r-regex-2",
        name: "Regex Upper",
        index: 55,
        source: [{ t: "config", match_type: "regex", value: "^APP\\.example$" }],
      }),
      // Enabled catch-all at #60
      makeRule({ id: "r-catch-all", name: "Catch All", index: 60, source: [] }),
      // Enabled rule after catch-all at #70 -> PROVABLY shadowed by #60
      makeRule({
        id: "r-after-all",
        name: "After Catch All",
        index: 70,
        source: [{ t: "config", match_type: "full", value: "late.example.com" }],
      }),
      // Disabled rule after catch-all at #80 -> disabled rules are not flagged shadowed
      makeRule({
        id: "r-disabled-after",
        name: "Disabled Late",
        enable: false,
        index: 80,
        source: [{ t: "config", match_type: "full", value: "disabled.example.com" }],
      }),
    ],
    redirects: [],
    dynamic: [],
    service: null,
    flowStatuses: null,
  });

  const annotated = annotateFlowRules(bundle.rules);
  const byId = new Map(annotated.map((r) => [r.id, r]));

  assert.equal(byId.get("r-disabled-all").shadowedBy, null);
  assert.equal(byId.get("r-domain-1").shadowedBy, null);
  assert.deepEqual(byId.get("r-domain-dup").shadowedBy, {
    id: "r-domain-1",
    index: 10,
    name: "First Domain",
    reason: "duplicate_source",
  });
  assert.equal(byId.get("r-subdomain").shadowedBy, null);
  assert.equal(byId.get("r-multi").shadowedBy, null);
  assert.equal(byId.get("r-geo-pos").shadowedBy, null);
  assert.equal(byId.get("r-geo-inv").shadowedBy, null);
  assert.equal(byId.get("r-regex-1").shadowedBy, null);
  assert.equal(byId.get("r-regex-2").shadowedBy, null);
  assert.equal(byId.get("r-catch-all").shadowedBy, null);
  assert.deepEqual(byId.get("r-after-all").shadowedBy, {
    id: "r-catch-all",
    index: 60,
    name: "Catch All",
    reason: "earlier_catch_all",
  });
  assert.equal(byId.get("r-disabled-after").shadowedBy, null);

  assert.notEqual(
    canonicalSourceSignature({ t: "geo_key", name: "geosite.dat", key: "cn", attribute_key: "ads", inverse: false }),
    canonicalSourceSignature({ t: "geo_key", name: "geosite.dat", key: "cn", attribute_key: null, inverse: false }),
  );
});

test("upstream reverse-reference index tracks exact counts, flow IDs, bind config, and unused upstreams", () => {
  const bundle = buildDnsConfigBundle({
    upstreams: [UP_UNUSED, UP_PLAIN, UP_DOH],
    rules: [
      makeRule({ id: "r1", flow_id: 0, index: 10, upstream_id: UP_DOH.id, enable: true }),
      makeRule({ id: "r2", flow_id: 102, index: 10, upstream_id: UP_DOH.id, enable: true }),
      makeRule({ id: "r3", flow_id: 102, index: 20, upstream_id: UP_DOH.id, enable: false }),
      makeRule({ id: "r4", flow_id: 0, index: 20, upstream_id: UP_PLAIN.id, enable: true }),
    ],
    redirects: [],
    dynamic: [],
    service: null,
    flowStatuses: null,
  });

  const index = buildUpstreamIndex(bundle);
  assert.deepEqual(index.map((u) => [u.id, u.ruleCount, u.enabledRuleCount]), [
    [UP_DOH.id, 3, 2],
    [UP_PLAIN.id, 1, 1],
    [UP_UNUSED.id, 0, 0],
  ]);
  assert.deepEqual(index[0].flowIds, [0, 102]);
  assert.equal(index[0].endpointSummary, "cloudflare-dns.com/dns-query");
  assert.equal(index[1].hasBindConfig, true);
  assert.equal(index[1].bindAddr4, "192.0.2.1");
  assert.equal(index[1].endpointSummary, "198.51.100.53:53");
  assert.equal(index[2].endpointSummary, "dns.example.org:8853");
});

test("flow grouping keeps Flow 0 implicit, isolates shadowing per flow, and merges flowStatuses", () => {
  const bundle = buildDnsConfigBundle({
    upstreams: [UP_DOH],
    rules: [
      makeRule({ id: "f0-all", flow_id: 0, index: 10, source: [], upstream_id: UP_DOH.id }),
      makeRule({ id: "f102-1", flow_id: 102, index: 20, source: [], upstream_id: "missing-uuid" }),
      makeRule({ id: "f102-0", flow_id: 102, index: 5, source: [{ t: "config", match_type: "full", value: "a.example.com" }] }),
    ],
    redirects: [],
    dynamic: null,
    service: {
      phase: "degraded",
      running_flows: 2,
      total_flows: 3,
      failed_flows: 1,
      starting_flows: 0,
      idle_flows: 0,
      advertised_doh: { listen_port: 6053, http_endpoint: "/dns-query" },
    },
    flowStatuses: [
      { flow_id: 0, phase: "running", revision: 2, updated_at: 1000, last_error: null },
      { flow_id: 104, phase: "failed", revision: 1, updated_at: 1000, last_error: "timeout" },
    ],
  });

  const lanes = buildFlowLanes(bundle, new Map([[102, "Media"], [104, "Work"]]));
  assert.deepEqual(lanes.map((l) => l.flowId), [0, 102, 104]);
  assert.equal(lanes[0].isDefault, true);
  assert.equal(lanes[1].flowName, "Media");
  assert.deepEqual(lanes[1].rules.map((r) => r.index), [5, 20]);
  // Flow 0 catch-all does NOT shadow Flow 102 rules
  assert.equal(lanes[1].shadowedCount, 0);
  assert.equal(lanes[1].missingUpstreamCount, 1);
  assert.equal(lanes[2].status?.phase, "failed");
  assert.equal(lanes[2].totalCount, 0);

  const summary = summarizeDnsWorkbench(bundle, lanes);
  assert.equal(summary.activeRules, 3);
  assert.equal(summary.danglingUpstreamRuleCount, 1);
  assert.equal(summary.dynamicStatus, "unavailable");
  assert.equal(summary.service.state, "degraded");
  assert.equal(summary.service.canStop, true);
  assert.equal(summary.service.canStart, false);

  const unknownService = normalizeDnsServiceStatus(null);
  assert.equal(unknownService.state, "unknown");
  assert.equal(unknownService.canStart, false);
  assert.equal(unknownService.canStop, false);

  const stoppedService = normalizeDnsServiceStatus({
    phase: "stopped",
    running_flows: 0,
    total_flows: 0,
    failed_flows: 0,
    starting_flows: 0,
    idle_flows: 0,
  });
  assert.equal(stoppedService.canStart, true);
  assert.equal(stoppedService.canStop, false);
});

test("redirect verdict classification distinguishes static IPs, local router IPs, block NXDOMAIN, and honest dynamic states", () => {
  const bundle = buildDnsConfigBundle({
    upstreams: [],
    rules: [],
    redirects: [
      {
        id: "rd-static",
        remark: "LAN NAS",
        enable: true,
        apply_flows: [102, 0],
        match_rules: [{ t: "config", match_type: "full", value: "nas.home.arpa" }],
        answer_mode: "static_ips",
        result_info: ["192.0.2.20"],
        block_metadata_queries: false,
        update_at: 1.5,
      },
      {
        id: "rd-local",
        remark: "Router",
        enable: true,
        apply_flows: [],
        match_rules: [{ t: "config", match_type: "full", value: "router.home.arpa" }],
        answer_mode: "all_local_ips",
        result_info: [],
        update_at: 2.5,
      },
      {
        id: "rd-block",
        remark: "",
        enable: true,
        apply_flows: [],
        match_rules: [{ t: "config", match_type: "domain", value: "ads.example" }],
        answer_mode: "static_ips",
        result_info: [],
        update_at: 3.5,
      },
    ],
    dynamic: [
      {
        source_id: "gateway",
        scope: { flow: 0 },
        records: [
          {
            answer_mode: "all_local_ips",
            result_info: [],
            ttl_secs: 60,
            block_metadata_queries: true,
            match_rule: { t: "full" },
          },
        ],
      },
    ],
    service: null,
    flowStatuses: null,
  });

  const views = buildStaticRedirectViews(bundle);
  assert.deepEqual(views.map((v) => [v.id, v.verdict, v.global, v.blockMetadata]), [
    ["rd-static", "static", false, false],
    ["rd-local", "local", true, true],
    ["rd-block", "block", true, true],
  ]);
  assert.deepEqual(views[0].applyFlows, [0, 102]);
  assert.equal(views[2].displayName, "ads.example");

  assert.equal(classifyRedirectVerdict({ blocked: true, local: false }), "block");
  assert.equal(classifyRedirectVerdict({ blocked: false, local: true }), "local");
  assert.equal(classifyRedirectVerdict({ blocked: false, local: false }), "static");

  const dynAvailable = buildDynamicRedirectState(bundle);
  assert.equal(dynAvailable.status, "available");
  assert.equal(dynAvailable.totalRecords, 1);
  assert.equal(dynAvailable.batches[0].records[0].verdict, "local");

  const dynUnavailable = buildDynamicRedirectState({ ...bundle, dynamic: null });
  assert.equal(dynUnavailable.status, "unavailable");

  const dynEmpty = buildDynamicRedirectState({ ...bundle, dynamic: [] });
  assert.equal(dynEmpty.status, "empty");
});

test("read-only probe matching lights up the exact matched rule + upstream or redirect", () => {
  const rules = [
    makeRule({
      id: "r-media",
      name: "Media Stream",
      flow_id: 0,
      index: 10,
      filter: "only_ipv4",
      upstream_id: UP_DOH.id,
      source: [{ t: "config", match_type: "domain", value: "media.example.org" }],
      mark: { action: { t: "redirect" }, flow_id: 102, allow_reuse_port: false },
    }),
    makeRule({
      id: "r-catch",
      name: "",
      flow_id: 0,
      index: 100,
      filter: "unfilter",
      upstream_id: UP_PLAIN.id,
      source: [],
      mark: BASE_MARK,
    }),
  ];
  const redirects = [
    {
      id: "rd-nas",
      remark: "NAS",
      enable: true,
      apply_flows: [],
      match_rules: [{ t: "config", match_type: "full", value: "nas.home.arpa" }],
      answer_mode: "static_ips",
      result_info: ["192.0.2.20"],
      update_at: 1.5,
    },
  ];
  const bundle = buildDnsConfigBundle({
    upstreams: [UP_DOH, UP_PLAIN],
    rules,
    redirects,
    dynamic: [],
    service: null,
    flowStatuses: null,
  });

  // 1. Named rule + DoH upstream match
  const mediaTrace = mapLiveTrace({
    domain: "media.example.org",
    flowId: 0,
    check: {
      rule_id: "r-media",
      rule_filter: "only_ipv4",
      records: [{ name: "media.example.org.", rr_type: "A", data: "203.0.113.27", ttl: 120 }],
    },
    rules,
    upstreams: [UP_DOH, UP_PLAIN],
    flows: [],
    wanLinks: [],
  });
  const mediaMatch = matchProbeOutcomeToBundle({
    domain: "media.example.org",
    flowId: 0,
    trace: mediaTrace,
    bundle,
  });
  assert.deepEqual(mediaMatch, {
    kind: "rule",
    matchedRuleId: "r-media",
    matchedRuleIndex: 10,
    matchedUpstreamId: UP_DOH.id,
    matchedRedirectId: null,
    matchedDynamicSourceId: null,
  });

  // 2. Unnamed catch-all rule + Plain upstream match
  const catchTrace = mapLiveTrace({
    domain: "app.example.com",
    flowId: 0,
    check: {
      rule_id: "r-catch",
      rule_filter: "unfilter",
      records: [{ name: "app.example.com.", rr_type: "A", data: "198.51.100.10", ttl: 60 }],
    },
    rules,
    upstreams: [UP_DOH, UP_PLAIN],
    flows: [],
    wanLinks: [],
  });
  const catchMatch = matchProbeOutcomeToBundle({
    domain: "app.example.com",
    flowId: 0,
    trace: catchTrace,
    bundle,
  });
  assert.equal(catchMatch.kind, "rule");
  assert.equal(catchMatch.matchedRuleId, "r-catch");
  assert.equal(catchMatch.matchedUpstreamId, UP_PLAIN.id);

  // 3. Static redirect hit
  const redirTrace = mapLiveTrace({
    domain: "nas.home.arpa",
    flowId: 0,
    check: {
      redirect_id: "rd-nas",
      records: [{ name: "nas.home.arpa.", rr_type: "A", data: "192.0.2.20", ttl: 60 }],
    },
    rules,
    upstreams: [UP_DOH, UP_PLAIN],
    flows: [],
    wanLinks: [],
  });
  const redirMatch = matchProbeOutcomeToBundle({
    domain: "nas.home.arpa",
    flowId: 0,
    trace: redirTrace,
    bundle,
  });
  assert.equal(redirMatch.kind, "redirect");
  assert.equal(redirMatch.matchedRedirectId, "rd-nas");
  assert.equal(redirMatch.matchedRuleId, null);

  // 4. Helper checks
  assert.deepEqual(extractProbeSampleDomains(bundle, 0), [
    "media.example.org",
    "nas.home.arpa",
    "app.example.com",
  ]);
  assert.equal(suggestNextRuleIndex([]), 10);
  assert.equal(suggestNextRuleIndex([{ index: 10 }, { index: 25 }]), 30);
  assert.deepEqual(parseIpListInput("1.1.1.1, 1.0.0.1\n1.1.1.1; 2001:db8::1"), [
    "1.1.1.1",
    "1.0.0.1",
    "2001:db8::1",
  ]);
});

test("regression: plain trailing-dot source does not shadow plain substring, and probe uses authoritative ruleId", () => {
  const sameNameFirst = makeRule({
    id: "r-geo-1",
    name: "SharedGeo",
    index: 10,
    upstream_id: UP_DOH.id,
    source: [{ t: "geo_key", name: "geosite.dat", key: "cn", attribute_key: null, inverse: false }],
  });
  const sameNameSecond = makeRule({
    id: "r-geo-2",
    name: "SharedGeo",
    index: 20,
    upstream_id: UP_DOH.id,
    source: [{ t: "geo_key", name: "geosite.dat", key: "streaming", attribute_key: null, inverse: false }],
  });
  const plainWithDot = makeRule({
    id: "r-plain-dot",
    name: "Plain Dot",
    index: 30,
    upstream_id: UP_DOH.id,
    source: [{ t: "config", match_type: "plain", value: "ads." }],
  });
  const plainNoDot = makeRule({
    id: "r-plain-nodot",
    name: "Plain No Dot",
    index: 40,
    upstream_id: UP_DOH.id,
    source: [{ t: "config", match_type: "plain", value: "ads" }],
  });
  const rules = [sameNameFirst, sameNameSecond, plainWithDot, plainNoDot];
  const bundle = buildDnsConfigBundle({
    upstreams: [UP_DOH],
    rules,
    redirects: [],
    dynamic: [],
    service: null,
    flowStatuses: null,
  });

  // 1. plain:ads. must NOT shadow plain:ads
  const [lane] = buildFlowLanes(bundle);
  assert.equal(lane.rules.find((r) => r.id === "r-plain-nodot").shadowedBy, null);

  // 2. Authoritative ruleId selects second same-named GeoSite rule cleanly
  const secondTrace = mapLiveTrace({
    domain: "media.example.org",
    flowId: 0,
    check: {
      rule_id: "r-geo-2",
      rule_filter: "unfilter",
      records: [{ name: "media.example.org.", rr_type: "A", data: "198.51.100.20", ttl: 60 }],
    },
    rules,
    upstreams: [UP_DOH],
    flows: [],
    wanLinks: [],
  });
  const exactMatch = matchProbeOutcomeToBundle({
    domain: "media.example.org",
    flowId: 0,
    trace: secondTrace,
    bundle,
  });
  assert.equal(exactMatch.matchedRuleId, "r-geo-2");

  // 3. Without authoritative ruleId, ambiguous same-named GeoSite candidates remain unresolved (null)
  const ambiguousMatch = matchProbeOutcomeToBundle({
    domain: "media.example.org",
    flowId: 0,
    trace: { ...secondTrace, policy: { ...secondTrace.policy, ruleId: null } },
    bundle,
  });
  assert.equal(ambiguousMatch.matchedRuleId, null);
  assert.equal(ambiguousMatch.matchedUpstreamId, UP_DOH.id);
});

test("DNS editor rejects blank or malformed numeric fields before conversion", () => {
  const validate = (index, flowId) => validateDnsRuleDraft(index, flowId, EMPTY_DNS_SOURCE_TEXT);
  for (const draft of ["", " ", "1.5", "1e2", "0x10", "-1"]) {
    assert.equal(validate(draft, "0").index, null);
    assert.equal(validate("0", draft).flowId, null);
  }
  assert.deepEqual(validate("0", "0"), { index: 0, flowId: 0, pendingSource: null });
  assert.equal(validate("10", "256").flowId, null);
});

test("DNS editor flags unfinished domain and GeoSite drafts before creating a catch-all", () => {
  const pending = (patch) => validateDnsRuleDraft("10", "0", { ...EMPTY_DNS_SOURCE_TEXT, ...patch }).pendingSource;
  assert.equal(pending({ domain: "example.org" }), "domain");
  assert.equal(pending({ domain: "  " }), null);
  assert.equal(pending({ geoKey: "streaming" }), "geo");
  assert.equal(pending({ geoAttr: "ads" }), "geo");
  assert.equal(pending({ geoName: "custom.dat" }), "geo");
  assert.equal(pending({}), null);
});

test("DNS priority suggestion finds an unused index before the enabled catch-all", () => {
  const catchAll = { index: 100, config: { id: "fallback", enable: true, source: [] } };
  const higher = { index: 99, config: { id: "specific", enable: true, source: [{ t: "config", match_type: "domain", value: "example.org" }] } };
  const disabled = { index: 10, config: { id: "disabled", enable: false, source: [] } };
  const rules = [disabled, higher, catchAll];
  assert.equal(suggestNextRuleIndex(rules), 98);
  assert.equal(findEarlierDnsRule(rules, 98, []), undefined);
  assert.equal(findEarlierDnsRule(rules, 101, []), catchAll);
  assert.equal(findEarlierDnsRule(rules, 101, [], "fallback"), undefined);
});

test("DNS priority uniqueness reserves disabled rules, allows legacy in-place edits, and breaks ties by UUID", () => {
  const lowerUuid = "0195be11-257b-7001-8cc8-39a04a4e3012";
  const higherUuid = "0195be11-257b-7001-9c24-1b71dbe6c98b";
  const disabledRule = { index: 10, config: { id: lowerUuid, enable: false, source: [] } };
  const legacyA = { index: 20, config: { id: lowerUuid, enable: true, source: [] } };
  const legacyB = { index: 20, config: { id: higherUuid, enable: true, source: [{ t: "config", match_type: "domain", value: "example.org" }] } };
  const rules = [disabledRule, legacyA, legacyB];

  // Disabled rule still reserves its priority for new rules in the same flow.
  assert.equal(hasDnsRuleIndexConflict(0, 10, rules, null), true);
  assert.equal(hasDnsRuleIndexConflict(0, 15, rules, null), false);

  // Legacy duplicates can edit in place at their original index, but cannot move to an occupied index.
  assert.equal(hasDnsRuleIndexConflict(0, 20, rules, { id: higherUuid, flow_id: 0, index: 20 }), false);
  assert.equal(hasDnsRuleIndexConflict(0, 10, rules, { id: higherUuid, flow_id: 0, index: 20 }), true);
  assert.equal(hasDnsRuleIndexConflict(0, 30, rules, { id: higherUuid, flow_id: 0, index: 20 }), false);

  // Stale list entry belonging to the edited rule itself does not cause a self-conflict.
  const staleSelf = [{ index: 30, config: { id: higherUuid, enable: true, source: [] } }];
  assert.equal(hasDnsRuleIndexConflict(0, 30, staleSelf, { id: higherUuid, flow_id: 0, index: 20 }), false);

  // Equal-priority legacy rules break ties by ascending UUID (matching Landscape #362).
  const bundle = buildDnsConfigBundle({
    upstreams: [UP_DOH],
    rules: [
      makeRule({ id: higherUuid, index: 20, source: [{ t: "config", match_type: "domain", value: "example.org" }] }),
      makeRule({ id: lowerUuid, index: 20, source: [] }),
    ],
    redirects: [],
    dynamic: [],
    service: null,
    flowStatuses: null,
  });
  const annotated = annotateFlowRules(bundle.rules);
  assert.deepEqual(annotated.map((r) => r.id), [lowerUuid, higherUuid]);
  assert.equal(annotated[0].shadowedBy, null);
  assert.equal(annotated[1].shadowedBy?.id, lowerUuid);
  assert.equal(findEarlierDnsRule(rules, 20, legacyB.config.source, higherUuid), legacyA);
  assert.equal(findEarlierDnsRule(rules, 20, [], lowerUuid), undefined);

  // 409 dns_rule.index_conflict is classified as domain conflict rather than stale revision.
  const conflictErr = { status: 409, errorId: "dns_rule.index_conflict" };
  assert.equal(classifyWriteError(conflictErr), "conflict");
  assert.equal(extractApiErrorId(conflictErr), "dns_rule.index_conflict");
  assert.equal(extractApiErrorId(new Error("offline")), null);
});

test("DNS redirect flow chips preserve unfinished text while toggling valid flow IDs", () => {
  assert.equal(toggleDnsFlowToken("0, draft, 23x", 5), "0, draft, 23x, 5");
  assert.equal(toggleDnsFlowToken("0, draft, 05, 23x", 5), "0, draft, 23x");
});

for (const count of [11, 25]) {
  test(`DNS scope includes ${count} flows and searches across them`, () => {
    const names = new Map(Array.from({ length: count - 1 }, (_, index) => [index + 1, `Flow ${index + 1}`]));
    const last = count - 1;
    const bundle = buildDnsConfigBundle({
      upstreams: [UP_DOH], redirects: [], dynamic: null, service: null, flowStatuses: null,
      rules: [
        makeRule({ id: "default", name: "Shared rule", flow_id: 0 }),
        makeRule({ id: "last", name: "Shared rule", flow_id: last }),
      ],
    });
    const lanes = buildFlowLanes(bundle, names);
    const upstreams = new Map(buildUpstreamIndex(bundle).map((item) => [item.id, item]));
    assert.equal(lanes.length, count);
    assert.equal(lanes[1].totalCount, 0, "Configured flows without rules remain selectable");
    assert.equal(resolveDnsFlowScope(String(last), lanes), String(last));
    assert.equal(resolveDnsFlowScope("missing", lanes), "all");
    assert.deepEqual(filterDnsRules(lanes, "all", upstreams, "shared cloudflare").map((item) => item.flowId), [0, last]);
    assert.deepEqual(filterDnsRules(lanes, String(last), upstreams, "shared").map((item) => item.flowId), [last]);
    assert.equal(lanes.at(-1).color, buildFlowLanes(bundle).at(-1).color);
  });
}
