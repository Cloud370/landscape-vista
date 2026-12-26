import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildDnsConfigBundle, prepareDnsRedirect, prepareDnsRule, prepareDnsUpstream,
} from "../../src/lib/domain/dns.ts";
import { interceptRouter, loadApi } from "../helpers/sdk-test.mjs";

const upstream = {
  id: "00000000-0000-4000-8000-000000000002", update_at: 42.375, remark: "", ips: ["192.0.2.53", "2001:db8::53"],
  mode: { t: "https", domain: "dns.example", http_endpoint: null, future: 12 }, port: null, enable_ip_validation: null,
};
const rule = {
  id: "dns", update_at: 8.25, name: "", enable: true, flow_id: 2, index: 7, filter: "unfilter", qos: null,
  upstream_id: upstream.id, source: [], mark: { action: { t: "direct" }, flow_id: 0, allow_reuse_port: false },
};
const redirect = {
  id: "redir", update_at: 2.125, enable: true, remark: "", answer_mode: "static_ips", result_info: [], apply_flows: [],
  match_rules: [{ t: "config", match_type: "domain", value: "test.example" }],
};

test("DNS joins upstreams by UUID, sorts by flow/index/UUID and keeps the unnamed catch-all and missing references distinct", () => {
  const highUuid = "0195be11-257b-7001-9c24-1b71dbe6c98b";
  const lowUuid = "0195be11-257b-7001-8cc8-39a04a4e3012";
  const rules = [
    { ...rule, id: highUuid },
    { ...rule, id: lowUuid },
    { ...rule, flow_id: 0, upstream_id: "gone" },
    { ...rule, index: 2 },
  ];
  const result = buildDnsConfigBundle({
    rules, redirects: [redirect], service: null, flowStatuses: null,
    upstreams: [upstream, { ...upstream, id: "tcp", mode: { t: "plaintext" } },
      { ...upstream, id: "tls", mode: { t: "tls", domain: "ns.example" } },
      { ...upstream, id: "quic", mode: { t: "quic", domain: "ns.example" }, port: 8853 }],
    dynamic: [{ scope: { flow: 0 }, source_id: "local", records: [
      { answer_mode: "all_local_ips", result_info: [], ttl_secs: 30, block_metadata_queries: false, match_rule: { t: "full" } },
    ] }],
  });
  assert.deepEqual(result.upstreams.map((u) => [u.protocol, u.port]), [["DoH", 443], ["UDP/TCP", 53], ["DoT", 853], ["DoQ", 8853]]);
  assert.deepEqual(
    result.rules.map((r) => [r.flowId, r.index, r.config.id]),
    [[0, 7, "dns"], [2, 2, "dns"], [2, 7, lowUuid], [2, 7, highUuid]],
  );
  assert.equal(result.rules[0].upstream, null);
  assert.equal(result.rules[1].upstream.address, upstream.mode.domain);
  assert.equal(result.rules[1].matchesAll, true);
  assert.equal(result.redirects[0].blocked, true);
  assert.equal(result.redirects[0].global, true);
  assert.equal(result.dynamic[0].flowId, 0);
  const [record] = result.dynamic[0].records;
  assert.deepEqual([record.local, record.blocked, record.blockMetadata, record.record.ttl_secs], [true, false, false, 30]);
  assert.equal(rules[0].id, highUuid);
});

test("DNS edits preserve unknown transport fields, reject malformed endpoints and forbid changing flow", () => {
  const saved = prepareDnsUpstream(upstream, { mode: { http_endpoint: "/dns" }, update_at: 0 });
  assert.deepEqual(saved.data, { ...upstream, mode: { ...upstream.mode, http_endpoint: "/dns" } });
  for (const patch of [{ port: 0 }, { port: 65536 }, { ips: [] }, { ips: ["not-an-ip"] },
    { mode: { domain: "" } }, { bind_config: { bind_addr4: "2001:db8::2" } }]) {
    assert.equal(prepareDnsUpstream(upstream, patch).kind, "validation");
  }
  assert.deepEqual(prepareDnsRule(rule, { flow_id: 0 }).error.issues, ["dns_rule.cannot_change_flow"]);
  assert.equal(prepareDnsRedirect(null, redirect).kind, "create");
  assert.equal(prepareDnsRedirect(redirect, { match_rules: [] }).kind, "validation");
  assert.equal(prepareDnsRedirect(redirect, { result_info: ["bad"] }).kind, "validation");
});

