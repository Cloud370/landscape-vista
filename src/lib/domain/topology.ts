import type {
  CallerIdentityResponse, IfacesInfo, IPV6PDPrefixStatus, LanSwitchStatus, LanTopology, LDIAPrefix, ServiceStatus,
} from "@landscape-router/types/api/schemas/index.ts";
import { traceCallerPath } from "./iface-guard.ts";
import { interfaceNodes } from "./interfaces.ts";
import { lanIfaceName } from "./lan.ts";
import { interfaceReadings, serviceState } from "./telemetry.ts";
import { indexGraph, type InterfaceNode, type TopologyEdge, type TopologyGraph, type TopologyNode } from "./topology-graph.ts";
import { mapWanLinks, type WanReadings } from "./wan.ts";

interface TopologyReadings extends WanReadings {
  ifaces: IfacesInfo;
  lan: LanTopology;
  switchStatus?: (LanSwitchStatus & { unsupported_ifaces?: string[] }) | null;
  prefixStatuses?: Record<string, IPV6PDPrefixStatus> | null;
  prefixes?: Record<string, LDIAPrefix | null> | null;
  dhcp?: Record<string, ServiceStatus> | null;
  lanIpv6?: Record<string, ServiceStatus> | null;
  caller: CallerIdentityResponse | null;
}

const natural = new Intl.Collator("en", { numeric: true });

function physicalPort(port: InterfaceNode, dependents: TopologyNode[]) {
  const roles = new Set<"bridge-member" | "vlan-parent" | "lan" | "wan" | "pppoe">();
  const lanNetworkIds: string[] = [];
  const wanLinkIds: string[] = [];
  const children: { kind: "vlan" | "pppoe"; name: string; vlanId?: number | null }[] = [];
  for (const node of dependents) {
    if (node.kind === "bridge") roles.add("bridge-member");
    if (node.kind === "vlan") {
      roles.add("vlan-parent");
      children.push({ kind: "vlan", name: node.name, vlanId: node.vlanId });
    }
    if (node.kind === "lan-network") {
      roles.add("lan");
      lanNetworkIds.push(node.networkId);
    }
    if (node.kind === "wan-link") {
      roles.add("wan");
      wanLinkIds.push(node.link.id);
      if (node.link.session.kind === "PPPoE") {
        roles.add("pppoe");
        if (node.link.ifaceName !== node.link.session.physicalIface) {
          children.push({ kind: "pppoe", name: node.link.ifaceName });
        }
      }
    }
  }
  // SysIface 0.29 has carrier and MAC, but no negotiated speed or duplex.
  return {
    ...port, speedMbps: null, duplex: null, roles: [...roles], lanNetworkIds, wanLinkIds, children,
  };
}

export type TopologyModel = ReturnType<typeof buildTopology>;

export function buildTopology(input: TopologyReadings) {
  const { caller, lan, routing, switchStatus } = input;
  const readings = interfaceReadings(input.ifaces);
  const { ports, ensure } = interfaceNodes(input.ifaces, switchStatus, readings.indices);
  const nodes: TopologyNode[] = [
    { id: "router-core", kind: "router-core", name: "router-core", ifaceName: null, state: "unknown", isCallerPath: false },
  ];
  const edges: TopologyEdge[] = [];
  const connect = (from: string, to: string, kind: TopologyEdge["kind"]) =>
    edges.push({ from, to, kind, isCallerPath: false });

  for (const port of ports.values()) {
    if (port.controller) connect(port.id, ensure(port.controller, "bridge").id, "controller");
    if (port.parent) connect(ensure(port.parent).id, port.id, "vlan-parent");
  }
  for (const network of lan.networks) {
    const { id, mode } = network;
    if (!id) throw new Error("Missing LAN network ID");
    const ifaceName = lanIfaceName(network);
    const nodeId = `lan:${id}`;
    let state: InterfaceNode["state"] = "unknown";
    if (mode.t === "interface") {
      const port = ensure(ifaceName, mode.create_bridge ? "bridge" : "nic");
      state = port.state;
      connect(port.id, nodeId, "uplink");
    } else {
      const svi = switchStatus?.svis.find((s) => s.vid === mode.vid);
      if (svi) state = svi.up ? "up" : "down";
    }
    nodes.push({
      id: nodeId, kind: "lan-network", networkId: id, mode, ifaceName, state, isCallerPath: false,
      name: network.name?.trim() || ifaceName,
      ipv4: routing?.ipv4_lan.filter(({ info }) => info.iface_name === ifaceName)
        .map(({ info }) => `${info.iface_ip}/${info.prefix}`).sort() ?? [],
      ipv6Prefixes: routing?.ipv6_lan.filter(({ key }) => key.iface_name === ifaceName)
        .map(({ key }) => `${key.subnet}/${key.prefix_len}`).sort() ?? [],
      services: { dhcpv4: serviceState(true, input.dhcp?.[id]), lanIpv6: serviceState(true, input.lanIpv6?.[id]) },
    });
    connect(nodeId, "router-core", "uplink");
  }
  for (const member of lan.members) {
    connect(ensure(member.iface_name).id, `lan:${member.lan_network_id}`, member.tagged ? "member-tagged" : "member-untagged");
  }
  const { wanLinks } = mapWanLinks(input, readings);
  const vlans = new Map(input.links.map(({ id, vlan }) => [id, vlan]));
  for (const link of wanLinks) {
    const id = `wan:${link.id}`;
    const pdEnabled = link.services.pd !== "disabled";
    const pd = pdEnabled ? input.prefixStatuses?.[link.id] ?? null : null;
    const prefix = pd?.actual_prefix ?? (pdEnabled && input.prefixes?.[link.id]);
    if (prefix) link.ipv6Prefix = `${prefix.prefix_ip}/${prefix.prefix_len}`;
    nodes.push({
      id, kind: "wan-link", name: link.name, ifaceName: link.ifaceName, state: link.state,
      isCallerPath: false, link, pd, vlan: vlans.get(link.id) ?? null,
    });
    connect(ensure(link.session.physicalIface).id, id, link.session.kind === "PPPoE" ? "pppoe-over" : "uplink");
    connect(id, "router-core", "uplink");
  }
  nodes.push(...ports.values());
  nodes.sort((a, b) => natural.compare(a.id, b.id));
  edges.sort((a, b) => natural.compare(a.from, b.from) || natural.compare(a.to, b.to));
  const logical: TopologyGraph = { nodes, edges };
  const graph = indexGraph(logical);
  const path = traceCallerPath(graph, caller);
  for (const node of nodes) node.isCallerPath = path.nodes.get(node.id)?.level === "critical";
  for (const edge of edges) edge.isCallerPath = path.edges.get(edge)?.level === "critical";
  const visible = [...ports.values()].filter((port) => port.managed !== null).sort((a, b) => natural.compare(a.name, b.name));
  const physicalPorts = visible.filter((port) => port.kind === "nic").map((port) => physicalPort(port, graph.dependents(port.id)));
  return { logical, physicalPorts, unmanagedCandidates: visible.filter((p) => !p.managed), caller, lan, switchStatus: switchStatus ?? null };
}
