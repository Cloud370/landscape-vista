import assert from "node:assert/strict";
import { test } from "node:test";
import { buildTopology } from "../../src/lib/domain/topology.ts";
import { queryClient } from "../../src/lib/query-client.ts";
import { queryKeys } from "../../src/lib/query-keys.ts";
import { interceptRouter, loadApi } from "../helpers/sdk-test.mjs";

const running = { t: "running" };
const status = (index, iface_name, dev_kind = "unknow") => ({
  index, iface_name, dev_type: "ethernet", dev_kind, carrier: true, dev_status: { t: "up" }, mac: "00:11:22:33:44:55",
});
const link = {
  id: "isp", name: "Internet", attach_iface_name: "eth2.35", update_at: 1.125,
  session: {
    kind: { t: "pppd", ppp_iface_name: "ppp0", password: "fixture-only" },
    v4: { enable: true, model: { t: "ipcp" } }, pd: { enable: true },
  },
};
const home = { id: "home", name: "Home", mode: { t: "interface", iface_name: "br0", create_bridge: true }, update_at: 5.25 };
const members = [
  { iface_name: "eth10", lan_network_id: "guests", tagged: true, update_at: 3.5 },
  { iface_name: "eth10", lan_network_id: "office", tagged: false, update_at: 4.5 },
];

function payload() {
  return {
    ifaces: {
      managed: [
        { config: { name: "eth10", zone_type: "lan" }, status: status(10, "eth10") },
        { config: { name: "br0", zone_type: "lan" }, status: status(7, "br0", "bridge") },
        { config: { name: "eth3", zone_type: "lan" }, status: { ...status(3, "eth3"), controller_id: 7 } },
        { config: { name: "eth2", zone_type: "wan", enable_in_boot: true }, status: status(2, "eth2") },
        { config: { name: "eth2.35", create_dev_type: { t: "vlan", parent_iface_name: "eth2", vlan_id: 35 } },
          status: status(4, "eth2.35", "vlan") },
        { config: { name: "eth4", controller_name: "br0" }, status: null },
      ],
      unmanaged: [
        { status: status(8, "eth8") }, { status: status(5, "veth0", "veth") },
        { status: { ...status(6, "ppp0"), dev_type: "ppp" } },
        { status: { ...status(9, "vlan7", "vlan"), vlan_id: 7, peer_link_id: 8 } },
      ],
    },
    lan: { networks: [home, { id: "guests", mode: { t: "vlan_filtering", vid: 20 } },
      { id: "office", mode: { t: "vlan_filtering", vid: 30 } }], members },
    switchStatus: {
      pending: false, missing_ifaces: [], unsupported_ifaces: ["eth8"],
      svis: [{ vid: 20, up: true }], ifaces: [{ iface_name: "eth10", ifindex: 10, up: true, routed_vids: [20, 30] }],
    },
    links: [link], statuses: { isp: { state: "running", session: running, ipv4: running, pd: running } },
    prefixStatuses: { isp: { actual_prefix: { prefix_ip: "2001:db8:20::", prefix_len: 60 },
      expected_pd_len: 56, meets_expected_pd_len: false } },
    prefixes: { isp: { prefix_ip: "2001:db8:10::", prefix_len: 56 } },
    dhcp: { home: running }, lanIpv6: { home: { t: "stop" } },
    routing: {
      ipv4_wan: [{ owner: { Link: "isp" }, info: { ifindex: 6, default_route: true, iface_ip: "192.0.2.1" } }],
      ipv6_wan: [], ipv4_lan: [{ owner: "br0", info: { iface_name: "br0", iface_ip: "198.51.100.1", prefix: 24 } }],
      ipv6_lan: [{ key: { iface_name: "br0", subnet: "2001:db8:20::", prefix_len: 64 } }],
    },
    caller: { iface_name: "br0", source: "dhcp_v4", ip: "198.51.100.2", mac: "00:aa:bb:cc:dd:ee" },
  };
}

