/**
 * Pure aggregation, row-level route/exit projection, long-tail partitioning,
 * and deep-link flow label resolution for the traffic attribution table.
 */

import {
  compareNaturalName,
  matchesText,
  type ParsedQuery,
  type SortComparator,
} from "../../lib/domain/collection/index.ts";
import { FLOW_COLOR_CSS } from "../../lib/domain/flow-identity.ts";
import type { TrafficAttributionRow, TrafficExitCandidate } from "../../lib/domain/traffic-flow-types.ts";
import type { TrafficSourceKind, TrafficUnitMode } from "../../lib/domain/watershed.ts";

const LONG_TAIL_BYTES_THRESHOLD = 1024 * 1024;
const HISTORY_PRIMARY_MIN_COUNT = 8;

interface FlowMetaEntry {
  label: string;
  color: string;
  flowId?: number;
  isDefault?: boolean;
}

export interface DeviceAttributionGroup {
  deviceId: string;
  primary: TrafficAttributionRow;
  rows: TrafficAttributionRow[];
  download: number;
  upload: number;
  totalThroughput: number;
  metricValue: number;
  connectCount: number | null;
  sourceKind: TrafficSourceKind;
  isSilent: boolean;
  hasUnattributed: boolean;
  flowIds: string[];
  exitIds: string[];
}

export function formatCandidateShort(exit: TrafficExitCandidate, defaultExitLabel: string): string {
  return exit.kind === "default" || !exit.displayName ? defaultExitLabel : exit.displayName;
}

export function formatCandidateFull(exit: TrafficExitCandidate, defaultExitLabel: string): string {
  return exit.kind === "default" || !exit.name ? defaultExitLabel : exit.name;
}

function rowExitTokens(row: TrafficAttributionRow): string[] {
  if (row.blocked) return ["exit:blocked"];
  if (row.isUnattributed || row.exits.length === 0) return ["exit:unknown"];
  return row.exits.map((item) => item.id);
}

function aggregateDeviceRows(
  deviceId: string,
  deviceRows: readonly TrafficAttributionRow[],
  unitMode: TrafficUnitMode,
): DeviceAttributionGroup {
  const sortedRows = [...deviceRows].sort(
    (a, b) => b.metricValue - a.metricValue || (b.connectCount ?? 0) - (a.connectCount ?? 0) || a.id.localeCompare(b.id),
  );
  const primary = sortedRows[0]!;
  let download = 0;
  let upload = 0;
  let metricValue = 0;
  let hasUnattributed = false;
  let connectCount: number | null = null;

  for (const row of sortedRows) {
    download += row.download;
    upload += row.upload;
    metricValue += row.metricValue;
    if (row.isUnattributed) hasUnattributed = true;
    if (row.connectCount !== null) {
      connectCount = (connectCount ?? 0) + row.connectCount;
    }
  }

  const totalThroughput = download + upload;
  const isSilent = unitMode === "bps" && totalThroughput === 0 && (connectCount ?? 0) > 0;

  return {
    deviceId,
    primary,
    rows: sortedRows,
    download,
    upload,
    totalThroughput,
    metricValue,
    connectCount,
    sourceKind: primary.sourceKind ?? "lan",
    isSilent,
    hasUnattributed,
    flowIds: Array.from(new Set(sortedRows.map((r) => r.routeId))),
    exitIds: Array.from(new Set(sortedRows.flatMap((r) => rowExitTokens(r)))),
  };
}

