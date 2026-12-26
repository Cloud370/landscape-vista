import type { CallerIdentityResponse } from "@landscape-router/types/api/schemas/index.ts";
import type { TopologyModel } from "./topology.ts";
import { indexGraph, type TopologyEdge, type TopologyNode } from "./topology-graph.ts";

type InterfaceAction =
  | { kind: "delete-lan-network"; lanNetworkId: string }
  | { kind: "remove-from-lan"; ifaceName: string; lanNetworkId: string }
  | { kind: "replace-lan-memberships"; ifaceName: string; lanNetworkIds: readonly string[] }
  | {
    kind: "disable" | "unmanage" | "delete-iface" | "delete-bridge" | "delete-vlan" | "change-zone" | "change-controller";
    ifaceName: string;
  };

type GuardReasonCode =
  | "management_iface" | "management_lan" | "management_bridge" | "vlan_parent" | "wan_carrier"
  | "sole_active_member" | "possible_member" | "unknown_caller" | "active_network" | "unknown_target";

interface PathHit {
  level: "critical" | "high";
  reason: GuardReasonCode;
  path: string[];
}

interface Assessment {
  level: "safe" | "caution" | "high" | "critical";
  requiresConfirmation: boolean;
  reasons: GuardReasonCode[];
  impactedPath: string[];
  affectedServices: string[];
}

function carrierReason(edge: TopologyEdge, node: TopologyNode): GuardReasonCode {
  if (edge.kind === "vlan-parent") return "vlan_parent";
  if (node.kind === "wan-link") return "wan_carrier";
  return "management_iface";
}

export function traceCallerPath(graph: ReturnType<typeof indexGraph>, caller: CallerIdentityResponse | null) {
  const nodes = new Map<string, PathHit>();
  const edges = new Map<TopologyEdge, PathHit>();
  const iface = caller?.iface_name?.trim();
  if (!iface) return { nodes, edges };
  // IP and MAC identify a client, not the ingress port on a bridge.
  const direct = [...graph.byId.values()].filter((n) => n.ifaceName === iface);
  for (const node of direct) {
    nodes.set(node.id, {
      level: "critical", reason: node.kind === "lan-network" ? "management_lan" : "management_iface", path: [iface],
    });
  }

  // Walk each direction independently. Turning around at a bridge would
  // incorrectly mark every other member of a known ingress port.
  for (const lower of [true, false]) {
    const queue = new Set(direct);
    for (const node of queue) {
      const hit = nodes.get(node.id)!;
      const adjacent = (lower ? graph.incoming : graph.outgoing).get(node.id) ?? [];
      const members = adjacent.filter((e) => e.kind === "controller" || e.kind.startsWith("member-"));
      const possible = new Set(members.filter((e) => {
        const state = graph.byId.get(e.from)?.state;
        return state !== "down" && state !== "missing";
      }));
      for (const edge of adjacent) {
        const next = graph.byId.get(lower ? edge.from : edge.to);
        if (!next) continue;
        let reason = lower ? carrierReason(edge, node)
          : next.kind === "bridge" ? "management_bridge" : next.kind === "lan-network" ? "management_lan" : "management_iface";
        let level = hit.level;
        if (lower && members.includes(edge)) {
          if (possible.size && !possible.has(edge)) continue;
          if (possible.size === 1 && next.state === "up") reason = "sole_active_member";
          else {
            level = "high";
            reason = "possible_member";
          }
        }
        const name = next.ifaceName;
        const path = !name || hit.path.includes(name) ? hit.path : lower ? [name, ...hit.path] : [...hit.path, name];
        const candidate = { level, reason, path };
        edges.set(edge, candidate);
        if (nodes.has(next.id)) continue;
        nodes.set(next.id, candidate);
        queue.add(next);
      }
    }
  }
  return { nodes, edges };
}

function affectedServices(dependents: TopologyNode[]) {
  const services = new Set<string>();
  for (const node of dependents) {
    if (node.kind === "lan-network") {
      if (node.services.dhcpv4 === "running") services.add("dhcpv4");
      if (node.services.lanIpv6 === "running") services.add("lan-ipv6");
    }
    if (node.kind === "wan-link" && node.state !== "unconfigured") {
      services.add("wan-link");
      if (node.link.services.pd === "running" || node.link.ipv6Prefix) services.add("ipv6-pd");
    }
  }
  return [...services];
}

export function assessInterfaceActionRisk(
  topology: TopologyModel, caller: CallerIdentityResponse | null, action: InterfaceAction,
): Assessment {
  if (action.kind === "replace-lan-memberships") {
    const order = ["safe", "caution", "high", "critical"];
    const items = action.lanNetworkIds.map((lanNetworkId) => assessInterfaceActionRisk(topology, caller, {
      kind: "remove-from-lan", ifaceName: action.ifaceName, lanNetworkId,
    }));
    const highest = items.reduce<Assessment | undefined>((max, item) =>
      !max || order.indexOf(item.level) > order.indexOf(max.level) ? item : max, undefined);
    return {
      level: highest?.level ?? "safe",
      impactedPath: highest?.impactedPath ?? [],
      requiresConfirmation: items.some((item) => item.requiresConfirmation),
      reasons: [...new Set(items.flatMap((item) => item.reasons))],
      affectedServices: [...new Set(items.flatMap((item) => item.affectedServices))],
    };
  }
  const graph = indexGraph(topology.logical);
  const path = traceCallerPath(graph, caller);
  // PPP and switch interfaces can be represented only by their logical node.
  const node = "lanNetworkId" in action ? graph.byId.get(`lan:${action.lanNetworkId}`)
    : graph.byId.get(`iface:${action.ifaceName}`) ?? topology.logical.nodes.find((n) => n.ifaceName === action.ifaceName);
  if (!node) {
    const direct = "ifaceName" in action && caller?.iface_name === action.ifaceName && !!action.ifaceName;
    return {
      level: direct ? "critical" : "caution", requiresConfirmation: true, reasons: [direct ? "management_iface" : "unknown_target"],
      impactedPath: "ifaceName" in action ? [action.ifaceName] : [], affectedServices: [],
    };
  }
  const target = node.id;
  const affected = graph.dependents(target);
  const services = affectedServices(affected);
  let hit = path.nodes.get(target);
  let known = true;
  if (action.kind === "remove-from-lan") {
    // A trunk can carry several independent LANs. Only this edge is removed.
    const member = graph.incoming.get(target)?.find((e) =>
      e.from === `iface:${action.ifaceName}` && e.kind.startsWith("member-"));
    known = !!member;
    hit = member && path.edges.get(member);
  }
  const callerKnown = path.nodes.size > 0;
  const active = affected.some((n) => n.kind === "lan-network" || n.kind === "wan-link" ||
    n.kind === "bridge" || n.kind === "vlan" ||
    ("zone" in n && n.state !== "down" && n.state !== "missing" && (
      n.zone === "lan" || n.zone === "wan" || (!callerKnown && n.managed === true)
    )));
  const reasons: GuardReasonCode[] = [];
  if (hit) reasons.push(hit.reason);
  else if (!known) reasons.push("unknown_target");
  else if (active) reasons.push(callerKnown ? "active_network" : "unknown_caller");
  return {
    level: hit?.level ?? (reasons.length ? "caution" : "safe"), requiresConfirmation: reasons.length > 0,
    reasons, impactedPath: hit?.path ?? (node.ifaceName ? [node.ifaceName] : []), affectedServices: services,
  };
}
