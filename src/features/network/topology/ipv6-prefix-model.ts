import type { TopologyModel } from "../../../lib/domain/topology.ts";

const MAX_IPV6 = (1n << 128n) - 1n;
const HEXTET_RE = /^[0-9a-fA-F]{1,4}$/;
const PREFIX_LEN_RE = /^\d{1,3}$/;

export interface ParsedIpv6Prefix {
  raw: string;
  ip: string;
  network: bigint;
  prefixLen: number;
  mask: bigint;
  canonical: string;
}

export interface ObservedLanSubnet {
  networkId: string;
  lanName: string;
  ifaceName: string | null;
  cidr: string;
  prefixLen: number;
  exactSlotMatch: boolean;
}

export interface Ipv6PdSlotCell {
  index: number;
  row: number;
  col: number;
  hexId: string;
  cidr: string;
  network: bigint;
  status: "observed" | "unobserved";
  observedLans: ObservedLanSubnet[];
}

export type Ipv6PdLayoutKind = "grid-16x16" | "grid-4x4" | "single-64" | "summary";

export interface WanPdDelegationMatrix {
  wanLinkId: string;
  wanName: string;
  wanIfaceName: string;
  wanState: string;
  prefix: ParsedIpv6Prefix;
  layout: Ipv6PdLayoutKind;
  rows: number;
  cols: number;
  totalSlots64: bigint;
  slots: Ipv6PdSlotCell[];
  observedSubnets: ObservedLanSubnet[];
  observedSlotCount: number;
  unobservedSlotCount: number;
  expectedPdLen: number | null;
  meetsExpectedPdLen: boolean | null;
  preferredLifetime: number | null;
  validLifetime: number | null;
  lastUpdateTime: number | null;
}

export interface Ipv6PdMatrixReport {
  delegations: WanPdDelegationMatrix[];
  totalActiveDelegations: number;
  mismatchCount: number;
  observedLanSubnetCount: number;
  unmatchedLanSubnets: ObservedLanSubnet[];
  pendingWanNames: string[];
}

function ipv6PrefixMask(prefixLen: number): bigint {
  if (!Number.isInteger(prefixLen) || prefixLen < 0 || prefixLen > 128) {
    throw new RangeError(`Invalid IPv6 prefix length: ${prefixLen}`);
  }
  if (prefixLen === 0) return 0n;
  if (prefixLen === 128) return MAX_IPV6;
  return ((1n << BigInt(prefixLen)) - 1n) << BigInt(128 - prefixLen);
}

/**
 * Parses a standard textual IPv6 address into an exact unsigned 128-bit BigInt.
 * Rejects malformed syntax, multiple `::` compressions, zone IDs, or out-of-range groups.
 */
export function parseIpv6ToBigInt(raw: string): bigint | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.includes("%") || trimmed.includes(".") || trimmed.includes("/")) {
    return null;
  }

  const doubleColonParts = trimmed.split("::");
  if (doubleColonParts.length > 2) return null;

  let groups: string[];
  if (doubleColonParts.length === 2) {
    const leftRaw = doubleColonParts[0] ?? "";
    const rightRaw = doubleColonParts[1] ?? "";
    const left = leftRaw === "" ? [] : leftRaw.split(":");
    const right = rightRaw === "" ? [] : rightRaw.split(":");
    const missing = 8 - (left.length + right.length);
    if (missing < 1) return null;
    groups = [...left, ...Array<string>(missing).fill("0"), ...right];
  } else {
    groups = trimmed.split(":");
    if (groups.length !== 8) return null;
  }

  let value = 0n;
  for (const group of groups) {
    if (!HEXTEST(group)) return null;
    value = (value << 16n) | BigInt(Number.parseInt(group, 16));
  }
  return value;
}

function HEXTEST(segment: string): boolean {
  return HEXTET_RE.test(segment);
}

/**
 * Formats an unsigned 128-bit BigInt into canonical RFC 5952 compressed lowercase IPv6 text.
 */
