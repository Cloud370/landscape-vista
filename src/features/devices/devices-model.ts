/**
 * Pure view-model, identity classification, IP source / presence summary,
 * and duration/time formatting helpers for `/devices`.
 */

import type {
  CustomDhcpOption,
  DeviceRecord,
  EnrolledDevice,
  LanDeviceIpv4Source,
  LanDeviceIpv6Source,
} from "../../lib/domain/devices.ts";

export type DeviceIdentityKind =
  | "registered-match"
  | "registered-mismatch"
  | "hostname-only"
  | "unnamed";

export type DeviceIpSourceKind = LanDeviceIpv4Source | "none";

export type DeviceRateState = "active" | "silent" | "idle" | "unavailable";

export interface DevicePresenceSummary {
  slots: readonly boolean[];
  known: boolean;
  activeCount: number;
  totalCount: number;
}

export interface DeviceIpv6Address {
  ip: string;
  source: LanDeviceIpv6Source;
}

export interface DeviceRowView {
  record: DeviceRecord;
  id: string;
  identityKind: DeviceIdentityKind;
  registeredName: string | null;
  observedHostname: string | null;
  dnsHostname: string | null;
  primaryName: string;
  mac: string | null;
  macTail: string | null;
  ipv4: string | null;
  ipv6Addrs: readonly DeviceIpv6Address[];
  ipSource: DeviceIpSourceKind;
  hasStaticIp: boolean;
  leaseExpiresAt: number | null;
  leaseLastRequestAt: number | null;
  leaseRemainingMs: number | null;
  ifaceName: string | null;
  lanNetworkId: string | null;
  lanName: string | null;
  interfaceKey: string;
  interfaceLabel: string | null;
  online: boolean;
  bound: boolean;
  lastActive: number | null;
  downloadBps: number | null;
  uploadBps: number | null;
  totalBps: number | null;
  activeConnections: number | null;
  rateState: DeviceRateState;
  presence: DevicePresenceSummary;
  tagIds: readonly string[];
  tagNames: readonly string[];
  customDhcpCount: number;
  filterDhcpCount: number;
}

interface LeaseDurationParts {
  expired: boolean;
  days: number;
  hours: number;
  minutes: number;
}

interface RelativeTimeParts {
  unit: "never" | "justNow" | "minutes" | "hours" | "days";
  count: number;
}

export function formatMacTail(mac: string | null | undefined): string | null {
  if (!mac) return null;
  const parts = mac
    .trim()
    .toLowerCase()
    .replaceAll("-", ":")
    .split(":")
    .filter(Boolean);
  if (parts.length >= 6) {
    return `··${parts.slice(-3).join(":")}`;
  }
  const clean = mac.trim();
  return clean.length > 8 ? `··${clean.slice(-8)}` : clean || null;
}

export function resolveDeviceIdentity(record: DeviceRecord): {
  kind: DeviceIdentityKind;
  registeredName: string | null;
  observedHostname: string | null;
  dnsHostname: string | null;
} {
  const registeredName =
    record.binding?.name?.trim()
    || (record.bound ? record.observation?.display_name?.trim() : "")
    || null;
  const observedHostname = record.observation?.hostname?.trim() || null;
  const dnsHostname = record.binding?.hostname?.trim() || null;

  if (registeredName) {
    if (observedHostname && registeredName.toLowerCase() !== observedHostname.toLowerCase()) {
      return { kind: "registered-mismatch", registeredName, observedHostname, dnsHostname };
    }
    return { kind: "registered-match", registeredName, observedHostname, dnsHostname };
  }

  if (observedHostname) {
    return { kind: "hostname-only", registeredName: null, observedHostname, dnsHostname };
  }

  return { kind: "unnamed", registeredName: null, observedHostname: null, dnsHostname };
}

export function resolveDeviceIpSource(record: DeviceRecord): DeviceIpSourceKind {
  const observed = record.observation?.ipv4?.source;
  if (observed === "static" || observed === "lease" || observed === "arp") {
    return observed;
  }
  if (record.binding?.ipv4?.trim()) {
    return "static";
  }
  return "none";
}

export function summarizePresence(arpPresence?: readonly boolean[] | null): DevicePresenceSummary {
  if (!arpPresence || arpPresence.length === 0) {
    return { slots: [], known: false, activeCount: 0, totalCount: 0 };
  }
  let activeCount = 0;
  for (const slot of arpPresence) {
    if (slot) activeCount++;
  }
  return {
    slots: arpPresence,
    known: true,
    activeCount,
    totalCount: arpPresence.length,
  };
}

