/**
 * Pure tokenized search matchers, natural comparators, live hysteresis metric,
 * autocomplete suggestion builder, and deep-link matching for `/devices`.
 */

import {
  compareNaturalName,
  ipv4ToSortableNumber,
  matchesIp,
  matchesMac,
  matchesText,
  type SortComparator,
} from "../../lib/domain/collection/index.ts";
import type { DeviceIpSourceKind, DeviceRowView } from "./devices-model.ts";

const NATURAL_COLLATOR = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

function matchesDeviceStatusNeedle(
  row: DeviceRowView,
  needle: string,
  statusLabels?: Readonly<Record<string, string>>,
): boolean {
  const clean = needle.trim().toLowerCase();
  if (!clean) return true;

  const canonical: Record<string, boolean> = {
    online: row.online,
    offline: !row.online,
    registered: row.bound,
    bound: row.bound,
    unregistered: !row.bound,
    unbound: !row.bound,
    static: row.hasStaticIp,
    pinned: row.hasStaticIp,
    unnamed: row.identityKind === "unnamed",
    mismatch: row.identityKind === "registered-mismatch",
  };

  // Resolve exact canonical status tokens first so `status:registered` never fuzzy-matches "Unregistered".
  if (Object.hasOwn(canonical, clean)) {
    return canonical[clean]!;
  }

  // Next, exact localized label match (e.g. `status:已登记` or `status:Registered`).
  if (statusLabels) {
    let matchedExactLabel = false;
    for (const [key, label] of Object.entries(statusLabels)) {
      if (label.trim().toLowerCase() === clean && Object.hasOwn(canonical, key)) {
        matchedExactLabel = true;
        if (canonical[key]) return true;
      }
    }
    if (matchedExactLabel) return false;
  }

  // Fallback for partial prefixes typed mid-query (prefix match only, never mid-word substring).
  for (const [key, active] of Object.entries(canonical)) {
    if (!active) continue;
    if (key.startsWith(clean)) return true;
    const label = statusLabels?.[key]?.trim().toLowerCase();
    if (label && label.startsWith(clean)) return true;
  }
  return false;
}

export function matchesDeviceToken(
  row: DeviceRowView,
  tokenKey: string,
  needle: string,
  labels?: {
    sourceLabels?: Readonly<Record<DeviceIpSourceKind, string>>;
    statusLabels?: Readonly<Record<string, string>>;
    unassignedIfaceLabel?: string;
  },
): boolean {
  const clean = needle.trim();
  if (!clean) return true;
  switch (tokenKey) {
    case "iface": {
      const label = row.interfaceLabel ?? labels?.unassignedIfaceLabel ?? "";
      return (
        matchesText(row.ifaceName, clean)
        || matchesText(row.lanName, clean)
        || matchesText(label, clean)
        || row.interfaceKey.toLowerCase() === clean.toLowerCase()
      );
    }
    case "source": {
      const sourceLabel = labels?.sourceLabels?.[row.ipSource];
      return (
        row.ipSource === clean.toLowerCase()
        || (sourceLabel ? matchesText(sourceLabel, clean) : false)
      );
    }
    case "tag":
      return row.record.tags.some(
        (tag) => tag.id.toLowerCase() === clean.toLowerCase() || matchesText(tag.name, clean),
      );
    case "status":
      return matchesDeviceStatusNeedle(row, clean, labels?.statusLabels);
    case "ip":
      return (
        matchesIp(row.ipv4, clean)
        || matchesIp(row.record.binding?.ipv4, clean)
        || matchesIp(row.record.binding?.ipv6, clean)
        || row.ipv6Addrs.some((addr) => matchesIp(addr.ip, clean))
      );
    case "mac":
      return matchesMac(row.mac, clean);
    default:
      return true;
  }
}

