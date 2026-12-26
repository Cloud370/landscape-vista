import { lazy, Suspense, useState } from "react";
import { AlertTriangle, ChevronDown, ChevronUp, Info, Pause, Play, RefreshCw } from "lucide-react";
import { useNavigate } from "react-router";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { PageStateCard } from "@/components/ui/page-state";
import { SegmentedControl } from "@/components/ui/segmented-control";
import type { FocusTarget, WatershedFilter } from "@/features/overview/WatershedFlow";
import { CompatibilityDetails } from "@/features/system/RouterCompatibility";
import { MIN_SUPPORTED_LANDSCAPE_VERSION } from "@/lib/domain/compatibility";
import { sampleDomainForRoute, type TopDeviceSummary } from "@/lib/domain/overview";
import { useMediaQuery } from "@/lib/hooks/useMediaQuery";
import { TrafficAttributionTable } from "./TrafficAttributionTable";
import { TrafficHeadline } from "./TrafficHeadline";
import { useTrafficInsightsData } from "./useTrafficInsightsData";

const WatershedFlow = lazy(() =>
  import("@/features/overview/WatershedFlow").then((mod) => ({ default: mod.WatershedFlow })),
);
const DeviceDetailDrawer = lazy(() =>
  import("@/features/overview/DeviceDetailDrawer").then((mod) => ({ default: mod.DeviceDetailDrawer })),
);
const WanDetailDrawer = lazy(() =>
  import("@/features/overview/WanDetailDrawer").then((mod) => ({ default: mod.WanDetailDrawer })),
);
const DomainTraceDrawer = lazy(() =>
  import("@/features/diagnostics/DomainTraceDrawer").then((mod) => ({ default: mod.DomainTraceDrawer })),
);

type TrafficDrawer =
  | { kind: "wan"; id: string }
  | { kind: "device"; device: TopDeviceSummary }
  | { kind: "trace"; domain: string; device: TopDeviceSummary | null; flowId?: number };

const MINIMUM_ROUTER_VERSION = `v${MIN_SUPPORTED_LANDSCAPE_VERSION}`;

function formatCutoffTime(ms: number): string {
  return new Date(ms).toTimeString().slice(0, 8);
}

