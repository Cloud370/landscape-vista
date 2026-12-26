import assert from "node:assert/strict";
import { test } from "node:test";
import {
  duplicateGatewayRule, gatewayCertificateIndex, gatewayRuleEdit, isGatewayRuleEditable, matchesGatewayRule, matchesGatewayScope,
  newGatewayRule, readGatewayScope, supportsGateway, targetAddress, toggleGatewayExpansion,
} from "../../src/features/services/gateway/gateway-model.ts";
import { buildDomainChains, prepareGatewayRule } from "../../src/lib/domain/domains.ts";
import { interceptRouter, loadApi } from "../helpers/sdk-test.mjs";

const { api, apiHttp } = await loadApi(() => import("../../src/lib/api/domains.ts"));
const now = 1_800_000_000;
const snapshot = {
  id: "nas",
  name: "NAS",
  update_at: 17,
  enable: true,
  domains: ["NAS.example.net.", "deep.nas.example.net", "other.example.org"],
  match_rule: {
    t: "host",
    path_groups: [
      {
        prefix: "/api", rewrite_mode: "strip_prefix",
        upstream: {
          load_balance: "consistent",
          health_check: { interval_secs: 12, timeout_secs: 4, healthy_threshold: 2, unhealthy_threshold: 3 },
          request_headers: [{ name: "X-Test", value: "fixture-path-sensitive", future: true }],
          targets: [{ address: "2001:db8::24", port: 8443, tls: true, weight: 3, future: true }],
        },
      },
      { prefix: "/ws", upstream: { targets: [{ address: "192.0.2.25", port: 9000 }] } },
    ],
  },
  upstream: {
    request_headers: [{ name: "X-Token", value: "fixture-root-sensitive" }],
    client_ip_headers: "standard",
    targets: [{ address: "192.0.2.10", port: 5001 }],
  },
};
const legacy = { ...snapshot, id: "legacy", match_rule: { t: "legacy_path_prefix", prefix: "/archive" } };
const passthrough = { ...snapshot, id: "git", domains: ["git.example.net"], match_rule: { t: "sni_proxy" } };
const status = {
  supported: true, status: { t: "running" }, http_port: 80, https_port: 443, https_ready: false,
  last_error: "This diagnostic is read on demand", rule_count: 3,
};
const certificates = [
  { id: "wild", name: "Wildcard", domains: ["*.EXAMPLE.NET."], for_gateway: true, status: "valid", expires_at: now + 62.5 * 86400 },
  { id: "api", name: "API", domains: ["other.example.org", "nas.example.net"], for_api: true, status: "valid", expires_at: now + 180 * 86400 },
  { id: "expired", name: "Expired", domains: ["nas.example.net"], for_gateway: true, status: "valid", expires_at: now - 1 },
];

function readings(options = {}) {
  return {
    providers: [], jobs: [], statuses: [], ddnsTasks: [], accounts: [], certTasks: [], certs: certificates,
    gateway: { status, rules: [snapshot, legacy, passthrough] }, ...options,
  };
}

test("the route tree expands independently and carries only projected path forks", () => {
  const empty = new Set();
  const nas = toggleGatewayExpansion(empty, "nas");
  const both = toggleGatewayExpansion(nas, "git");
  assert.deepEqual([...empty], []);
  assert.deepEqual([...nas], ["nas"]);
  assert.deepEqual([...both], ["nas", "git"]);
  assert.deepEqual([...toggleGatewayExpansion(both, "nas")], ["git"]);

  const { gateway, ...bundle } = buildDomainChains(readings(), now * 1000);
  assert.deepEqual(gateway.rules[0].pathGroups.map((group) => group.prefix), ["/api", "/ws"]);
  assert.equal(gateway.rules[0].pathGroups[0].healthCheck, true);
  assert.equal(gateway.rules[0].pathGroups[0].loadBalance, "consistent");
  assert.equal(gateway.rules[0].pathGroups[0].rewriteMode, "strip_prefix");
  assert.equal(gateway.rules[0].pathGroups[1].rewriteMode, "preserve");
  assert.deepEqual(gateway.rules[2].pathGroups, []);
  assert.equal(targetAddress(gateway.rules[0].pathGroups[0].targets[0]), "[2001:db8::24]:8443");
  assert.equal(matchesGatewayRule(gateway.rules[0], "/api"), true);
  assert.equal(matchesGatewayRule(gateway.rules[0], "2001:DB8"), true);
  assert.equal(matchesGatewayRule(gateway.rules[0], "fixture-path-sensitive"), false);
  assert.doesNotMatch(JSON.stringify({ gateway, bundle }), /request_headers|fixture-.*-sensitive|diagnostic is read/);
});

