import { lazy, Suspense, useMemo, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Info, Pause, Play, RefreshCw } from "lucide-react";
import { useNavigate } from "react-router";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { SegmentedControl, type SegmentedOption } from "@/components/ui/segmented-control";
import { DomainTraceDrawer } from "@/features/diagnostics/DomainTraceDrawer";
import { DeviceDetailDrawer } from "@/features/overview/DeviceDetailDrawer";
import { useInterpolatedValue, usePageHidden } from "@/features/overview/useOverviewMotion";
import { useOverviewQuery } from "@/features/overview/useOverviewQuery";
import { WanDetailDrawer } from "@/features/overview/WanDetailDrawer";
import type { WatershedFilter } from "@/features/overview/WatershedFlow";
import { CompatibilityDetails } from "@/features/system/RouterCompatibility";
import { useRouterSystem } from "@/features/system/useRouterSystemQuery";
import { useSession } from "@/lib/api/session";
import { fetchMetricConfig, fetchTrafficFlowHistory } from "@/lib/api/traffic-flow";
import { MIN_SUPPORTED_LANDSCAPE_VERSION } from "@/lib/domain/compatibility";
import {
  sampleDomainForRoute,
  type OverviewSnapshot,
  type TopDeviceSummary,
} from "@/lib/domain/overview";
import {
  buildHistoricalTrafficFlow,
  createLiveTrafficSmootherState,
  resolveTrafficHistoryAvailability,
  stepLiveTrafficSmoothing,
  type HistoricalTrafficWindowKey,
  type LiveTrafficSmootherState,
  type TrafficWindowKey,
} from "@/lib/domain/traffic-flow";
import type { TrafficDirection } from "@/lib/domain/watershed";
import { queryKeys } from "@/lib/query-keys";
import { formatBitRate, formatCompactBytes, formatNumber } from "@/lib/utils";
import { TrafficAttributionTable } from "./TrafficAttributionTable";

const WatershedFlow = lazy(() =>
  import("@/features/overview/WatershedFlow").then((mod) => ({ default: mod.WatershedFlow })),
);

type TrafficDrawer =
  | { kind: "wan"; id: string }
  | { kind: "device"; device: TopDeviceSummary }
  | { kind: "trace"; domain: string; device: TopDeviceSummary | null; flowId?: number };

const MINIMUM_ROUTER_VERSION = `v${MIN_SUPPORTED_LANDSCAPE_VERSION}`;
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

