/**
 * Pure domain/UI model for the `/network/security` exposure workbench:
 * - Contiguous IPv4 port range collapsing with equal or shifted +1 LAN offsets
 * - Protocol & WAN/target resolution (enrolled devices, overview WAN links, raw IPs, Router Local)
 * - Exposure stage KPIs & IPv6 `mode === "all"` wide-open exposure alerts
 * - Internal target reverse-filtering strip & unified search/tab filtering
 * - CIDR and GeoIP source parsing helpers
 */

import type { buildSecurityBundle } from "../../../lib/domain/security.ts";
import type { EnrolledDeviceIcon } from "../../../lib/domain/devices.ts";

type SecurityBundleView = ReturnType<typeof buildSecurityBundle>;
type SecurityBlacklistRow = SecurityBundleView["blacklists"][number];
type SecurityNatV4Row = SecurityBundleView["nat4"][number];
type SecurityNatV6Row = SecurityBundleView["nat6"][number];

export type SecurityTabId = "all" | "nat4" | "nat6" | "blacklist";

export const SECURITY_TABS: readonly SecurityTabId[] = [
  "all",
  "nat4",
  "nat6",
  "blacklist",
] as const;

export interface SecurityWanRef {
  id: string;
  name: string;
  ifaceName: string;
  ipv4?: string | null;
  ipv6Prefix?: string | null;
}

export interface SecurityDeviceRef {
  deviceId: string;
  name: string;
  ipv4: string | null;
  ipv6: readonly string[];
  online: boolean;
  icon?: EnrolledDeviceIcon | null;
}

export interface SecurityContextIndex {
  wanById: ReadonlyMap<string, SecurityWanRef>;
  deviceById: ReadonlyMap<string, SecurityDeviceRef>;
  uniqueDeviceByIpv4: ReadonlyMap<string, SecurityDeviceRef>;
  uniqueDeviceByIpv6: ReadonlyMap<string, SecurityDeviceRef>;
}

interface CollapsedNatV4Span {
  wanStart: number;
  wanEnd: number;
  lanStart: number;
  lanEnd: number;
  count: number;
  translated: boolean;
  wanLabel: string;
  lanLabel: string;
  pairLabel: string;
}

export function replaceNatV4Pair(
  pairs: readonly { wan_port: number; lan_port: number }[],
  editingWanPort: number | null,
  pair: { wan_port: number; lan_port: number },
) {
  if (pairs.some(({ wan_port }) => wan_port === pair.wan_port && wan_port !== editingWanPort)) return null;
  return [...pairs.filter(({ wan_port }) => wan_port !== editingWanPort), pair]
    .sort((a, b) => a.wan_port - b.wan_port);
}

export function filterNatV4Spans(spans: readonly CollapsedNatV4Span[], query: string) {
  const needle = query.trim();
  if (!needle) return spans;
  if (!/^\d+$/.test(needle)) return spans.filter(({ pairLabel }) => pairLabel.includes(needle));
  const port = Number(needle);
  return spans.filter(({ wanStart, wanEnd, lanStart, lanEnd }) =>
    (port >= wanStart && port <= wanEnd) || (port >= lanStart && port <= lanEnd),
  );
}

interface ProtocolSummary {
  tcp: boolean;
  udp: boolean;
  kind: "both" | "tcp" | "udp" | "none";
}

export type ResolvedTargetKind = "local" | "device" | "ipv4" | "ipv6" | "unbound";

export interface ResolvedTargetRef {
  key: string;
  kind: ResolvedTargetKind;
  label: string | null;
  address: string | null;
  deviceId: string | null;
  deviceIcon: EnrolledDeviceIcon | null;
  online: boolean | null;
  unresolvedDeviceId: string | null;
}