export function TrafficInsightsWorkbench() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [expandIdleExits, setExpandIdleExits] = useState(false);
  const [selectedFilter, setSelectedFilter] = useState<WatershedFilter | null>(null);
  const [tableFocus, setTableFocus] = useState<FocusTarget | null>(null);
  const [drawer, setDrawer] = useState<TrafficDrawer | null>(null);
  const constrained = useMediaQuery("(max-width: 767px), (max-height: 800px)");
  const [diagramExpanded, setDiagramExpanded] = useState<boolean | null>(null);
  const showDiagram = diagramExpanded ?? !constrained;

  const vm = useTrafficInsightsData({
    expandIdleExits,
    onResetFilter: () => {
      setSelectedFilter(null);
      setTableFocus(null);
    },
  });

  if (vm.isLoading) {
    return <PageStateCard kind="loading" description={t("common.loading")} />;
  }

  if (vm.isError || !vm.liveData) {
    const outdated = !__VISTA_MOCK__ && vm.status === "outdated";
    const errorDesc = __VISTA_MOCK__
      ? t("common.demoErrorDesc")
      : outdated
        ? t("common.errorOutdatedDesc", { minimum: MINIMUM_ROUTER_VERSION })
        : t("common.errorDesc");

    return (
      <PageStateCard
        kind="error"
        title={t("common.errorTitle")}
        description={errorDesc}
        retryLabel={t("common.retry")}
        onRetry={() => void vm.refetch()}
        accessory={outdated && vm.notice ? <CompatibilityDetails notice={vm.notice} /> : null}
      />
    );
  }

  const { liveData, activeView } = vm;
  const selectedWan = drawer?.kind === "wan" && liveData.wanLinks.find((link) => link.id === drawer.id);
  const selectedDevice = drawer?.kind === "device" ? drawer.device : null;
  const openDevice = (device: TopDeviceSummary) => setDrawer({ kind: "device", device });
  const openWan = (id: string) => setDrawer({ kind: "wan", id });
  const openTrace = (domain: string, device: TopDeviceSummary | null = null, flowId?: number) =>
    setDrawer({ kind: "trace", domain, device, flowId });
  const closeDrawer = () => setDrawer(null);

  const scopeWindowLabel =
    vm.effectiveWindow === "live"
      ? t("insights.traffic.windows.live")
      : t(`insights.traffic.windowLong.${vm.effectiveWindow}`);
  const scopeLabel = t("insights.traffic.table.scopeEcho", {
    window: scopeWindowLabel,
    direction: t(`insights.traffic.directions.${vm.direction}`),
  });

  return (
    <div data-motion-paused={vm.isLiveMode && vm.livePaused ? "true" : undefined}>
      <div className="mx-auto w-full max-w-[110rem] px-4 py-4 sm:px-6 lg:px-7">
        <section
          aria-busy={vm.historyFetching}
          className="rounded-card border border-hairline bg-surface shadow-card"
        >
          <div className="px-4 pt-4 pb-3 sm:px-5 lg:px-6">
            {/* Compact header toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-b border-hairline pb-3.5">
            <TrafficHeadline
              isLiveMode={vm.isLiveMode}
              livePaused={vm.livePaused}
              isSwitchingWindow={vm.isSwitchingWindow}
              pageTitle={vm.pageTitle}
              totalDownload={activeView ? activeView.totalDownload : null}
              totalUpload={activeView ? activeView.totalUpload : null}
              totalConnectCount={activeView?.totalConnectCount ?? null}
              resetKey={vm.resetKey}
            />

            <div className="flex flex-wrap items-center gap-2">
              {!vm.isCaptureReplay ? (
                <SegmentedControl
                  options={vm.windowOptions}
                  value={vm.effectiveWindow}
                  onChange={vm.handleWindowChange}
                  ariaLabel={t("insights.traffic.windowLabel")}
                />
              ) : null}

              <SegmentedControl
                options={vm.directionOptions}
                value={vm.direction}
                onChange={vm.handleDirectionChange}
                ariaLabel={t("insights.traffic.directionLabel")}
              />

              {vm.isLiveMode ? (
                <Button
                  variant="secondary"
                  size="xs"
                  data-action="toggle-live-pause"
                  onClick={vm.handleTogglePause}
                >
                  {vm.livePaused ? (
                    <Play className="size-3.5" strokeWidth={1.8} aria-hidden="true" />
                  ) : (
                    <Pause className="size-3.5" strokeWidth={1.8} aria-hidden="true" />
                  )}
                  {t(vm.livePaused ? "insights.traffic.resume" : "insights.traffic.pause")}
                </Button>
              ) : (
                <Button
                  variant="secondary"
                  size="xs"
                  data-action="refresh-traffic-history"
                  disabled={vm.historyFetching}
                  onClick={vm.handleRefreshHistory}
                >
                  <RefreshCw
                    className={`size-3.5 ${vm.historyFetching ? "motion-safe:animate-spin" : ""}`}
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  {t("insights.traffic.refresh")}
                </Button>
              )}
              {activeView ? (
                <Button
                  variant="secondary"
                  size="xs"
                  aria-expanded={showDiagram}
                  aria-controls="traffic-diagram"
                  onClick={() => setDiagramExpanded(!showDiagram)}
                >
                  {showDiagram ? <ChevronUp aria-hidden="true" /> : <ChevronDown aria-hidden="true" />}
                  {t(showDiagram ? "insights.traffic.hideDiagram" : "insights.traffic.showDiagram")}
                </Button>
              ) : null}
            </div>
          </div>

          {vm.historyMeta ? (
            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-xs text-hint tabular-nums">
              <span>{t("insights.traffic.historyScopeNote")}</span>
              <span className="shrink-0">
                {t("insights.traffic.asOf", { time: formatCutoffTime(vm.historyMeta.fetchedAtMs) })}
              </span>
            </div>
          ) : null}

          {vm.partialNoticeText ? (
            <div
              role="status"
              className="mt-2.5 flex items-start gap-2 rounded-[8px] border border-warn/25 bg-warn-soft px-3 py-2 text-xs leading-relaxed text-warn"
            >
              <AlertTriangle className="mt-0.5 size-3.5 shrink-0" strokeWidth={1.8} aria-hidden="true" />
              <span>{vm.partialNoticeText}</span>
            </div>
          ) : null}

          {vm.showHistoryFallbackNotice ? (
            <div
              role="status"
              className="mt-3 flex items-start gap-2 rounded-[8px] bg-surface-subtle px-3 py-2 text-xs leading-relaxed text-muted"
            >
              <Info className="mt-0.5 size-3.5 shrink-0 text-hint" strokeWidth={1.8} aria-hidden="true" />
              <span>{t("insights.traffic.historyUnavailable")}</span>
            </div>
          ) : null}

          {vm.historyErrored ? (
            <div
              role="status"
              className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-warn/25 bg-warn-soft px-3 py-2 text-xs text-warn"
            >
              <span>{t("insights.traffic.historyLoadError")}</span>
              <Button variant="secondary" size="xs" onClick={vm.handleRefreshHistory}>
                {t("common.retry")}
              </Button>
            </div>
          ) : null}

          {vm.historyPendingInitial ? (
            <p className="py-12 text-center text-xs text-muted">{t("common.loading")}</p>
          ) : null}
          {activeView ? (
            <div id="traffic-diagram" hidden={!showDiagram}>
              {showDiagram ? (
                  <Suspense fallback={<p className="py-12 text-center text-xs text-muted">{t("common.loading")}</p>}>
                    <WatershedFlow
                      data={liveData}
                      model={activeView.model}
                      selectedFilter={selectedFilter}
                      externalFocus={tableFocus}
                      onToggleFilter={setSelectedFilter}
                      onExpandIdleExits={() => setExpandIdleExits(true)}
                      onSelectDevice={openDevice}
                      onSelectWan={(link) => openWan(link.id)}
                      onTraceRoute={(domain, flowId) => openTrace(domain, null, flowId)}
                      onConfigureNetwork={() => navigate("/network/topology")}
                    />
                  </Suspense>
              ) : null}
            </div>
          ) : null}
          </div>

          {activeView ? (
            <TrafficAttributionTable
              variant="embedded"
              scopeLabel={scopeLabel}
              rows={activeView.attributionRows}
              unitMode={activeView.unitMode}
              direction={vm.direction}
              isLiveMode={vm.isLiveMode}
              capture={vm.isCaptureReplay}
              selectedFilter={selectedFilter}
              collapsedDeviceIds={activeView.collapsedDeviceIds}
              collapsedRouteIds={activeView.collapsedRouteIds}
              onClearFilter={() => setSelectedFilter(null)}
              onHoverFocus={setTableFocus}
              onSelectDevice={openDevice}
              onSelectWan={(link) => openWan(link.id)}
              onTraceRoute={openTrace}
            />
          ) : null}
        </section>
      </div>

      {selectedWan ? (
        <Suspense fallback={null}>
          <WanDetailDrawer
            key={selectedWan.id}
            link={selectedWan}
            capture={vm.isCaptureReplay}
            onClose={closeDrawer}
          />
        </Suspense>
      ) : null}
      {selectedDevice ? (
        <Suspense fallback={null}>
          <DeviceDetailDrawer
            device={selectedDevice}
            capture={vm.isCaptureReplay}
            onClose={closeDrawer}
            onTrace={() => openTrace(sampleDomainForRoute(selectedDevice.routeLabel, liveData), selectedDevice)}
          />
        </Suspense>
      ) : null}
      {drawer?.kind === "trace" ? (
        <Suspense fallback={null}>
          <DomainTraceDrawer
            open
            onOpenChange={(open) => { if (!open) closeDrawer(); }}
            snapshot={liveData}
            initialDomain={drawer.domain}
            deviceContext={drawer.device}
            flowId={drawer.flowId}
            onManageNetwork={() => navigate("/network/flows")}
          />
        </Suspense>
      ) : null}
    </div>
  );
}