export function TrafficInsightsWorkbench() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const session = useSession();
  const pageHidden = usePageHidden();
  const { capabilities, status, notice } = useRouterSystem();

  const [selectedWindow, setSelectedWindow] = useState<TrafficWindowKey | null>(null);
  const [direction, setDirection] = useState<TrafficDirection>("total");
  const [livePaused, setLivePaused] = useState(false);
  const [frozenLiveSnapshot, setFrozenLiveSnapshot] = useState<OverviewSnapshot | null>(null);
  const [expandIdleExits, setExpandIdleExits] = useState(false);
  const [selectedFilter, setSelectedFilter] = useState<WatershedFilter | null>(null);
  const [drawer, setDrawer] = useState<TrafficDrawer | null>(null);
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

  // Resolve requested window cleanly against current availability.
  const candidateWindow = selectedWindow ?? baseAvailability.defaultWindow;
  const preliminaryWindow: TrafficWindowKey = baseAvailability.windows.includes(candidateWindow)
    ? candidateWindow
    : baseAvailability.defaultWindow;

  const isPollingPaused = pageHidden || (preliminaryWindow === "live" && livePaused);
  const { data: liveData, isLoading, isError, refetch } = useOverviewQuery({ paused: isPollingPaused });

  const isCaptureReplay = Boolean(liveData?.capture);
  const displaySnapshot = preliminaryWindow === "live" && livePaused && frozenLiveSnapshot
    ? frozenLiveSnapshot
    : liveData;

  const resetKey = deriveTrafficResetKey(displaySnapshot, session.sessionId);
  const fallbackFlowIds = useMemo(() => deriveFallbackFlowIds(liveData), [liveData]);
  const flowScopeKey = `${resetKey ?? "default"}:${fallbackFlowIds.join(",")}`;

  const historyEnabled = baseAvailability.historySupported && !isCaptureReplay && preliminaryWindow !== "live";
  const historyWindowKey: HistoricalTrafficWindowKey = preliminaryWindow === "live" ? "5m" : preliminaryWindow;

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

  // If the endpoint itself returned 404/501 (`supported: false`) or this is an anonymized capture replay, stay in live view.
  const endpointUnsupported = historyQuery.data?.supported === false;
  const historySupported = baseAvailability.historySupported && !endpointUnsupported && !isCaptureReplay;
  const effectiveWindow: TrafficWindowKey = historySupported ? preliminaryWindow : "live";
  const isLiveMode = effectiveWindow === "live";

  // Step live traffic smoother deterministically (reusing overview-smoothing EMA + hysteresis + <1 Kbps floor).
  const activeLiveSnapshot = isLiveMode && livePaused && frozenLiveSnapshot ? frozenLiveSnapshot : liveData;
  const liveStep = activeLiveSnapshot
    ? stepLiveTrafficSmoothing(smootherState, activeLiveSnapshot, {
        direction,
        resetKey,
        maxIdleExits: expandIdleExits ? 99 : 2,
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
      maxDevices: 6,
      maxRoutes: 6,
      maxIdleExits: expandIdleExits ? 99 : 2,
    });
  }, [isLiveMode, liveData, historyQuery.data, direction, expandIdleExits]);

  const activeView = isLiveMode ? (liveStep?.view ?? null) : historyView;

  // Interpolate live headline download/upload smoothly (500ms); history byte totals display directly.
  const interpolatedLiveDl = useInterpolatedValue(
    isLiveMode && activeView ? activeView.totalDownload : null,
    500,
    resetKey,
  );
  const interpolatedLiveUl = useInterpolatedValue(
    isLiveMode && activeView ? activeView.totalUpload : null,
    500,
    resetKey,
  );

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

  const handleWindowChange = (next: TrafficWindowKey) => {
    setSelectedWindow(next);
    setSelectedFilter(null);
    if (next !== "live") {
      setLivePaused(false);
      setFrozenLiveSnapshot(null);
    }
  };

  const handleDirectionChange = (next: TrafficDirection) => {
    setDirection(next);
    setSelectedFilter(null);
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

  if (isLoading) {
    return (
      <div className="mx-auto w-full max-w-[110rem] px-4 py-6 sm:px-6 lg:px-7">
        <Card>
          <p className="py-12 text-center text-xs text-muted">{t("common.loading")}</p>
        </Card>
      </div>
    );
  }

  if (isError || !liveData) {
    const outdated = !__VISTA_MOCK__ && status === "outdated";
    const errorDesc = __VISTA_MOCK__
      ? t("common.demoErrorDesc")
      : outdated
        ? t("common.errorOutdatedDesc", { minimum: MINIMUM_ROUTER_VERSION })
        : t("common.errorDesc");

    return (
      <div className="mx-auto w-full max-w-[110rem] px-4 py-6 sm:px-6 lg:px-7">
        <Card>
          <div className="flex flex-col items-center gap-3 py-12 text-center">
            <p className="text-sm font-semibold text-ink">{t("common.errorTitle")}</p>
            <p className="max-w-md text-xs text-muted">{errorDesc}</p>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <Button variant="primary" size="sm" onClick={() => void refetch()}>
                <RefreshCw className="h-3.5 w-3.5" />
                {t("common.retry")}
              </Button>
              {outdated && notice ? <CompatibilityDetails notice={notice} /> : null}
            </div>
          </div>
        </Card>
      </div>
    );
  }

  const dlFormatted = isLiveMode
    ? formatBitRate(interpolatedLiveDl ?? activeView?.totalDownload ?? null)
    : formatCompactBytes(activeView ? activeView.totalDownload : null);
  const ulFormatted = isLiveMode
    ? formatBitRate(interpolatedLiveUl ?? activeView?.totalUpload ?? null)
    : formatCompactBytes(activeView ? activeView.totalUpload : null);

  const pageTitle = isLiveMode
    ? t("insights.traffic.title")
    : t("insights.traffic.historyTitle", {
        window: t(`insights.traffic.windowLong.${effectiveWindow}`),
      });

  const selectedWan = drawer?.kind === "wan" && liveData.wanLinks.find((link) => link.id === drawer.id);
  const selectedDevice = drawer?.kind === "device" ? drawer.device : null;
  const openDevice = (device: TopDeviceSummary) => setDrawer({ kind: "device", device });
  const openWan = (id: string) => setDrawer({ kind: "wan", id });
  const openTrace = (domain: string, device: TopDeviceSummary | null = null, flowId?: number) =>
    setDrawer({ kind: "trace", domain, device, flowId });
  const closeDrawer = () => setDrawer(null);

  const showHistoryFallbackNotice = !historySupported && !baseAvailability.unknown && !isCaptureReplay;
  const historyPendingInitial = !isLiveMode && !activeView && historyQuery.isPending;
  const historyErrored = !isLiveMode && historyQuery.isError;

  return (
    <div data-motion-paused={isLiveMode && livePaused ? "true" : undefined}>
      <div className="mx-auto w-full max-w-[110rem] space-y-3.5 px-4 py-4 sm:px-6 lg:px-7">
        <section
          aria-busy={!isLiveMode && historyQuery.isFetching}
          className="rounded-card border border-hairline bg-surface px-4 py-4 shadow-card sm:px-5 lg:px-6"
        >
          {/* Compact header toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-b border-hairline pb-3.5">
            <div className="flex min-w-0 flex-wrap items-center gap-x-5 gap-y-2">
              <div className="flex items-center gap-2">
                {isLiveMode ? (
                  <span
                    aria-hidden="true"
                    className={
                      livePaused
                        ? "size-2 shrink-0 rounded-full bg-hint"
                        : "vista-status-pulse size-2 shrink-0 rounded-full bg-healthy"
                    }
                  />
                ) : null}
                <h2 className="text-sm font-semibold text-ink">{pageTitle}</h2>
                {isLiveMode && livePaused ? (
                  <Badge variant="neutral">{t("insights.traffic.pausedBadge")}</Badge>
                ) : null}
              </div>

              <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1.5 tabular-nums">
                <div className="flex items-baseline gap-1.5">
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted">
                    <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-download" />
                    {t("overview.download")}
                  </span>
                  <strong className="text-xl leading-none font-semibold tracking-tight text-ink">
                    {dlFormatted.value}
                  </strong>
                  {dlFormatted.unit ? (
                    <span className="text-xs font-medium text-hint">{dlFormatted.unit}</span>
                  ) : null}
                </div>

                <span aria-hidden="true" className="hidden h-4 w-px self-center bg-hairline sm:block" />

                <div className="flex items-baseline gap-1.5">
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted">
                    <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-upload" />
                    {t("overview.upload")}
                  </span>
                  <strong className="text-xl leading-none font-semibold tracking-tight text-ink">
                    {ulFormatted.value}
                  </strong>
                  {ulFormatted.unit ? (
                    <span className="text-xs font-medium text-hint">{ulFormatted.unit}</span>
                  ) : null}
                </div>

                {!isLiveMode && activeView?.totalConnectCount !== null && activeView?.totalConnectCount !== undefined ? (
                  <>
                    <span aria-hidden="true" className="hidden h-4 w-px self-center bg-hairline sm:block" />
                    <span className="text-xs text-muted">
                      {t("insights.traffic.connectionsCount", {
                        count: formatNumber(activeView.totalConnectCount),
                      })}
                    </span>
                  </>
                ) : null}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {!isCaptureReplay ? (
                <SegmentedControl
                  options={windowOptions}
                  value={effectiveWindow}
                  onChange={handleWindowChange}
                  ariaLabel={t("insights.traffic.windowLabel")}
                />
              ) : null}

              <SegmentedControl
                options={directionOptions}
                value={direction}
                onChange={handleDirectionChange}
                ariaLabel={t("insights.traffic.directionLabel")}
              />

              {isLiveMode ? (
                <Button
                  variant="secondary"
                  size="xs"
                  data-action="toggle-live-pause"
                  onClick={handleTogglePause}
                >
                  {livePaused ? (
                    <Play className="size-3.5" strokeWidth={1.8} aria-hidden="true" />
                  ) : (
                    <Pause className="size-3.5" strokeWidth={1.8} aria-hidden="true" />
                  )}
                  {t(livePaused ? "insights.traffic.resume" : "insights.traffic.pause")}
                </Button>
              ) : (
                <Button
                  variant="secondary"
                  size="xs"
                  data-action="refresh-traffic-history"
                  disabled={historyQuery.isFetching}
                  onClick={() => void historyQuery.refetch()}
                >
                  <RefreshCw
                    className={`size-3.5 ${historyQuery.isFetching ? "motion-safe:animate-spin" : ""}`}
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  {t("insights.traffic.refresh")}
                </Button>
              )}
            </div>
          </div>

          {showHistoryFallbackNotice ? (
            <div
              role="status"
              className="mt-3 flex items-start gap-2 rounded-[8px] bg-surface-subtle px-3 py-2 text-xs leading-relaxed text-muted"
            >
              <Info className="mt-0.5 size-3.5 shrink-0 text-hint" strokeWidth={1.8} aria-hidden="true" />
              <span>{t("insights.traffic.historyUnavailable")}</span>
            </div>
          ) : null}

          {historyErrored ? (
            <div
              role="status"
              className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-warn/25 bg-warn-soft px-3 py-2 text-xs text-warn"
            >
              <span>{t("insights.traffic.historyLoadError")}</span>
              <Button variant="secondary" size="xs" onClick={() => void historyQuery.refetch()}>
                {t("common.retry")}
              </Button>
            </div>
          ) : null}

          {historyPendingInitial ? (
            <p className="py-12 text-center text-xs text-muted">{t("common.loading")}</p>
          ) : activeView ? (
            <Suspense fallback={<p className="py-12 text-center text-xs text-muted">{t("common.loading")}</p>}>
              <WatershedFlow
                data={liveData}
                model={activeView.model}
                selectedFilter={selectedFilter}
                onToggleFilter={setSelectedFilter}
                onExpandIdleExits={() => setExpandIdleExits(true)}
                onSelectDevice={openDevice}
                onSelectWan={(link) => openWan(link.id)}
                onTraceRoute={(domain, flowId) => openTrace(domain, null, flowId)}
                onConfigureNetwork={() => navigate("/network/topology")}
              />
            </Suspense>
          ) : null}
        </section>

        {activeView ? (
          <TrafficAttributionTable
            rows={activeView.attributionRows}
            unitMode={activeView.unitMode}
            direction={direction}
            capture={isCaptureReplay}
            selectedFilter={selectedFilter}
            collapsedDeviceIds={activeView.collapsedDeviceIds}
            collapsedRouteIds={activeView.collapsedRouteIds}
            onClearFilter={() => setSelectedFilter(null)}
            onSelectDevice={openDevice}
            onSelectWan={(link) => openWan(link.id)}
            onTraceRoute={openTrace}
          />
        ) : null}
      </div>

      {selectedWan ? (
        <WanDetailDrawer
          key={selectedWan.id}
          link={selectedWan}
          capture={isCaptureReplay}
          onClose={closeDrawer}
        />
      ) : null}
      {selectedDevice ? (
        <DeviceDetailDrawer
          device={selectedDevice}
          capture={isCaptureReplay}
          onClose={closeDrawer}
          onTrace={() => openTrace(sampleDomainForRoute(selectedDevice.routeLabel, liveData), selectedDevice)}
        />
      ) : null}
      {drawer?.kind === "trace" ? (
        <DomainTraceDrawer
          open
          onOpenChange={(open) => { if (!open) closeDrawer(); }}
          snapshot={liveData}
          initialDomain={drawer.domain}
          deviceContext={drawer.device}
          flowId={drawer.flowId}
          onManageNetwork={() => navigate("/network/flows")}
        />
      ) : null}
    </div>
  );
}
