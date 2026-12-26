import type { checkNatV4PortConflict, fetchSecurityBundle } from "@/lib/api/security";
import type {
  buildBlacklistDraft,
  buildNatV4Draft,
  buildNatV6Draft,
} from "@/lib/domain/security";
import type { DeviceRecord } from "@/lib/domain/devices";
import type { WanLinkSummary } from "@/lib/domain/overview";

export type SecurityBundle = Awaited<ReturnType<typeof fetchSecurityBundle>>;
export type SecurityBlacklistEntry = SecurityBundle["blacklists"][number];
export type SecurityNatV4Entry = SecurityBundle["nat4"][number];
export type SecurityNatV6Entry = SecurityBundle["nat6"][number];

export type FirewallBlacklistConfig = ReturnType<typeof buildBlacklistDraft>;
export type FirewallBlacklistSource = FirewallBlacklistConfig["source"][number];
export type StaticNatMappingV4Config = ReturnType<typeof buildNatV4Draft>;
export type StaticNatMappingV6Config = ReturnType<typeof buildNatV6Draft>;
export type StaticNatV4Target = NonNullable<StaticNatMappingV4Config["lan_target"]>;
export type StaticNatV6Target = NonNullable<StaticNatMappingV6Config["lan_target"]>;
export type StaticNatV6PortConfig = StaticNatMappingV6Config["port_config"];
export type StaticMapPair = StaticNatMappingV4Config["mapping_pair_ports"][number];
export type PortConflictCheckResponse = Awaited<ReturnType<typeof checkNatV4PortConflict>>;

export type SecurityWanLinkOption = Pick<
  WanLinkSummary,
  "id" | "name" | "ifaceName" | "state" | "ipv4" | "ipv6Prefix"
>;

export type SecurityDeviceOption = Pick<
  DeviceRecord,
  "id" | "name" | "ipv4" | "ipv6" | "online" | "ifaceName" | "binding"
> & {
  deviceId: string;
};
