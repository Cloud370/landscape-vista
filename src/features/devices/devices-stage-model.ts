/**
 * Pure stage aggregation, subnet swimlane ordering, 24-scan aggregate pulse,
 * DHCP lease remaining ratio, and shared-scale dual-tone rate bar math for `/devices`.
 */

import type { LanNetworkConfig } from "../../lib/domain/devices.ts";
import { middleEllipsis } from "../../lib/domain/watershed.ts";
import type { DeviceRowView } from "./devices-model.ts";

export const SUBNET_PULSE_SLOTS = 24;
export const DEFAULT_VISIBLE_SUBNET_LANES = 4;

const NATURAL_COLLATOR = new Intl.Collator("en", { numeric: true, sensitivity: "base" });

interface RateBarSegments {
  totalPct: number;
  downloadPct: number;
  uploadPct: number;
}

export interface SubnetPresencePulse {
  known: boolean;
  slotCount: number;
  trackedCount: number;
  counts: readonly number[];
  observedCounts: readonly number[];
  peakCount: number;
  latestCount: number;
}

export interface SubnetSwimlane {
  key: string;
  name: string;
  ifaceName: string | null;
  lanNetworkId: string | null;
  isUnassigned: boolean;
  devices: readonly DeviceRowView[];
  totalCount: number;
  onlineCount: number;
  offlineCount: number;
  measuredOnlineCount: number;
  downloadBps: number | null;
  uploadBps: number | null;
  totalBps: number | null;
  pulse: SubnetPresencePulse;
}

export interface DevicesStageSummary {
  totalCount: number;
  onlineCount: number;
  offlineCount: number;
  staticCount: number;
  measuredOnlineCount: number;
  trafficAvailable: boolean;
  totalDownloadBps: number | null;
  totalUploadBps: number | null;
  maxDeviceRateBps: number;
  maxSubnetRateBps: number;
}

/**
 * Computes remaining DHCPv4 lease fraction in [0, 1] from last_request and expires.
 * Returns null whenever timestamps are absent, non-finite, or duration <= 0
 * so the UI honestly falls back to a plain clock icon.
 */
export function computeLeaseRemainingRatio(
  leaseLastRequestAt: number | null,
  leaseExpiresAt: number | null,
  nowMs: number,
): number | null {
  if (
    leaseLastRequestAt === null
    || leaseExpiresAt === null
    || !Number.isFinite(leaseLastRequestAt)
    || !Number.isFinite(leaseExpiresAt)
    || !Number.isFinite(nowMs)
  ) {
    return null;
  }
  const duration = leaseExpiresAt - leaseLastRequestAt;
  if (duration <= 0) return null;
  const remaining = leaseExpiresAt - nowMs;
  if (remaining <= 0) return 0;
  return Math.min(1, Math.max(0, remaining / duration));
}

/**
 * Scales a device or subnet's download/upload rate against a shared max rate using
 * gentle logarithmic compression (monotonic, honest zero silence, legible small flows).
 */
export function computeRateBarSegments(
  downloadBps: number | null,
  uploadBps: number | null,
  maxTotalBps: number,
): RateBarSegments {
  const dl = downloadBps !== null && Number.isFinite(downloadBps) && downloadBps > 0 ? downloadBps : 0;
  const ul = uploadBps !== null && Number.isFinite(uploadBps) && uploadBps > 0 ? uploadBps : 0;
  const total = dl + ul;
  if (total <= 0 || !Number.isFinite(maxTotalBps) || maxTotalBps <= 0) {
    return { totalPct: 0, downloadPct: 0, uploadPct: 0 };
  }

  const ratio = Math.min(1, total / maxTotalBps);
  // log1p(9 * r) / log(10): maps 0 -> 0, 0.1 -> 0.28, 0.5 -> 0.74, 1.0 -> 1.0
  const scaled = Math.log1p(ratio * 9) / Math.LN10;
  const totalPct = Math.min(100, Math.max(6, scaled * 100));
  const downloadPct = (totalPct * dl) / total;
  const uploadPct = (totalPct * ul) / total;
  return { totalPct, downloadPct, uploadPct };
}

/**
 * Aggregates per-device `arp_presence` trails across a subnet into a fixed-length
 * scan pulse (right-aligned so the rightmost bar always represents the latest scan).
 */
