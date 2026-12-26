import { lazy, Suspense, useContext, useLayoutEffect, useMemo, useState } from "react";
import { AlertTriangle, CircleAlert, Radio } from "lucide-react";
import { useNavigate } from "react-router";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { GuideNavigation } from "@/components/ui/guide-navigation";
import { PageStateCard } from "@/components/ui/page-state";
import { SegmentedControl, type SegmentedOption } from "@/components/ui/segmented-control";
import { StatusDot } from "@/components/ui/status-dot";
import { CompatibilityDetails } from "@/features/system/RouterCompatibility";
import { useRouterSystem } from "@/features/system/useRouterSystemQuery";
import { useSession } from "@/lib/api/session";
import { MIN_SUPPORTED_LANDSCAPE_VERSION } from "@/lib/domain/compatibility";
import {
  sampleDomainForRoute,
  selectTrafficView,
  summarizeTrafficStats,
  type OverviewSnapshot,
  type TimeRangeKey,
  type TopDeviceSummary,
} from "@/lib/domain/overview";
import { cn, formatBitRateInline, formatLatency } from "@/lib/utils";
import { LanDetailDrawer } from "./LanDetailDrawer";
import { FlowsSummaryCard } from "./FlowsSummaryCard";
import { DnsCard, RouterStatusCard } from "./OverviewGroundGrid";
import { TopDevicesCard } from "./TopDevicesCard";
import { TopologyStrip } from "./TopologyStrip";
import { LatencyPlot, ThroughputPlot } from "./TrafficPlots";
import { WanSelector } from "./WanSelector";
import { useSmoothedOverview } from "./useOverviewMotion";
import { useOverviewQuery } from "./useOverviewQuery";

const DeviceDetailDrawer = lazy(() =>
  import("./DeviceDetailDrawer").then((mod) => ({ default: mod.DeviceDetailDrawer })),
);
const WanDetailDrawer = lazy(() =>
  import("./WanDetailDrawer").then((mod) => ({ default: mod.WanDetailDrawer })),
);
const DomainTraceDrawer = lazy(() =>
  import("@/features/diagnostics/DomainTraceDrawer").then((mod) => ({ default: mod.DomainTraceDrawer })),
);

type OverviewDrawer =
  | { kind: "wan"; id: string }
  | { kind: "lan"; ifaceName: string }
  | { kind: "device"; device: TopDeviceSummary }
  | { kind: "trace"; domain: string; device: TopDeviceSummary | null; flowId?: number };

const MINIMUM_ROUTER_VERSION = `v${MIN_SUPPORTED_LANDSCAPE_VERSION}`;

