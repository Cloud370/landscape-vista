import type { LandscapeMetricConfig } from "@landscape-router/types/api/schemas/index.ts";
import type { BackendCapability } from "./compatibility.ts";
import { insightAvailability } from "./insights.ts";
import type { DeviceKind, TopDeviceSummary, WanLinkSummary } from "./overview.ts";
import type {
  TrafficDirection,
  TrafficSourceKind,
  TrafficUnitMode,
  WatershedExitKind,
  WatershedFlowColorKey,
  WatershedModel,
} from "./watershed.ts";

export type HistoricalTrafficWindowKey = "5m" | "15m" | "1h" | "24h";
export type TrafficWindowKey = "live" | HistoricalTrafficWindowKey;

export const TRAFFIC_WINDOW_MS: Record<HistoricalTrafficWindowKey, number> = {
  "5m": 5 * 60_000,
  "15m": 15 * 60_000,
  "1h": 60 * 60_000,
  "24h": 24 * 60 * 60_000,
};

interface TrafficHistoryAvailability {
  historySupported: boolean;
  unknown: boolean;
  windows: readonly TrafficWindowKey[];
  defaultWindow: TrafficWindowKey;
  retentionNarrowed: boolean;
}

export function resolveTrafficHistoryAvailability(
  capabilities: readonly BackendCapability[] | null | undefined,
  metricConfig?: LandscapeMetricConfig | null,
): TrafficHistoryAvailability {
  if (capabilities == null) {
    return {
      historySupported: false,
      unknown: true,
      windows: ["live"],
      defaultWindow: "live",
      retentionNarrowed: false,
    };
  }
  const avail = insightAvailability(capabilities, metricConfig ?? undefined);
  if (!avail.connectionHistory) {
    return {
      historySupported: false,
      unknown: false,
      windows: ["live"],
      defaultWindow: "live",
      retentionNarrowed: false,
    };
  }
  const effectiveDays = metricConfig?.connect?.summary_retention_days ?? metricConfig?.connect?.retention_1d_days;
  const allow24h = effectiveDays === undefined || effectiveDays >= 1;
  return {
    historySupported: true,
    unknown: false,
    windows: allow24h ? ["live", "5m", "15m", "1h", "24h"] : ["live", "5m", "15m", "1h"],
    defaultWindow: "5m",
    retentionNarrowed: !allow24h,
  };
}

export function resolveTrafficWindowSelection(params: {
  availability: TrafficHistoryAvailability;
  selectedWindow: TrafficWindowKey | null;
  endpointUnsupported: boolean;
  isCaptureReplay: boolean;
  pageHidden: boolean;
  livePaused: boolean;
}): {
  historySupported: boolean;
  effectiveWindow: TrafficWindowKey;
  isLiveMode: boolean;
  historyEnabled: boolean;
  livePollingPaused: boolean;
} {
  const historySupported =
    params.availability.historySupported && !params.endpointUnsupported && !params.isCaptureReplay;
  const candidate = params.selectedWindow ?? params.availability.defaultWindow;
  const effectiveWindow: TrafficWindowKey = historySupported
    ? (params.availability.windows.includes(candidate) ? candidate : params.availability.defaultWindow)
    : "live";
  const isLiveMode = effectiveWindow === "live";
  const historyEnabled = historySupported && !isLiveMode;
  const livePollingPaused = params.pageHidden || !isLiveMode || params.livePaused;
  return {
    historySupported,
    effectiveWindow,
    isLiveMode,
    historyEnabled,
    livePollingPaused,
  };
}

export function selectMetricValue(download: number, upload: number, direction: TrafficDirection): number {
  if (direction === "download") return Math.max(0, download);
  if (direction === "upload") return Math.max(0, upload);
  return Math.max(0, download) + Math.max(0, upload);
}

export interface TrafficExitCandidate {
  id: string;
  kind: WatershedExitKind;
  name: string;
  displayName: string;
  wanLink?: WanLinkSummary;
}

export interface TrafficAttributionRow {
  id: string;
  deviceId: string;
  device: TopDeviceSummary | null;
  sourceKind?: TrafficSourceKind;
  deviceKind: DeviceKind;
  deviceName: string;
  deviceDisplayName: string;
  deviceIp: string | null;
  deviceUnnamed: boolean;
  routeId: string;
  flowId?: number;
  isDefault?: boolean;
  isUnattributed?: boolean;
  blocked?: boolean;
  routeLabel: string;
  routeColorKey: WatershedFlowColorKey;
  sampleDomain: string;
  exitId: string | null;
  exitKind: WatershedExitKind | null;
  exitName: string;
  exitDisplayName: string;
  exitWanLink?: WanLinkSummary;
  exits: TrafficExitCandidate[];
  download: number;
  upload: number;
  metricValue: number;
  sharePct: number;
  connectCount: number | null;
}

export interface TrafficFlowView {
  unitMode: TrafficUnitMode;
  direction: TrafficDirection;
  model: WatershedModel;
  attributionRows: TrafficAttributionRow[];
  totalDownload: number;
  totalUpload: number;
  totalMetricValue: number;
  totalConnectCount: number | null;
  /** Maps collapsed device IDs to "dev:other" and collapsed route IDs to "route:other" for click-to-filter. */
  collapsedDeviceIds: ReadonlySet<string>;
  collapsedRouteIds: ReadonlySet<string>;
}
