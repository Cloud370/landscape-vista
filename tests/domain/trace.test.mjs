import assert from "node:assert/strict";
import { test } from "node:test";
import { looksLikeDomain, normalizeDomainInput } from "../../src/lib/domain/overview.ts";
import { mapLiveTrace, mapTracePolicy, resolveDomainTrace } from "../../src/lib/domain/trace.ts";

const domain = "media.example";
const record = { name: domain + ".", rr_type: "A", data: "192.0.2.1", ttl: 120 };
const wanLinks = [
  { id: "a", name: "Office", ifaceName: "ppp1", defaultRoute: true },
  { id: "b", name: "Lab", ifaceName: "eth1", defaultRoute: false },
];
const rule = {
  id: "rule-1", flow_id: 0, enable: true, name: "Media", upstream_id: "resolver-1",
  filter: "unfilter", source: [{ t: "geo_key", key: "media" }],
  mark: { action: { t: "redirect" }, flow_id: 12, allow_reuse_port: false },
};
const upstream = { id: "resolver-1", mode: { t: "plaintext" }, ips: ["2001:db8::53"], port: null };
const flow = {
  enable: true, flow_id: 12, name: "Video", flow_targets: [
    { weight: 3, target: { t: "interface", link_id: "b" } },
    { weight: 1, target: { t: "netns", container_name: "egress" } },
  ],
};
const check = {
  rule_id: rule.id, rule_filter: "only_ipv4", records: [record], cache_records: [{ ...record, ttl: 75 }],
  query_filtered: false, redirect_id: null, dynamic_redirect_source: null,
};

function trace(overrides = {}) {
  return mapLiveTrace({
    domain, check, flowId: 0, wanLinks,
    rules: [{ ...rule, id: "different" }, rule], upstreams: [upstream], flows: [flow],
    ...overrides,
  });
}

test("checkDomain IDs join to the exact rule, resolver, redirect flow and weighted WAN/netns exits", () => {
  const { policy, exits } = trace();
  assert.equal(policy.rule, "Media");
  assert.equal(policy.filter, "only_ipv4");
  assert.equal(policy.upstream, "UDP/TCP [2001:db8::53]:53");
  assert.equal(policy.cacheHit, true);
  assert.deepEqual(policy.records, [record]);
  assert.equal(policy.cached[0].ttl, 75);
  assert.equal(policy.action, "redirect");
  assert.equal(policy.flowId, 12);
  assert.equal(policy.flowName, "Video");
  assert.equal(policy.blocked, false);
  assert.deepEqual(exits, [{ kind: "interface", label: "Lab · eth1" }, { kind: "netns", label: "egress" }]);
});

test("drop and an explicit empty target list block, missing or disabled configuration does not", () => {
  const drop = { ...rule, mark: { action: { t: "drop" }, flow_id: 12 } };
  const blocked = trace({ rules: [drop] });
  assert.equal(blocked.policy.blocked, true);
  assert.equal(blocked.policy.flowId, undefined);
  assert.deepEqual(blocked.exits, []);
  assert.equal(trace({ flows: [{ ...flow, flow_targets: [] }] }).policy.blocked, true);
  for (const flows of [null, [], [{ ...flow, enable: false, flow_targets: [] }]]) {
    const unknown = trace({ flows });
    assert.equal(unknown.policy.blocked, false);
    assert.deepEqual(unknown.exits, []);
  }
});

test("a DNS rewrite or local answer does not imply a DNS mark or an upstream", () => {
  const rewrite = trace({ check: { redirect_id: "rewrite-id", dynamic_redirect_source: "device", records: [record] } });
  assert.equal(rewrite.policy.redirect, "device");
  assert.equal(rewrite.policy.upstream, null);
  assert.equal(rewrite.policy.flowName, null);
  assert.equal(rewrite.policy.action, undefined);
  assert.deepEqual(rewrite.exits, []);
  assert.equal(trace({ check: { redirect_id: "id", records: [] } }).policy.redirect, "id");
  assert.equal(trace({ check: { records: [record] } }).policy.blocked, false);
  assert.equal(trace({ check: { rule_id: null, records: null, cache_records: null, query_filtered: false } }).policy, null);
});

