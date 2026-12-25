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
