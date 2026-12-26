import assert from "node:assert/strict";
import { test } from "node:test";
import { assessInterfaceActionRisk } from "../../src/lib/domain/iface-guard.ts";
import { buildTopology } from "../../src/lib/domain/topology.ts";

const running = { t: "running" };
const caller = (iface_name) => ({ iface_name, ip: "192.0.2.10", mac: "aa:bb:cc:dd:ee:ff", source: "arp" });
const disable = (ifaceName) => ({ kind: "disable", ifaceName });
const remove = (lanNetworkId) => ({ kind: "remove-from-lan", ifaceName: "trunk", lanNetworkId });
const port = (name, create_dev_type, controller_name, up = true) => ({
  config: { name, create_dev_type, controller_name, zone_type: "undefined" },
  status: { iface_name: name, carrier: up, dev_status: { t: up ? "up" : "down" } },
});

function topology(secondUp = false) {
  return buildTopology({
    ifaces: {
      managed: [
        port("enp2s0", undefined, "br0"), port("enp3s0", undefined, "br0", secondUp), port("br0", { t: "bridge" }),
        port("enp4s0"), port("vlan5", { t: "vlan", parent_iface_name: "enp4s0", vlan_id: 5 }),
        port("trunk"), port("enp5s0"), port("mgmt", undefined, undefined, true), port("idle", undefined, undefined, false),
      ],
      unmanaged: [],
    },
    lan: {
      networks: [
        { id: "home", mode: { t: "interface", iface_name: "br0" } },
        { id: "staff", mode: { t: "interface", iface_name: "vlan5" } },
        { id: "guest", mode: { t: "vlan_filtering", vid: 20 } },
        { id: "office", mode: { t: "vlan_filtering", vid: 30 } },
      ],
      members: [
        { iface_name: "trunk", lan_network_id: "office", tagged: true },
        { iface_name: "trunk", lan_network_id: "guest", tagged: false },
      ],
    },
    links: [{ id: "isp", attach_iface_name: "enp5s0", session: {
      kind: { t: "pppd", ppp_iface_name: "ppp0" }, v4: { enable: true }, pd: { enable: true },
    } }],
    statuses: { isp: { state: "running", session: running, pd: running } },
    dhcp: { home: running, guest: running }, lanIpv6: { home: running, office: running }, caller: caller("br0"),
  });
}

test("direct management interface, its bridge and owning LAN require confirmation for every disruptive action", () => {
  const model = topology();
  for (const kind of ["disable", "unmanage", "delete-iface", "change-zone", "change-controller"]) {
    const hit = assessInterfaceActionRisk(model, caller("enp2s0"), { kind, ifaceName: "enp2s0" });
    assert.equal(hit.level, "critical");
    assert.equal(hit.requiresConfirmation, true);
    assert.deepEqual(hit.reasons, ["management_iface"]);
    assert.deepEqual(hit.affectedServices, ["dhcpv4", "lan-ipv6"]);
  }
  for (const action of [{ kind: "delete-bridge", ifaceName: "br0" }, { kind: "delete-lan-network", lanNetworkId: "home" }]) {
    const hit = assessInterfaceActionRisk(model, caller("enp2s0"), action);
    assert.equal(hit.level, "critical");
    assert.deepEqual(hit.impactedPath, ["enp2s0", "br0"]);
  }
});

test("a bridge's sole live port is critical, several plausible ingresses are high risk, siblings stay separate", () => {
  const single = topology();
  const hit = assessInterfaceActionRisk(single, caller("br0"), disable("enp2s0"));
  assert.equal(hit.level, "critical");
  assert.deepEqual(hit.impactedPath, ["enp2s0", "br0"]);
  assert.ok(hit.reasons.includes("sole_active_member"));
  assert.equal(assessInterfaceActionRisk(single, caller("br0"), disable("enp3s0")).level, "caution");
  const shared = topology(true);
  assert.ok(!shared.physicalPorts.some((port) => port.isCallerPath));
  for (const name of ["enp2s0", "enp3s0"]) {
    const possible = assessInterfaceActionRisk(shared, caller("br0"), disable(name));
    assert.equal(possible.level, "high");
    assert.deepEqual(possible.reasons, ["possible_member"]);
  }
  assert.equal(assessInterfaceActionRisk(shared, caller("enp2s0"), disable("enp3s0")).level, "caution");
});