interface ExposedTargetPill {
  key: string;
  kind: Exclude<ResolvedTargetKind, "unbound">;
  label: string | null;
  address: string | null;
  deviceId: string | null;
  deviceIcon: EnrolledDeviceIcon | null;
  online: boolean | null;
  v4RuleIds: readonly string[];
  v6RuleIds: readonly string[];
  activeV4Count: number;
  activeV6Count: number;
  totalRuleCount: number;
  activeRuleCount: number;
  hasV6AllPorts: boolean;
  hasActiveV6AllPorts: boolean;
}

interface ExposureStageSummary {
  activeNatV4Rules: number;
  totalNatV4Rules: number;
  exposedNatV4PortCount: number;
  activeNatV6Rules: number;
  totalNatV6Rules: number;
  exposedNatV6PortCount: number;
  activeV6AllPortsCount: number;
  totalV6AllPortsCount: number;
  activeBlacklistRules: number;
  totalBlacklistRules: number;
  activeCidrCount: number;
  activeGeoCount: number;
  totalActiveBlockEntries: number;
  exposedTargets: readonly ExposedTargetPill[];
}

interface SecurityFilterInput {
  tab: SecurityTabId;
  search: string;
  targetKey: string | null;
}

interface FilteredSecurityView {
  nat4: readonly SecurityNatV4Row[];
  nat6: readonly SecurityNatV6Row[];
  blacklists: readonly SecurityBlacklistRow[];
  totalMatched: number;
}

const NATURAL_COLLATOR = new Intl.Collator("en", { numeric: true, sensitivity: "base" });

/**
 * Collapses contiguous IPv4 static NAT port pairs whose `wan_port` AND `lan_port`
 * both increment by +1 identically. Non-contiguous WAN ports or shifted LAN offsets
 * remain distinct spans.
 */
export function collapseNatV4Pairs(
  pairs: readonly { wan_port: number; lan_port: number }[],
): CollapsedNatV4Span[] {
  if (pairs.length === 0) return [];

  const sorted = [...pairs].sort(
    (a, b) => a.wan_port - b.wan_port || a.lan_port - b.lan_port,
  );

  const spans: CollapsedNatV4Span[] = [];
  let wanStart = sorted[0]!.wan_port;
  let wanEnd = wanStart;
  let lanStart = sorted[0]!.lan_port;
  let lanEnd = lanStart;

  const pushSpan = () => {
    const count = wanEnd - wanStart + 1;
    const translated = wanStart !== lanStart;
    const wanLabel = wanStart === wanEnd ? `${wanStart}` : `${wanStart}-${wanEnd}`;
    const lanLabel = lanStart === lanEnd ? `${lanStart}` : `${lanStart}-${lanEnd}`;
    const pairLabel = translated ? `${wanLabel} -> ${lanLabel}` : wanLabel;
    spans.push({
      wanStart,
      wanEnd,
      lanStart,
      lanEnd,
      count,
      translated,
      wanLabel,
      lanLabel,
      pairLabel,
    });
  };

  for (let i = 1; i < sorted.length; i++) {
    const curr = sorted[i]!;
    if (curr.wan_port === wanEnd + 1 && curr.lan_port === lanEnd + 1) {
      wanEnd = curr.wan_port;
      lanEnd = curr.lan_port;
    } else {
      pushSpan();
      wanStart = curr.wan_port;
      wanEnd = curr.wan_port;
      lanStart = curr.lan_port;
      lanEnd = curr.lan_port;
    }
  }
  pushSpan();
  return spans;
}

export function summarizeProtocols(l4Protocols: readonly number[]): ProtocolSummary {
  const tcp = l4Protocols.includes(6);
  const udp = l4Protocols.includes(17);
  const kind = tcp && udp ? "both" : tcp ? "tcp" : udp ? "udp" : "none";
  return { tcp, udp, kind };
}

