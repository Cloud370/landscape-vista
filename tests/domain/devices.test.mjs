import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildBindingDraft, buildDeviceInventory, filterDevices, prepareDeviceBinding, sortDevices,
} from "../../src/lib/domain/devices.ts";
import { queryClient } from "../../src/lib/query-client.ts";
import { queryKeys } from "../../src/lib/query-keys.ts";
import { interceptRouter, loadApi } from "../helpers/sdk-test.mjs";

const lan = "10000000-aaaa-4ddd-bbbb-000000000011";
const original = {
  id: "bound", name: "Desktop", mac: "00:ab:cd:01:02:03", tag_ids: ["work"], ipv4: "192.0.2.10",
  lan_network_id: lan, update_at: 1720000000.375, extra: { future: [1, 2] },
};
const stat = (ip, ingress_bps, egress_bps) => ({ ip, stats: { ingress_bps, egress_bps, active_conns: 1 } });
function readings() {
  return {
    discovered: [
      { entry_id: "guest", device_id: null, mac: null, ipv4: { ip: "192.0.2.2" }, hostname: "Phone",
        ipv6_addrs: [], iface_name: "ld_sw.20", online: true, last_active: 80 },
      { entry_id: "pc", device_id: "bound", mac: original.mac, ipv4: { ip: "192.0.2.10" }, display_name: "old name",
        ipv6_addrs: [{ ip: "2001:db8::10" }], iface_name: "br0", online: true, last_active: 50 },
    ],
    enrolled: [
      original,
      { id: "unused", name: "Backup", mac: "00:ab:cd:01:02:04", tag_ids: [], ipv6: "::1234", ipv4: "192.0.2.11" },
    ],
    networks: [
      { id: lan, name: "Home", mode: { t: "interface", iface_name: "br0" } },
      { id: "guest", name: "Visitors", mode: { t: "vlan_filtering", vid: 20 } },
    ],
    tags: [{ id: "work", name: "Office", color: "#fff", update_at: 0 }],
    stats: [stat("192.0.2.2", 5, 6), stat("192.0.2.10", 2, 3), stat("2001:db8::10", 4, 8), stat("192.0.2.11", 7, 9)],
  };
}

test("inventory retains visitors and unseen bindings and aggregates both IP families only while online", () => {
  const input = readings();
  const { devices, trafficAvailable } = buildDeviceInventory(input);
  assert.equal(trafficAvailable, true);
  const [pc, backup, phone] = devices;
  assert.deepEqual(devices.map((d) => d.id), ["device:bound", "device:unused", "entry:guest"]);
  assert.deepEqual([pc.name, pc.lanName, pc.tags[0].name, pc.downloadBps, pc.uploadBps, pc.activeConnections],
    ["Desktop", "Home", "Office", 6, 11, 2]);
  assert.deepEqual([backup.bound, backup.online, backup.lastActive, backup.downloadBps, backup.ipv6], [true, false, null, null, []]);
  assert.deepEqual([phone.bound, phone.lanName, phone.downloadBps], [false, "Visitors", 5]);
  assert.deepEqual(buildDeviceInventory({ ...input, discovered: input.discovered.reverse() }).devices, devices);
});

test("MAC fallback respects explicit identity, ambiguous addresses and optional readings stay unknown", () => {
  const input = readings();
  input.discovered[1].device_id = null;
  input.discovered[1].mac = "00-AB-CD-01-02-03";
  input.discovered[0].ipv4 = { ip: "192.0.2.10" };
  Object.assign(input, { networks: null, tags: null });
  const { devices } = buildDeviceInventory(input);
  assert.equal(devices.length, 3);
  assert.equal(devices[0].observation.entry_id, "pc");
  assert.equal(devices[0].downloadBps, 4);
  assert.equal(devices[2].downloadBps, null);
  assert.deepEqual(filterDevices(devices, { tagId: "work" }), [devices[0]]);
  const ambiguous = buildDeviceInventory({ ...input, enrolled: [...input.enrolled, { ...original, id: "duplicate" }] });
  assert.equal(ambiguous.devices.find((device) => device.observation?.entry_id === "pc").binding, null);
  input.discovered[1].device_id = "different";
  assert.equal(buildDeviceInventory(input).devices.length, 4);
  for (const patch of [{ stats: null }, { metricStatus: { t: "stop" } }, { metricConfig: { connect: { enabled: false } } }]) {
    const result = buildDeviceInventory({ ...input, ...patch });
    assert.equal(result.trafficAvailable, false);
    assert.ok(result.devices.every((d) => d.uploadBps === null));
  }
});

test("inactive collectors and measured zero rates remain distinguishable", () => {
  const input = readings();
  input.stats = [{ ip: "192.0.2.2", stats: { ingress_bps: 0, egress_bps: 0, active_conns: 0 } }];
  input.metricStatus = { t: "running" };
  assert.equal(buildDeviceInventory(input).devices[2].downloadBps, null);
  input.metricConfig = { connect: { enabled: true } };
  assert.equal(buildDeviceInventory(input).devices[2].downloadBps, 0);
});