export function computeSubnetPresencePulse(
  devices: readonly DeviceRowView[],
  slotCount = SUBNET_PULSE_SLOTS,
): SubnetPresencePulse {
  const safeSlots = Math.max(1, Math.floor(slotCount));
  const counts = new Array<number>(safeSlots).fill(0);
  const observedCounts = new Array<number>(safeSlots).fill(0);
  let trackedCount = 0;

  for (const device of devices) {
    const { known, slots } = device.presence;
    if (!known || slots.length === 0) continue;
    trackedCount++;
    // Right-align so the latest scan always lands at index safeSlots - 1.
    const take = Math.min(safeSlots, slots.length);
    const srcStart = slots.length - take;
    const dstStart = safeSlots - take;
    for (let i = 0; i < take; i++) {
      observedCounts[dstStart + i]!++;
      if (slots[srcStart + i]) {
        counts[dstStart + i]!++;
      }
    }
  }

  if (trackedCount === 0) {
    return {
      known: false,
      slotCount: safeSlots,
      trackedCount: 0,
      counts: [],
      observedCounts: [],
      peakCount: 0,
      latestCount: 0,
    };
  }

  let peakCount = 0;
  for (const count of counts) {
    if (count > peakCount) peakCount = count;
  }

  return {
    known: true,
    slotCount: safeSlots,
    trackedCount,
    counts,
    observedCounts,
    peakCount,
    latestCount: counts[safeSlots - 1] ?? 0,
  };
}

function compareDevicesInLane(a: DeviceRowView, b: DeviceRowView): number {
  // Online chips first; offline chips gather at the tail as low-contrast ghost outlines.
  if (a.online !== b.online) return a.online ? -1 : 1;
  // Prioritize registered/named devices ahead of hostname-only and unnamed discoveries
  // so primary devices remain visible before overflow on tighter viewports.
  const rank = (d: DeviceRowView) =>
    d.bound ? 0 : d.identityKind === "unnamed" ? 2 : 1;
  const rankDiff = rank(a) - rank(b);
  if (rankDiff !== 0) return rankDiff;
  // Stable natural name order so live throughput updates never shuffle chip positions.
  const nameOrder = NATURAL_COLLATOR.compare(a.primaryName, b.primaryName);
  if (nameOrder !== 0) return nameOrder;
  return a.id.localeCompare(b.id);
}

/**
 * Groups full device inventory into stably ordered LAN/VLAN swimlanes.
 * Configured router networks retain their config order; ad-hoc discovered interfaces
 * follow in natural order; unassigned devices always come last.
 */