export function buildSecurityContextIndex(
  wanLinks: readonly SecurityWanRef[],
  devices: readonly SecurityDeviceRef[],
): SecurityContextIndex {
  const wanById = new Map<string, SecurityWanRef>();
  for (const wan of wanLinks) {
    if (wan.id) wanById.set(wan.id.toLowerCase(), wan);
  }

  const deviceById = new Map<string, SecurityDeviceRef>();
  const ipv4Candidates = new Map<string, SecurityDeviceRef | null>();
  const ipv6Candidates = new Map<string, SecurityDeviceRef | null>();

  for (const device of devices) {
    if (!device.deviceId) continue;
    deviceById.set(device.deviceId.toLowerCase(), device);
    if (device.ipv4) {
      const ip = device.ipv4.trim().toLowerCase();
      ipv4Candidates.set(ip, ipv4Candidates.has(ip) ? null : device);
    }
    for (const rawV6 of device.ipv6) {
      const ip = rawV6.trim().toLowerCase();
      if (!ip || ip.startsWith("fe80:")) continue;
      ipv6Candidates.set(ip, ipv6Candidates.has(ip) ? null : device);
    }
  }

  const uniqueDeviceByIpv4 = new Map<string, SecurityDeviceRef>();
  for (const [ip, dev] of ipv4Candidates) {
    if (dev) uniqueDeviceByIpv4.set(ip, dev);
  }
  const uniqueDeviceByIpv6 = new Map<string, SecurityDeviceRef>();
  for (const [ip, dev] of ipv6Candidates) {
    if (dev) uniqueDeviceByIpv6.set(ip, dev);
  }

  return { wanById, deviceById, uniqueDeviceByIpv4, uniqueDeviceByIpv6 };
}

export function resolveWanLink(
  wanLinkId: string | null | undefined,
  context: SecurityContextIndex,
): SecurityWanRef | null {
  if (!wanLinkId) return null;
  return context.wanById.get(wanLinkId.toLowerCase()) ?? null;
}

export function resolveNatV4Target(
  target: SecurityNatV4Row["config"]["lan_target"],
  context: SecurityContextIndex,
): ResolvedTargetRef {
  if (!target) {
    return {
      key: "unbound",
      kind: "unbound",
      label: null,
      address: null,
      deviceId: null,
      deviceIcon: null,
      online: null,
      unresolvedDeviceId: null,
    };
  }
  if (target.t === "local") {
    return {
      key: "local",
      kind: "local",
      label: null,
      address: null,
      deviceId: null,
      deviceIcon: null,
      online: true,
      unresolvedDeviceId: null,
    };
  }
  if (target.t === "device") {
    const dev = context.deviceById.get(target.device_id.toLowerCase()) ?? null;
    const key = `device:${target.device_id.toLowerCase()}`;
    return {
      key,
      kind: "device",
      label: dev?.name ?? null,
      address: dev?.ipv4 ?? null,
      deviceId: target.device_id,
      deviceIcon: dev?.icon ?? null,
      online: dev ? dev.online : null,
      unresolvedDeviceId: dev ? null : target.device_id,
    };
  }
  // t === "address": link to enrolled device if unambiguously matched by IPv4, else raw IPv4
  const normalizedIp = target.ipv4.trim().toLowerCase();
  const matchedDevice = context.uniqueDeviceByIpv4.get(normalizedIp) ?? null;
  if (matchedDevice) {
    return {
      key: `device:${matchedDevice.deviceId.toLowerCase()}`,
      kind: "device",
      label: matchedDevice.name,
      address: target.ipv4,
      deviceId: matchedDevice.deviceId,
      deviceIcon: matchedDevice.icon ?? null,
      online: matchedDevice.online,
      unresolvedDeviceId: null,
    };
  }
  return {
    key: `ipv4:${normalizedIp}`,
    kind: "ipv4",
    label: target.ipv4,
    address: target.ipv4,
    deviceId: null,
    deviceIcon: null,
    online: null,
    unresolvedDeviceId: null,
  };
}