export function formatBigIntToIpv6(addr: bigint): string {
  if (addr < 0n || addr > MAX_IPV6) {
    throw new RangeError("IPv6 BigInt value out of 128-bit range");
  }
  const groups: number[] = [];
  for (let i = 0; i < 8; i++) {
    const shift = BigInt((7 - i) * 16);
    groups.push(Number((addr >> shift) & 0xffffn));
  }

  // RFC 5952: compress the longest run of >= 2 consecutive zero hextets (leftmost wins ties).
  let bestStart = -1;
  let bestLen = 0;
  let curStart = -1;
  let curLen = 0;
  for (let i = 0; i < 8; i++) {
    if (groups[i] === 0) {
      if (curStart === -1) curStart = i;
      curLen++;
      if (curLen > bestLen) {
        bestStart = curStart;
        bestLen = curLen;
      }
    } else {
      curStart = -1;
      curLen = 0;
    }
  }

  if (bestLen < 2) {
    return groups.map((g) => g.toString(16)).join(":");
  }

  const head = groups.slice(0, bestStart).map((g) => g.toString(16)).join(":");
  const tail = groups.slice(bestStart + bestLen).map((g) => g.toString(16)).join(":");
  return `${head}::${tail}`;
}

export function parseIpv6Cidr(raw: string): ParsedIpv6Prefix | null {
  const trimmed = raw.trim();
  const slashIdx = trimmed.indexOf("/");
  if (slashIdx <= 0 || slashIdx !== trimmed.lastIndexOf("/")) return null;

  const ipPart = trimmed.slice(0, slashIdx);
  const lenPart = trimmed.slice(slashIdx + 1);
  if (!PREFIX_LEN_RE.test(lenPart)) return null;

  const prefixLen = Number.parseInt(lenPart, 10);
  if (!Number.isInteger(prefixLen) || prefixLen < 0 || prefixLen > 128) return null;

  const addr = parseIpv6ToBigInt(ipPart);
  if (addr === null) return null;

  const mask = ipv6PrefixMask(prefixLen);
  const network = addr & mask;
  const ip = formatBigIntToIpv6(network);
  return {
    raw: trimmed,
    ip,
    network,
    prefixLen,
    mask,
    canonical: `${ip}/${prefixLen}`,
  };
}

/**
 * Exact 128-bit BigInt prefix containment test: returns true iff `child` lies entirely inside `parent`.
 */
export function ipv6PrefixContains(
  parent: ParsedIpv6Prefix | string,
  child: ParsedIpv6Prefix | string,
): boolean {
  const p = typeof parent === "string" ? parseIpv6Cidr(parent) : parent;
  const c = typeof child === "string" ? parseIpv6Cidr(child) : child;
  if (!p || !c) return false;
  if (c.prefixLen < p.prefixLen) return false;
  return (c.network & p.mask) === p.network;
}

function overlapsSlot64(slotNetwork: bigint, lan: ParsedIpv6Prefix): boolean {
  const slotMask = ipv6PrefixMask(64);
  if (lan.prefixLen >= 64) {
    return (lan.network & slotMask) === slotNetwork;
  }
  return (slotNetwork & lan.mask) === lan.network;
}

function subnetHexId(index: number, layout: Ipv6PdLayoutKind): string {
  if (layout === "grid-16x16") return index.toString(16).toUpperCase().padStart(2, "0");
  return index.toString(16).toUpperCase();
}