test("logical graph joins WAN sessions, PD, bridge routes, per-LAN services and switch SVIs without leaking credentials", () => {
  const input = payload();
  const { logical: { nodes, edges }, switchStatus, caller } = buildTopology(input);
  const byId = new Map(nodes.map((node) => [node.id, node]));
  assert.equal(byId.size, nodes.length);
  assert.ok(edges.every(({ from, to }) => byId.has(from) && byId.has(to)));
  assert.deepEqual(new Set(edges.map((e) => e.kind)), new Set([
    "controller", "member-tagged", "member-untagged", "vlan-parent", "pppoe-over", "uplink",
  ]));
  const wan = byId.get("wan:isp");
  assert.equal(wan.link.ifaceName, "ppp0");
  assert.equal(wan.link.ipv4, "192.0.2.1");
  assert.equal(wan.link.ipv6Prefix, "2001:db8:20::/60");
  assert.equal(wan.pd.meets_expected_pd_len, false);
  assert.ok(!JSON.stringify(nodes).includes("fixture-only"));
  const lan = byId.get("lan:home");
  assert.deepEqual(lan.ipv4, ["198.51.100.1/24"]);
  assert.deepEqual(lan.ipv6Prefixes, ["2001:db8:20::/64"]);
  assert.deepEqual(lan.services, { dhcpv4: "running", lanIpv6: "stopped" });
  assert.equal(byId.get("lan:guests").state, "up");
  assert.equal(byId.get("lan:office").state, "unknown");
  assert.deepEqual(switchStatus.unsupported_ifaces, ["eth8"]);
  assert.deepEqual(caller, input.caller);
  assert.deepEqual(nodes.filter((n) => n.isCallerPath).map((n) => n.id), ["iface:br0", "iface:eth3", "lan:home", "router-core"]);
  assert.equal(edges.filter((e) => e.isCallerPath).length, 3);
});

test("physical matrix is stable across API ordering, keeps offline ports and resolves both configured and external VLANs", () => {
  const input = payload();
  const { physicalPorts, unmanagedCandidates } = buildTopology(input);
  assert.deepEqual(physicalPorts.map((n) => n.name), ["eth2", "eth3", "eth4", "eth8", "eth10"]);
  const [uplink, lan, absent, external, trunk] = physicalPorts;
  assert.deepEqual(uplink.children, [{ kind: "vlan", name: "eth2.35", vlanId: 35 }, { kind: "pppoe", name: "ppp0" }]);
  assert.deepEqual([uplink.zone, uplink.boot, uplink.mac, uplink.carrier, uplink.speedMbps, uplink.duplex],
    ["wan", true, "00:11:22:33:44:55", true, null, null]);
  assert.deepEqual(uplink.wanLinkIds, ["isp"]);
  assert.deepEqual(lan.lanNetworkIds, ["home"]);
  assert.deepEqual(lan.roles, ["bridge-member", "lan"]);
  assert.equal(lan.isCallerPath, true);
  assert.equal(absent.state, "missing");
  assert.deepEqual(absent.lanNetworkIds, ["home"]);
  assert.deepEqual(external.children, [{ kind: "vlan", name: "vlan7", vlanId: 7 }]);
  assert.deepEqual(trunk.lanNetworkIds, ["guests", "office"]);
  assert.deepEqual(unmanagedCandidates.map((n) => n.name), ["eth8", "vlan7"]);
  input.ifaces.managed.reverse();
  input.ifaces.unmanaged.reverse();
  assert.deepEqual(buildTopology(input).physicalPorts, physicalPorts);
});

test("missing PD, service, route and caller probes stay unknown, with no stale PD for disabled sessions", () => {
  const input = { ...payload(), prefixStatuses: null, switchStatus: null, dhcp: null, routing: null, caller: null };
  const nodes = buildTopology(input).logical.nodes;
  assert.equal(nodes.find((n) => n.kind === "wan-link").link.ipv6Prefix, "2001:db8:10::/56");
  assert.equal(nodes.find((n) => n.id === "lan:home").services.dhcpv4, "unknown");
  assert.ok(nodes.every((n) => !n.isCallerPath));
  input.links = [{ ...link, session: { ...link.session, pd: { enable: false } } }];
  input.runtimes = { isp: { pd: { bound: input.prefixes.isp } } };
  const wan = buildTopology(input).logical.nodes.find((n) => n.kind === "wan-link");
  assert.equal(wan.link.ipv6Prefix, null);
  assert.equal(wan.link.ipv4, null);
});

const { apiHttp, api } = await loadApi(() => import("../../src/lib/api/topology.ts"));
test("topology SDK uses a coherent LAN snapshot, per-link runtime and optional probes with shared cancellation", async (t) => {
  const input = payload();
  const { signal } = new AbortController();
  const values = {
    "/api/v1/interfaces/all": input.ifaces, "/api/v1/services/lan-networks/topology": input.lan,
    "/api/v1/services/wan-links": input.links, "/api/v1/services/wan-links/status": input.statuses,
    "/api/v1/services/wan-links/isp": link,
    "/api/v1/services/wan-links/isp/runtime-status": { v4: { t: "pppd", online: { local_ip: "192.0.2.7" } } },
  };
  const requests = interceptRouter(t, apiHttp, ({ url }) => {
    if (Object.hasOwn(values, url)) return values[url];
    throw { response: { status: 503 } };
  });
  const snapshot = await api.fetchTopologySnapshot(signal);
  assert.equal(snapshot.caller, null);
  assert.equal(snapshot.logical.nodes.find((n) => n.kind === "wan-link").link.ipv4, "192.0.2.7");
  assert.ok(requests.some((r) => r.url === "/api/v1/services/client/caller"));
  assert.deepEqual(await api.fetchWanLinkForEdit("isp", signal), link);
  assert.ok(requests.every((r) => r.signal === signal));
  delete values["/api/v1/services/lan-networks/topology"];
  await assert.rejects(api.fetchTopologySnapshot(), { status: 503 });
});