function resolveRateState(
  record: DeviceRecord,
  trafficAvailable: boolean,
): DeviceRateState {
  if (!trafficAvailable || !record.online || record.downloadBps === null) {
    return "unavailable";
  }
  const total = record.downloadBps + (record.uploadBps ?? 0);
  if (total > 0) return "active";
  return (record.activeConnections ?? 0) > 0 ? "silent" : "idle";
}

export function buildDeviceRows(
  devices: readonly DeviceRecord[],
  trafficAvailable: boolean,
  nowMs: number,
): DeviceRowView[] {
  return devices.map((record) => {
    const identity = resolveDeviceIdentity(record);
    const ipSource = resolveDeviceIpSource(record);
    const hasStaticIp =
      ipSource === "static"
      || Boolean(record.binding?.ipv4?.trim())
      || Boolean(record.binding?.ipv6?.trim());
    const lease = record.observation?.dhcp_lease ?? null;
    const leaseExpiresAt = lease && Number.isFinite(lease.expires) && lease.expires > 0 ? lease.expires : null;
    const leaseLastRequestAt =
      lease && Number.isFinite(lease.last_request) && lease.last_request > 0 ? lease.last_request : null;
    const leaseRemainingMs = leaseExpiresAt !== null ? leaseExpiresAt - nowMs : null;

    const rateState = resolveRateState(record, trafficAvailable);
    const totalBps =
      rateState === "unavailable"
        ? null
        : (record.downloadBps ?? 0) + (record.uploadBps ?? 0);

    const presence = summarizePresence(record.observation?.arp_presence);
    const interfaceKey =
      record.lanNetworkId
      ?? (record.ifaceName ? `iface:${record.ifaceName}` : "unassigned");
    const interfaceLabel = record.lanName ?? record.ifaceName ?? null;

    const ipv6Addrs: DeviceIpv6Address[] = record.observation?.ipv6_addrs?.length
      ? record.observation.ipv6_addrs.map((entry) => ({ ip: entry.ip, source: entry.source }))
      : [];

    const primaryName =
      identity.registeredName
      ?? identity.observedHostname
      ?? record.ipv4
      ?? record.ipv6[0]
      ?? record.mac
      ?? record.id;

    return {
      record,
      id: record.id,
      identityKind: identity.kind,
      registeredName: identity.registeredName,
      observedHostname: identity.observedHostname,
      dnsHostname: identity.dnsHostname,
      primaryName,
      mac: record.mac,
      macTail: formatMacTail(record.mac),
      ipv4: record.ipv4,
      ipv6Addrs,
      ipSource,
      hasStaticIp,
      leaseExpiresAt,
      leaseLastRequestAt,
      leaseRemainingMs,
      ifaceName: record.ifaceName,
      lanNetworkId: record.lanNetworkId,
      lanName: record.lanName,
      interfaceKey,
      interfaceLabel,
      online: record.online,
      bound: record.bound,
      lastActive: record.lastActive,
      downloadBps: rateState === "unavailable" ? null : record.downloadBps,
      uploadBps: rateState === "unavailable" ? null : record.uploadBps,
      totalBps,
      activeConnections: trafficAvailable && record.online ? record.activeConnections : null,
      rateState,
      presence,
      tagIds: record.tags.map((tag) => tag.id),
      tagNames: record.tags.map((tag) => tag.name),
      customDhcpCount: record.binding?.dhcp_custom_options?.length ?? 0,
      filterDhcpCount: record.binding?.dhcp_filter_options?.length ?? 0,
    };
  });
}

export function formatLeaseDuration(remainingMs: number | null): LeaseDurationParts | null {
  if (remainingMs === null || !Number.isFinite(remainingMs)) return null;
  if (remainingMs <= 0) {
    return { expired: true, days: 0, hours: 0, minutes: 0 };
  }
  const totalMinutes = Math.floor(remainingMs / 60_000);
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const minutes = totalMinutes % 60;
  return { expired: false, days, hours, minutes };
}

export function formatRelativeTime(
  lastActiveMs: number | null,
  nowMs: number,
): RelativeTimeParts {
  if (lastActiveMs === null || !Number.isFinite(lastActiveMs) || lastActiveMs <= 0) {
    return { unit: "never", count: 0 };
  }
  const diffMs = Math.max(0, nowMs - lastActiveMs);
  const minutes = Math.floor(diffMs / 60_000);
  if (minutes < 1) return { unit: "justNow", count: 0 };
  if (minutes < 60) return { unit: "minutes", count: minutes };
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return { unit: "hours", count: hours };
  return { unit: "days", count: Math.floor(hours / 24) };
}