test("VLAN and PPPoE carriers are traced transitively and display only their own affected services", () => {
  const model = topology();
  const vlan = caller("vlan5");
  const parent = assessInterfaceActionRisk(model, vlan, disable("enp4s0"));
  assert.equal(parent.level, "critical");
  assert.deepEqual(parent.reasons, ["vlan_parent"]);
  assert.deepEqual(parent.impactedPath, ["enp4s0", "vlan5"]);
  assert.equal(assessInterfaceActionRisk(model, vlan, { kind: "delete-vlan", ifaceName: "vlan5" }).level, "critical");
  const wan = assessInterfaceActionRisk(model, caller("ppp0"), disable("enp5s0"));
  assert.equal(wan.level, "critical");
  assert.deepEqual(wan.impactedPath, ["enp5s0", "ppp0"]);
  assert.deepEqual(wan.affectedServices, ["wan-link", "ipv6-pd"]);
  assert.equal(assessInterfaceActionRisk(model, caller("ppp0"), disable("ppp0")).level, "critical");
  assert.equal(assessInterfaceActionRisk(model, caller("missing"), disable("missing")).level, "critical");
});

test("a management VLAN over a bridge follows the only live member down to the physical NIC", () => {
  const model = buildTopology({
    ifaces: { managed: [
      port("eth0", undefined, "br1"), port("br1", { t: "bridge" }),
      port("br1.10", { t: "vlan", parent_iface_name: "br1", vlan_id: 10 }),
    ], unmanaged: [] },
    lan: { networks: [{ id: "management", mode: { t: "interface", iface_name: "br1.10" } }], members: [] },
    links: [], statuses: {}, caller: caller("br1.10"),
  });
  const hit = assessInterfaceActionRisk(model, model.caller, disable("eth0"));
  assert.equal(hit.level, "critical");
  assert.deepEqual(hit.impactedPath, ["eth0", "br1", "br1.10"]);
  assert.ok(model.logical.edges.every((edge) => edge.isCallerPath));
});

test("removing one LAN from a shared trunk assesses only that membership", () => {
  const model = topology();
  const identity = caller("ld_sw.30");
  const hit = assessInterfaceActionRisk(model, identity, remove("office"));
  assert.equal(hit.level, "critical");
  assert.deepEqual(hit.impactedPath, ["trunk", "ld_sw.30"]);
  assert.deepEqual(hit.affectedServices, ["lan-ipv6"]);
  const other = assessInterfaceActionRisk(model, identity, remove("guest"));
  assert.equal(other.level, "caution");
  assert.deepEqual(other.affectedServices, ["dhcpv4"]);
  assert.equal(assessInterfaceActionRisk(model, identity, disable("trunk")).level, "critical");
});

test("unknown or unmapped callers warn on active networks without blocking unrelated idle ports", () => {
  const model = topology();
  for (const identity of [null, caller(null), caller("  "), caller("wan-proxy")]) {
    for (const action of [disable("enp2s0"), disable("enp5s0"), disable("br0"), disable("enp4s0"),
      { kind: "delete-lan-network", lanNetworkId: "home" }, remove("guest")]) {
      const result = assessInterfaceActionRisk(model, identity, action);
      assert.equal(result.level, "caution");
      assert.equal(result.requiresConfirmation, true);
      assert.ok(result.reasons.includes("unknown_caller"));
    }
    const extMgmt = assessInterfaceActionRisk(model, identity, disable("mgmt"));
    assert.equal(extMgmt.level, "caution");
    assert.equal(extMgmt.requiresConfirmation, true);
    assert.deepEqual(extMgmt.reasons, ["unknown_caller"]);
    const idle = assessInterfaceActionRisk(model, identity, disable("idle"));
    assert.equal(idle.level, "safe");
    assert.equal(idle.requiresConfirmation, false);
    assert.deepEqual(idle.affectedServices, []);
  }
  assert.equal(assessInterfaceActionRisk(model, caller("br0"), disable("mgmt")).level, "safe");
  assert.equal(assessInterfaceActionRisk(model, caller("br0"), disable("idle")).level, "safe");
  assert.equal(assessInterfaceActionRisk(model, caller("br0"), disable("unseen")).level, "caution");
});
