import type {
  createVlanInterface,
  fetchInterfaceCpuBalance,
  fetchTopologySnapshot,
  fetchWanLinkForEdit,
  manageInterface,
  saveLanNetwork,
  saveWanLink,
} from "@/lib/api/topology";
import type { assessInterfaceActionRisk } from "@/lib/domain/iface-guard";
import type { InterfaceNode, TopologyEdge, TopologyNode } from "@/lib/domain/topology-graph";

export type TopologySnapshot = Awaited<ReturnType<typeof fetchTopologySnapshot>>;
export type PhysicalPortModel = TopologySnapshot["physicalPorts"][number];
export type PhysicalPortRole = PhysicalPortModel["roles"][number];
export type LanNetworkConfig = TopologySnapshot["lan"]["networks"][number];
export type LanNetworkMode = LanNetworkConfig["mode"];
export type LanNetworkMemberConfig = TopologySnapshot["lan"]["members"][number];

export type LanNetworkNode = Extract<TopologyNode, { kind: "lan-network" }>;
export type WanLinkNode = Extract<TopologyNode, { kind: "wan-link" }>;
export type RouterCoreNode = Extract<TopologyNode, { kind: "router-core" }>;

export type InterfaceAction = Parameters<typeof assessInterfaceActionRisk>[2];
export type RiskAssessment = ReturnType<typeof assessInterfaceActionRisk>;

export type CpuBalanceConfig = NonNullable<Awaited<ReturnType<typeof fetchInterfaceCpuBalance>>>;
export type ManageIfacePayload = Parameters<typeof manageInterface>[1];
export type IfaceZoneType = ManageIfacePayload["zone"];
export type IfaceLifecycle = ManageIfacePayload["lifecycle"];
export type VlanCreatePayload = Parameters<typeof createVlanInterface>[0];

export type CreateLanNetworkPayload = Extract<Parameters<typeof saveLanNetwork>, [null, unknown]>[1];
export type WanLinkFullConfig = Awaited<ReturnType<typeof fetchWanLinkForEdit>>;
export type CreateWanLinkPayload = Extract<Parameters<typeof saveWanLink>, [null, unknown]>[1];
export type WanLinkVlanConfig = NonNullable<WanLinkNode["vlan"]>;

export type { InterfaceNode, TopologyEdge, TopologyNode };