export function resolveNatV6Targets(
  target: SecurityNatV6Row["config"]["lan_target"],
  context: SecurityContextIndex,
): ResolvedTargetRef[] {
  if (!target) {
    return [
      {
        key: "unbound",
        kind: "unbound",
        label: null,
        address: null,
        deviceId: null,
        deviceIcon: null,
        online: null,
        unresolvedDeviceId: null,
      },
    ];
  }
  if (target.t === "local") {
    return [
      {
        key: "local",
        kind: "local",
        label: null,
        address: null,
        deviceId: null,
        deviceIcon: null,
        online: true,
        unresolvedDeviceId: null,
      },
    ];
  }
  if (target.t === "device") {
    const ids = target.device_ids ?? [];
    if (ids.length === 0) {
      return [
        {
          key: "unbound",
          kind: "unbound",
          label: null,
          address: null,
          deviceId: null,
          deviceIcon: null,
          online: null,
          unresolvedDeviceId: null,
        },
      ];
    }
    return ids.map((deviceId) => {
      const dev = context.deviceById.get(deviceId.toLowerCase()) ?? null;
      const primaryV6 = dev?.ipv6.find((ip) => !ip.toLowerCase().startsWith("fe80:")) ?? dev?.ipv6[0] ?? null;
      return {
        key: `device:${deviceId.toLowerCase()}`,
        kind: "device",
        label: dev?.name ?? null,
        address: primaryV6 ?? dev?.ipv4 ?? null,
        deviceId,
        deviceIcon: dev?.icon ?? null,
        online: dev ? dev.online : null,
        unresolvedDeviceId: dev ? null : deviceId,
      };
    });
  }
  const normalizedIp = target.ipv6.trim().toLowerCase();
  const matchedDevice = context.uniqueDeviceByIpv6.get(normalizedIp) ?? null;
  if (matchedDevice) {
    return [
      {
        key: `device:${matchedDevice.deviceId.toLowerCase()}`,
        kind: "device",
        label: matchedDevice.name,
        address: target.ipv6,
        deviceId: matchedDevice.deviceId,
        deviceIcon: matchedDevice.icon ?? null,
        online: matchedDevice.online,
        unresolvedDeviceId: null,
      },
    ];
  }
  return [
    {
      key: `ipv6:${normalizedIp}`,
      kind: "ipv6",
      label: target.ipv6,
      address: target.ipv6,
      deviceId: null,
      deviceIcon: null,
      online: null,
      unresolvedDeviceId: null,
    },
  ];
}

