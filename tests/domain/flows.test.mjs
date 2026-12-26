import assert from "node:assert/strict";
import { test } from "node:test";
import { buildFlowsBundle, prepareDstIpRule, prepareFlowRule, prepareWanShaper } from "../../src/lib/domain/flows.ts";
import { queryClient } from "../../src/lib/query-client.ts";
import { queryKeys } from "../../src/lib/query-keys.ts";
import { interceptRouter, loadApi } from "../helpers/sdk-test.mjs";

const link = "00000000-0000-4000-8000-000000000001";
const entry = { mode: { t: "ip", ip: "2001:db8::1", prefix_len: 64 }, qos: null };
const flow = {
  id: "flow", update_at: 22.125, name: "Office", remark: "", flow_id: 2, enable: true, flow_match_rules: [entry],
  flow_targets: [{ target: { t: "interface", link_id: link }, weight: 3 }, { target: { t: "netns", container_name: "vpn" } }],
  extra: { limit: 5, flags: [1, 2] },
};
const port = { t: "port", start_port: 80, end_port: 443, protocol: "tcp" };
const destination = {
  id: "dst", update_at: 5.75, flow_id: 2, index: 4, enable: true, override_dns: false, remark: "", qos: "video",
  mark: { action: { t: "redirect" }, allow_reuse_port: false, flow_id: 3 }, source: [port],
};
const shaper = { id: "queue", update_at: 7.5, link_id: link, egress_kbps: 5000, enable: true, diffserv: "diffserv4" };

test("flow lanes retain blocked, default and orphaned rules, joining CAKE only to the referenced WAN", () => {
  const destinations = [destination, ...[0, 9, 2].map((flow_id) => ({ ...destination, index: 1, flow_id }))];
  const { lanes } = buildFlowsBundle({
    flows: [{ ...flow, flow_id: 3, flow_targets: [] }, flow], destinations, shapers: [shaper], routing: null,
  });
  assert.deepEqual(lanes.map((lane) => [lane.flowId, lane.state]), [[0, "default"], [2, "configured"], [3, "blocked"], [9, "rules_only"]]);
  assert.equal(lanes[0].targets, null);
  assert.deepEqual(lanes[2].targets, []);
  assert.deepEqual(lanes[1].destinations.map((d) => d.index), [1, 4]);
  assert.equal(destinations[0].index, 4);
  assert.deepEqual(lanes[1].matches, [entry]);
  assert.deepEqual(lanes[1].targets.map((t) => [t.weight, t.shaper?.id]), [[3, "queue"], [1, undefined]]);
  assert.equal(lanes[1].flow.update_at, flow.update_at);
  const repeated = buildFlowsBundle({ flows: [flow, { ...flow, id: "other" }], destinations, shapers: null, routing: null });
  assert.deepEqual(repeated.lanes.filter((lane) => lane.flowId === 2).map((lane) => lane.flow.id), ["flow", "other"]);
});

test("flow validation covers low-byte IDs, duplicate entries, IPv6 prefixes, zero weights and the target cap", () => {
  const prepare = (changes) => prepareFlowRule(flow, changes);
  const { data } = prepare({ id: "other", update_at: 8, extra: { flags: [3] } });
  assert.deepEqual(data, { ...flow, extra: { limit: 5, flags: [3] } });
  assert.deepEqual(flow.extra.flags, [1, 2]);
  assert.equal(prepareFlowRule(null, { ...flow, flow_id: 255, flow_targets: [] }).kind, "create");
  assert.equal(prepare({ flow_id: 255 }).kind, "validation");
  for (const patch of [
    { flow_id: 0 }, { flow_id: 256 }, { flow_match_rules: [entry, { ...entry, qos: 2 }] },
    { flow_match_rules: [{ mode: { ...entry.mode, prefix_len: 129 } }] },
    { flow_targets: flow.flow_targets.map((exit) => ({ ...exit, weight: 0 })) },
    { flow_targets: Array(17).fill(flow.flow_targets[0]) },
  ]) assert.equal(prepare(patch).kind, "validation");
  assert.deepEqual(prepareFlowRule({ ...flow, update_at: undefined }, {}).error.issues, ["version"]);
});

test("destination port ranges count distinct tuples, reserve index 65535 and cannot move between flows", () => {
  const prepare = (patch) => prepareDstIpRule(destination, patch);
  assert.deepEqual(prepare({ flow_id: 3 }).error.issues, ["dst_ip_rule.cannot_change_flow"]);
  assert.equal(prepare({ source: Array(33).fill(port), index: 65534 }).kind, "update");
  const ports = Array.from({ length: 33 }, (_, i) => ({ ...port, start_port: i + 1 }));
  for (const patch of [{ source: ports }, { index: 65535 }, { source: [{ ...port, start_port: 444 }] },
    { source: [{ t: "config", ip: "192.0.2.0", prefix: 33 }] }]) assert.equal(prepare(patch).kind, "validation");
  assert.equal(prepare({ index: 65535, source: [{ t: "config", ip: "192.0.2.0", prefix: 24 }] }).kind, "update");
});

