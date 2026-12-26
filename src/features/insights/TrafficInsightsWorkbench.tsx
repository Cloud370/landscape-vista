import { CanvasSkeleton } from "@/components/ui/workbench-skeleton";
import { lazy, Suspense, useState, type ReactNode } from "react";
import { AlertTriangle, ChartNoAxesCombined, Info } from "lucide-react";
import { useNavigate } from "react-router";
import { useTranslation } from "react-i18next";
import { RefreshButton } from "@/components/ui/refresh-button";
import { WorkspaceLoading } from "@/components/layout/WorkspaceLoading";
import { WorkspaceFrame } from "@/components/layout/WorkspaceFrame";
import { Button } from "@/components/ui/button";
import { EmptyResult } from "@/components/ui/data-view/empty";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { LedgerFrame } from "@/components/ui/ledger-frame";
import { ScopePicker } from "@/components/ui/scope-picker";
import { WorkbenchBar, WorkbenchViewTabs } from "@/components/ui/workbench-bar";
import type { FocusTarget, WatershedFilter } from "@/features/overview/WatershedFlow";
import { CompatibilityDetails } from "@/features/system/RouterCompatibility";
import { MIN_SUPPORTED_LANDSCAPE_VERSION } from "@/lib/domain/compatibility";
import { sampleDomainForRoute, type TopDeviceSummary } from "@/lib/domain/overview";
import type { WatershedModel } from "@/lib/domain/watershed";
import { InsightToolbarAction } from "./InsightToolbarAction";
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
  const [drawer, setDrawer] = useState<TrafficDrawer | null>(null);
  const [showDiagram, setShowDiagram] = useState(true);

  const vm = useTrafficInsightsData({
    expandIdleExits,
    onResetFilter: () => setSelectedFilter(null),
  });

  if (vm.isLoading) return <WorkspaceLoading />;

  if (vm.isError || !vm.liveData) {
    const outdated = !__VISTA_MOCK__ && vm.status === "outdated";
    const errorDesc = __VISTA_MOCK__
      ? t("common.demoErrorDesc")
      : outdated
        ? t("common.errorOutdatedDesc", { minimum: MINIMUM_ROUTER_VERSION })
        : t("common.errorDesc");

    return (
      <WorkspaceFrame>
        <LedgerFrame label={t("insights.traffic.table.title")} state={{
          kind: "error", message: errorDesc,
          action: <>
            <Button size="sm" onClick={() => void vm.refetch()}>{t("common.retry")}</Button>
            {outdated && vm.notice && <CompatibilityDetails notice={vm.notice} />}
          </>,
        }} />
      </WorkspaceFrame>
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

  const renderBar = (controls?: { scope: ReactNode; search: ReactNode; tools: ReactNode }) => (
    <WorkbenchBar
      heading={
        <h1 className="text-sm font-semibold text-ink">
          <GuideHoverCard
            topic="trafficAttribution"
            facts={[
              {
                label: t("insights.traffic.windowLabel"),
                value: vm.windowOptions.find((option) => option.value === vm.effectiveWindow)?.label ?? vm.effectiveWindow,
              },
            ]}
          >
            {t("nav.sub.insightsTraffic")}
          </GuideHoverCard>
        </h1>
      }
      views={
        <div className="flex min-w-0 items-center gap-1.5">
          {!vm.isCaptureReplay && <ScopePicker label={t("insights.traffic.windowLabel")} value={vm.effectiveWindow}
            options={vm.windowOptions.filter((option) => !option.disabled)} onChange={vm.handleWindowChange} />}
          <WorkbenchViewTabs label={t("insights.traffic.directionLabel")} value={vm.direction}
            items={vm.directionOptions} onChange={vm.handleDirectionChange} />
        </div>
      }
      {...controls}
      actions={
        <>
          {activeView && <InsightToolbarAction visibleLabel icon={ChartNoAxesCombined}
            label={t(showDiagram ? "insights.traffic.hideDiagram" : "insights.traffic.showDiagram")}
            data-action="toggle-traffic-diagram" aria-expanded={showDiagram} aria-controls="traffic-diagram"
            onClick={() => setShowDiagram(!showDiagram)} />}
          {vm.isLiveMode && <Button type="button" size="sm" variant={vm.livePaused ? "subtle" : "ghost"}
            data-action="pause-traffic-live" onClick={vm.handleTogglePause}>
            {t(vm.livePaused ? "collection.resumeLive" : "collection.pauseLive")}
          </Button>}
          <RefreshButton label={t("insights.traffic.refresh")} action="refresh-traffic"
            onRefresh={vm.isLiveMode ? vm.handleRefreshLive : vm.handleRefreshHistory} />
        </>
      }
    />
  );

  const renderStage = (filteredModel: WatershedModel | null, focus: FocusTarget | null) => {
    const model = filteredModel ?? activeView?.model;
    return (
      <>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-hairline px-2 py-2">
          <TrafficHeadline
            isLiveMode={vm.isLiveMode}
            isSwitchingWindow={vm.isSwitchingWindow}
            pageTitle={vm.pageTitle}
            totalDownload={model?.totalFlowDownloadBps ?? null}
            totalUpload={model?.totalFlowUploadBps ?? null}
            totalConnectCount={model?.totalConnectCount ?? null}
            resetKey={vm.resetKey}
          />
          {vm.historyMeta && (
            <span className="text-xs tabular-nums text-hint">
              {t("insights.traffic.asOf", { time: formatCutoffTime(vm.historyMeta.fetchedAtMs) })}
            </span>
          )}
        </div>
        {vm.historyMeta && showDiagram && (
          <p className="px-2 py-1.5 text-xs text-hint">{t("insights.traffic.historyScopeNote")}</p>
        )}
        {vm.partialNoticeText ? (
          <div
            role="status"
            className="flex items-start gap-2 border-b border-warn/25 bg-warn-soft px-3 py-2 text-xs text-warn"
          >
            <AlertTriangle className="mt-0.5 size-3.5 shrink-0" strokeWidth={1.8} aria-hidden="true" />
            <span>{vm.partialNoticeText}</span>
          </div>
        ) : null}

        {vm.showHistoryFallbackNotice ? (
          <div
            role="status"
            className="flex items-start gap-2 border-b border-hairline bg-surface-subtle px-3 py-2 text-xs text-muted"
          >
            <Info className="mt-0.5 size-3.5 shrink-0 text-hint" strokeWidth={1.8} aria-hidden="true" />
            <span>{t("insights.traffic.historyUnavailable")}</span>
          </div>
        ) : null}

        {vm.historyErrored ? (
          <div
            role="status"
            className="flex flex-wrap items-center justify-between gap-2 border-b border-warn/25 bg-warn-soft px-3 py-2 text-xs text-warn"
          >
            <span>{t("insights.traffic.historyLoadError")}</span>
            <Button variant="secondary" size="xs" onClick={vm.handleRefreshHistory}>
              {t("common.retry")}
            </Button>
          </div>
        ) : null}

        {vm.historyPendingInitial ? (
          <CanvasSkeleton label={t("common.loading")} />
        ) : null}
        {model && (
          <div id="traffic-diagram" hidden={!showDiagram} className="flow-root border-b border-hairline bg-surface-subtle/45 px-3 py-3 sm:px-5">
            {showDiagram && (filteredModel && model.mode === "zero" ? (
              <EmptyResult kind="filtered" title={t("insights.traffic.table.emptyFiltered")} />
            ) : (
              <Suspense fallback={<CanvasSkeleton label={t("common.loading")} />}>
                <WatershedFlow
                  data={liveData}
                  model={model}
                  selectedFilter={selectedFilter}
                  externalFocus={focus}
                  onToggleFilter={setSelectedFilter}
                  onExpandIdleExits={() => setExpandIdleExits(true)}
                  onSelectDevice={openDevice}
                  onSelectWan={(link) => openWan(link.id)}
                  onTraceRoute={(domain, flowId) => openTrace(domain, null, flowId)}
                  onConfigureNetwork={() => navigate("/network/topology")}
                />
              </Suspense>
            ))}
          </div>
        )}
      </>
    );
  };

  return (
    <div data-motion-paused={vm.isLiveMode && vm.livePaused ? "true" : undefined} aria-busy={vm.historyFetching}>
      <WorkspaceFrame bar={!activeView && renderBar()}>
        {activeView ? (
          <TrafficAttributionTable
            renderBar={renderBar}
            renderStage={renderStage}
            diagramModel={activeView.model}
            rows={activeView.attributionRows}
            unitMode={activeView.unitMode}
            direction={vm.direction}
            isLiveMode={vm.isLiveMode}
            capture={vm.isCaptureReplay}
            selectedFilter={selectedFilter}
            collapsedDeviceIds={activeView.collapsedDeviceIds}
            collapsedRouteIds={activeView.collapsedRouteIds}
            onClearFilter={() => setSelectedFilter(null)}
            onChangeFilter={setSelectedFilter}
            livePaused={vm.livePaused}
            onSelectDevice={openDevice}
            onSelectWan={(link) => openWan(link.id)}
            onTraceRoute={openTrace}
          />
        ) : renderStage(null, null)}
      </WorkspaceFrame>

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
