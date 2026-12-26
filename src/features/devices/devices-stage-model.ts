import type { LanNetworkConfig } from "../../lib/domain/devices.ts";
import { lanIfaceName } from "../../lib/domain/lan.ts";
import type { DeviceRowView } from "./devices-model.ts";

const SUBNET_PULSE_SLOTS = 24;

const NATURAL_COLLATOR = new Intl.Collator("en", { numeric: true, sensitivity: "base" });

interface RateBarSegments {
  totalPct: number;
  downloadPct: number;
  uploadPct: number;
}

interface SubnetPresencePulse {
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
  totalCount: number;
  onlineCount: number;
  measuredOnlineCount: number;
  downloadBps: number | null;
  uploadBps: number | null;
  totalBps: number | null;
  pulse: SubnetPresencePulse;
}

interface DevicesStageSummary {
  onlineCount: number;
  measuredOnlineCount: number;
  totalDownloadBps: number | null;
  totalUploadBps: number | null;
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

// Configured networks follow router order, then discovered interfaces, then unassigned devices.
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
  const configs = new Map<string, LanNetworkConfig>();
  for (const network of networks) {
    if (!network.id) continue;
    configs.set(network.id, network);
    grouped.set(network.id, []);
  }
  for (const row of rows) {
    const bucket = grouped.get(row.interfaceKey);
    if (bucket) bucket.push(row);
    else grouped.set(row.interfaceKey, [row]);
  }

  const lanes: SubnetSwimlane[] = [];

  for (const [key, bucket] of grouped.entries()) {
    const config = configs.get(key);
    let onlineCount = 0;
    let measuredOnlineCount = 0;
    let downloadSum = 0;
    let uploadSum = 0;
    let lanNetworkId = config?.id ?? null;
    let lanName = config?.name?.trim() || null;
    let ifaceName = config ? lanIfaceName(config) : null;

    for (const dev of bucket) {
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
      totalCount: bucket.length,
      onlineCount,
      measuredOnlineCount,
      downloadBps,
      uploadBps,
      totalBps,
      pulse: computeSubnetPresencePulse(bucket),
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
  trafficAvailable: boolean,
): DevicesStageSummary {
  let onlineCount = 0;
  let measuredOnlineCount = 0;
  let totalDownloadBps = 0;
  let totalUploadBps = 0;

  for (const row of rows) {
    if (!row.online) continue;
    onlineCount++;
    if (trafficAvailable && row.downloadBps !== null) {
      measuredOnlineCount++;
      totalDownloadBps += row.downloadBps;
      totalUploadBps += row.uploadBps ?? 0;
    }
  }

  return {
    onlineCount, measuredOnlineCount,
    totalDownloadBps: measuredOnlineCount ? totalDownloadBps : null,
    totalUploadBps: measuredOnlineCount ? totalUploadBps : null,
  };
}