export function buildAttributionCatalog(
  rows: readonly TrafficAttributionRow[],
  unitMode: TrafficUnitMode,
  labels: {
    formatFlow: (row: TrafficAttributionRow) => string;
    defaultExitLabel: string;
    unknownExitLabel: string;
    blockedExitLabel: string;
  },
) {
  const byDevice = new Map<string, TrafficAttributionRow[]>();
  const flowMetaMap = new Map<string, FlowMetaEntry>();
  const exitLabelMap = new Map<string, string>();
  let totalAllMetric = 0;
  let hasConnectColumn = false;

  for (const row of rows) {
    totalAllMetric += row.metricValue;
    if (row.connectCount !== null) hasConnectColumn = true;

    if (!flowMetaMap.has(row.routeId)) {
      flowMetaMap.set(row.routeId, {
        label: labels.formatFlow(row),
        color: FLOW_COLOR_CSS[row.routeColorKey],
        flowId: row.flowId,
        isDefault: row.isDefault,
      });
    }

    if (row.blocked) {
      exitLabelMap.set("exit:blocked", labels.blockedExitLabel);
    } else if (row.isUnattributed || row.exits.length === 0) {
      exitLabelMap.set("exit:unknown", labels.unknownExitLabel);
    } else {
      for (const candidate of row.exits) {
        if (!exitLabelMap.has(candidate.id)) {
          exitLabelMap.set(candidate.id, formatCandidateShort(candidate, labels.defaultExitLabel));
        }
      }
    }

    const bucket = byDevice.get(row.deviceId);
    if (bucket) bucket.push(row);
    else byDevice.set(row.deviceId, [row]);
  }

  const allGroups: DeviceAttributionGroup[] = [];
  for (const [deviceId, deviceRows] of byDevice) {
    allGroups.push(aggregateDeviceRows(deviceId, deviceRows, unitMode));
  }

  // Historical primary set: keep at least the top 8 devices plus any device with >= 1 MiB and >= 1% share
  // so table summary and Active preset align cleanly with the Watershed diagram above.
  const primaryHistoryDeviceIds = new Set<string>();
  if (unitMode === "bytes") {
    const ranked = [...allGroups].sort(
      (a, b) => b.metricValue - a.metricValue || a.deviceId.localeCompare(b.deviceId),
    );
    ranked.forEach((group, idx) => {
      const sharePct = totalAllMetric > 0 ? (group.metricValue * 100) / totalAllMetric : 0;
      if (
        idx < HISTORY_PRIMARY_MIN_COUNT
        || (group.totalThroughput >= LONG_TAIL_BYTES_THRESHOLD && sharePct >= 1)
      ) {
        primaryHistoryDeviceIds.add(group.deviceId);
      }
    });
  }

  return {
    allGroups,
    flowMetaMap,
    exitLabelMap,
    totalAllMetric,
    hasConnectColumn,
    primaryHistoryDeviceIds,
  };
}

interface AttributionRowFilterContext {
  selectedRouteId?: string | null;
  collapsedRouteIds: ReadonlySet<string>;
  selectedRouteFacets?: readonly string[];
  selectedExitFacets?: readonly string[];
  parsedQuery: ParsedQuery;
  flowMetaMap: ReadonlyMap<string, FlowMetaEntry>;
  exitLabelMap: ReadonlyMap<string, string>;
}

export function rowMatchesFlowNeedle(
  row: TrafficAttributionRow,
  needle: string,
  flowMetaMap: ReadonlyMap<string, FlowMetaEntry>,
): boolean {
  const clean = needle.trim().toLowerCase();
  if (!clean) return true;
  const numericMatch = /^#?(\d+)$/.exec(clean);
  if (numericMatch) {
    const targetId = Number(numericMatch[1]);
    if (row.flowId !== undefined) return row.flowId === targetId;
    return targetId === 0 && Boolean(row.isDefault);
  }
  const meta = flowMetaMap.get(row.routeId);
  if (matchesText(meta?.label, clean)) return true;
  return row.routeId.toLowerCase() === clean;
}

export function rowMatchesExitNeedle(
  row: TrafficAttributionRow,
  needle: string,
  exitLabelMap: ReadonlyMap<string, string>,
): boolean {
  return rowExitTokens(row).some((exitId) => {
    const label = exitLabelMap.get(exitId) ?? exitId;
    return matchesText(label, needle) || matchesText(exitId, needle);
  });
}

/**
 * Projects a device group by filtering its underlying `(device, flow)` rows BEFORE re-aggregating
 * whenever any row-level Flow, Exit, or Sankey-route filter is active. Returns `null` when zero
 * rows on the device satisfy all active row-level conditions together.
 */