test("DNS rule priorities stay within u16 on create and edit", () => {
  for (const index of [-1, 0.5, 65536]) {
    assert.deepEqual(prepareDnsRule(null, { ...rule, index }).error.issues, ["index"]);
    assert.deepEqual(prepareDnsRule({ ...rule, index }, { name: "Existing" }).error.issues, ["index"]);
  }
  assert.equal(prepareDnsRule(rule, { index: 65535 }).kind, "update");
});

const { apiHttp, api } = await loadApi(() => import("../../src/lib/api/dns.ts"));
const { api: diagnostics } = await loadApi(() => import("../../src/lib/api/trace.ts"));
test("reading DNS config and running a live diagnostic never modifies service state or the cache", async (t) => {
  const { signal } = new AbortController();
  const responses = {
    "dns/upstreams": [upstream], "dns/rules": [rule], "dns/redirects": [redirect],
    "dns/service": { phase: "stopped" }, "dns/service/check": { rule_id: rule.id, records: [] }, "flow/rules": [],
  };
  const requests = interceptRouter(t, apiHttp, ({ url }) => {
    if (url.slice(8) in responses) return responses[url.slice(8)];
    if (url.endsWith("/redirects/dynamic")) throw { response: { status: 500, data: "serialization failed" } };
    throw { response: { status: 503 } };
  });
  const result = await api.fetchDnsConfigBundle(signal);
  assert.deepEqual([result.service.phase, result.flowStatuses, result.dynamic], ["stopped", null, null]);
  const diagnostic = await diagnostics.fetchDomainTrace("app.example", [], signal, 2);
  assert.equal(diagnostic.policy.upstream, "DoH dns.example:443");
  assert.ok(requests.every((r) => r.method === "get" && !r.url.includes("/cache") && r.signal === signal));
  delete responses["dns/upstreams"];
  await assert.rejects(api.fetchDnsConfigBundle(), { status: 503 });
});

test("DNS CRUD and atomic imports preserve wire shapes and cache actions use explicit query parameters", async (t) => {
  const requests = interceptRouter(t, apiHttp, ({ body }) => body);
  assert.equal((await api.saveDnsRule(rule, { flow_id: 3 })).kind, "validation");
  assert.equal((await api.importDnsRules([])).kind, "validation");
  const invalid = await api.importDnsRules([rule, { ...rule, index: -1 }]);
  assert.equal(invalid.error.index, 1);
  assert.equal(requests.length, 0);
  for (const [name, config, save, batch, remove] of [
    ["upstreams", upstream, api.saveDnsUpstream, api.importDnsUpstreams, api.deleteDnsUpstream],
    ["rules", rule, api.saveDnsRule, api.importDnsRules, api.deleteDnsRule],
    ["redirects", redirect, api.saveDnsRedirect, api.importDnsRedirects, api.deleteDnsRedirect],
  ]) {
    const url = "/api/v1/dns/" + name;
    await save(null, config);
    await save(config, { name: "Edited", update_at: 999 });
    await batch([config]);
    await remove(config.id);
    const sent = requests.slice(-4);
    assert.deepEqual(sent.map((r) => [r.method, r.url]), [
      ["post", url], ["put", url + "/" + config.id], ["post", url + "/batch"], ["delete", url + "/" + config.id],
    ]);
    assert.deepEqual(sent[1].body, { ...config, name: "Edited" });
    assert.deepEqual(sent[2].body, [sent[0].body]);
  }
  const params = { flow_id: 2, domain: "site.example", record_type: "AAAA", apply_filter: false };
  await api.startDns();
  await api.stopDns();
  await api.invalidateDnsCache(params);
  await api.refreshDnsCache(params);
  assert.deepEqual(requests.slice(-4).map((r) => [r.method, r.url.slice(8), r.params]), [
    ["post", "dns/service", undefined], ["delete", "dns/service", undefined],
    ["delete", "dns/service/cache", params], ["post", "dns/service/cache/refresh", params],
  ]);
});
