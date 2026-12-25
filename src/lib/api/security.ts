import {
  addFirewallBlacklist, delFirewallBlacklist, getFirewallBlacklists, updateFirewallBlacklist,
} from "@landscape-router/types/api/firewall-blacklists/firewall-blacklists.ts";
import type {
  FirewallBlacklistConfig, StaticNatMappingV4ConfigView, StaticNatMappingV6ConfigView,
} from "@landscape-router/types/api/schemas/index.ts";
import {
  addManyStaticNatMappingsV4, addManyStaticNatMappingsV6, addStaticNatMappingV4, addStaticNatMappingV6,
  checkStaticNatV4Conflict, delStaticNatMappingV4, delStaticNatMappingV6, getStaticNatMappingsV4, getStaticNatMappingsV6,
  updateStaticNatMappingV4, updateStaticNatMappingV6,
} from "@landscape-router/types/api/static-nat-mappings/static-nat-mappings.ts";
import type { ConfigEdit } from "../domain/policy.ts";
import {
  buildSecurityBundle, natV4ConflictParams, prepareBlacklist, prepareNatV4, prepareNatV6,
} from "../domain/security.ts";
import { invalidationKeys } from "../query-keys.ts";
import { executeOptimisticWrite, importConfigs, saveConfig } from "./concurrency.ts";

const keys = invalidationKeys.security;

export async function fetchSecurityBundle(signal?: AbortSignal) {
  const options = { signal };
  const [blacklists, nat4, nat6] = await Promise.all([
    getFirewallBlacklists(options), getStaticNatMappingsV4(options), getStaticNatMappingsV6(options),
  ]);
  signal?.throwIfAborted();
  return buildSecurityBundle({ blacklists, nat4, nat6 });
}

export const saveFirewallBlacklist = (...edit: ConfigEdit<FirewallBlacklistConfig>) =>
  saveConfig(prepareBlacklist(...edit), addFirewallBlacklist, updateFirewallBlacklist, keys);
export const deleteFirewallBlacklist = (id: string) => executeOptimisticWrite(() => delFirewallBlacklist(id), keys);

export const saveNatV4Mapping = (...edit: ConfigEdit<StaticNatMappingV4ConfigView>) =>
  saveConfig(prepareNatV4(...edit), addStaticNatMappingV4, updateStaticNatMappingV4, keys);
export const importNatV4Mappings = (rows: StaticNatMappingV4ConfigView[]) =>
  importConfigs(rows, prepareNatV4, addManyStaticNatMappingsV4, keys);
export const deleteNatV4Mapping = (id: string) => executeOptimisticWrite(() => delStaticNatMappingV4(id), keys);

// The preflight only checks enabled links' dynamic NAT ranges. Save can still fail.
export async function checkNatV4PortConflict(wanPort: number, protocols: number[], signal?: AbortSignal) {
  return checkStaticNatV4Conflict(natV4ConflictParams(wanPort, protocols), { signal });
}

export const saveNatV6Mapping = (...edit: ConfigEdit<StaticNatMappingV6ConfigView>) =>
  saveConfig(prepareNatV6(...edit), addStaticNatMappingV6, updateStaticNatMappingV6, keys);
export const importNatV6Mappings = (rows: StaticNatMappingV6ConfigView[]) =>
  importConfigs(rows, prepareNatV6, addManyStaticNatMappingsV6, keys);
export const deleteNatV6Mapping = (id: string) => executeOptimisticWrite(() => delStaticNatMappingV6(id), keys);