export function projectAttributionGroup(
  group: DeviceAttributionGroup,
  ctx: AttributionRowFilterContext,
  unitMode: TrafficUnitMode,
): DeviceAttributionGroup | null {
  const flowTokens = ctx.parsedQuery.tokens.filter((token) => token.key === "flow");
  const exitTokens = ctx.parsedQuery.tokens.filter((token) => token.key === "exit");
  const routeFacets = ctx.selectedRouteFacets ?? [];
  const exitFacets = ctx.selectedExitFacets ?? [];
  const hasRowFilter =
    Boolean(ctx.selectedRouteId)
    || routeFacets.length > 0
    || exitFacets.length > 0
    || flowTokens.length > 0
    || exitTokens.length > 0;

  if (!hasRowFilter) return group;

  const matchingRows = group.rows.filter((row) => {
    if (ctx.selectedRouteId) {
      if (ctx.selectedRouteId === "route:other") {
        if (!ctx.collapsedRouteIds.has(row.routeId)) return false;
      } else if (row.routeId !== ctx.selectedRouteId) {
        return false;
      }
    }
    if (routeFacets.length > 0 && !routeFacets.includes(row.routeId)) {
      return false;
    }
    if (exitFacets.length > 0) {
      const exits = rowExitTokens(row);
      if (!exitFacets.some((sel) => exits.includes(sel))) return false;
    }
    for (const token of flowTokens) {
      if (!rowMatchesFlowNeedle(row, token.value, ctx.flowMetaMap)) return false;
    }
    for (const token of exitTokens) {
      if (!rowMatchesExitNeedle(row, token.value, ctx.exitLabelMap)) return false;
    }
    return true;
  });

  if (matchingRows.length === 0) return null;
  if (matchingRows.length === group.rows.length) return group;
  return aggregateDeviceRows(group.deviceId, matchingRows, unitMode);
}

/**
 * Partitions historical rows into main rows and collapsible long-tail rows.
 * Always keeps at least the first `HISTORY_PRIMARY_MIN_COUNT` (8) rows in main,
 * folding only rows ranked after top 8 that are `< 1 MiB` or `< 1%` share.
 */
export function partitionHistoryLongTail(
  orderedItems: readonly DeviceAttributionGroup[],
  totalAllMetric: number,
): { main: DeviceAttributionGroup[]; longTail: DeviceAttributionGroup[] } {
  if (orderedItems.length <= HISTORY_PRIMARY_MIN_COUNT) {
    return { main: [...orderedItems], longTail: [] };
  }
  const main: DeviceAttributionGroup[] = [];
  const longTail: DeviceAttributionGroup[] = [];

  for (let i = 0; i < orderedItems.length; i++) {
    const item = orderedItems[i]!;
    const sharePct = totalAllMetric > 0 ? (item.metricValue * 100) / totalAllMetric : 0;
    const isTail =
      i >= HISTORY_PRIMARY_MIN_COUNT
      && (item.totalThroughput < LONG_TAIL_BYTES_THRESHOLD || sharePct < 1);
    if (isTail) longTail.push(item);
    else main.push(item);
  }

  return { main, longTail };
}

/**
 * Resolves a numeric deep-link flow token (such as `?flow=10` or `flow:#10`) into its
 * human-readable flow name from the active catalog, falling back to the raw value when unknown.
 */
export function resolveReadableFlowToken(
  rawValue: string,
  flowMetaMap: ReadonlyMap<string, FlowMetaEntry>,
  defaultFlowLabel: string,
): string {
  const clean = rawValue.trim();
  const numericMatch = /^#?(\d+)$/.exec(clean);
  if (!numericMatch) return rawValue;
  const targetId = Number(numericMatch[1]);
  for (const meta of flowMetaMap.values()) {
    if (meta.flowId === targetId && meta.label) return meta.label;
  }
  if (targetId === 0) return defaultFlowLabel;
  return rawValue;
}

export interface SubRowFocusRef {
  deviceId: string;
  rowId: string;
  routeId: string;
}

/**
 * Validates that a hovered/focused sub-row still exists on an expanded multi-flow device
 * with positive traffic; returns `null` immediately once the device collapses or unmounts.
 */
