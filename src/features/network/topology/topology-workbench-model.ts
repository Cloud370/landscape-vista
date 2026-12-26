import { assessInterfaceActionRisk, traceCallerPath } from "../../../lib/domain/iface-guard.ts";
import type { TopologyModel } from "../../../lib/domain/topology.ts";
import {
  indexGraph,
  type InterfaceNode,
  type TopologyEdge,
  type TopologyNode,
} from "../../../lib/domain/topology-graph.ts";
import { buildIpv6PdMatrix } from "./ipv6-prefix-model.ts";
import type {
  InterfaceAction,
  LanNetworkNode,
  PhysicalPortModel,
  PhysicalPortRole,
  RiskAssessment,
  RouterCoreNode,
  WanLinkNode,
} from "./topology-types.ts";

export type TopologyViewMode = "logical" | "physical" | "ipv6-pd";

export function readTopologyLink(nodes: readonly TopologyNode[], wan: string | null, iface: string | null) {
  if (wan) return nodes.find((node) => node.id === `wan:${wan}`) ?? null;
  if (!iface) return null;
  return nodes.find((node) => node.id === `iface:${iface}`)
    ?? nodes.find((node) => node.ifaceName === iface)
    ?? null;
}

const natural = new Intl.Collator("en", { numeric: true });

export const PHYSICAL_ROLE_ORDER: readonly PhysicalPortRole[] = [
  "wan",
  "pppoe",
  "lan",
  "bridge-member",
  "vlan-parent",
];

export function topologyEdgeKey(edge: Pick<TopologyEdge, "from" | "to" | "kind">): string {
  return `${edge.from}->${edge.to}:${edge.kind}`;
}

export interface CallerStatusSummary {
  status: "critical" | "high" | "unknown";
  callerIface: string | null;
  callerIp: string | null;
  callerMac: string | null;
  callerSource: string | null;
  hasCriticalNodes: boolean;
  hasPossibleMembers: boolean;
  criticalNodeIds: ReadonlySet<string>;
  highNodeIds: ReadonlySet<string>;
  criticalEdgeKeys: ReadonlySet<string>;
  highEdgeKeys: ReadonlySet<string>;
  nodeLevels: ReadonlyMap<string, "critical" | "high">;
  primaryPath: string[];
}

export function summarizeCallerPath(topology: TopologyModel): CallerStatusSummary {
  const graph = indexGraph(topology.logical);
  const trace = traceCallerPath(graph, topology.caller);

  const criticalNodeIds = new Set<string>();
  const highNodeIds = new Set<string>();
  const criticalEdgeKeys = new Set<string>();
  const highEdgeKeys = new Set<string>();
  const nodeLevels = new Map<string, "critical" | "high">();

  let primaryPath: string[] = [];
  for (const [nodeId, hit] of trace.nodes.entries()) {
    nodeLevels.set(nodeId, hit.level);
    if (hit.level === "critical") {
      criticalNodeIds.add(nodeId);
      if (hit.path.length > primaryPath.length) primaryPath = [...hit.path];
    } else {
      highNodeIds.add(nodeId);
    }
  }
  for (const [edge, hit] of trace.edges.entries()) {
    const key = topologyEdgeKey(edge);
    if (hit.level === "critical") criticalEdgeKeys.add(key);
    else highEdgeKeys.add(key);
  }

  const callerIface = topology.caller?.iface_name?.trim() || null;
  const hasCriticalNodes = criticalNodeIds.size > 0;
  const hasPossibleMembers = highNodeIds.size > 0;

  let status: CallerStatusSummary["status"];
  if (!callerIface || trace.nodes.size === 0) {
    status = "unknown";
  } else if (!hasCriticalNodes || hasPossibleMembers) {
    // When multiple active bridge ports could carry the caller's ingress,
    // surface the honest caution that ingress membership is ambiguous.
    status = "high";
  } else {
    status = "critical";
  }

  return {
    status,
    callerIface,
    callerIp: topology.caller?.ip ?? null,
    callerMac: topology.caller?.mac ?? null,
    callerSource: topology.caller?.source ?? null,
    hasCriticalNodes,
    hasPossibleMembers,
    criticalNodeIds,
    highNodeIds,
    criticalEdgeKeys,
    highEdgeKeys,
    nodeLevels,
    primaryPath,
  };
}