export function buildExposureStageSummary(
  bundle: SecurityBundleView,
  context: SecurityContextIndex,
): ExposureStageSummary {
  let activeNatV4Rules = 0;
  let exposedNatV4PortCount = 0;
  let activeNatV6Rules = 0;
  let exposedNatV6PortCount = 0;
  let activeV6AllPortsCount = 0;
  let totalV6AllPortsCount = 0;
  let activeBlacklistRules = 0;
  let activeCidrCount = 0;
  let activeGeoCount = 0;

  interface TargetAccumulator {
    key: string;
    kind: Exclude<ResolvedTargetKind, "unbound">;
    label: string | null;
    address: string | null;
    deviceId: string | null;
    deviceIcon: EnrolledDeviceIcon | null;
    online: boolean | null;
    v4RuleIds: Set<string>;
    v6RuleIds: Set<string>;
    activeV4Count: number;
    activeV6Count: number;
    hasV6AllPorts: boolean;
    hasActiveV6AllPorts: boolean;
  }

  const targetMap = new Map<string, TargetAccumulator>();

  const ensureTarget = (ref: ResolvedTargetRef): TargetAccumulator | null => {
    if (ref.kind === "unbound") return null;
    let acc = targetMap.get(ref.key);
    if (!acc) {
      acc = {
        key: ref.key,
        kind: ref.kind,
        label: ref.label,
        address: ref.address,
        deviceId: ref.deviceId,
        deviceIcon: ref.deviceIcon,
        online: ref.online,
        v4RuleIds: new Set<string>(),
        v6RuleIds: new Set<string>(),
        activeV4Count: 0,
        activeV6Count: 0,
        hasV6AllPorts: false,
        hasActiveV6AllPorts: false,
      };
      targetMap.set(ref.key, acc);
    } else {
      if (!acc.label && ref.label) acc.label = ref.label;
      if (!acc.address && ref.address) acc.address = ref.address;
      if (!acc.deviceIcon && ref.deviceIcon) acc.deviceIcon = ref.deviceIcon;
      if (acc.online === null && ref.online !== null) acc.online = ref.online;
    }
    return acc;
  };

  for (const row of bundle.nat4) {
    const id = row.config.id ?? `v4:${row.config.remark}`;
    const enabled = row.config.enable;
    if (enabled) {
      activeNatV4Rules += 1;
      exposedNatV4PortCount += row.pairs.length;
    }
    const ref = resolveNatV4Target(row.config.lan_target, context);
    const acc = ensureTarget(ref);
    if (acc) {
      acc.v4RuleIds.add(id);
      if (enabled) acc.activeV4Count += 1;
    }
  }

  for (const row of bundle.nat6) {
    const id = row.config.id ?? `v6:${row.config.remark}`;
    const enabled = row.config.enable;
    const isAllPorts = row.ports === "all";
    if (isAllPorts) totalV6AllPortsCount += 1;
    if (enabled) {
      activeNatV6Rules += 1;
      if (isAllPorts) {
        activeV6AllPortsCount += 1;
      } else {
        exposedNatV6PortCount += row.ports.length;
      }
    }
    const refs = resolveNatV6Targets(row.config.lan_target, context);
    const seenKeys = new Set<string>();
    for (const ref of refs) {
      if (seenKeys.has(ref.key)) continue;
      seenKeys.add(ref.key);
      const acc = ensureTarget(ref);
      if (acc) {
        acc.v6RuleIds.add(id);
        if (isAllPorts) acc.hasV6AllPorts = true;
        if (enabled) {
          acc.activeV6Count += 1;
          if (isAllPorts) acc.hasActiveV6AllPorts = true;
        }
      }
    }
  }

  for (const row of bundle.blacklists) {
    if (row.config.enable) {
      activeBlacklistRules += 1;
      activeCidrCount += row.networks.length;
      activeGeoCount += row.geo.length;
    }
  }

  const exposedTargets: ExposedTargetPill[] = [...targetMap.values()]
    .map((acc) => ({
      key: acc.key,
      kind: acc.kind,
      label: acc.label,
      address: acc.address,
      deviceId: acc.deviceId,
      deviceIcon: acc.deviceIcon,
      online: acc.online,
      v4RuleIds: [...acc.v4RuleIds],
      v6RuleIds: [...acc.v6RuleIds],
      activeV4Count: acc.activeV4Count,
      activeV6Count: acc.activeV6Count,
      totalRuleCount: acc.v4RuleIds.size + acc.v6RuleIds.size,
      activeRuleCount: acc.activeV4Count + acc.activeV6Count,
      hasV6AllPorts: acc.hasV6AllPorts,
      hasActiveV6AllPorts: acc.hasActiveV6AllPorts,
    }))
    .sort((a, b) => {
      if (a.hasActiveV6AllPorts !== b.hasActiveV6AllPorts) {
        return a.hasActiveV6AllPorts ? -1 : 1;
      }
      if (b.activeRuleCount !== a.activeRuleCount) {
        return b.activeRuleCount - a.activeRuleCount;
      }
      if (b.totalRuleCount !== a.totalRuleCount) {
        return b.totalRuleCount - a.totalRuleCount;
      }
      const aName = a.label ?? a.address ?? a.key;
      const bName = b.label ?? b.address ?? b.key;
      return NATURAL_COLLATOR.compare(aName, bName);
    });

  return {
    activeNatV4Rules,
    totalNatV4Rules: bundle.nat4.length,
    exposedNatV4PortCount,
    activeNatV6Rules,
    totalNatV6Rules: bundle.nat6.length,
    exposedNatV6PortCount,
    activeV6AllPortsCount,
    totalV6AllPortsCount,
    activeBlacklistRules,
    totalBlacklistRules: bundle.blacklists.length,
    activeCidrCount,
    activeGeoCount,
    totalActiveBlockEntries: activeCidrCount + activeGeoCount,
    exposedTargets,
  };
}