export function resolveActiveSubRowFocus(
  focus: SubRowFocusRef | null,
  visibleGroups: readonly DeviceAttributionGroup[],
  expandedDevices: ReadonlySet<string>,
  collapsedRouteIds: ReadonlySet<string>,
): { kind: "route"; id: string } | null {
  if (!focus) return null;
  if (!expandedDevices.has(focus.deviceId)) return null;
  const group = visibleGroups.find((g) => g.deviceId === focus.deviceId);
  if (!group || group.rows.length <= 1) return null;
  const row = group.rows.find((r) => r.id === focus.rowId && r.metricValue > 0);
  if (!row) return null;
  return {
    kind: "route",
    id: collapsedRouteIds.has(focus.routeId) ? "route:other" : focus.routeId,
  };
}

export function createTrafficComparators(
  routerSelfLabel: string,
): Record<string, SortComparator<DeviceAttributionGroup>> {
  return {
    device: (a, b) =>
      compareNaturalName(
        {
          name: a.sourceKind === "router" ? routerSelfLabel : a.primary.deviceDisplayName,
          isUnnamed: a.primary.deviceUnnamed,
          ip: a.primary.deviceIp,
        },
        {
          name: b.sourceKind === "router" ? routerSelfLabel : b.primary.deviceDisplayName,
          isUnnamed: b.primary.deviceUnnamed,
          ip: b.primary.deviceIp,
        },
      ),
    download: (a, b) => a.download - b.download,
    upload: (a, b) => a.upload - b.upload,
    share: (a, b) => a.metricValue - b.metricValue,
    total: (a, b) => a.totalThroughput - b.totalThroughput,
    connections: (a, b) => (a.connectCount ?? -1) - (b.connectCount ?? -1),
  };
}

export function getTrafficHysteresisMetric(
  group: DeviceAttributionGroup,
  sortKey: string,
): number | null {
  switch (sortKey) {
    case "share":
      return group.metricValue;
    case "download":
      return group.download;
    case "upload":
      return group.upload;
    case "total":
      return group.totalThroughput;
    default:
      return null;
  }
}

export function buildTrafficSuggestionGroups(
  scopedGroups: readonly DeviceAttributionGroup[],
  flowMetaMap: ReadonlyMap<string, FlowMetaEntry>,
  exitLabelMap: ReadonlyMap<string, string>,
  sourceLabelFor: (kind: TrafficSourceKind) => string,
  groupLabels: { flow: string; exit: string; source: string; ip: string },
) {
  const flowCounts = new Map<string, number>();
  const exitCounts = new Map<string, number>();
  const sourceCounts = new Map<TrafficSourceKind, number>();

  for (const group of scopedGroups) {
    for (const id of group.flowIds) flowCounts.set(id, (flowCounts.get(id) ?? 0) + 1);
    for (const id of group.exitIds) exitCounts.set(id, (exitCounts.get(id) ?? 0) + 1);
    sourceCounts.set(group.sourceKind, (sourceCounts.get(group.sourceKind) ?? 0) + 1);
  }

  return [
    {
      key: "flow",
      label: groupLabels.flow,
      options: Array.from(flowCounts.entries())
        .map(([routeId, count]) => {
          const meta = flowMetaMap.get(routeId);
          const label = meta?.label ?? routeId;
          return { value: label, label, count, color: meta?.color };
        })
        .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label)),
    },
    {
      key: "exit",
      label: groupLabels.exit,
      options: Array.from(exitCounts.entries())
        .map(([exitId, count]) => ({ value: exitLabelMap.get(exitId) ?? exitId, label: exitLabelMap.get(exitId) ?? exitId, count }))
        .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label)),
    },
    {
      key: "source",
      label: groupLabels.source,
      options: Array.from(sourceCounts.entries())
        .map(([kind, count]) => ({ value: kind, label: sourceLabelFor(kind), count }))
        .sort((a, b) => b.count - a.count),
    },
    {
      key: "ip",
      label: groupLabels.ip,
      options: scopedGroups
        .filter((g) => Boolean(g.primary.deviceIp))
        .slice(0, 8)
        .map((g) => ({
          value: g.primary.deviceIp!,
          label:
            g.primary.deviceDisplayName !== g.primary.deviceIp
              ? `${g.primary.deviceIp} · ${g.primary.deviceDisplayName}`
              : g.primary.deviceIp!,
          count: g.rows.length,
        })),
    },
  ];
}
