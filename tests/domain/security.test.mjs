import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildBlacklistDraft, buildNatV4Draft, buildNatV6Draft, buildSecurityBundle, natV4PortRange,
  prepareBlacklist, prepareNatV4, prepareNatV6,
} from "../../src/lib/domain/security.ts";
import { queryClient } from "../../src/lib/query-client.ts";
import { queryKeys } from "../../src/lib/query-keys.ts";
import { interceptRouter, loadApi } from "../helpers/sdk-test.mjs";

const device = "aaaa0000-0000-4000-8000-000000000003";
const base = { enable: true, remark: "", update_at: 9.125 };
const geo = { t: "geo_key", name: "Lists", key: "CN", inverse: true, attribute_key: null };
const blacklist = { ...base, id: "list", source: [geo, { t: "config", ip: "2001:db8::", prefix: 32 }] };
const nat4 = {
  ...base, id: "v4", l4_protocols: [6, 17], mapping_pair_ports: [{ wan_port: 8443, lan_port: 443 }, { wan_port: 80, lan_port: 80 }],
  lan_target: { t: "address", ipv4: "192.0.2.5", extra: { flag: true } },
};
const nat6 = {
  ...base, id: "v6", l4_protocols: [6], lan_target: { t: "device", device_ids: [device] }, port_config: { mode: "all" },
};

test("security projections retain raw snapshots, distinguish v4 translations from v6 ports, and isolate drafts", () => {
  const result = buildSecurityBundle({ blacklists: [blacklist], nat4: [nat4], nat6: [nat6] });
  assert.deepEqual(result.blacklists[0].networks, ["2001:db8::/32"]);
  assert.deepEqual(result.blacklists[0].geo, [geo]);
  assert.equal(result.nat4[0].pairs[0].wan_port, 80);
  assert.equal(result.nat4[0].config.mapping_pair_ports[0].wan_port, 8443);
  assert.deepEqual([result.nat6[0].ports, result.nat6[0].tcp, result.nat6[0].udp], ["all", true, false]);
  const draft = buildNatV4Draft(nat4);
  draft.lan_target.extra.flag = false;
  assert.equal(nat4.lan_target.extra.flag, true);
  assert.equal(buildBlacklistDraft().enable, false);
  assert.deepEqual(buildNatV6Draft().port_config, { mode: "ports", ports: [] });
  assert.equal(prepareBlacklist(blacklist, { source: [{ ...geo, key: "" }] }).kind, "validation");
  assert.equal(prepareBlacklist(blacklist, { source: [{ t: "config", ip: "192.0.2.1", prefix: 33 }] }).kind, "validation");
});

test("GeoIP blacklist writes reject inverse or attribute_key (including empty string) until cleared", () => {
  const positive = { ...geo, inverse: false, attribute_key: null };
  assert.deepEqual(prepareBlacklist(null, blacklist).error.issues, ["source.0.inverse"]);
  assert.equal(prepareBlacklist(null, { ...blacklist, source: [positive] }).kind, "create");
  assert.deepEqual(prepareBlacklist(blacklist, { remark: "Legacy" }).error.issues, ["source.0.inverse"]);
  assert.deepEqual(prepareBlacklist(blacklist, { enable: false }).error.issues, ["source.0.inverse"]);
  assert.equal(prepareBlacklist(blacklist, { enable: false, source: [positive] }).kind, "update");
  assert.equal(prepareBlacklist(blacklist, { source: [positive] }).data.source[0].inverse, false);
  assert.deepEqual(prepareBlacklist(null, { ...blacklist, source: [{ ...positive, attribute_key: "" }] }).error.issues, ["source.0.attribute_key"]);
  assert.deepEqual(prepareBlacklist(blacklist, { source: [{ ...positive, attribute_key: "ads" }] }).error.issues, ["source.0.attribute_key"]);
  const disabled = { ...blacklist, enable: false };
  assert.deepEqual(prepareBlacklist(disabled, { enable: true }).error.issues, ["source.0.inverse"]);
  assert.equal(prepareBlacklist(disabled, { enable: true, source: [positive] }).kind, "update");
});

test("IPv4 validates inclusive ranges, translated end ports, duplicate WAN ports, protocol and LAN targets", () => {
  assert.deepEqual(natV4PortRange(1000, 1001, 65534), [{ wan_port: 1000, lan_port: 65534 }, { wan_port: 1001, lan_port: 65535 }]);
  for (const args of [[0, 2], [8, 7], [1, 2, 65535], [1, 65536], [1.5, 4]]) {
    assert.throws(() => natV4PortRange(...args), RangeError);
  }
  for (const patch of [
    { mapping_pair_ports: [] }, { mapping_pair_ports: [{ wan_port: 1, lan_port: 65536 }] },
    { mapping_pair_ports: [nat4.mapping_pair_ports[0], { wan_port: 8443, lan_port: 80 }] },
    { l4_protocols: [1] }, { lan_target: null }, { lan_target: { t: "address", ipv4: "2001:db8::1" } },
  ]) assert.equal(prepareNatV4(nat4, patch).kind, "validation");
  const edit = prepareNatV4(nat4, { lan_target: { ipv4: "192.0.2.6" }, update_at: 1 });
  assert.deepEqual(edit.data.lan_target, { ...nat4.lan_target, ipv4: "192.0.2.6" });
  assert.equal(edit.data.update_at, nat4.update_at);
  assert.equal(prepareNatV4(null, buildNatV4Draft()).kind, "create");
});