export interface TopologyHeaderKpis {
  managedUp: number;
  managedTotal: number;
  wanOnline: number;
  wanRunning: number;
  wanDegraded: number;
  wanOffline: number;
  wanTotal: number;
  lanCount: number;
  unmanagedCount: number;
  pdActiveCount: number;
  pdMismatchCount: number;
}

export function buildTopologyKpis(topology: TopologyModel): TopologyHeaderKpis {
  let managedUp = 0;
  let managedTotal = 0;
  let wanOnline = 0;
  let wanRunning = 0;
  let wanDegraded = 0;
  let wanOffline = 0;
  let wanTotal = 0;
  let lanCount = 0;

  for (const node of topology.logical.nodes) {
    if (node.kind === "nic" || node.kind === "bridge" || node.kind === "vlan") {
      if (node.managed === true) {
        managedTotal++;
        if (node.state === "up") managedUp++;
      }
    } else if (node.kind === "wan-link") {
      wanTotal++;
      if (node.state === "online") wanOnline++;
      if (node.state === "running") wanRunning++;
      if (node.state === "degraded") wanDegraded++;
      if (node.state === "offline") wanOffline++;
    } else if (node.kind === "lan-network") {
      lanCount++;
    }
  }

  const pdReport = buildIpv6PdMatrix(topology);
  return {
    managedUp,
    managedTotal,
    wanOnline,
    wanRunning,
    wanDegraded,
    wanOffline,
    wanTotal,
    lanCount,
    unmanagedCount: topology.unmanagedCandidates.length,
    pdActiveCount: pdReport.totalActiveDelegations,
    pdMismatchCount: pdReport.mismatchCount,
  };
}

export interface ImpactOverlayState {
  action: InterfaceAction;
  assessment: RiskAssessment;
  targetNodeId: string | null;
  impactedNodeIds: ReadonlySet<string>;
  impactedEdgeKeys: ReadonlySet<string>;
  dimmedNodeIds: ReadonlySet<string>;
}

/**
 * Computes live pre-action impact overlay for the logical canvas using `assessInterfaceActionRisk`.
 * Impact strictly terminates at `router-core` and NEVER propagates across the core to unrelated siblings.
 */