export function buildSubnetSwimlanes(
  rows: readonly DeviceRowView[],
  networks: readonly LanNetworkConfig[],
  trafficAvailable: boolean,
  unassignedLabel: string,
): SubnetSwimlane[] {
  const networkOrder = new Map<string, number>();
  networks.forEach((net, idx) => {
    if (net.id) networkOrder.set(net.id, idx);
  });

  const grouped = new Map<string, DeviceRowView[]>();
  for (const row of rows) {
    const bucket = grouped.get(row.interfaceKey);
    if (bucket) bucket.push(row);
    else grouped.set(row.interfaceKey, [row]);
  }

  const lanes: SubnetSwimlane[] = [];

  for (const [key, bucket] of grouped.entries()) {
    const sortedDevices = [...bucket].sort(compareDevicesInLane);
    let onlineCount = 0;
    let measuredOnlineCount = 0;
    let downloadSum = 0;
    let uploadSum = 0;
    let lanNetworkId: string | null = null;
    let lanName: string | null = null;
    let ifaceName: string | null = null;

    for (const dev of sortedDevices) {
      if (!lanNetworkId && dev.lanNetworkId) lanNetworkId = dev.lanNetworkId;
      if (!lanName && dev.lanName) lanName = dev.lanName;
      if (!ifaceName && dev.ifaceName) ifaceName = dev.ifaceName;
      if (dev.online) {
        onlineCount++;
        if (trafficAvailable && dev.downloadBps !== null) {
          measuredOnlineCount++;
          downloadSum += dev.downloadBps;
          uploadSum += dev.uploadBps ?? 0;
        }
      }
    }

    const isUnassigned = key === "unassigned";
    const hasMeasuredRates = trafficAvailable && measuredOnlineCount > 0;
    const downloadBps = hasMeasuredRates ? downloadSum : null;
    const uploadBps = hasMeasuredRates ? uploadSum : null;
    const totalBps = hasMeasuredRates ? downloadSum + uploadSum : null;

    lanes.push({
      key,
      name: isUnassigned ? unassignedLabel : (lanName ?? ifaceName ?? key),
      ifaceName,
      lanNetworkId,
      isUnassigned,
      devices: sortedDevices,
      totalCount: sortedDevices.length,
      onlineCount,
      offlineCount: sortedDevices.length - onlineCount,
      measuredOnlineCount,
      downloadBps,
      uploadBps,
      totalBps,
      pulse: computeSubnetPresencePulse(sortedDevices),
    });
  }

  lanes.sort((a, b) => {
    if (a.isUnassigned !== b.isUnassigned) return a.isUnassigned ? 1 : -1;
    const aNetIdx = a.lanNetworkId !== null ? networkOrder.get(a.lanNetworkId) : undefined;
    const bNetIdx = b.lanNetworkId !== null ? networkOrder.get(b.lanNetworkId) : undefined;
    if (aNetIdx !== undefined && bNetIdx !== undefined && aNetIdx !== bNetIdx) {
      return aNetIdx - bNetIdx;
    }
    if (aNetIdx !== undefined && bNetIdx === undefined) return -1;
    if (aNetIdx === undefined && bNetIdx !== undefined) return 1;
    const nameOrder = NATURAL_COLLATOR.compare(a.name, b.name);
    if (nameOrder !== 0) return nameOrder;
    return a.key.localeCompare(b.key);
  });

  return lanes;
}

export function summarizeDevicesStage(
  rows: readonly DeviceRowView[],
  lanes: readonly SubnetSwimlane[],
  trafficAvailable: boolean,
): DevicesStageSummary {
  let onlineCount = 0;
  let staticCount = 0;
  let measuredOnlineCount = 0;
  let totalDownload = 0;
  let totalUpload = 0;
  let maxDeviceRateBps = 0;

  for (const row of rows) {
    if (row.online) onlineCount++;
    if (row.hasStaticIp) staticCount++;
    if (trafficAvailable && row.online && row.downloadBps !== null) {
      measuredOnlineCount++;
      totalDownload += row.downloadBps;
      totalUpload += row.uploadBps ?? 0;
      const total = row.downloadBps + (row.uploadBps ?? 0);
      if (total > maxDeviceRateBps) maxDeviceRateBps = total;
    }
  }

  let maxSubnetRateBps = 0;
  for (const lane of lanes) {
    if (lane.totalBps !== null && lane.totalBps > maxSubnetRateBps) {
      maxSubnetRateBps = lane.totalBps;
    }
  }

  const hasMeasuredRates = trafficAvailable && measuredOnlineCount > 0;

  return {
    totalCount: rows.length,
    onlineCount,
    offlineCount: rows.length - onlineCount,
    staticCount,
    measuredOnlineCount,
    trafficAvailable,
    totalDownloadBps: hasMeasuredRates ? totalDownload : null,
    totalUploadBps: hasMeasuredRates ? totalUpload : null,
    maxDeviceRateBps,
    maxSubnetRateBps,
  };
}

/**
 * Produces a concise, stable short label for fixed-width stage chips.
 * Long identifier-style hostnames (no spaces, > 15 chars) use middle ellipsis so both prefix
 * and suffix stay recognizable without double-truncation; regular names rely on CSS single truncate.
 */
export function formatChipShortName(row: DeviceRowView, unnamedLabel: string): string {
  if (row.identityKind === "unnamed") {
    if (row.ipv4) {
      const octets = row.ipv4.split(".");
      if (octets.length === 4) return `.${octets[2]}.${octets[3]}`;
      return middleEllipsis(row.ipv4, 12);
    }
    if (row.macTail) return row.macTail;
    return unnamedLabel;
  }
  const name = row.primaryName;
  if (!name.includes(" ") && name.length > 15) {
    return middleEllipsis(name, 12);
  }
  return name;
}
