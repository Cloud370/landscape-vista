import { getClientCaller } from "@landscape-router/types/api/client/client.ts";
import { getAllDhcpV4ServiceStatus } from "@landscape-router/types/api/dhcpv4/dhcpv4.ts";
import {
  changeDevBootStatus, changeDevStatus, changeZone, createVlan, deleteBridge, deleteIface, deleteVlan,
  getCpuBalance, getIfaces, manageIface, setController, setCpuBalance, unmanageIface,
} from "@landscape-router/types/api/interfaces/interfaces.ts";
import { getAllIpv6pdPrefixStatus, getCurrentIpPrefixInfo } from "@landscape-router/types/api/ipv6-pd/ipv6-pd.ts";
import { getAllLanIpv6Status } from "@landscape-router/types/api/lan-ipv6/lan-ipv6.ts";
import {
  createLanNetwork, deleteLanNetwork, getLanTopology, lanSwitchStatus, removeLanNetworkMember,
  replaceLanIfaceMemberships, saveLanNetworkMember, updateLanNetwork,
} from "@landscape-router/types/api/lan-network/lan-network.ts";
import { getRoutingStatus } from "@landscape-router/types/api/route/route.ts";
import type {
  AddController, ChangeZone, CreateLanNetworkConfig, CreateWanLinkConfig, IfaceCpuSoftBalance,
  LanNetworkConfig, LanNetworkMemberConfig, ManageIface, VlanCreate, WanLinkConfig,
} from "@landscape-router/types/api/schemas/index.ts";
import { createWanLink, deleteWanLink, getAllWanLinkStatus, getWanLink, updateWanLink } from "@landscape-router/types/api/wan-link/wan-link.ts";
import { type Patch, withUpdateAt } from "../domain/concurrency.ts";
import { interfaceSegment } from "../domain/interfaces.ts";
import { lanMembershipReplacement } from "../domain/lan.ts";
import { prepareWanLinkUpdate } from "../domain/wan.ts";
import { buildTopology } from "../domain/topology.ts";
import { invalidationKeys } from "../query-keys.ts";
import { optionalReading } from "./client.ts";
import { executeOptimisticWrite } from "./concurrency.ts";
import { fetchWanReadings } from "./wan.ts";

export async function fetchTopologySnapshot(signal?: AbortSignal) {
  const options = { signal };
  const optional = <T>(request: Promise<T>) => optionalReading(request, signal);
  const [ifaces, lan, wan, statuses, switchStatus, prefixStatuses, prefixes, dhcp, lanIpv6, routing, caller] = await Promise.all([
    getIfaces(options), getLanTopology(options), fetchWanReadings(signal), getAllWanLinkStatus(options),
    optional(lanSwitchStatus(options)), optional(getAllIpv6pdPrefixStatus(options)), optional(getCurrentIpPrefixInfo(options)),
    optional(getAllDhcpV4ServiceStatus(options)), optional(getAllLanIpv6Status(options)),
    optional(getRoutingStatus(options)), optional(getClientCaller(options)),
  ]);
  signal?.throwIfAborted();
  return buildTopology({ ifaces, lan, ...wan, statuses, switchStatus, prefixStatuses, prefixes, dhcp, lanIpv6, routing, caller });
}

function write<T>(request: () => Promise<T>) {
  return executeOptimisticWrite(request, invalidationKeys.topology);
}

export const setInterfaceStatus = (name: string, up: boolean) => write(() => changeDevStatus(interfaceSegment(name), up));
export const setInterfaceBootStatus = (name: string, enabled: boolean) => write(() => changeDevBootStatus(interfaceSegment(name), enabled));
export const manageInterface = (name: string, config: ManageIface) => write(() => manageIface(interfaceSegment(name), config));
export const unmanageInterface = (name: string) => write(() => unmanageIface(interfaceSegment(name)));
export const changeInterfaceZone = (zone: ChangeZone) => write(() => changeZone(zone));
export const setInterfaceController = (controller: AddController) => write(() => setController(controller));
export const createVlanInterface = (config: VlanCreate) => write(() => createVlan(config));
export const deleteVlanInterface = (name: string) => write(() => deleteVlan(interfaceSegment(name)));
export const deleteBridgeInterface = (name: string) => write(() => deleteBridge(interfaceSegment(name)));
export const deleteOfflineInterface = (name: string) => write(() => deleteIface(interfaceSegment(name)));

export async function fetchInterfaceCpuBalance(name: string, signal?: AbortSignal): Promise<IfaceCpuSoftBalance | null> {
  return (await getCpuBalance(interfaceSegment(name), { signal })) ?? null;
}

export const saveInterfaceCpuBalance = (name: string, balance: IfaceCpuSoftBalance | null) =>
  write(() => setCpuBalance(interfaceSegment(name), balance));

export function saveLanNetwork(...[original, patch]: [null, CreateLanNetworkConfig] | [LanNetworkConfig, Patch<LanNetworkConfig>]) {
  return write(() => {
    if (!original) return createLanNetwork(patch);
    if (!original.id) throw new TypeError("Missing LAN network ID");
    return updateLanNetwork(original.id, { ...withUpdateAt<LanNetworkConfig>(original, patch), id: original.id });
  });
}

export const removeLanNetwork = (id: string) => write(() => deleteLanNetwork(id));

export function saveLanMember(id: string, name: string, tagged: boolean, original: LanNetworkMemberConfig | null) {
  return write(() => {
    if (original && (original.iface_name !== name || original.lan_network_id !== id)) throw new TypeError("Member mismatch");
    const update_at = original ? withUpdateAt(original, {}).update_at : undefined;
    return saveLanNetworkMember(id, interfaceSegment(name), { tagged, update_at });
  });
}

export const removeLanMember = (id: string, name: string) => write(() => removeLanNetworkMember(id, interfaceSegment(name)));
export const replaceInterfaceLanMembers = (name: string, snapshot: LanNetworkMemberConfig[], desired: Record<string, boolean>) =>
  write(() => replaceLanIfaceMemberships(interfaceSegment(name), lanMembershipReplacement(name, snapshot, desired)));

// Keep PPP credentials out of the graph. Read the versioned config on opening the editor.
export const fetchWanLinkForEdit = (id: string, signal?: AbortSignal) => getWanLink(id, { signal });

export function saveWanLink(...[original, patch]: [null, CreateWanLinkConfig] | [WanLinkConfig, Patch<WanLinkConfig>]) {
  return write(() => {
    if (!original) return createWanLink(patch);
    if (!original.id) throw new TypeError("Missing WAN link ID");
    return updateWanLink(original.id, { ...prepareWanLinkUpdate(original, patch), id: original.id });
  });
}

export const removeWanLink = (id: string) => write(() => deleteWanLink(id));