export function createDeviceComparators(
  unnamedLabel: string,
): Record<string, SortComparator<DeviceRowView>> {
  const sourceRank: Record<DeviceIpSourceKind, number> = {
    static: 0,
    lease: 1,
    arp: 2,
    none: 3,
  };

  return {
    device: (a, b) =>
      compareNaturalName(
        {
          name: a.identityKind === "unnamed" ? (a.ipv4 ?? unnamedLabel) : a.primaryName,
          isUnnamed: a.identityKind === "unnamed",
          ip: a.ipv4,
        },
        {
          name: b.identityKind === "unnamed" ? (b.ipv4 ?? unnamedLabel) : b.primaryName,
          isUnnamed: b.identityKind === "unnamed",
          ip: b.ipv4,
        },
      ),
    ipv4: (a, b) => {
      const aNum = a.ipv4 ? ipv4ToSortableNumber(a.ipv4) : null;
      const bNum = b.ipv4 ? ipv4ToSortableNumber(b.ipv4) : null;
      if (aNum !== null && bNum !== null && aNum !== bNum) return aNum - bNum;
      if (aNum !== null && bNum === null) return -1;
      if (aNum === null && bNum !== null) return 1;
      const aV6 = a.ipv6Addrs[0]?.ip ?? "";
      const bV6 = b.ipv6Addrs[0]?.ip ?? "";
      if (aV6 !== bV6) {
        if (!aV6) return 1;
        if (!bV6) return -1;
        return NATURAL_COLLATOR.compare(aV6, bV6);
      }
      return sourceRank[a.ipSource] - sourceRank[b.ipSource];
    },
    iface: (a, b) => {
      if (!a.interfaceLabel && !b.interfaceLabel) return 0;
      if (!a.interfaceLabel) return 1;
      if (!b.interfaceLabel) return -1;
      return NATURAL_COLLATOR.compare(a.interfaceLabel, b.interfaceLabel);
    },
    rate: (a, b) => {
      const aRate = a.totalBps ?? -1;
      const bRate = b.totalBps ?? -1;
      if (aRate !== bRate) return aRate - bRate;
      const aConns = a.activeConnections ?? -1;
      const bConns = b.activeConnections ?? -1;
      if (aConns !== bConns) return aConns - bConns;
      return Number(a.online) - Number(b.online);
    },
    presence: (a, b) => {
      const aRatio = a.presence.known ? a.presence.activeCount / a.presence.totalCount : -1;
      const bRatio = b.presence.known ? b.presence.activeCount / b.presence.totalCount : -1;
      if (aRatio !== bRatio) return aRatio - bRatio;
      return Number(a.online) - Number(b.online);
    },
    lastActive: (a, b) => {
      const aVal = a.lastActive ?? -1;
      const bVal = b.lastActive ?? -1;
      if (aVal !== bVal) return aVal - bVal;
      return Number(a.online) - Number(b.online);
    },
  };
}

export function getDeviceHysteresisMetric(
  row: DeviceRowView,
  sortKey: string,
): number | null {
  return sortKey === "rate" ? (row.totalBps ?? 0) : null;
}

export function findDeepLinkedDevice(
  rows: readonly DeviceRowView[],
  needle: string | null | undefined,
): DeviceRowView | null {
  const clean = needle?.trim();
  if (!clean) return null;
  const lower = clean.toLowerCase();
  const normalizedMac = lower.replace(/[:.\-\s]/g, "");

  return (
    rows.find((row) => {
      if (row.id.toLowerCase() === lower) return true;
      if (row.record.binding?.id?.toLowerCase() === lower) return true;
      if (row.record.observation?.entry_id?.toLowerCase() === lower) return true;
      if (row.ipv4 && row.ipv4.toLowerCase() === lower) return true;
      if (row.ipv6Addrs.some((addr) => addr.ip.toLowerCase() === lower)) return true;
      if (row.mac && normalizedMac.length >= 6 && row.mac.replaceAll(":", "") === normalizedMac) {
        return true;
      }
      return false;
    }) ?? null
  );
}