test("filters compose and sorting handles numeric addresses and unknown activity without mutation", () => {
  const { devices } = buildDeviceInventory(readings());
  const [pc, offline, visitor] = devices;
  assert.deepEqual(filterDevices(devices, { status: "online", keyword: " oFFicE ", lanNetworkId: lan, tagId: "work" }), [pc]);
  assert.deepEqual(filterDevices(devices, { status: "offline" }), [offline]);
  assert.deepEqual(filterDevices(devices, { status: "bound" }), [pc, offline]);
  assert.deepEqual(filterDevices(devices, { status: "unbound", keyword: "192.0.2" }), [visitor]);
  assert.deepEqual(sortDevices(devices, "name"), [offline, pc, visitor]);
  assert.deepEqual(sortDevices(devices, "traffic"), [pc, visitor, offline]);
  assert.deepEqual(sortDevices(devices, "ip"), [visitor, pc, offline]);
  assert.deepEqual(sortDevices(devices, "last-active"), [visitor, pc, offline]);
  assert.deepEqual(devices, [pc, offline, visitor]);
});

test("binding drafts preserve unknown fields and original versions, reject invalid creates, allow clearing a static IP", () => {
  const { devices } = buildDeviceInventory(readings());
  const draft = buildBindingDraft(devices[0]);
  draft.extra.future.push(3);
  assert.deepEqual(original.extra.future, [1, 2]);
  const { device } = prepareDeviceBinding(original, { name: " New ", id: "other", update_at: 8, ipv4: "" });
  assert.equal(Object.hasOwn(device, "ipv4"), false);
  assert.deepEqual({ ...device, ipv4: original.ipv4 }, { ...original, name: "New" });
  assert.equal(prepareDeviceBinding({ ...original, update_at: undefined }, {}).issues[0], "version");
  assert.equal(prepareDeviceBinding({ ...original, lan_network_id: null }, {}).device.lan_network_id, null);
  const fresh = buildBindingDraft(devices[2]);
  assert.equal(fresh.ipv4, "192.0.2.2");
  assert.deepEqual(prepareDeviceBinding(null, { ...fresh, name: " ", lan_network_id: "bad-id", ipv4: "0.0.0.0", ipv6: "bad" }).issues,
    ["name", "mac", "lan_network_id", "ipv4", "ipv6"]);
  assert.deepEqual(prepareDeviceBinding(null, { ...original, ipv4: "192.0.2.300" }).issues, ["ipv4"]);
  const unassigned = prepareDeviceBinding(null, { name: "Probe", mac: original.mac, lan_network_id: null }).device;
  assert.equal(unassigned.lan_network_id, null);
  const created = prepareDeviceBinding(null, { ...original, mac: "00-AB-CD-01-02-03" }).device;
  assert.equal(created.mac, original.mac);
  assert.ok(!("update_at" in created) && !("id" in created));
});

const { apiHttp, api } = await loadApi(() => import("../../src/lib/api/devices.ts"));
test("device SDK reads require the registry and live directory and tolerate unavailable catalogs and counters", async (t) => {
  const { signal } = new AbortController();
  let failure;
  const requests = interceptRouter(t, apiHttp, ({ url }) => {
    if (url !== failure && url === "/api/v1/services/lan_devices") return [];
    if (url !== failure && url === "/api/v1/devices/all") return [original];
    throw { response: { status: 503 } };
  });
  const result = await api.fetchDeviceInventory(signal);
  assert.equal(result.devices[0].binding.id, original.id);
  assert.deepEqual([result.networks, result.tags, result.trafficAvailable], [null, null, false]);
  assert.equal(requests.length, 7);
  assert.ok(requests.every((request) => request.signal === signal));
  for (failure of ["/api/v1/devices/all", "/api/v1/services/lan_devices"]) {
    await assert.rejects(api.fetchDeviceInventory(), { status: 503 });
  }
});

test("device SDK writes classify conflicts once, preserve edit versions and invalidate related caches only on success", async (t) => {
  let conflict = true;
  const requests = interceptRouter(t, apiHttp, ({ url }) => {
    if (conflict) throw { response: { status: 409, data: { error_id: "config.conflict" } } };
    if (url.endsWith("/validate_ip")) return true;
    if (url.endsWith("/check_invalid/" + lan)) return [];
    return null;
  });
  const key = queryKeys.devices.all;
  queryClient.setQueryData(key, []);
  t.after(() => queryClient.clear());
  assert.equal((await api.saveEnrolledDevice(null, {})).kind, "validation");
  assert.equal(requests.length, 0);
  assert.equal((await api.saveEnrolledDevice(original, { name: "Changed", update_at: 0 })).kind, "stale");
  assert.equal(requests.length, 1);
  assert.equal(queryClient.getQueryState(key).isInvalidated, false);
  assert.deepEqual(requests[0].body, { ...original, name: "Changed" });
  conflict = false;
  const tag = { id: "tag", name: "Home", color: "#fff", update_at: 2.25 };
  assert.equal((await api.saveEnrolledDevice(null, original)).kind, "success");
  assert.equal(queryClient.getQueryState(key).isInvalidated, true);
  assert.equal(await api.validateEnrolledDeviceIp({ ipv4: original.ipv4, lan_network_id: lan }), true);
  assert.deepEqual(await api.checkInvalidLanBindings(lan), []);
  await api.createTag({ name: tag.name, color: tag.color });
  await api.updateTag(tag, { name: "new", update_at: 1 });
  await api.removeTag(tag.id);
  await api.deleteEnrolledDeviceById(original.id);
  assert.deepEqual(requests.map((r) => r.method + " " + r.url.slice("/api/v1/devices".length)), [
    "put /bound", "post /all", "post /validate_ip", "get /check_invalid/" + lan,
    "post /tags", "put /tags/tag", "delete /tags/tag", "delete /bound",
  ]);
  assert.deepEqual(requests[5].body, { ...tag, name: "new" });
});