test("a linked hostname finds Gateway wildcard routes without including the zone or unrelated suffixes", () => {
  const rule = { id: "wildcard", domains: ["*.Apps.Example.Net."] };
  const matches = (host) => matchesGatewayScope(rule, readGatewayScope(new URLSearchParams({ host })));
  assert.equal(matches("NAS.Apps.Example.Net."), true);
  assert.equal(matches("deep.nas.apps.example.net"), true);
  assert.equal(matches("apps.example.net"), false);
  assert.equal(matches("nas.apps.example.net.invalid"), false);
});

test("configured certificate matching uses only proxy assignments and single-label wildcard coverage", () => {
  const bundle = buildDomainChains(readings(), now * 1000);
  const matching = gatewayCertificateIndex(bundle.chains);
  assert.equal(matching.get("nas.example.net").id, "wild");
  assert.equal(matching.get("nas.example.net").daysLeft, 62);
  assert.equal(matching.get("deep.nas.example.net"), null);
  assert.equal(matching.get("other.example.org"), null);
  assert.equal(matching.get("git.example.net").id, "wild");
  assert.equal(bundle.gateway.httpsReady, false);
  assert.equal(bundle.gateway.hasError, true);
});

test("legacy paths support inspection and deletion while every update is rejected", async (t) => {
  const requests = interceptRouter(t, apiHttp);
  const { gateway } = buildDomainChains(readings(), now * 1000);
  const projected = gateway.rules.find((rule) => rule.id === "legacy");
  assert.equal(isGatewayRuleEditable(projected), false);
  assert.equal(projected.legacyPrefix, "/archive");
  assert.equal(isGatewayRuleEditable(gateway.rules[0]), true);
  assert.equal((await api.saveGatewayRule(legacy, { enable: false })).kind, "validation");
  assert.equal(prepareGatewayRule(legacy, { match_rule: { t: "host" } }).kind, "validation");
  assert.equal(requests.length, 0);
  await api.deleteGatewayRule("legacy");
  assert.equal(requests[0].method, "delete");
});

test("a full-rule edit preserves version, unknown fields, and untouched nested headers when arrays are edited", async (t) => {
  const requests = interceptRouter(t, apiHttp, ({ method, body }) => method === "get"
    ? structuredClone(snapshot) : body);
  const full = await api.fetchGatewayRule("nas");
  const groups = full.match_rule.path_groups;
  const draft = {
    ...full,
    match_rule: { ...full.match_rule, path_groups: [
      { ...groups[0], upstream: {
        ...groups[0].upstream, targets: groups[0].upstream.targets.map((target) => ({ ...target, weight: 5 })),
      } },
      groups[1],
    ] },
    name: "NAS revised",
  };
  assert.equal((await api.saveGatewayRule(...gatewayRuleEdit(full, draft, "host"))).kind, "success");
  const [get, put] = requests;
  assert.deepEqual([get.method, get.url, put.method, put.url], ["get", "/api/v1/gateway/rules/nas", "put", "/api/v1/gateway/rules/nas"]);
  assert.equal(put.body.update_at, full.update_at);
  assert.deepEqual(put.body.upstream.request_headers, snapshot.upstream.request_headers);
  assert.deepEqual(put.body.match_rule.path_groups[0].upstream.request_headers, snapshot.match_rule.path_groups[0].upstream.request_headers);
  assert.deepEqual(put.body.match_rule.path_groups[1], snapshot.match_rule.path_groups[1]);
  assert.equal(put.body.match_rule.path_groups[0].upstream.targets[0].future, true);
  assert.equal(put.body.match_rule.path_groups[0].upstream.targets[0].weight, 5);
  assert.equal(full.match_rule.path_groups[0].upstream.targets[0].weight, 3);
});

