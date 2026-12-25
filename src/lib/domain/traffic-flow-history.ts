import type {
  ApiFlowConfig,
  EnrolledDevice,
  IpHistoryStat,
  LanDeviceView,
  LanNetworkChoice,
} from "@landscape-router/types/api/schemas/index.ts";
import { normalizeIp } from "./flow-identity.ts";
import type { OverviewSnapshot } from "./overview.ts";
import {
  buildExitsForRoutes,
  buildFlowCatalog,
  collectWanIps,
  resolveCatalogDevices,
  resolveExitCandidates,
  type CatalogDevice,
  type ResolvedFlowMeta,
} from "./traffic-flow-catalog.ts";
import {
  foldOverflowRoutes,
  type CollapsedExitTarget,
  type FoldableRouteBucket,
} from "./traffic-flow-hysteresis.ts";
import {
  selectMetricValue,
  type TrafficAttributionRow,
  type TrafficFlowView,
} from "./traffic-flow-types.ts";
import {
  assignStableRouteColors,
  isIpv4Address,
  orderRoutesCenterOutward,
  resolveRouteExits,
  sortDevicesByRouteBarycenter,
  type TrafficDirection,
  type TrafficSourceKind,
  type WatershedDeviceNode,
  type WatershedModel,
  type WatershedRibbon,
  type WatershedRouteNode,
} from "./watershed.ts";

interface HistoricalTrafficFlowInput {
  stats: readonly IpHistoryStat[];
  snapshot: OverviewSnapshot;
  lanDevices?: readonly LanDeviceView[] | null;
  enrolledDevices?: readonly EnrolledDevice[] | null;
  networks?: readonly LanNetworkChoice[] | null;
  flows?: readonly ApiFlowConfig[] | null;
  direction?: TrafficDirection;
  maxDevices?: number;
  maxRoutes?: number;
  maxIdleExits?: number;
}

