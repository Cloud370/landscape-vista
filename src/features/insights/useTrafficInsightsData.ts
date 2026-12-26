import { useMemo, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import type { SegmentedOption } from "@/components/ui/segmented-control";
import { usePageHidden } from "@/features/overview/useOverviewMotion";
import { useOverviewQuery } from "@/features/overview/useOverviewQuery";
import { useRouterSystem } from "@/features/system/useRouterSystemQuery";
import { useSession } from "@/lib/api/session";
import { fetchMetricConfig, fetchTrafficFlowHistory } from "@/lib/api/traffic-flow";
import type { OverviewSnapshot } from "@/lib/domain/overview";
import {
  buildHistoricalTrafficFlow,
  createLiveTrafficSmootherState,
  resolveTrafficHistoryAvailability,
  resolveTrafficWindowSelection,
  stepLiveTrafficSmoothing,
  type HistoricalTrafficWindowKey,
  type LiveTrafficSmootherState,
  type TrafficWindowKey,
} from "@/lib/domain/traffic-flow";
import type { TrafficDirection } from "@/lib/domain/watershed";
import { queryKeys } from "@/lib/query-keys";

const ALL_WINDOWS: readonly TrafficWindowKey[] = ["live", "5m", "15m", "1h", "24h"];

function deriveTrafficResetKey(data: OverviewSnapshot | undefined, sessionId: string | null): string | null {
  if (!data) return null;
  if (__VISTA_MOCK__) {
    return [
      data.capture?.version ?? "live-sim",
      data.vitals.hardware.cpuModel,
      data.wanLinks.map((w) => `${w.id}:${w.state}:${w.downloadBps}`).join(","),
      data.lan.online,
    ].join("|");
  }
  return sessionId ?? "live";
}

function deriveFallbackFlowIds(data: OverviewSnapshot | undefined): number[] {
  if (!data) return [0];
  const ids = new Set<number>([0]);
  for (const r of data.routes ?? []) {
    if (r.flowId !== undefined) ids.add(r.flowId);
  }
  for (const p of data.tracePolicies) {
    if (!p.blocked && p.flowId !== undefined) ids.add(p.flowId);
  }
  for (const d of data.topDevices) {
    for (const s of d.routeShares ?? []) {
      if (s.flowId !== undefined) ids.add(s.flowId);
    }
  }
  return Array.from(ids).sort((a, b) => a - b);
}

export function useTrafficInsightsData(options: {
  expandIdleExits: boolean;
  onResetFilter: () => void;
}) {
  const { t } = useTranslation();
  const session = useSession();
  const pageHidden = usePageHidden();
  const { capabilities, status, notice } = useRouterSystem();

  const [selectedWindow, setSelectedWindow] = useState<TrafficWindowKey | null>(null);
  const [direction, setDirection] = useState<TrafficDirection>("total");
  const [livePaused, setLivePaused] = useState(false);
  const [frozenLiveSnapshot, setFrozenLiveSnapshot] = useState<OverviewSnapshot | null>(null);
  const [smootherState, setSmootherState] = useState<LiveTrafficSmootherState>(createLiveTrafficSmootherState);

  const metricConfigQuery = useQuery({
    queryKey: queryKeys.insights.metricConfig,
    queryFn: ({ signal }) => fetchMetricConfig(signal),
    staleTime: 60_000,
    retry: false,
    refetchOnWindowFocus: false,
  });

  const baseAvailability = useMemo(
    () => resolveTrafficHistoryAvailability(capabilities, metricConfigQuery.data),
    [capabilities, metricConfigQuery.data],
  );

  // Track when the history endpoint itself returned `supported: false` for the current session
  // and capability set so fallback-to-live immediately resumes 5s live polling.
  const endpointScope = `${session.sessionId ?? "anon"}:${capabilities?.join(",") ?? "null"}:${metricConfigQuery.data?.connect?.enabled ?? "u"}`;
  const [unsupportedEndpointScope, setUnsupportedEndpointScope] = useState<string | null>(null);
  const endpointKnownUnsupported = unsupportedEndpointScope === endpointScope;

  const preliminarySelection = resolveTrafficWindowSelection({
    availability: baseAvailability,
    selectedWindow,
    endpointUnsupported: endpointKnownUnsupported,
    isCaptureReplay: false,
    pageHidden,
    livePaused,
  });

  const { data: liveData, isLoading, isError, refetch } = useOverviewQuery({
    paused: preliminarySelection.livePollingPaused,
  });

  const isCaptureReplay = Boolean(liveData?.capture);
  const displaySnapshot = preliminarySelection.isLiveMode && livePaused && frozenLiveSnapshot
    ? frozenLiveSnapshot
    : liveData;

  const resetKey = deriveTrafficResetKey(displaySnapshot, session.sessionId);
  const fallbackFlowIds = useMemo(() => deriveFallbackFlowIds(liveData), [liveData]);
  const flowScopeKey = `${resetKey ?? "default"}:${fallbackFlowIds.join(",")}`;

  const historyEnabled = preliminarySelection.historyEnabled && !isCaptureReplay;
  const historyWindowKey: HistoricalTrafficWindowKey =
    preliminarySelection.effectiveWindow === "live" ? "5m" : preliminarySelection.effectiveWindow;

  const historyQuery = useQuery({
    queryKey: queryKeys.insights.trafficHistory(historyWindowKey, direction, flowScopeKey),
    enabled: historyEnabled && Boolean(liveData),
    placeholderData: keepPreviousData,
    staleTime: 15_000,
    retry: false,
    refetchOnWindowFocus: false,
    queryFn: ({ signal }) => fetchTrafficFlowHistory(
      { window: historyWindowKey, direction, fallbackFlowIds },
      signal,
    ),
  });

  const endpointUnsupported = endpointKnownUnsupported || historyQuery.data?.supported === false;
  if (historyQuery.data?.supported === false && unsupportedEndpointScope !== endpointScope) {
    setUnsupportedEndpointScope(endpointScope);
  } else if (historyQuery.data?.supported === true && unsupportedEndpointScope === endpointScope) {
    setUnsupportedEndpointScope(null);
  }

  const finalSelection = resolveTrafficWindowSelection({
    availability: baseAvailability,
    selectedWindow,
    endpointUnsupported,
    isCaptureReplay,
    pageHidden,
    livePaused,
  });
  const { historySupported, effectiveWindow, isLiveMode } = finalSelection;

  const activeLiveSnapshot = isLiveMode && livePaused && frozenLiveSnapshot ? frozenLiveSnapshot : liveData;
  const liveStep = isLiveMode && activeLiveSnapshot
    ? stepLiveTrafficSmoothing(smootherState, activeLiveSnapshot, {
        direction,
        resetKey,
        maxDevices: 10,
        maxRoutes: 10,
        maxIdleExits: options.expandIdleExits ? 99 : 6,
        noiseFloorBps: 128,
      })
    : null;
  if (liveStep && liveStep.state !== smootherState) {
    setSmootherState(liveStep.state);
  }

  const historyView = useMemo(() => {
    if (isLiveMode || !liveData || !historyQuery.data?.supported) return null;
    return buildHistoricalTrafficFlow({
      stats: historyQuery.data.stats,
      snapshot: liveData,
      lanDevices: historyQuery.data.lanDevices,
      enrolledDevices: historyQuery.data.enrolledDevices,
      networks: historyQuery.data.networks,
      flows: historyQuery.data.flows,
      direction,
      maxDevices: 10,
      maxRoutes: 10,
      maxIdleExits: options.expandIdleExits ? 99 : 6,
    });
  }, [isLiveMode, liveData, historyQuery.data, direction, options.expandIdleExits]);

  const activeView = isLiveMode ? (liveStep?.view ?? null) : historyView;

  const windowOptions: readonly SegmentedOption<TrafficWindowKey>[] = useMemo(() => {
    const visibleKeys = historySupported
      ? baseAvailability.windows
      : ALL_WINDOWS.filter((w) => w !== "24h" || !baseAvailability.retentionNarrowed);
    return visibleKeys.map((key) => ({
      value: key,
      label: t(`insights.traffic.windows.${key}`),
      disabled: !historySupported && key !== "live",
    }));
  }, [baseAvailability.windows, baseAvailability.retentionNarrowed, historySupported, t]);

  const directionOptions: readonly SegmentedOption<TrafficDirection>[] = useMemo(
    () => [
      { value: "total", label: t("insights.traffic.directions.total") },
      { value: "download", label: t("insights.traffic.directions.download") },
      { value: "upload", label: t("insights.traffic.directions.upload") },
    ],
    [t],
  );

  const displayedHistoryWindow: HistoricalTrafficWindowKey =
    historyQuery.isPlaceholderData && historyQuery.data?.supported
      ? historyQuery.data.window
      : historyWindowKey;
  const pageTitle = isLiveMode
    ? t("insights.traffic.title")
    : t("insights.traffic.historyTitle", {
        window: t(`insights.traffic.windowLong.${displayedHistoryWindow}`),
      });

  const handleWindowChange = (next: TrafficWindowKey) => {
    setSelectedWindow(next);
    options.onResetFilter();
  };

  const handleDirectionChange = (next: TrafficDirection) => {
    setDirection(next);
    options.onResetFilter();
  };

  const handleTogglePause = () => {
    setLivePaused((prev) => {
      if (!prev && liveData) {
        setFrozenLiveSnapshot(liveData);
      } else {
        setFrozenLiveSnapshot(null);
      }
      return !prev;
    });
  };

  const handleRefreshHistory = () => Promise.all([historyQuery.refetch(), refetch()]);
  const handleRefreshLive = async () => {
    const result = await refetch();
    if (result.data) setFrozenLiveSnapshot(result.data);
  };

  const historyMeta = !isLiveMode && historyQuery.data?.supported ? historyQuery.data : null;
  const partialNoticeText = historyMeta?.partial && historyMeta.partialReasons.length > 0
    ? t("insights.traffic.partialNotice", {
        reasons: historyMeta.partialReasons
          .map((reason) => t(`insights.traffic.partialReasons.${reason}`))
          .join(" · "),
      })
    : null;

  return {
    status,
    notice,
    liveData,
    isLoading,
    isError,
    refetch,
    resetKey,
    direction,
    livePaused,
    effectiveWindow,
    isLiveMode,
    isCaptureReplay,
    pageTitle,
    activeView,
    windowOptions,
    directionOptions,
    historyMeta,
    partialNoticeText,
    showHistoryFallbackNotice: !historySupported && !baseAvailability.unknown && !isCaptureReplay,
    historyPendingInitial: !isLiveMode && !activeView && historyQuery.isPending,
    historyErrored: !isLiveMode && historyQuery.isError,
    historyFetching: !isLiveMode && historyQuery.isFetching,
    isSwitchingWindow: !isLiveMode && historyQuery.isPlaceholderData && historyQuery.isFetching,
    handleWindowChange,
    handleDirectionChange,
    handleTogglePause,
    handleRefreshHistory,
    handleRefreshLive,
  };
}