test("duplicate creates a fresh rule from the detail data and mode changes drop inapplicable HTTP settings", async (t) => {
  const requests = interceptRouter(t, apiHttp, ({ method, body }) => method === "get"
    ? structuredClone(snapshot) : body);
  const full = await api.fetchGatewayRule("nas");
  const duplicate = duplicateGatewayRule(full, "NAS copy");
  assert.equal(duplicate.enable, false);
  assert.deepEqual(duplicate.domains, []);
  const created = await api.saveGatewayRule(...gatewayRuleEdit(null, { ...duplicate, domains: ["copy.example.net"] }, "host"));
  assert.equal(created.kind, "success");
  assert.deepEqual(created.data.match_rule, snapshot.match_rule);
  assert.deepEqual(created.data.upstream, snapshot.upstream);
  assert.equal(created.data.id, undefined);
  assert.equal(created.data.update_at, undefined);
  assert.equal(requests[1].method, "post");

  const changed = await api.saveGatewayRule(...gatewayRuleEdit(full, full, "sni_proxy"));
  assert.equal(changed.kind, "success");
  assert.deepEqual(changed.data.match_rule, { t: "sni_proxy" });
  assert.deepEqual(changed.data.upstream.request_headers, []);
  assert.equal(changed.data.upstream.client_ip_headers, "none");
  assert.equal(full.match_rule.path_groups.length, 2);
  const newSni = prepareGatewayRule(...gatewayRuleEdit(null, { ...newGatewayRule(), domains: ["git.example.net"], upstream: snapshot.upstream }, "sni_proxy"));
  assert.equal(newSni.kind, "create");
  assert.equal(newSni.data.upstream.client_ip_headers, "none");
  assert.deepEqual(newSni.data.upstream.request_headers, []);

  // Round-trip: existing SNI rule -> toggle Host + add header -> toggle back to SNI must still clear headers
  const sniRoundTrip = prepareGatewayRule(...gatewayRuleEdit(
    passthrough,
    {
      ...passthrough,
      upstream: { ...passthrough.upstream, request_headers: [{ name: "X-Test", value: "1" }], client_ip_headers: "standard" },
    },
    "sni_proxy",
  ));
  assert.equal(sniRoundTrip.kind, "update");
  assert.deepEqual(sniRoundTrip.data.match_rule, { t: "sni_proxy" });
  assert.deepEqual(sniRoundTrip.data.upstream.request_headers, []);
  assert.equal(sniRoundTrip.data.upstream.client_ip_headers, "none");
});

test("a stale write reports the conflict without attempting to retry", async (t) => {
  const requests = interceptRouter(t, apiHttp, () => {
    throw { response: { status: 409, data: { error_id: "config.conflict" } } };
  });
  assert.equal((await api.saveGatewayRule(snapshot, { enable: false })).kind, "stale");
  assert.equal(requests.length, 1);
  assert.equal(requests[0].body.update_at, 17);
});

test("unsupported or unknown capabilities make gateway reads opt-in, and diagnostics stay out of the bundle", async (t) => {
  const requests = interceptRouter(t, apiHttp, ({ url }) => {
    if (url.endsWith("/gateway/status")) return status;
    if (url.endsWith("/gateway/rules")) return [snapshot];
    return [];
  });
  for (const capabilities of [undefined, null, [], ["container"]]) {
    const includeGateway = supportsGateway(capabilities);
    assert.equal(includeGateway, false);
    const bundle = await api.fetchDomainsAndGatewayBundle(undefined, { includeGateway });
    assert.equal(bundle.gateway, null);
  }
  assert.equal(requests.filter(({ url }) => url.includes("/gateway/")).length, 0);
  const includeGateway = supportsGateway(["container", "gateway"]);
  assert.equal(includeGateway, true);
  const { gateway } = await api.fetchDomainsAndGatewayBundle(undefined, { includeGateway });
  assert.equal(gateway.hasError, true);
  assert.equal(requests.filter(({ url }) => url.includes("/gateway/")).length, 2);
  assert.equal(await api.fetchGatewayLastError(new AbortController().signal), status.last_error);
  assert.equal(requests.at(-1).url, "/api/v1/gateway/status");
});