function matchesSearchTokens(haystack: string, tokens: readonly string[]): boolean {
  if (tokens.length === 0) return true;
  const lower = haystack.toLowerCase();
  return tokens.every((token) => lower.includes(token));
}

export function filterSecurityBundle(
  bundle: SecurityBundleView,
  context: SecurityContextIndex,
  filter: SecurityFilterInput,
): FilteredSecurityView {
  const tokens = filter.search
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
  const targetKey = filter.targetKey;

  const includeV4 = filter.tab === "all" || filter.tab === "nat4";
  const includeV6 = filter.tab === "all" || filter.tab === "nat6";
  // Blacklists are global inbound filters; hide them when reverse-filtering by a specific internal host.
  const includeBlacklist =
    (filter.tab === "all" && !targetKey) || filter.tab === "blacklist";

  const nat4 = includeV4
    ? bundle.nat4.filter((row) => {
        const target = resolveNatV4Target(row.config.lan_target, context);
        if (targetKey && target.key !== targetKey) return false;
        if (tokens.length === 0) return true;
        const wan = resolveWanLink(row.wanLinkId, context);
        const spans = collapseNatV4Pairs(row.pairs);
        const proto = summarizeProtocols(row.config.l4_protocols);
        const haystack = [
          row.config.remark,
          row.config.name ?? "",
          wan?.name ?? "",
          wan?.ifaceName ?? "",
          wan?.ipv4 ?? "",
          wan?.ipv6Prefix ?? "",
          row.wanLinkId ?? "all wan",
          target.label ?? "",
          target.address ?? "",
          target.kind === "local" ? "local router 本机" : "",
          proto.tcp ? "tcp" : "",
          proto.udp ? "udp" : "",
          ...row.pairs.flatMap((p) => [String(p.wan_port), String(p.lan_port)]),
          ...spans.map((s) => s.pairLabel),
        ].join(" ");
        return matchesSearchTokens(haystack, tokens);
      })
    : [];

  const nat6 = includeV6
    ? bundle.nat6.filter((row) => {
        const targets = resolveNatV6Targets(row.config.lan_target, context);
        if (targetKey && !targets.some((t) => t.key === targetKey)) return false;
        if (tokens.length === 0) return true;
        const wan = resolveWanLink(row.wanLinkId, context);
        const proto = summarizeProtocols(row.config.l4_protocols);
        const haystack = [
          row.config.remark,
          row.config.name ?? "",
          wan?.name ?? "",
          wan?.ifaceName ?? "",
          wan?.ipv4 ?? "",
          wan?.ipv6Prefix ?? "",
          row.wanLinkId ?? "all wan",
          ...targets.flatMap((t) => [
            t.label ?? "",
            t.address ?? "",
            t.kind === "local" ? "local router 本机" : "",
          ]),
          proto.tcp ? "tcp" : "",
          proto.udp ? "udp" : "",
          row.ports === "all" ? "all ports 全端口" : row.ports.map(String).join(" "),
        ].join(" ");
        const lowerHaystack = haystack.toLowerCase();
        return tokens.every((token) => {
          if (lowerHaystack.includes(token)) return true;
          if (row.ports === "all" && /^\d{1,5}$/.test(token)) {
            const port = Number(token);
            return port >= 1 && port <= 65535;
          }
          return false;
        });
      })
    : [];

  const blacklists = includeBlacklist
    ? bundle.blacklists.filter((row) => {
        if (tokens.length === 0) return true;
        const haystack = [
          row.config.remark,
          row.config.name ?? "",
          ...row.networks,
          ...row.geo.flatMap((g) => [g.name, g.key, `${g.name}:${g.key}`, g.attribute_key ?? ""]),
        ].join(" ");
        return matchesSearchTokens(haystack, tokens);
      })
    : [];

  return {
    nat4,
    nat6,
    blacklists,
    totalMatched: nat4.length + nat6.length + blacklists.length,
  };
}