test("destination priorities stay within u16 even without port matches, and GeoIP rejects inverse or attribute_key", () => {
  const source = [{ t: "config", ip: "192.0.2.0", prefix: 24 }];
  for (const index of [-1, 0.5, 65536]) {
    assert.deepEqual(prepareDstIpRule(null, { ...destination, source, index }).error.issues, ["index"]);
    assert.deepEqual(prepareDstIpRule({ ...destination, source, index }, { remark: "Existing" }).error.issues, ["index"]);
  }
  assert.deepEqual(
    prepareDstIpRule(null, { ...destination, source: [{ t: "geo_key", name: "geoip.dat", key: "cn", inverse: true, attribute_key: null }] }).error.issues,
    ["source.0.inverse"],
  );
  assert.deepEqual(
    prepareDstIpRule(destination, { source: [{ t: "geo_key", name: "geoip.dat", key: "cn", inverse: false, attribute_key: "" }] }).error.issues,
    ["source.0.attribute_key"],
  );
  assert.equal(
    prepareDstIpRule(destination, { source: [{ t: "geo_key", name: "geoip.dat", key: "cn", inverse: false, attribute_key: null }] }).kind,
    "update",
  );
});

test("shaper respects CAKE limits, disabled zero and the absence of an ingress setting", () => {
  const prepare = (patch) => prepareWanShaper(shaper, patch);
  for (const patch of [{ egress_kbps: 0 }, { egress_kbps: 10000001 }, { ingress_kbps: 1000 }, { mpu: 257 },
    { overhead: -65 }, { overhead: 257 }, { diffserv: "diffserv3" }]) assert.equal(prepare(patch).kind, "validation");
  assert.equal(prepare({ enable: false, egress_kbps: 0 }).kind, "update");
  assert.equal(prepare({ egress_kbps: 10000000, overhead: -64, mpu: 256 }).kind, "update");
});

const { apiHttp, api } = await loadApi(() => import("../../src/lib/api/flows.ts"));

test("optional route reads do not mask core failures or 401, and verdict POST leaves the cache intact", async (t) => {
  const { signal } = new AbortController();
  const key = queryKeys.flows.all;
  queryClient.setQueryData(key, {});
  t.after(() => queryClient.clear());
  let status = 503;
  let failRules = false;
  const requests = interceptRouter(t, apiHttp, ({ url }) => {
    if (url.endsWith("/verdict")) return { verdicts: [] };
    if (url.endsWith("/flow/rules") && !failRules) return [flow];
    if (url.includes("/dst_ip_rules")) return [destination];
    throw { response: { status } };
  });
  const bundle = await api.fetchFlowsBundle(signal);
  assert.deepEqual([bundle.shapers, bundle.routing], [null, null]);
  assert.deepEqual(await api.fetchFlowDstIpRules(2, signal), [destination]);
  const verdict = { flow_id: 2, dst_ips: ["192.0.2.9"], dst_port: 443, l4_proto: 6 };
  assert.deepEqual(await api.traceFlowVerdict(verdict, signal), { verdicts: [] });
  assert.equal(requests.at(-2).url, "/api/v1/flow/dst_ip_rules/flow/2");
  assert.equal(requests.at(-1).url, "/api/v1/services/routing/trace/verdict");
  assert.deepEqual(requests.at(-1).body, verdict);
  assert.ok(requests.every((request) => request.signal === signal));
  assert.equal(queryClient.getQueryState(key).isInvalidated, false);
  failRules = true;
  await assert.rejects(api.fetchFlowsBundle(), { status: 503 });
  failRules = false;
  status = 401;
  await assert.rejects(api.fetchFlowsBundle(), { status: 401 });
});

test("writes use exact versions and a single batch POST, invalidating dependencies only on success", async (t) => {
  const requests = interceptRouter(t, apiHttp, ({ method, body }) => {
    if (method === "delete") throw { response: { status: 409, data: { error_id: "config.conflict" } } };
    return body;
  });
  const key = queryKeys.dns.all;
  queryClient.setQueryData(key, {});
  t.after(() => queryClient.clear());
  assert.equal((await api.deleteFlowRule(flow.id)).kind, "stale");
  assert.equal(queryClient.getQueryState(key).isInvalidated, false);
  assert.equal((await api.saveFlowRule(null, flow)).kind, "success");
  assert.equal(queryClient.getQueryState(key).isInvalidated, true);
  await api.saveFlowRule(flow, { name: "Edited", update_at: 0 });
  await api.saveDstIpRule(null, destination);
  await api.saveDstIpRule(destination, { index: 7 });
  await api.importDstIpRules([destination, { ...destination, index: 2 }]);
  await api.deleteDstIpRule(destination.id);
  await api.saveWanShaper(null, shaper);
  await api.saveWanShaper(shaper, { overhead: 18 });
  await api.deleteWanShaper(shaper.id);
  await api.resetRouteCache();
  assert.deepEqual(requests.map((r) => r.method + " " + r.url.slice(8)), [
    "delete flow/rules/flow", "post flow/rules", "put flow/rules/flow",
    "post flow/dst_ip_rules", "put flow/dst_ip_rules/dst", "post flow/dst_ip_rules/batch", "delete flow/dst_ip_rules/dst",
    "post services/wan-link-shapers", "put services/wan-link-shapers/queue", "delete services/wan-link-shapers/queue",
    "post services/routing/reset_cache",
  ]);
  assert.deepEqual(requests[2].body, { ...flow, name: "Edited" });
  assert.deepEqual(requests[5].body.map((row) => row.index), [4, 2]);
  assert.ok(!("id" in requests[5].body[0]) && !("update_at" in requests[7].body));
  assert.deepEqual(requests[8].body, { ...shaper, overhead: 18 });
});