test("IPv6 devices and ports must be distinct, local or unspecified targets cannot expose every port", () => {
  for (const target of [
    { t: "local" }, { t: "address", ipv6: "::" }, { t: "address", ipv6: "0:0:0:0:0:0:0:0" },
    { t: "device", device_ids: [] }, { t: "device", device_ids: [device, device.toUpperCase()] },
    { t: "device", device_ids: ["00000000-0000-0000-0000-000000000000"] },
  ]) assert.equal(prepareNatV6(nat6, { lan_target: target }).kind, "validation");
  for (const ports of [[], [443, 443], [0], [65536]]) {
    assert.equal(prepareNatV6(nat6, { port_config: { mode: "ports", ports } }).kind, "validation");
  }
  assert.equal(prepareNatV6(nat6, { lan_target: { t: "local" }, port_config: { mode: "ports", ports: [53] } }).kind, "update");
  assert.equal(prepareNatV6(nat6, { l4_protocols: [58] }).kind, "validation");
  assert.equal(prepareNatV6(null, buildNatV6Draft()).kind, "create");
});

const { apiHttp, api } = await loadApi(() => import("../../src/lib/api/security.ts"));
test("security SDK reads send a comma-separated protocol list and preserve advisory port conflicts", async (t) => {
  const { signal } = new AbortController();
  const conflict = { conflict: true, port: 40000, protocol: 17, iface_name: "wan0", start: 32768, end: 60999 };
  const requests = interceptRouter(t, apiHttp, ({ url }) => {
    if (url.endsWith("/check-conflict")) return conflict;
    return [url.endsWith("/blacklists") ? blacklist : url.endsWith("/v4") ? nat4 : nat6];
  });
  const result = await api.fetchSecurityBundle(signal);
  assert.deepEqual(result.nat4[0].config, nat4);
  assert.deepEqual(await api.checkNatV4PortConflict(40000, [6, 17], signal), conflict);
  assert.equal(requests.at(-1).url, "/api/v1/nat/static_mappings/v4/check-conflict");
  assert.deepEqual(requests.at(-1).params, { wan_port: 40000, protocols: "6,17" });
  await assert.rejects(api.checkNatV4PortConflict(0, [6]));
  await assert.rejects(api.checkNatV4PortConflict(443, [1]));
  assert.equal(requests.length, 4);
  assert.ok(requests.every((r) => r.method === "get" && r.signal === signal));
});

test("firewall and NAT write paths preserve versions, reject invalid batches and keep failed writes out of cache invalidation", async (t) => {
  const key = queryKeys.security.all;
  queryClient.setQueryData(key, {});
  t.after(() => queryClient.clear());
  let blocked = true;
  const requests = interceptRouter(t, apiHttp, ({ body }) => {
    if (blocked) throw { response: { status: 409, data: { error_id: "static_nat.port_conflict" } } };
    return body;
  });
  assert.equal((await api.saveNatV4Mapping(nat4, {})).kind, "conflict");
  assert.equal((await api.importNatV6Mappings([nat6, { ...nat6, lan_target: null }])).kind, "validation");
  assert.equal(requests.length, 1);
  assert.equal(queryClient.getQueryState(key).isInvalidated, false);
  blocked = false;
  for (const [path, row, save, remove, batch] of [
    ["firewall/blacklists", { ...blacklist, source: [{ ...geo, inverse: false }, blacklist.source[1]] }, api.saveFirewallBlacklist, api.deleteFirewallBlacklist],
    ["nat/static_mappings/v4", nat4, api.saveNatV4Mapping, api.deleteNatV4Mapping, api.importNatV4Mappings],
    ["nat/static_mappings/v6", nat6, api.saveNatV6Mapping, api.deleteNatV6Mapping, api.importNatV6Mappings],
  ]) {
    const url = "/api/v1/" + path;
    const draft = row;
    assert.equal((await save(null, draft)).kind, "success");
    await save(row, { remark: "edited", update_at: 1, id: "other" });
    await remove(row.id);
    const [created, updated, deleted] = requests.slice(-3);
    assert.deepEqual([created.url, updated.url, deleted.url], [url, url + "/" + row.id, url + "/" + row.id]);
    assert.ok(!("id" in created.body) && !("update_at" in created.body));
    assert.deepEqual(updated.body, { ...row, remark: "edited" });
    if (batch) {
      await batch([row]);
      assert.equal(requests.at(-1).url, url + "/batch");
      assert.deepEqual(requests.at(-1).body, [created.body]);
    }
  }
  assert.equal(queryClient.getQueryState(key).isInvalidated, true);
});