test("SDK interface controls distinguish live, boot, controller and CPU operations and escape path segments", async (t) => {
  const requests = interceptRouter(t, apiHttp);
  assert.equal(await api.fetchInterfaceCpuBalance("eth2"), null);
  const ops = [
    api.setInterfaceStatus("eth#2", false), api.setInterfaceBootStatus("eth2", true),
    api.manageInterface("eth2", { zone: "wan", lifecycle: "landscape" }), api.unmanageInterface("eth2"),
    api.changeInterfaceZone({ iface_name: "eth2", zone: "lan" }),
    api.setInterfaceController({ link_name: "eth2", link_ifindex: 2, master_name: null, master_ifindex: null }),
    api.createVlanInterface({ parent_iface_name: "eth2", vlan_id: 35 }), api.deleteVlanInterface("eth2.35"),
    api.deleteBridgeInterface("br0"), api.deleteOfflineInterface("eth4"), api.saveInterfaceCpuBalance("eth2", null),
  ];
  assert.ok((await Promise.all(ops)).every((result) => result.kind === "success"));
  assert.deepEqual(requests.map((r) => r.method + " " + r.url.slice("/api/v1/interfaces".length)), [
    "get /eth2/cpu_balance", "post /eth%232/status/false", "post /eth2/boot/true",
    "post /manage/eth2", "delete /manage/eth2", "post /zone", "post /controller", "post /vlan",
    "delete /vlan/eth2.35", "delete /bridge/br0", "delete /eth4", "post /eth2/cpu_balance",
  ]);
  assert.equal(requests.at(-1).body, null);
});

test("LAN and WAN edits preserve complete snapshots and member replacement checks removed versions too", async (t) => {
  const requests = interceptRouter(t, apiHttp);
  const key = queryKeys.topology.all;
  queryClient.setQueryData(key, {});
  t.after(() => queryClient.clear());
  const snapshot = [...members, { ...members[0], iface_name: "eth12", update_at: 999 }];
  await api.saveLanNetwork(null, { mode: home.mode });
  await api.saveLanNetwork(home, { id: "other", name: "New", update_at: 9 });
  await api.saveLanMember("guests", "eth10", true, null);
  await api.saveLanMember("guests", "eth10", false, members[0]);
  await api.replaceInterfaceLanMembers("eth10", snapshot, { guests: false, new: true });
  await api.removeLanMember("office", "eth10");
  await api.removeLanNetwork("office");
  await api.saveWanLink(null, { session: link.session, attach_iface_name: link.attach_iface_name });
  await api.saveWanLink(link, { session: { pd: { enable: false } }, update_at: 99 });
  await api.removeWanLink("isp");
  assert.equal(queryClient.getQueryState(key).isInvalidated, true);
  assert.deepEqual(requests[1].body, { ...home, name: "New" });
  assert.deepEqual(requests[2].body, { tagged: true });
  assert.deepEqual(requests[3].body, { tagged: false, update_at: 3.5 });
  assert.deepEqual(requests[4].body, { tagged_by_network: { guests: false, new: true }, versions: { guests: 3.5, office: 4.5 } });
  assert.deepEqual(requests[8].body, { ...link, session: { ...link.session, pd: { enable: false } } });
  assert.deepEqual(requests.map((r) => r.method + " " + r.url.slice("/api/v1/services/".length)), [
    "post lan-networks", "put lan-networks/home", "put lan-networks/guests/members/eth10",
    "put lan-networks/guests/members/eth10", "put lan-networks/ifaces/eth10", "delete lan-networks/office/members/eth10",
    "delete lan-networks/office", "post wan-links", "put wan-links/isp", "delete wan-links/isp",
  ]);
  assert.equal((await api.saveLanMember("other", "eth10", true, members[0])).kind, "error");
  assert.equal((await api.saveWanLink({ ...link, update_at: undefined }, {})).kind, "error");
  assert.equal(requests.length, 10);
});