export function buildImpactOverlay(
  topology: TopologyModel,
  action: InterfaceAction | null,
): ImpactOverlayState | null {
  if (!action) return null;

  const assessment = assessInterfaceActionRisk(topology, topology.caller, action);
  const graph = indexGraph(topology.logical);
  const targetNode =
    "lanNetworkId" in action
      ? graph.byId.get(`lan:${action.lanNetworkId}`) ?? null
      : graph.byId.get(`iface:${action.ifaceName}`) ??
        topology.logical.nodes.find((n) => n.ifaceName === action.ifaceName) ??
        null;

  const impactedNodeIds = new Set<string>();
  const impactedEdgeKeys = new Set<string>();

  if (targetNode) {
    if (action.kind === "remove-from-lan" || action.kind === "replace-lan-memberships") {
      const sourceId = `iface:${action.ifaceName}`;
      if (graph.byId.has(sourceId)) impactedNodeIds.add(sourceId);
      const ids = action.kind === "remove-from-lan" ? [action.lanNetworkId] : action.lanNetworkIds;
      for (const id of ids) {
        const targetId = `lan:${id}`;
        if (!graph.byId.has(targetId)) continue;
        impactedNodeIds.add(targetId);
        const memberEdge = graph.incoming.get(targetId)?.find((edge) =>
          edge.from === sourceId && edge.kind.startsWith("member-"));
        if (memberEdge) impactedEdgeKeys.add(topologyEdgeKey(memberEdge));
      }
    } else {
      // `graph.dependents` strictly stops at `router-core` (never crosses to unrelated siblings).
      const dependents = graph.dependents(targetNode.id);
      for (const dep of dependents) {
        if (dep.kind !== "router-core") impactedNodeIds.add(dep.id);
      }

      // Include direct lower-layer nodes named in `assessment.impactedPath` ONLY on the same side.
      if (assessment.impactedPath.length > 0) {
        const pathIfaces = new Set(assessment.impactedPath);
        const queue = [targetNode.id];
        const visited = new Set(queue);
        while (queue.length > 0) {
          const cur = queue.shift()!;
          for (const edge of graph.incoming.get(cur) ?? []) {
            const fromNode = graph.byId.get(edge.from);
            if (!fromNode || fromNode.kind === "router-core" || visited.has(fromNode.id)) continue;
            if (fromNode.ifaceName && pathIfaces.has(fromNode.ifaceName)) {
              visited.add(fromNode.id);
              impactedNodeIds.add(fromNode.id);
              queue.push(fromNode.id);
            }
          }
        }
      }

      for (const edge of topology.logical.edges) {
        if (impactedNodeIds.has(edge.from) && impactedNodeIds.has(edge.to)) {
          impactedEdgeKeys.add(topologyEdgeKey(edge));
        } else if (impactedNodeIds.has(edge.from) && edge.to === "router-core") {
          // Highlight the terminal link arriving at Router Core without adding Router Core
          // to `impactedNodeIds` (so opposite-side links remain dimmed and isolated).
          impactedEdgeKeys.add(topologyEdgeKey(edge));
        }
      }
    }
  }

  const dimmedNodeIds = new Set<string>();
  for (const node of topology.logical.nodes) {
    if (node.kind === "router-core") continue;
    if (!impactedNodeIds.has(node.id)) dimmedNodeIds.add(node.id);
  }

  return {
    action,
    assessment,
    targetNodeId: targetNode?.id ?? null,
    impactedNodeIds,
    impactedEdgeKeys,
    dimmedNodeIds,
  };
}

export type FabricColumnRole =
  | "lan-phy"
  | "lan-bridge"
  | "lan-vlan"
  | "lan-net"
  | "core"
  | "wan-link"
  | "wan-vlan"
  | "wan-phy";

export interface FabricColumn {
  role: FabricColumnRole;
  side: "lan" | "core" | "wan";
  nodes: TopologyNode[];
}

export interface LogicalFabricLayout {
  leftColumns: FabricColumn[];
  core: RouterCoreNode;
  rightColumns: FabricColumn[];
  visibleNodeIds: ReadonlySet<string>;
  visibleEdges: TopologyEdge[];
  unassignedManaged: InterfaceNode[];
  unmanagedStandby: InterfaceNode[];
}

function sortByNeighborBarycenter<T extends TopologyNode>(
  items: T[],
  neighborIndex: Map<string, number>,
  edgesByNode: Map<string, string[]>,
): T[] {
  return [...items].sort((a, b) => {
    const score = (id: string) => {
      const targets = edgesByNode.get(id) ?? [];
      const indices = targets.map((t) => neighborIndex.get(t)).filter((n): n is number => n !== undefined);
      if (indices.length === 0) return Number.POSITIVE_INFINITY;
      return indices.reduce((sum, n) => sum + n, 0) / indices.length;
    };
    const diff = score(a.id) - score(b.id);
    if (Number.isFinite(diff) && diff !== 0) return diff;
    return natural.compare(a.name, b.name);
  });
}

/**
 * Organizes the topology graph into a symmetric architectural hardware fabric centered on Router Core:
 *   [LAN NICs] -> [Bridges?] -> [LAN VLANs?] -> [LAN Networks] -> [Router Core] <- [WAN Links] <- [WAN VLANs?] <- [WAN NICs]
 * Unattached ports are cleanly separated into an unassigned dock so the main fabric stays focused.
 */