function deriveSmoothingKey(data: OverviewSnapshot | undefined, sessionId: string | null): string | null {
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

export function OverviewPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { data, isLoading, isError, refetch } = useOverviewQuery();
  const { status, notice } = useRouterSystem();
  const session = useSession();
  const [drawer, setDrawer] = useState<OverviewDrawer | null>(null);
  const [timeRange, setTimeRange] = useState<TimeRangeKey>("15m");
  const [wanFilter, setWanFilter] = useState<string>("all");
  const guide = useContext(GuideNavigation);

  const smoothingKey = deriveSmoothingKey(data, session.sessionId);
  const smoothed = useSmoothedOverview(data, smoothingKey);

  const rangeOptions: readonly SegmentedOption<TimeRangeKey>[] = useMemo(
    () => [
      { value: "15m", label: t("overview.ranges.15m") },
      { value: "1h", label: t("overview.ranges.1h") },
      { value: "24h", label: t("overview.ranges.24h") },
    ],
    [t],
  );

  // Release any prior modal focus trap before a guide scrolls to the underlying page.
  useLayoutEffect(() => {
    if (guide) setDrawer(null);
  }, [guide]);

  if (isLoading) {
    return <PageStateCard kind="loading" description={t("common.loading")} />;
  }

  if (isError || !data || !smoothed) {
    const outdated = !__VISTA_MOCK__ && status === "outdated";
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
        onRetry={() => void refetch()}
        accessory={outdated && notice ? <CompatibilityDetails notice={notice} /> : null}
      />
    );
  }

  const trafficView = selectTrafficView(data, timeRange, wanFilter);
  const trafficStats = summarizeTrafficStats(trafficView.series);
  const activeWanLink =
    trafficView.activeWanId !== "all"
      ? (data.wanLinks.find((link) => link.id === trafficView.activeWanId) ?? null)
      : null;
  const primaryWan = data.wanLinks.find((link) => link.role === "primary");
  const latencyLink = activeWanLink ?? primaryWan;
  const probeOff = latencyLink?.probeEnabled === false;
  const latencyOffline = latencyLink?.state === "offline";
  const latencyHot =
    (trafficView.latencyMs !== null && trafficView.latencyMs >= 100) ||
    latencyLink?.state === "degraded";
  const latencyLabel = t(activeWanLink ? "overview.wanLatency" : "overview.latency");
  const chartTitleKey = data.capture
    ? "overview.capture.traffic"
    : probeOff
      ? "overview.liveThroughput"
      : "overview.liveTraffic";
  const chartResetKey = `${smoothingKey ?? "default"}:${trafficView.activeWanId}:${timeRange}`;

  const selectedWan = drawer?.kind === "wan" && data.wanLinks.find((link) => link.id === drawer.id);
  const selectedLan = drawer?.kind === "lan" ? data.lan.ports.find((port) => port.ifaceName === drawer.ifaceName) : undefined;
  const selectedDevice = drawer?.kind === "device" ? drawer.device : null;
  const openDevice = (device: TopDeviceSummary) => setDrawer({ kind: "device", device });
  const openWan = (id: string) => setDrawer({ kind: "wan", id });
  const openTrace = (domain: string, device: TopDeviceSummary | null = null, flowId?: number) =>
    setDrawer({ kind: "trace", domain, device, flowId });
  const closeDrawer = () => setDrawer(null);

  return (
    <div className="@container/workspace mx-auto w-full max-w-[110rem] px-4 py-3 sm:px-6 lg:px-7 lg:py-3.5">
      <div className="space-y-3 lg:space-y-3.5">
        {data.isStale ? (
          <div className="flex items-center gap-2 rounded-card border border-warn/20 bg-warn/6 px-4 py-2 text-xs font-medium text-warn">
            <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
            <span>{t("overview.staleNotice")}</span>
          </div>
        ) : null}

        {data.needsInitialSetup && !data.wanLinks.some((link) => link.state !== "unconfigured") ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-hairline bg-surface px-4 py-2.5 text-xs shadow-card">
            <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
              <span className="font-semibold text-ink">{t("overview.onboardingBannerTitle")}</span>
              <span className="text-hint">·</span>
              <span className="text-muted">{t("overview.setupWan")}</span>
            </div>
            <Button variant="primary" size="xs" onClick={() => navigate("/network/topology")}>
              {t("overview.configureNetwork")}
            </Button>
          </div>
        ) : null}

        {/* Row 1 (12 cols): Compact Live Topology Strip */}
        <TopologyStrip
          data={data}
          smoothed={smoothed}
          resetKey={smoothingKey}
          onSelectWan={(link) => openWan(link.id)}
          onSelectLan={(ifaceName) => setDrawer({ kind: "lan", ifaceName })}
          onConfigureNetwork={() => navigate("/network/topology")}
        />

        {/* Row 2 (12 cols): Live Throughput (8/7 cols) + Flows & Exits (4/5 cols), equal height */}
        <div className="grid grid-cols-1 items-stretch gap-3.5 lg:gap-4 @min-[60rem]/workspace:grid-cols-12">
          <section className="flex min-w-0 flex-col justify-between rounded-card border border-hairline bg-surface p-4 shadow-card @min-[60rem]/workspace:col-span-7 @min-[73rem]/workspace:col-span-8">
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
              <div className="flex min-w-0 flex-wrap items-baseline gap-x-4 gap-y-1">
                <h2 className="text-[0.875rem] font-semibold text-ink">
                  <GuideHoverCard
                    topic="traffic"
                    tip={data.capture ? t("overview.capture.scope") : undefined}
                    facts={[
                      ...(activeWanLink ? [{ label: t("overview.trafficScopeWan"), value: activeWanLink.name }] : []),
                      { label: t("overview.download"), value: formatBitRateInline(trafficView.downloadBps) },
                      { label: t("overview.upload"), value: formatBitRateInline(trafficView.uploadBps) },
                    ]}
                  >
                    {t(chartTitleKey)}
                  </GuideHoverCard>
                </h2>
                <span className="inline-flex items-center gap-3 text-xs text-muted tabular-nums">
                  <span className="inline-flex items-center gap-1.5">
                    <StatusDot tone="download" size="md" />
                    {t("overview.download")}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <StatusDot tone="upload" size="md" />
                    {t("overview.upload")}
                  </span>
                  {trafficStats.peakDownloadMbps !== null ? (
                    <span className="hidden text-hint sm:inline">
                      {t("overview.peakDownload", {
                        rate: formatBitRateInline(trafficStats.peakDownloadMbps * 1_000_000),
                      })}
                    </span>
                  ) : null}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <WanSelector links={data.wanLinks} selected={activeWanLink} onSelect={setWanFilter} />
                {!("sample" in data.seriesByRange) ? (
                  <SegmentedControl
                    options={rangeOptions}
                    value={timeRange}
                    onChange={setTimeRange}
                    ariaLabel={t("overview.filterRange")}
                  />
                ) : null}
              </div>
            </div>

            <ThroughputPlot
              series={trafficView.series}
              capture={!!data.capture}
              resetKey={chartResetKey}
              hideXAxis={!probeOff}
              tall={probeOff}
            />

            {probeOff ? (
              <p className="mt-auto flex h-9 shrink-0 items-center gap-2 border-t border-hairline pt-2.5 text-xs text-muted">
                <Radio className="size-3.5 shrink-0 text-hint" aria-hidden="true" />
                <span className="truncate">{t("overview.noLatency")}</span>
              </p>
            ) : (
              <div className="mt-1.5 border-t border-hairline pt-2">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs tabular-nums">
                  <span className="inline-flex items-center gap-1.5 text-muted">
                    <StatusDot
                      tone={latencyOffline ? "danger" : latencyHot ? "warn" : "latency"}
                      size="md"
                    />
                    <GuideHoverCard
                      topic="latency"
                      facts={[
                        ...(activeWanLink ? [{ label: t("overview.linkName"), value: activeWanLink.name }] : []),
                        { label: t("overview.wanDrawer.iface"), value: latencyLink?.session.physicalIface ?? "--" },
                        { label: t("overview.probeLabel"), value: formatLatency(trafficView.latencyMs) },
                      ]}
                    >
                      {latencyLabel}
                    </GuideHoverCard>
                    {activeWanLink ? <span className="text-hint">· {activeWanLink.name}</span> : null}
                  </span>
                  <span
                    className={cn(
                      "inline-flex items-center gap-1 font-semibold",
                      latencyOffline ? "text-danger" : latencyHot ? "text-warn" : "text-latency",
                    )}
                  >
                    {latencyOffline ? (
                      <CircleAlert className="size-3.5 shrink-0" strokeWidth={1.8} aria-hidden="true" />
                    ) : latencyHot ? (
                      <AlertTriangle className="size-3.5 shrink-0" strokeWidth={1.8} aria-hidden="true" />
                    ) : null}
                    {latencyOffline && trafficView.latencyMs === null
                      ? t("overview.noReply")
                      : formatLatency(trafficView.latencyMs)}
                  </span>
                  {trafficStats.minLatencyMs !== null && trafficStats.maxLatencyMs !== null ? (
                    <span className="text-hint">
                      {t("overview.latencyRange", {
                        min: trafficStats.minLatencyMs,
                        max: trafficStats.maxLatencyMs,
                      })}
                    </span>
                  ) : null}
                </div>

                <LatencyPlot
                  series={trafficView.series}
                  latencyLabel={latencyLabel}
                  elevated={latencyHot || latencyOffline}
                  resetKey={chartResetKey}
                />
              </div>
            )}
          </section>

          <FlowsSummaryCard
            data={data}
            flows={smoothed.flows}
            onTraceRoute={(domain, flowId) => openTrace(domain, null, flowId)}
            className="@min-[60rem]/workspace:col-span-5 @min-[73rem]/workspace:col-span-4"
          />
        </div>

        {/* Row 3 (12 cols): Top 5 Active Devices + Router Hardware + DNS Resolution (4+4+4 equal height) */}
        <div className="grid grid-cols-1 items-stretch gap-3.5 md:grid-cols-2 lg:gap-4 @min-[64rem]/workspace:grid-cols-12">
          <TopDevicesCard
            data={data}
            items={smoothed.topDevices.items}
            idleDeviceCount={smoothed.topDevices.idleDeviceCount}
            flows={smoothed.flows}
            onSelectDevice={openDevice}
            className="@min-[64rem]/workspace:col-span-4"
          />
          <RouterStatusCard
            data={data}
            className="@min-[64rem]/workspace:col-span-4"
          />
          <DnsCard
            dns={data.kpis.dns}
            status={data.vitals.dnsStatus}
            className="md:col-span-2 @min-[64rem]/workspace:col-span-4"
          />
        </div>
      </div>

      {selectedLan && <LanDetailDrawer port={selectedLan} onClose={closeDrawer} />}
      {selectedWan ? (
        <Suspense fallback={null}>
          <WanDetailDrawer
            key={selectedWan.id}
            link={selectedWan}
            capture={!!data.capture}
            onClose={closeDrawer}
          />
        </Suspense>
      ) : null}
      {selectedDevice ? (
        <Suspense fallback={null}>
          <DeviceDetailDrawer
            device={selectedDevice}
            capture={!!data.capture}
            onClose={closeDrawer}
            onTrace={() => openTrace(sampleDomainForRoute(selectedDevice.routeLabel, data), selectedDevice)}
          />
        </Suspense>
      ) : null}
      {drawer?.kind === "trace" ? (
        <Suspense fallback={null}>
          <DomainTraceDrawer
            open
            onOpenChange={(open) => { if (!open) closeDrawer(); }}
            snapshot={data}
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
