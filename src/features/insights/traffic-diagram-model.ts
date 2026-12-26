import { flowColorKey } from "../../lib/domain/flow-colors.ts";
import type { TrafficAttributionRow } from "../../lib/domain/traffic-flow-types.ts";
import type {
  WatershedDeviceNode,
  WatershedExitEdge,
  WatershedExitNode,
  WatershedModel,
  WatershedRibbon,
  WatershedRouteNode,
} from "../../lib/domain/watershed.ts";

type FlowTotals = Pick<WatershedRibbon, "downloadBps" | "uploadBps" | "totalBps" | "metricValue" | "connectCount">;

function addTraffic(totals: FlowTotals, row: TrafficAttributionRow) {
  totals.downloadBps += row.download;
  totals.uploadBps += row.upload;
  totals.totalBps += row.download + row.upload;
  totals.metricValue = (totals.metricValue ?? 0) + row.metricValue;
  if (row.connectCount != null) totals.connectCount = (totals.connectCount ?? 0) + row.connectCount;
}

const emptyTotals: FlowTotals = { downloadBps: 0, uploadBps: 0, totalBps: 0, metricValue: 0 };

export function projectTrafficDiagram(
  model: WatershedModel,
  rows: readonly TrafficAttributionRow[],
  collapsedDeviceIds: ReadonlySet<string>,
  collapsedRouteIds: ReadonlySet<string>,
): WatershedModel {
  const devices = new Map<string, WatershedDeviceNode>();
  const routes = new Map<string, WatershedRouteNode>();
  const exits = new Map<string, WatershedExitNode>();
  const ribbons = new Map<string, WatershedRibbon>();
  const exitEdges = new Map<string, WatershedExitEdge>();
  const deviceTemplates = new Map(model.devices.map((node) => [node.id, node]));
  const routeTemplates = new Map(model.routes.map((node) => [node.id, node]));
  const exitTemplates = new Map(model.exits.flatMap((node) =>
    (node.collapsedExits ?? [node]).map((exit) => [exit.id, exit] as const)));
  const devicesByRoute = new Map<string, Set<string>>();
  const totals: FlowTotals = { ...emptyTotals };
  const activeRows = rows.filter((row) => row.metricValue > 0);
  const foldDevices = new Set(activeRows.map((row) => row.deviceId)).size > 10;
  const foldRoutes = new Set(activeRows.map((row) => row.routeId)).size > 10;

  for (const row of activeRows) {
    const deviceId = foldDevices && deviceTemplates.has("dev:other") && collapsedDeviceIds.has(row.deviceId) ? "dev:other" : row.deviceId;
    const routeId = foldRoutes && routeTemplates.has("route:other") && collapsedRouteIds.has(row.routeId) ? "route:other" : row.routeId;
    const colorKey = row.flowId === undefined ? row.routeColorKey : flowColorKey(row.flowId);
    const routeTemplate = routeTemplates.get(routeId);
    const device = devices.get(deviceId) ?? {
      ...(deviceTemplates.get(deviceId) ?? {
        id: deviceId, device: row.device, entryId: row.device?.entryId ?? null,
        sourceKind: row.sourceKind, kind: row.deviceKind, name: row.deviceName, displayName: row.deviceDisplayName,
        primaryRouteId: routeId, colorKey,
      }),
      ...emptyTotals,
    };
    const route = routes.get(routeId) ?? {
      ...(routeTemplate ?? {
        id: routeId, flowId: row.flowId, isDefault: row.isDefault, isUnattributed: row.isUnattributed,
        blocked: row.blocked, routeLabel: row.routeLabel, sampleDomain: row.sampleDomain, colorKey,
      }),
      ...emptyTotals,
      deviceCount: 0, exitIds: [],
    };
    const ribbonId = `${deviceId}->${routeId}`;
    const ribbon = ribbons.get(ribbonId) ?? {
      id: ribbonId, deviceId, routeId, colorKey: route.colorKey, ...emptyTotals,
    };

    addTraffic(device, row);
    addTraffic(route, row);
    addTraffic(ribbon, row);
    addTraffic(totals, row);
    devices.set(deviceId, device);
    routes.set(routeId, route);
    ribbons.set(ribbonId, ribbon);

    const contributors = devicesByRoute.get(routeId) ?? new Set<string>();
    contributors.add(row.deviceId);
    devicesByRoute.set(routeId, contributors);
    route.deviceCount = contributors.size;

    for (const exit of row.exits) {
      if (!exits.has(exit.id)) {
        const wan = exit.wanLink;
        exits.set(exit.id, exitTemplates.get(exit.id) ?? {
          ...exit, containerName: exit.kind === "container" ? exit.name : undefined,
          state: wan?.state ?? "configured", latencyMs: wan?.latencyMs ?? null,
          packetLossPct: wan?.packetLossPct ?? null, downloadBps: wan?.downloadBps ?? null, uploadBps: wan?.uploadBps ?? null,
        });
      }
      if (!route.exitIds.includes(exit.id)) route.exitIds.push(exit.id);
      const id = `${routeId}=>${exit.id}`;
      exitEdges.set(id, {
        id, routeId, exitId: exit.id, kind: exit.kind, isFallbackDefault: exit.kind === "default",
      });
    }
  }
  const primaryRibbons = new Map<string, WatershedRibbon>();
  for (const ribbon of ribbons.values()) {
    const previous = primaryRibbons.get(ribbon.deviceId);
    if (!previous || (ribbon.metricValue ?? 0) > (previous.metricValue ?? 0)) primaryRibbons.set(ribbon.deviceId, ribbon);
  }
  for (const [deviceId, device] of devices) {
    device.primaryRouteId = primaryRibbons.get(deviceId)?.routeId ?? null;
  }

  return {
    ...model,
    mode: totals.totalBps > 0 ? "active" : model.mode === "metricsOff" ? "metricsOff" : "zero",
    stableSlots: false,
    devices: [...devices.values()],
    routes: [...routes.values()],
    exits: [...exits.values()],
    ribbons: [...ribbons.values()],
    exitEdges: [...exitEdges.values()],
    totalFlowBps: totals.totalBps,
    totalFlowDownloadBps: totals.downloadBps,
    totalFlowUploadBps: totals.uploadBps,
    totalFlowValue: totals.metricValue,
    totalConnectCount: totals.connectCount,
  };
}