export function buildIpv6PdMatrix(topology: TopologyModel): Ipv6PdMatrixReport {
  const lanObserved: { entry: ObservedLanSubnet; parsed: ParsedIpv6Prefix }[] = [];
  for (const node of topology.logical.nodes) {
    if (node.kind !== "lan-network") continue;
    for (const cidr of node.ipv6Prefixes) {
      const parsed = parseIpv6Cidr(cidr);
      if (!parsed) continue;
      lanObserved.push({
        parsed,
        entry: {
          networkId: node.networkId,
          lanName: node.name,
          ifaceName: node.ifaceName,
          cidr: parsed.canonical,
          prefixLen: parsed.prefixLen,
          exactSlotMatch: parsed.prefixLen === 64,
        },
      });
    }
  }

  const matchedLanSet = new Set<string>();
  const delegations: WanPdDelegationMatrix[] = [];
  const pendingWanNames: string[] = [];

  for (const node of topology.logical.nodes) {
    if (node.kind !== "wan-link") continue;
    const rawPrefix = node.pd?.actual_prefix
      ? `${node.pd.actual_prefix.prefix_ip}/${node.pd.actual_prefix.prefix_len}`
      : node.link.ipv6Prefix;

    if (!rawPrefix) {
      if (node.link.services.pd === "running" || node.link.services.pd === "unknown") {
        pendingWanNames.push(node.name);
      }
      continue;
    }

    const parsed = parseIpv6Cidr(rawPrefix);
    if (!parsed) continue;

    const layout: Ipv6PdLayoutKind =
      parsed.prefixLen === 56
        ? "grid-16x16"
        : parsed.prefixLen === 60
          ? "grid-4x4"
          : parsed.prefixLen === 64
            ? "single-64"
            : "summary";

    const rows = layout === "grid-16x16" ? 16 : layout === "grid-4x4" ? 4 : layout === "single-64" ? 1 : 0;
    const cols = rows;
    const totalSlots64 = parsed.prefixLen <= 64 ? 1n << BigInt(64 - parsed.prefixLen) : 0n;

    const observedSubnets: ObservedLanSubnet[] = [];
    for (const item of lanObserved) {
      if (ipv6PrefixContains(parsed, item.parsed)) {
        observedSubnets.push(item.entry);
        matchedLanSet.add(`${item.entry.networkId}:${item.entry.cidr}`);
      }
    }

    const slots: Ipv6PdSlotCell[] = [];
    let observedSlotCount = 0;
    if (rows > 0 && cols > 0) {
      const count = rows * cols;
      for (let i = 0; i < count; i++) {
        const slotNetwork = parsed.network + (BigInt(i) << 64n);
        const slotCidr = `${formatBigIntToIpv6(slotNetwork)}/64`;
        const observedLans: ObservedLanSubnet[] = [];
        for (const item of lanObserved) {
          if (overlapsSlot64(slotNetwork, item.parsed)) {
            observedLans.push({
              ...item.entry,
              exactSlotMatch: item.parsed.prefixLen === 64 && item.parsed.network === slotNetwork,
            });
            matchedLanSet.add(`${item.entry.networkId}:${item.entry.cidr}`);
          }
        }
        const status = observedLans.length > 0 ? "observed" : "unobserved";
        if (status === "observed") observedSlotCount++;
        slots.push({
          index: i,
          row: Math.floor(i / cols),
          col: i % cols,
          hexId: subnetHexId(i, layout),
          cidr: slotCidr,
          network: slotNetwork,
          status,
          observedLans,
        });
      }
    }

    const actual = node.pd?.actual_prefix ?? null;
    delegations.push({
      wanLinkId: node.link.id,
      wanName: node.name,
      wanIfaceName: node.link.ifaceName,
      wanState: node.state,
      prefix: parsed,
      layout,
      rows,
      cols,
      totalSlots64,
      slots,
      observedSubnets,
      observedSlotCount,
      unobservedSlotCount: slots.length - observedSlotCount,
      expectedPdLen: node.pd?.expected_pd_len ?? null,
      meetsExpectedPdLen: node.pd?.meets_expected_pd_len ?? null,
      preferredLifetime: actual?.preferred_lifetime ?? null,
      validLifetime: actual?.valid_lifetime ?? null,
      lastUpdateTime: actual?.last_update_time ?? null,
    });
  }

  const unmatchedLanSubnets = lanObserved
    .filter((item) => !matchedLanSet.has(`${item.entry.networkId}:${item.entry.cidr}`))
    .map((item) => item.entry);

  return {
    delegations,
    totalActiveDelegations: delegations.length,
    mismatchCount: delegations.filter((d) => d.meetsExpectedPdLen === false).length,
    observedLanSubnetCount: lanObserved.length,
    unmatchedLanSubnets,
    pendingWanNames,
  };
}