export function buildHistoricalTrafficFlow(input: HistoricalTrafficFlowInput): TrafficFlowView {
  const direction = input.direction ?? "total";
  const maxDeviceRows = Math.max(2, input.maxDevices ?? 6);
  const maxRouteRows = Math.max(2, input.maxRoutes ?? 6);
  const maxIdleExits = Math.max(0, input.maxIdleExits ?? 2);

  const { byIp } = resolveCatalogDevices(
    input.snapshot,
    input.lanDevices,
    input.enrolledDevices,
    input.networks,
  );
  const flowCatalog = buildFlowCatalog(input.snapshot, input.flows);
  const wanIps = collectWanIps(input.snapshot);
  const configuredWans = input.snapshot.wanLinks.filter((link) => link.state !== "unconfigured");
  const wanIds = new Set(configuredWans.map((link) => link.id));

  const ensureFlowMeta = (flowId: number): ResolvedFlowMeta => {
    const existing = flowCatalog.get(flowId);
    if (existing) return existing;
    const isDefault = flowId === 0;
    const created: ResolvedFlowMeta = {
      flowId,
      isDefault,
      routeLabel: isDefault ? "" : `#${flowId}`,
      sampleDomain: input.snapshot.tracePolicies.length ? "example.com" : "",
      enabled: true,
    };
    flowCatalog.set(flowId, created);
    return created;
  };

  interface DeviceAccum {
    catalog: CatalogDevice;
    sourceKind: TrafficSourceKind;
    byFlow: Map<number, { download: number; upload: number; connectCount: number }>;
    download: number;
    upload: number;
    connectCount: number;
  }

  const devicesMap = new Map<string, DeviceAccum>();
  let totalDownload = 0;
  let totalUpload = 0;
  let totalConnectCount = 0;

  const hasLanDirectory = Array.isArray(input.lanDevices);

  for (const stat of input.stats) {
    const dl = Math.max(0, Number.isFinite(stat.total_ingress_bytes) ? stat.total_ingress_bytes : 0);
    const ul = Math.max(0, Number.isFinite(stat.total_egress_bytes) ? stat.total_egress_bytes : 0);
    const conns = Math.max(0, Number.isFinite(stat.connect_count) ? stat.connect_count : 0);
    if (dl + ul <= 0) continue;

    const normIp = normalizeIp(stat.ip);
    const hasDirectoryEntry = byIp.has(normIp);
    const matched = byIp.get(normIp) ?? null;
    const isAmbiguousLanIp = hasDirectoryEntry && matched === null;
    const sourceKind: TrafficSourceKind = matched
      ? "lan"
      : wanIps.has(normIp)
        ? "router"
        : isAmbiguousLanIp || !hasLanDirectory
          ? "unidentified"
          : "external";
    const devKey = matched
      ? matched.key
      : sourceKind === "router"
        ? `router:${normIp}`
        : `ip:${normIp}`;

    let accum = devicesMap.get(devKey);
    if (!accum) {
      const isV4 = isIpv4Address(stat.ip);
      const fallbackKind = sourceKind === "router" ? "router" : "unknown";
      const catalog: CatalogDevice = matched ?? {
        key: devKey,
        entryId: devKey,
        deviceId: null,
        name: stat.ip,
        displayName: stat.ip,
        isUnnamed: sourceKind !== "router",
        kind: fallbackKind,
        ip: isV4 ? stat.ip : null,
        ipv6: isV4 ? null : stat.ip,
        mac: null,
        ifaceName: null,
        online: false,
        liveSummary: {
          entryId: devKey,
          deviceId: null,
          name: stat.ip,
          isUnnamed: sourceKind !== "router",
          kind: fallbackKind,
          ip: isV4 ? stat.ip : null,
          ipv6: isV4 ? null : stat.ip,
          mac: null,
          ifaceName: null,
          routeLabel: "",
          downloadBps: 0,
          uploadBps: 0,
          sharePct: 0,
          online: false,
        },
      };
      accum = { catalog, sourceKind, byFlow: new Map(), download: 0, upload: 0, connectCount: 0 };
      devicesMap.set(devKey, accum);
    }

    const flowEntry = accum.byFlow.get(stat.flow_id) ?? { download: 0, upload: 0, connectCount: 0 };
    flowEntry.download += dl;
    flowEntry.upload += ul;
    flowEntry.connectCount += conns;
    accum.byFlow.set(stat.flow_id, flowEntry);

    accum.download += dl;
    accum.upload += ul;
    accum.connectCount += conns;
    totalDownload += dl;
    totalUpload += ul;
    totalConnectCount += conns;
  }

  const activeDevices = Array.from(devicesMap.values())
    .map((entry) => ({
      ...entry,
      metricValue: selectMetricValue(entry.download, entry.upload, direction),
    }))
    .filter((entry) => entry.metricValue > 0)
    .sort((a, b) => b.metricValue - a.metricValue || a.catalog.key.localeCompare(b.catalog.key));

  const needsOtherDevice = activeDevices.length > maxDeviceRows;
  const directLimit = needsOtherDevice ? maxDeviceRows - 1 : maxDeviceRows;
  const visibleDevices = activeDevices.slice(0, directLimit);
  const overflowDevices = activeDevices.slice(directLimit);
  const collapsedDeviceIds = new Set(overflowDevices.map((d) => `dev:${d.catalog.key}`));

  let devices: WatershedDeviceNode[] = [];
  let ribbons: WatershedRibbon[] = [];
  const routeBuckets = new Map<number, {
    flowId: number;
    meta: ResolvedFlowMeta;
    download: number;
    upload: number;
    metricValue: number;
    connectCount: number;
    deviceKeys: Set<string>;
  }>();

  const addRouteContribution = (
    deviceNodeId: string,
    realDeviceKey: string,
    flowId: number,
    dl: number,
    ul: number,
    conns: number,
  ) => {
    const metricVal = selectMetricValue(dl, ul, direction);
    if (metricVal <= 0) return;
    const meta = ensureFlowMeta(flowId);
    const routeId = `route:flow:${flowId}`;
    const bucket = routeBuckets.get(flowId) ?? {
      flowId,
      meta,
      download: 0,
      upload: 0,
      metricValue: 0,
      connectCount: 0,
      deviceKeys: new Set<string>(),
    };
    bucket.download += dl;
    bucket.upload += ul;
    bucket.metricValue += metricVal;
    bucket.connectCount += conns;
    bucket.deviceKeys.add(realDeviceKey);
    routeBuckets.set(flowId, bucket);

    const existing = ribbons.find((r) => r.deviceId === deviceNodeId && r.routeId === routeId);
    if (existing) {
      existing.downloadBps += dl;
      existing.uploadBps += ul;
      existing.totalBps += dl + ul;
      existing.metricValue = (existing.metricValue ?? 0) + metricVal;
      existing.connectCount = (existing.connectCount ?? 0) + conns;
    } else {
      ribbons.push({
        id: `${deviceNodeId}->${routeId}`,
        deviceId: deviceNodeId,
        routeId,
        downloadBps: dl,
        uploadBps: ul,
        totalBps: dl + ul,
        metricValue: metricVal,
        connectCount: conns,
        colorKey: "slate",
      });
    }
  };

  for (const item of visibleDevices) {
    const id = `dev:${item.catalog.key}`;
    devices.push({
      id,
      entryId: item.catalog.entryId,
      device: item.sourceKind === "lan" ? item.catalog.liveSummary : null,
      sourceKind: item.sourceKind,
      kind: item.catalog.kind,
      name: item.catalog.name,
      displayName: item.catalog.displayName,
      downloadBps: item.download,
      uploadBps: item.upload,
      totalBps: item.download + item.upload,
      metricValue: item.metricValue,
      connectCount: item.connectCount,
      primaryRouteId: null,
      colorKey: "slate",
    });
    for (const [flowId, share] of item.byFlow) {
      addRouteContribution(id, item.catalog.key, flowId, share.download, share.upload, share.connectCount);
    }
  }

  if (overflowDevices.length > 0) {
    const otherId = "dev:other";
    let otherDl = 0;
    let otherUl = 0;
    let otherConns = 0;
    for (const item of overflowDevices) {
      otherDl += item.download;
      otherUl += item.upload;
      otherConns += item.connectCount;
      for (const [flowId, share] of item.byFlow) {
        addRouteContribution(otherId, item.catalog.key, flowId, share.download, share.upload, share.connectCount);
      }
    }
    const otherMetric = selectMetricValue(otherDl, otherUl, direction);
    if (otherMetric > 0) {
      devices.push({
        id: otherId,
        entryId: null,
        device: null,
        kind: "other",
        name: "",
        displayName: "",
        otherCount: overflowDevices.length,
        downloadBps: otherDl,
        uploadBps: otherUl,
        totalBps: otherDl + otherUl,
        metricValue: otherMetric,
        connectCount: otherConns,
        primaryRouteId: null,
        colorKey: "slate",
      });
    }
  }

  const totalMetricValue = selectMetricValue(totalDownload, totalUpload, direction);
  const mode: WatershedModel["mode"] = totalMetricValue > 0 ? "active" : "zero";

  const activeRouteBuckets = Array.from(routeBuckets.values())
    .sort((a, b) => b.metricValue - a.metricValue || a.flowId - b.flowId);

  let collapsedRouteIds = new Set<string>();
  let collapsedExitTemplates = new Map<string, CollapsedExitTarget[]>();
  let routes: WatershedRouteNode[] = [];

  if (activeRouteBuckets.length > maxRouteRows) {
    const toFoldable = (item: (typeof activeRouteBuckets)[number]): FoldableRouteBucket => ({
      id: `route:flow:${item.flowId}`,
      flowId: item.flowId,
      isDefault: item.meta.isDefault,
      blocked: item.meta.blocked,
      routeLabel: item.meta.routeLabel,
      download: item.download,
      upload: item.upload,
      metricValue: item.metricValue,
      connectCount: item.connectCount,
      deviceKeys: item.deviceKeys,
      sampleDomain: item.meta.sampleDomain,
      exits: item.meta.exits,
    });
    const folded = foldOverflowRoutes({
      kept: activeRouteBuckets.slice(0, maxRouteRows - 1).map(toFoldable),
      overflow: activeRouteBuckets.slice(maxRouteRows - 1).map(toFoldable),
      ribbons,
      snapshot: input.snapshot,
      wanIds,
      includeConnectCount: true,
    });
    routes = folded.routes;
    ribbons = folded.ribbons;
    collapsedRouteIds = folded.collapsedRouteIds;
    collapsedExitTemplates = folded.collapsedExitTemplates;
  } else {
    routes = activeRouteBuckets.map((item): WatershedRouteNode => ({
      id: `route:flow:${item.flowId}`,
      flowId: item.flowId,
      isDefault: item.meta.isDefault,
      ...(item.meta.blocked ? { blocked: true } : {}),
      routeLabel: item.meta.routeLabel,
      downloadBps: item.download,
      uploadBps: item.upload,
      totalBps: item.download + item.upload,
      metricValue: item.metricValue,
      connectCount: item.connectCount,
      deviceCount: item.deviceKeys.size,
      sampleDomain: item.meta.sampleDomain,
      exitIds: [],
      colorKey: "slate",
    }));

    const seenFlowIds = new Set(routes.map((r) => r.flowId));
    const idleConfigured = Array.from(flowCatalog.values())
      .filter((meta) => meta.enabled && !seenFlowIds.has(meta.flowId))
      .sort((a, b) => a.flowId - b.flowId);
    for (const meta of idleConfigured) {
      if (routes.length >= maxRouteRows) break;
      routes.push({
        id: `route:flow:${meta.flowId}`,
        flowId: meta.flowId,
        isDefault: meta.isDefault,
        ...(meta.blocked ? { blocked: true } : {}),
        routeLabel: meta.routeLabel,
        downloadBps: 0,
        uploadBps: 0,
        totalBps: 0,
        metricValue: 0,
        connectCount: 0,
        deviceCount: 0,
        sampleDomain: meta.sampleDomain,
        exitIds: [],
        colorKey: "slate",
      });
    }
  }

  routes = orderRoutesCenterOutward(routes);

  const allCatalogRoutesForColor: WatershedRouteNode[] = Array.from(flowCatalog.values()).map((meta) => ({
    id: `route:flow:${meta.flowId}`,
    flowId: meta.flowId,
    isDefault: meta.isDefault,
    ...(meta.blocked ? { blocked: true } : {}),
    routeLabel: meta.routeLabel,
    downloadBps: 0,
    uploadBps: 0,
    totalBps: 0,
    deviceCount: 0,
    sampleDomain: meta.sampleDomain,
    exitIds: [],
    colorKey: "slate",
  }));
  const routeColorById = assignStableRouteColors([...allCatalogRoutesForColor, ...routes]);
  for (const route of routes) {
    route.colorKey = route.isOtherRoutes ? "slate" : (routeColorById.get(route.id) ?? "slate");
  }
  for (const ribbon of ribbons) {
    ribbon.colorKey = routeColorById.get(ribbon.routeId) ?? "slate";
  }
  for (const dev of devices) {
    let best: WatershedRibbon | null = null;
    for (const r of ribbons) {
      if (r.deviceId !== dev.id) continue;
      if (!best || (r.metricValue ?? r.totalBps) > (best.metricValue ?? best.totalBps)) best = r;
    }
    dev.primaryRouteId = best?.routeId ?? null;
    dev.colorKey = best?.colorKey ?? "slate";
  }

  devices = sortDevicesByRouteBarycenter(
    devices,
    routes,
    ribbons.map((r) => ({ ...r, totalBps: r.metricValue ?? r.totalBps })),
  );

  const { exits, exitEdges, exitById } = buildExitsForRoutes(
    routes,
    input.snapshot,
    flowCatalog,
    collapsedExitTemplates,
    maxIdleExits,
    { useTrafficWeight: true },
  );

  const attributionRows: TrafficAttributionRow[] = [];
  for (const item of activeDevices) {
    for (const [flowId, share] of item.byFlow) {
      const metricValue = selectMetricValue(share.download, share.upload, direction);
      if (metricValue <= 0) continue;
      const meta = ensureFlowMeta(flowId);
      const routeId = `route:flow:${flowId}`;
      const resolved = resolveRouteExits(
        { flowId, isDefault: meta.isDefault, blocked: meta.blocked, routeLabel: meta.routeLabel, exits: meta.exits },
        input.snapshot,
        wanIds,
      );
      const exitCandidates = resolveExitCandidates(resolved.targets, exitById);
      const primaryExit = exitCandidates[0];
      attributionRows.push({
        id: `${item.catalog.key}::${flowId}`,
        deviceId: `dev:${item.catalog.key}`,
        device: item.sourceKind === "lan" ? item.catalog.liveSummary : null,
        sourceKind: item.sourceKind,
        deviceKind: item.catalog.kind,
        deviceName: item.catalog.name,
        deviceDisplayName: item.catalog.displayName,
        deviceIp: item.catalog.ip ?? item.catalog.ipv6,
        deviceUnnamed: item.catalog.isUnnamed,
        routeId,
        flowId,
        isDefault: meta.isDefault,
        ...(meta.blocked ? { blocked: true } : {}),
        routeLabel: meta.routeLabel,
        routeColorKey: routeColorById.get(routeId) ?? "slate",
        sampleDomain: meta.sampleDomain,
        exitId: primaryExit?.id ?? null,
        exitKind: primaryExit?.kind ?? null,
        exitName: primaryExit?.name ?? "",
        exitDisplayName: primaryExit?.displayName ?? "",
        exitWanLink: primaryExit?.wanLink,
        exits: exitCandidates,
        download: share.download,
        upload: share.upload,
        metricValue,
        sharePct: totalMetricValue > 0 ? Math.round((metricValue / totalMetricValue) * 100) : 0,
        connectCount: share.connectCount,
      });
    }
  }
  attributionRows.sort((a, b) => b.metricValue - a.metricValue || a.id.localeCompare(b.id));

  const model: WatershedModel = {
    mode,
    unitMode: "bytes",
    direction,
    stableSlots: false,
    isOnboardingSingleRoute: input.snapshot.needsInitialSetup && routes.length <= 1,
    devices,
    routes,
    exits,
    ribbons,
    exitEdges,
    totalFlowBps: totalDownload + totalUpload,
    totalFlowDownloadBps: totalDownload,
    totalFlowUploadBps: totalUpload,
    totalFlowValue: totalMetricValue,
    totalConnectCount,
  };

  return {
    unitMode: "bytes",
    direction,
    model,
    attributionRows,
    totalDownload,
    totalUpload,
    totalMetricValue,
    totalConnectCount,
    collapsedDeviceIds,
    collapsedRouteIds,
  };
}
