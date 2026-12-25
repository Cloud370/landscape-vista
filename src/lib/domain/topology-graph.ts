import type {
  IfaceZoneType, IPV6PDPrefixStatus, LanNetworkConfig, WanLinkVlanConfig,
} from "@landscape-router/types/api/schemas/index.ts";
import type { ServiceState, WanLinkSummary } from "./overview";

interface NodeBase {
  id: string;
  name: string;
  ifaceName: string | null;
  isCallerPath: boolean;
}

type InterfaceState = "up" | "down" | "missing" | "unknown";

export interface InterfaceNode extends NodeBase {
  kind: "bridge" | "vlan" | "nic";
  ifaceName: string;
  managed: boolean | null;
  state: InterfaceState;
  zone: IfaceZoneType | null;
  index: number | null;
  mac: string | null;
  carrier: boolean | null;
  boot: boolean | null;
  vlanId: number | null;
  parent: string | null;
  controller: string | null;
}

export type TopologyNode = InterfaceNode | (NodeBase & (
  | { kind: "router-core"; state: "unknown" }
  | {
    kind: "lan-network";
    networkId: string;
    mode: LanNetworkConfig["mode"];
    state: InterfaceState;
    ipv4: string[];
    ipv6Prefixes: string[];
    services: { dhcpv4: ServiceState; lanIpv6: ServiceState };
  }
  | {
    kind: "wan-link";
    link: WanLinkSummary;
    state: WanLinkSummary["state"];
    vlan: WanLinkVlanConfig | null;
    pd: IPV6PDPrefixStatus | null;
  }
));

export interface TopologyEdge {
  from: string;
  to: string;
  kind: "uplink" | "pppoe-over" | "member-untagged" | "member-tagged" | "vlan-parent" | "controller";
  isCallerPath: boolean;
}

export interface TopologyGraph {
  nodes: TopologyNode[];
  edges: TopologyEdge[];
}

// Edges run from each carrier to its dependents. The core is a terminal,
// never a transit point from one interface to unrelated siblings.
export function indexGraph({ nodes, edges }: TopologyGraph) {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const incoming = new Map<string, TopologyEdge[]>();
  const outgoing = new Map<string, TopologyEdge[]>();
  for (const edge of edges) {
    if (!incoming.has(edge.to)) incoming.set(edge.to, []);
    if (!outgoing.has(edge.from)) outgoing.set(edge.from, []);
    incoming.get(edge.to)!.push(edge);
    outgoing.get(edge.from)!.push(edge);
  }

  function dependents(id: string) {
    const seen = new Set([id]);
    const result: TopologyNode[] = [];
    for (const key of seen) {
      const node = byId.get(key);
      if (!node || node.kind === "router-core") continue;
      result.push(node);
      for (const edge of outgoing.get(key) ?? []) seen.add(edge.to);
    }
    return result;
  }

  return { byId, incoming, outgoing, dependents };
}
