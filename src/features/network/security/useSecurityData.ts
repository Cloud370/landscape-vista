import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useDevicesQuery } from "@/features/devices/useDevicesQuery";
import { useOverviewQuery } from "@/features/overview/useOverviewQuery";
import {
  deleteFirewallBlacklist,
  deleteNatV4Mapping,
  deleteNatV6Mapping,
  fetchSecurityBundle,
  saveFirewallBlacklist,
  saveNatV4Mapping,
  saveNatV6Mapping,
} from "@/lib/api/security";
import { queryKeys } from "@/lib/query-keys";
import type {
  FirewallBlacklistConfig,
  SecurityDeviceOption,
  SecurityWanLinkOption,
  StaticNatMappingV4Config,
  StaticNatMappingV6Config,
} from "./security-types";
import {
  buildSecurityContextIndex,
  type SecurityDeviceRef,
  type SecurityWanRef,
} from "./security-workbench-model";

const GUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Normalizes non-GUID mock scenario IDs into deterministic GUIDs in mock builds only.
// Tree-shaken completely in production builds where `__VISTA_MOCK__` is `false`.
function resolveGuidId(raw: string): string {
  if (!__VISTA_MOCK__ || GUID_RE.test(raw)) return raw;
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < raw.length; i++) {
    const code = raw.charCodeAt(i);
    h1 = Math.imul(h1 ^ code, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (code + i * 31), 0x01000193) >>> 0;
  }
  const h3 = Math.imul(h1 ^ 0x9e3779b9, 0x85ebca6b) >>> 0;
  const h4 = Math.imul(h2 ^ 0xc2b2ae35, 0x27d4eb2f) >>> 0;
  const hex = `${h1.toString(16).padStart(8, "0")}${h2.toString(16).padStart(8, "0")}${h3.toString(16).padStart(8, "0")}${h4.toString(16).padStart(8, "0")}`;
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

export function useSecurityData() {
  const securityQuery = useQuery({
    queryKey: queryKeys.security.all,
    queryFn: ({ signal }) => fetchSecurityBundle(signal),
    staleTime: 10_000,
    retry: 1,
  });

  const overviewQuery = useOverviewQuery({ paused: true });
  const devicesQuery = useDevicesQuery({ paused: true });

  const wanLinks = useMemo<SecurityWanLinkOption[]>(() => {
    const rawLinks = overviewQuery.data?.wanLinks ?? [];
    return rawLinks.map((link) => ({
      id: resolveGuidId(link.id),
      name: link.name,
      ifaceName: link.ifaceName,
      state: link.state,
      ipv4: link.ipv4,
      ipv6Prefix: link.ipv6Prefix,
    }));
  }, [overviewQuery.data?.wanLinks]);

  const enrolledDevices = useMemo<SecurityDeviceOption[]>(() => {
    const rawDevices = devicesQuery.data?.devices ?? [];
    const options: SecurityDeviceOption[] = [];
    for (const dev of rawDevices) {
      const bindingId = dev.binding?.id;
      if (!bindingId) continue;
      options.push({
        id: dev.id,
        deviceId: resolveGuidId(bindingId),
        name: dev.name,
        ipv4: dev.ipv4,
        ipv6: dev.ipv6,
        online: dev.online,
        ifaceName: dev.ifaceName,
        binding: dev.binding,
      });
    }
    return options;
  }, [devicesQuery.data?.devices]);

  const contextIndex = useMemo(() => {
    const wanRefs: SecurityWanRef[] = wanLinks.map((w) => ({
      id: w.id,
      name: w.name,
      ifaceName: w.ifaceName,
      ipv4: w.ipv4,
      ipv6Prefix: w.ipv6Prefix,
    }));
    const deviceRefs: SecurityDeviceRef[] = enrolledDevices.map((d) => ({
      deviceId: d.deviceId,
      name: d.name,
      ipv4: d.ipv4,
      ipv6: d.ipv6,
      online: d.online,
      icon: d.binding?.icon ?? null,
    }));
    return buildSecurityContextIndex(wanRefs, deviceRefs);
  }, [wanLinks, enrolledDevices]);

  return {
    bundle: securityQuery.data ?? null,
    isLoading: securityQuery.isLoading,
    isError: securityQuery.isError,
    isFetching: securityQuery.isFetching,
    refetch: securityQuery.refetch,
    wanLinks,
    enrolledDevices,
    contextIndex,
  };
}

/**
 * Strips stale keys from discriminated unions when switching variant tags during updates
 * so recursive unknown-field merging in `prepareConfig` never leaves old variant keys behind.
 */
export function saveNatV4Rule(
  original: StaticNatMappingV4Config | null,
  draft: StaticNatMappingV4Config,
) {
  if (!original) return saveNatV4Mapping(null, draft);
  const base =
    original.lan_target?.t !== draft.lan_target?.t
      ? { ...original, lan_target: undefined }
      : original;
  return saveNatV4Mapping(base, draft);
}

export function saveNatV6Rule(
  original: StaticNatMappingV6Config | null,
  draft: StaticNatMappingV6Config,
) {
  if (!original) return saveNatV6Mapping(null, draft);
  let base = original;
  if (original.lan_target?.t !== draft.lan_target?.t) {
    base = { ...base, lan_target: undefined };
  }
  if (original.port_config.mode !== draft.port_config.mode) {
    base = { ...base, port_config: draft.port_config };
  }
  return saveNatV6Mapping(base, draft);
}

export function saveBlacklistRule(
  original: FirewallBlacklistConfig | null,
  draft: FirewallBlacklistConfig,
) {
  if (!original) return saveFirewallBlacklist(null, draft);
  return saveFirewallBlacklist(original, draft);
}

export {
  deleteFirewallBlacklist,
  deleteNatV4Mapping,
  deleteNatV6Mapping,
};