test("filtered answers keep runtime metadata, including a negative cache hit", () => {
  const result = trace({ check: {
    rule_id: rule.id, query_filtered: true, rule_filter: "only_ipv6", records: [], cache_records: [],
  } });
  assert.equal(result.policy.queryFiltered, true);
  assert.equal(result.policy.filter, "only_ipv6");
  assert.equal(result.policy.cacheHit, true);
  assert.deepEqual(result.policy.records, []);
  assert.equal(result.policy.blocked, false);
  assert.equal(trace({ check: { ...check, cache_records: null } }).policy.cacheHit, false);
});

test("keep-going retains the source flow, direct uses implicit flow 0, and missing defaults stay unknown", () => {
  const current = { ...rule, flow_id: 12, mark: { action: { t: "keep_going" }, flow_id: 0 } };
  assert.equal(trace({ rules: [current], flowId: 12 }).policy.flowName, "Video");
  const direct = { ...current, mark: { action: { t: "direct" }, flow_id: 12 } };
  const options = { rules: [direct], flowId: 12 };
  assert.deepEqual(trace(options).exits, [{ kind: "interface", label: "Office · ppp1" }]);
  const fallback = { ...current, name: "Default", flow_id: 0, source: [] };
  assert.deepEqual(trace({ rules: [fallback] }).exits, trace(options).exits);
  assert.equal(trace({ rules: [{ ...fallback, name: "" }] }).policy.rule, null);
  assert.equal(trace({ rules: [{ ...rule, name: "" }] }).policy.rule, "media");
  const absent = trace({ rules: [fallback], wanLinks: [] });
  assert.deepEqual(absent.exits, []);
  assert.equal(absent.policy.blocked, false);
});

test("no cross-flow, disabled-rule or suffix guessing when a metadata request fails", () => {
  for (const rules of [null, [], [{ ...rule, enable: false }], [{ ...rule, flow_id: 7 }]]) {
    const { policy, exits } = trace({ rules });
    assert.equal(policy.rule, rule.id);
    assert.equal(policy.upstream, null);
    assert.equal(policy.action, undefined);
    assert.deepEqual(policy.records, [record]);
    assert.deepEqual(exits, []);
  }
  assert.equal(trace({ upstreams: null }).policy.upstream, null);
});

test("encrypted resolver defaults and custom ports follow upstream mode, never plaintext defaults", () => {
  for (const [t, port, expected] of [
    ["tls", null, "DoT resolver.example:853"], ["https", null, "DoH resolver.example:443"],
    ["quic", 8853, "DoQ resolver.example:8853"],
  ]) {
    const resolver = { ...upstream, mode: { t, domain: "resolver.example" }, port };
    assert.equal(trace({ upstreams: [resolver] }).policy.upstream, expected);
  }
});

test("offline suffix and default policies resolve synchronously, invalid input never qualifies for lookup", () => {
  const policy = mapTracePolicy({
    check, ruleLabel: "Media", upstream: null, mark: rule.mark, flowName: flow.name, targets: flow.flow_targets,
  });
  const snapshot = { wanLinks, tracePolicies: [
    { ...policy, domains: [domain] }, { ...policy, rule: null, domains: [] },
  ] };
  const raw = " HTTPS://CDN.Media.Example.:443/some/path?q=1 ";
  assert.equal(normalizeDomainInput(raw), "cdn.media.example");
  assert.equal(resolveDomainTrace(raw, snapshot).policy.rule, "Media");
  assert.equal(resolveDomainTrace("othermedia.example", snapshot).policy.rule, null);
  for (const input of ["localhost", "a..b", "-host.example", "a-.b", "x".repeat(64) + ".example"]) {
    assert.equal(looksLikeDomain(input), false);
  }
});