export type SecurityProtocolFilter = "all" | "tcp" | "udp" | "both";
export type SecurityStatusFilter = "all" | "enabled" | "disabled";
export type SecurityPortFilter = "all" | "web" | "remote" | "risk" | "custom";

export const protocolFilters = ["all", "tcp", "udp", "both"] as const;
export const statusFilters = ["all", "enabled", "disabled"] as const;
export const portFilters = ["web", "remote", "risk", "custom"] as const;

export type SecurityRule =
  | { kind: "nat4"; entry: SecurityNatV4Row; targets: ResolvedTargetRef[] }
  | { kind: "nat6"; entry: SecurityNatV6Row; targets: ResolvedTargetRef[] }
  | { kind: "blacklist"; entry: SecurityBlacklistRow; targets: [] };

export function securityRules(view: FilteredSecurityView, context: SecurityContextIndex): SecurityRule[] {
  return [
    ...view.nat4.map((entry) => ({ kind: "nat4" as const, entry, targets: [resolveNatV4Target(entry.config.lan_target, context)] })),
    ...view.nat6.map((entry) => ({ kind: "nat6" as const, entry, targets: resolveNatV6Targets(entry.config.lan_target, context) })),
    ...view.blacklists.map((entry) => ({ kind: "blacklist" as const, entry, targets: [] as [] })),
  ];
}

const webPorts = new Set([80, 443]);
const remotePorts = new Set([22, 3389]);

export function facetSecurityRules(rules: readonly SecurityRule[], filter: {
  protocol: SecurityProtocolFilter;
  status: SecurityStatusFilter;
  port: SecurityPortFilter;
}) {
  const protocols = { all: 0, tcp: 0, udp: 0, both: 0 };
  const statuses = { all: 0, enabled: 0, disabled: 0 };
  const ports = { web: 0, remote: 0, risk: 0, custom: 0 };
  const rows: SecurityRule[] = [];

  for (const rule of rules) {
    const enabled = rule.entry.config.enable;
    const status = enabled ? "enabled" : "disabled";
    const protocol = rule.kind === "blacklist" ? "none" : summarizeProtocols(rule.entry.config.l4_protocols).kind;
    const allPorts = rule.kind === "nat6" && rule.entry.ports === "all";
    const portNumbers = rule.kind === "nat4" ? rule.entry.pairs.flatMap(({ wan_port, lan_port }) => [wan_port, lan_port])
      : rule.kind === "nat6" && rule.entry.ports !== "all" ? rule.entry.ports : [];
    const categories = {
      web: portNumbers.some((port) => webPorts.has(port)),
      remote: portNumbers.some((port) => remotePorts.has(port)),
      risk: allPorts,
      custom: portNumbers.some((port) => !webPorts.has(port) && !remotePorts.has(port)),
    };
    const matchesProtocol = filter.protocol === "all" || filter.protocol === protocol;
    const matchesStatus = filter.status === "all" || filter.status === status;
    const matchesPort = filter.port === "all" || categories[filter.port];

    if (matchesStatus && matchesPort) {
      protocols.all += 1;
      if (protocol !== "none") protocols[protocol] += 1;
    }
    if (matchesProtocol && matchesPort) {
      statuses.all += 1;
      statuses[status] += 1;
    }
    if (matchesProtocol && matchesStatus) {
      for (const key of portFilters) {
        if (categories[key]) ports[key] += 1;
      }
    }
    if (matchesProtocol && matchesStatus && matchesPort) rows.push(rule);
  }
  return { rows, protocols, statuses, ports };
}

