import type {
  LanNetworkConfig, LanNetworkMemberConfig, ReplaceLanIfaceMemberships,
} from "@landscape-router/types/api/schemas/index.ts";
import { withUpdateAt } from "./concurrency.ts";

// The router hides these switch interfaces from getIfaces.
export function lanIfaceName({ mode }: LanNetworkConfig) {
  return mode.t === "interface" ? mode.iface_name : `ld_sw.${mode.vid}`;
}

export function lanMembershipReplacement(
  ifaceName: string, snapshot: LanNetworkMemberConfig[], desired: Record<string, boolean>,
): ReplaceLanIfaceMemberships {
  // Removed networks also participate in the optimistic check of the whole port.
  const versions = snapshot.filter((m) => m.iface_name === ifaceName)
    .map((m) => [m.lan_network_id, withUpdateAt(m, {}).update_at]);
  return { versions: Object.fromEntries(versions), tagged_by_network: { ...desired } };
}

export function planVlanMembershipChange(
  ifaceName: string, topology: { networks: LanNetworkConfig[]; members: LanNetworkMemberConfig[] },
  vlanDraft: Record<string, boolean>,
) {
  const vlanIds = new Set(topology.networks.flatMap(({ id, mode }) => id && mode.t === "vlan_filtering" ? [id] : []));
  const current = topology.members.filter((member) => member.iface_name === ifaceName);
  // The replacement endpoint takes the entire port, including rows this editor cannot change.
  const desired = Object.fromEntries(current.filter((member) => !vlanIds.has(member.lan_network_id))
    .map(({ lan_network_id, tagged }) => [lan_network_id, tagged ?? false]));
  for (const [id, tagged] of Object.entries(vlanDraft)) {
    if (vlanIds.has(id)) desired[id] = tagged;
  }
  const before = new Map(current.map(({ lan_network_id, tagged }) => [lan_network_id, tagged ?? false]));
  const changedLanIds = [...vlanIds].filter((id) => before.get(id) !== (Object.hasOwn(desired, id) ? desired[id] : undefined));
  return { desired, changedLanIds };
}