export function buildDeviceSuggestionGroups(
  rows: readonly DeviceRowView[],
  labels: {
    tokens: { iface: string; source: string; tag: string; status: string; ip: string; mac: string };
    sourceLabels: Readonly<Record<DeviceIpSourceKind, string>>;
    statusLabels: Readonly<Record<string, string>>;
    unassignedIfaceLabel: string;
  },
) {
  const ifaceCounts = new Map<string, { label: string; count: number }>();
  const sourceCounts = new Map<DeviceIpSourceKind, number>();
  const tagCounts = new Map<string, { name: string; color: string; count: number }>();
  const statusCounts = new Map<string, number>();

  for (const row of rows) {
    const ifaceVal = row.ifaceName ?? row.lanName ?? labels.unassignedIfaceLabel;
    const ifaceDisplay =
      row.lanName && row.ifaceName && row.lanName !== row.ifaceName
        ? `${row.lanName} (${row.ifaceName})`
        : (row.interfaceLabel ?? labels.unassignedIfaceLabel);
    const prevIface = ifaceCounts.get(ifaceVal);
    ifaceCounts.set(ifaceVal, { label: ifaceDisplay, count: (prevIface?.count ?? 0) + 1 });

    sourceCounts.set(row.ipSource, (sourceCounts.get(row.ipSource) ?? 0) + 1);

    for (const tag of row.record.tags) {
      const prev = tagCounts.get(tag.name);
      tagCounts.set(tag.name, { name: tag.name, color: tag.color, count: (prev?.count ?? 0) + 1 });
    }

    const activeStatuses: string[] = [
      row.online ? "online" : "offline",
      row.bound ? "registered" : "unregistered",
    ];
    if (row.hasStaticIp) activeStatuses.push("static");
    if (row.identityKind === "unnamed") activeStatuses.push("unnamed");
    if (row.identityKind === "registered-mismatch") activeStatuses.push("mismatch");
    for (const st of activeStatuses) {
      statusCounts.set(st, (statusCounts.get(st) ?? 0) + 1);
    }
  }

  return [
    {
      key: "iface",
      label: labels.tokens.iface,
      options: Array.from(ifaceCounts.entries())
        .map(([value, meta]) => ({ value, label: meta.label, count: meta.count }))
        .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label)),
    },
    {
      key: "source",
      label: labels.tokens.source,
      options: Array.from(sourceCounts.entries())
        .filter(([kind]) => kind !== "none")
        .map(([kind, count]) => ({
          value: kind,
          label: labels.sourceLabels[kind],
          count,
        }))
        .sort((a, b) => b.count - a.count),
    },
    {
      key: "tag",
      label: labels.tokens.tag,
      options: Array.from(tagCounts.values())
        .map((entry) => ({
          value: entry.name,
          label: entry.name,
          color: entry.color,
          count: entry.count,
        }))
        .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label)),
    },
    {
      key: "status",
      label: labels.tokens.status,
      options: Array.from(statusCounts.entries())
        .map(([key, count]) => ({
          value: key,
          label: labels.statusLabels[key] ?? key,
          count,
        }))
        .sort((a, b) => b.count - a.count),
    },
    {
      key: "ip",
      label: labels.tokens.ip,
      options: rows
        .filter((row) => Boolean(row.ipv4))
        .slice(0, 8)
        .map((row) => ({
          value: row.ipv4!,
          label:
            row.identityKind !== "unnamed" && row.primaryName !== row.ipv4
              ? `${row.ipv4} · ${row.primaryName}`
              : row.ipv4!,
          count: 1,
        })),
    },
    {
      key: "mac",
      label: labels.tokens.mac,
      options: rows
        .filter((row) => Boolean(row.mac))
        .slice(0, 6)
        .map((row) => ({
          value: row.mac!,
          label:
            row.identityKind !== "unnamed"
              ? `${row.mac} · ${row.primaryName}`
              : row.mac!,
          count: 1,
        })),
    },
  ];
}