/**
 * Preserves an existing enrolled device's exact `lan_network_id` (including unassigned `""`).
 * Only infers a default LAN network from the live observation for new registrations.
 */
export function resolveInitialLanNetworkId(
  binding: EnrolledDevice | null,
  observedLanNetworkId: string | null,
): string {
  if (binding) return binding.lan_network_id ?? "";
  return observedLanNetworkId ?? "";
}

const PROTOCOL_RESERVED_DHCP_OPTIONS = new Set([0, 255]);
const SERVER_MANAGED_DHCP_OPTIONS = new Set([1, 3, 6, 51, 53, 54]);
const MAX_CUSTOM_OPTION_BYTES = 255;

type DhcpFilterCodeResult =
  | { ok: true; code: number }
  | { ok: false; reason: "range" | "protocol_reserved" | "server_managed"; code?: number };

export function validateDhcpFilterCode(raw: string | number): DhcpFilterCodeResult {
  const num =
    typeof raw === "number"
      ? raw
      : /^\d{1,3}$/.test(raw.trim())
        ? Number(raw.trim())
        : Number.NaN;
  if (!Number.isInteger(num) || num < 0 || num > 255) {
    return { ok: false, reason: "range" };
  }
  if (PROTOCOL_RESERVED_DHCP_OPTIONS.has(num)) {
    return { ok: false, reason: "protocol_reserved", code: num };
  }
  if (SERVER_MANAGED_DHCP_OPTIONS.has(num)) {
    return { ok: false, reason: "server_managed", code: num };
  }
  return { ok: true, code: num };
}

function isAsciiWithinLimit(value: string): boolean {
  if (value.length > MAX_CUSTOM_OPTION_BYTES) return false;
  for (let i = 0; i < value.length; i++) {
    if (value.charCodeAt(i) > 0x7f) return false;
  }
  return true;
}

function isValidVendorExtensionsHex(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return true;
  if (trimmed.length % 2 !== 0) return false;
  if (trimmed.length / 2 > MAX_CUSTOM_OPTION_BYTES) return false;
  return /^[0-9a-fA-F]+$/.test(trimmed);
}

export function validateAdvancedDhcpFields(input: {
  tftpServer: string;
  bootfileName: string;
  vendorExtensions: string;
  filterOptions: readonly number[];
}): Partial<Record<"tftpServer" | "bootfileName" | "vendorExtensions" | "filterOptions", { reason: string; code?: number }>> {
  const errors: Partial<
    Record<"tftpServer" | "bootfileName" | "vendorExtensions" | "filterOptions", { reason: string; code?: number }>
  > = {};
  const tftp = input.tftpServer.trim();
  if (tftp && !isAsciiWithinLimit(tftp)) {
    errors.tftpServer = { reason: "customOptionAscii" };
  }
  const bootfile = input.bootfileName.trim();
  if (bootfile && !isAsciiWithinLimit(bootfile)) {
    errors.bootfileName = { reason: "customOptionAscii" };
  }
  const vendor = input.vendorExtensions.trim();
  if (vendor && !isValidVendorExtensionsHex(vendor)) {
    errors.vendorExtensions = { reason: "vendorHex" };
  }
  for (const code of input.filterOptions) {
    const res = validateDhcpFilterCode(code);
    if (!res.ok) {
      errors.filterOptions = {
        reason:
          res.reason === "protocol_reserved"
            ? "filterCodeReserved"
            : res.reason === "server_managed"
              ? "filterCodeServerManaged"
              : "filterCode",
        code: res.code,
      };
      break;
    }
  }
  return errors;
}

type PreservedDhcpOptionKind =
  | { kind: "ntp" }
  | { kind: "relay" }
  | { kind: "dnr" }
  | { kind: "unknown"; key: string };

export function classifyPreservedDhcpOption(
  opt: CustomDhcpOption | Record<string, unknown>,
): PreservedDhcpOptionKind {
  if ("NtpServers" in opt) return { kind: "ntp" };
  if ("RelayAgentInformation" in opt) return { kind: "relay" };
  if ("Dnr" in opt) return { kind: "dnr" };
  const key = Object.keys(opt)[0] ?? "unknown";
  return { kind: "unknown", key };
}