export function buildLogicalFabricLayout(topology: TopologyModel): LogicalFabricLayout {
  const graph = indexGraph(topology.logical);
  const core = (topology.logical.nodes.find((n) => n.kind === "router-core") ?? {
    id: "router-core",
    kind: "router-core",
    name: "router-core",
    ifaceName: null,
    state: "unknown",
    isCallerPath: false,
  }) as RouterCoreNode;

  const lanNetworks = topology.logical.nodes
    .filter((n): n is LanNetworkNode => n.kind === "lan-network")
    .sort((a, b) => {
      if (a.isCallerPath !== b.isCallerPath) return a.isCallerPath ? -1 : 1;
      if (a.mode.t !== b.mode.t) return a.mode.t === "interface" ? -1 : 1;
      return natural.compare(a.name, b.name);
    });

  const wanLinks = topology.logical.nodes
    .filter((n): n is WanLinkNode => n.kind === "wan-link")
    .sort((a, b) => {
      if (a.link.defaultRoute !== b.link.defaultRoute) return a.link.defaultRoute ? -1 : 1;
      if (a.link.role !== b.link.role) return a.link.role === "primary" ? -1 : 1;
      return natural.compare(a.name, b.name);
    });

  const lanPhyRaw: InterfaceNode[] = [];
  const lanBridgeRaw: InterfaceNode[] = [];
  const lanVlanRaw: InterfaceNode[] = [];
  const wanVlanRaw: InterfaceNode[] = [];
  const wanPhyRaw: InterfaceNode[] = [];
  const unassignedManaged: InterfaceNode[] = [];
  const unmanagedStandby: InterfaceNode[] = [];

  for (const node of topology.logical.nodes) {
    if (node.kind !== "nic" && node.kind !== "bridge" && node.kind !== "vlan") continue;
    const deps = graph.dependents(node.id);
    const reachesWan = deps.some((d) => d.kind === "wan-link");
    const reachesLan = deps.some((d) => d.kind === "lan-network");

    if (reachesWan && !reachesLan) {
      if (node.kind === "vlan") wanVlanRaw.push(node);
      else wanPhyRaw.push(node);
    } else if (reachesLan) {
      if (node.kind === "bridge") lanBridgeRaw.push(node);
      else if (node.kind === "vlan") lanVlanRaw.push(node);
      else lanPhyRaw.push(node);
    } else if (node.managed === true && node.zone === "wan") {
      if (node.kind === "vlan") wanVlanRaw.push(node);
      else wanPhyRaw.push(node);
    } else if (node.managed === true && node.zone === "lan") {
      if (node.kind === "bridge") lanBridgeRaw.push(node);
      else if (node.kind === "vlan") lanVlanRaw.push(node);
      else lanPhyRaw.push(node);
    } else if (node.managed === false) {
      unmanagedStandby.push(node);
    } else {
      unassignedManaged.push(node);
    }
  }

  // Build adjacency helper for crossing-minimizing vertical ordering from center outward.
  const outgoingIds = new Map<string, string[]>();
  for (const edge of topology.logical.edges) {
    const list = outgoingIds.get(edge.from) ?? [];
    list.push(edge.to);
    outgoingIds.set(edge.from, list);
  }

  const lanOrder = new Map<string, number>(lanNetworks.map((n, i) => [n.id, i]));
  const lanVlan = sortByNeighborBarycenter(lanVlanRaw, lanOrder, outgoingIds);
  const lanVlanOrder = new Map<string, number>([...lanOrder, ...lanVlan.map((n, i) => [n.id, i] as const)]);
  const lanBridge = sortByNeighborBarycenter(lanBridgeRaw, lanVlanOrder, outgoingIds);
  const lanBridgeOrder = new Map<string, number>([
    ...lanVlanOrder,
    ...lanBridge.map((n, i) => [n.id, i] as const),
  ]);
  const lanPhy = sortByNeighborBarycenter(lanPhyRaw, lanBridgeOrder, outgoingIds);

  const wanOrder = new Map<string, number>(wanLinks.map((n, i) => [n.id, i]));
  const wanVlan = sortByNeighborBarycenter(wanVlanRaw, wanOrder, outgoingIds);
  const wanVlanOrder = new Map<string, number>([...wanOrder, ...wanVlan.map((n, i) => [n.id, i] as const)]);
  const wanPhy = sortByNeighborBarycenter(wanPhyRaw, wanVlanOrder, outgoingIds);

  const leftColumns: FabricColumn[] = [];
  if (lanPhy.length > 0) leftColumns.push({ role: "lan-phy", side: "lan", nodes: lanPhy });
  if (lanBridge.length > 0) leftColumns.push({ role: "lan-bridge", side: "lan", nodes: lanBridge });
  if (lanVlan.length > 0) leftColumns.push({ role: "lan-vlan", side: "lan", nodes: lanVlan });
  leftColumns.push({ role: "lan-net", side: "lan", nodes: lanNetworks });

  const rightColumns: FabricColumn[] = [{ role: "wan-link", side: "wan", nodes: wanLinks }];
  if (wanVlan.length > 0) rightColumns.push({ role: "wan-vlan", side: "wan", nodes: wanVlan });
  if (wanPhy.length > 0) rightColumns.push({ role: "wan-phy", side: "wan", nodes: wanPhy });

  const visibleNodeIds = new Set<string>([core.id]);
  for (const col of [...leftColumns, ...rightColumns]) {
    for (const node of col.nodes) visibleNodeIds.add(node.id);
  }

  const visibleEdges = topology.logical.edges.filter(
    (edge) => visibleNodeIds.has(edge.from) && visibleNodeIds.has(edge.to),
  );

  unassignedManaged.sort((a, b) => natural.compare(a.name, b.name));
  unmanagedStandby.sort((a, b) => natural.compare(a.name, b.name));

  return {
    leftColumns,
    core,
    rightColumns,
    visibleNodeIds,
    visibleEdges,
    unassignedManaged,
    unmanagedStandby,
  };
}