export function groupSecurityRules(rules: readonly SecurityRule[], targetKey: string | null) {
  const groups = new Map<string, { key: string; target: ResolvedTargetRef | null; rows: SecurityRule[] }>();

  function add(key: string, target: ResolvedTargetRef | null, rule: SecurityRule) {
    const group = groups.get(key);
    if (!group) groups.set(key, { key, target, rows: [rule] });
    else {
      // The IPv4 rows arrive first. Fill in the address when only the IPv6 row has one.
      if (!group.target?.address && target?.address) group.target = target;
      group.rows.push(rule);
    }
  }

  for (const rule of rules) {
    if (rule.kind === "blacklist") {
      add("blacklist", null, rule);
      continue;
    }
    const uniqueTargets = new Map(rule.targets.map((target) => [target.key, target]));
    for (const target of uniqueTargets.values()) {
      if (!targetKey || target.key === targetKey) add(target.key, target, rule);
    }
  }

  const order = { device: 0, local: 1, ipv4: 2, ipv6: 2, unbound: 3, blacklist: 4 };
  return [...groups.values()].sort((a, b) =>
    order[a.target?.kind ?? "blacklist"] - order[b.target?.kind ?? "blacklist"] ||
    b.rows.length - a.rows.length ||
    NATURAL_COLLATOR.compare(a.target?.label ?? a.target?.address ?? a.key, b.target?.label ?? b.target?.address ?? b.key),
  );
}

/** Compact contiguous IPv6 ports into display ranges without changing the rule. */
export function collapseIpv6Ports(ports: readonly number[]) {
  const ranges: { first: number; last: number }[] = [];
  for (const port of [...new Set(ports)].sort((a, b) => a - b)) {
    const previous = ranges.at(-1);
    if (previous && previous.last + 1 === port) previous.last = port;
    else ranges.push({ first: port, last: port });
  }
  return ranges.map(({ first, last }) => first === last ? String(first) : `${first}-${last}`);
}

/**
 * Parses a CIDR string (`ip/prefix`, IPv4 `/0-32` or IPv6 `/0-128`) into a typed IP network entry.
 */
export function parseCidrInput(raw: string): { ip: string; prefix: number } | null {
  const trimmed = raw.trim();
  const slashIdx = trimmed.indexOf("/");
  if (slashIdx <= 0 || slashIdx !== trimmed.lastIndexOf("/")) return null;
  const ip = trimmed.slice(0, slashIdx).trim();
  const prefixRaw = trimmed.slice(slashIdx + 1).trim();
  if (!/^\d{1,3}$/.test(prefixRaw)) return null;
  const prefix = Number(prefixRaw);
  const isV6 = ip.includes(":");
  const maxPrefix = isV6 ? 128 : 32;
  if (!Number.isInteger(prefix) || prefix < 0 || prefix > maxPrefix) return null;
  if (!isV6) {
    const octets = ip.split(".");
    if (octets.length !== 4) return null;
    for (const part of octets) {
      if (!/^\d{1,3}$/.test(part)) return null;
      const num = Number(part);
      if (num < 0 || num > 255) return null;
    }
  } else {
    if (!/^[0-9a-fA-F:]+$/.test(ip) || ip.includes(":::")) return null;
  }
  return { ip, prefix };
}

/**
 * Parses a GeoIP shorthand (`name:key`) into `{ name, key }`.
 */
export function parseGeoKeyInput(raw: string): { name: string; key: string } | null {
  const trimmed = raw.trim();
  const colonIdx = trimmed.indexOf(":");
  if (colonIdx <= 0) return null;
  const name = trimmed.slice(0, colonIdx).trim();
  const key = trimmed.slice(colonIdx + 1).trim();
  if (!name || !key) return null;
  return { name, key };
}

export function isUnspecifiedIpv6(ip: string): boolean {
  const trimmed = ip.trim();
  return trimmed.length > 0 && /^[0:.]+$/.test(trimmed) && trimmed.includes(":");
}

export function extractValidationIssues(error: unknown): string[] {
  if (!error || typeof error !== "object") return [];
  const { issues, errorId } = error as { issues?: unknown; errorId?: unknown };
  if (Array.isArray(issues)) return issues.filter((item): item is string => typeof item === "string");
  return typeof errorId === "string" ? [errorId] : [];
}