export function sortPhysicalPorts(ports: readonly PhysicalPortModel[]): PhysicalPortModel[] {
  return [...ports].sort((a, b) => natural.compare(a.name, b.name));
}

export function orderPhysicalPortRoles(roles: readonly PhysicalPortRole[]): PhysicalPortRole[] {
  const present = new Set(roles);
  return PHYSICAL_ROLE_ORDER.filter((role) => present.has(role));
}

export function formatMacTail(mac: string | null): string | null {
  if (!mac) return null;
  const parts = mac.trim().split(":");
  if (parts.length === 6) return parts.slice(3).join(":").toLowerCase();
  return mac.trim().toLowerCase();
}

/**
 * Parses a Linux RPS/XPS hex CPU mask (e.g. "f", "05", "1,00000001") into active core indices.
 */
export function parseCpuMaskToCores(mask: string | null | undefined, maxCores = 256): Set<number> {
  const result = new Set<number>();
  if (!mask) return result;
  const cleaned = mask.trim().replace(/^0x/i, "").replace(/,/g, "");
  if (!cleaned || !/^[0-9a-fA-F]+$/.test(cleaned)) return result;

  const bits = BigInt(`0x${cleaned}`);
  for (let i = 0; i < maxCores; i++) {
    if (((bits >> BigInt(i)) & 1n) === 1n) result.add(i);
  }
  return result;
}

/**
 * Formats active core indices into a Linux RPS/XPS hex CPU mask string (32-bit comma groups when > 32 cores).
 */
export function formatCoresToCpuMask(cores: ReadonlySet<number>): string {
  let bits = 0n;
  let highest = -1;
  for (const core of cores) {
    if (!Number.isInteger(core) || core < 0 || core >= 256) continue;
    bits |= 1n << BigInt(core);
    if (core > highest) highest = core;
  }
  if (bits === 0n) return "0";
  const hex = bits.toString(16);
  if (highest < 32) return hex;

  const chunks: string[] = [];
  let remaining = hex;
  while (remaining.length > 8) {
    chunks.unshift(remaining.slice(-8));
    remaining = remaining.slice(0, -8);
  }
  chunks.unshift(remaining);
  return chunks.join(",");
}
