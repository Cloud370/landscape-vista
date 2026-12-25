import { useContext, useLayoutEffect, useMemo, useState } from "react";
import { AlertTriangle, CircleAlert, Radio, RefreshCw } from "lucide-react";
import { useNavigate } from "react-router";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { GuideNavigation } from "@/components/ui/guide-navigation";
import { SegmentedControl, type SegmentedOption } from "@/components/ui/segmented-control";
import { DomainTraceDrawer } from "@/features/diagnostics/DomainTraceDrawer";
import { CompatibilityDetails } from "@/features/system/RouterCompatibility";
import { useRouterSystem } from "@/features/system/useRouterSystemQuery";
import { MIN_SUPPORTED_LANDSCAPE_VERSION } from "@/lib/domain/compatibility";
import {
  sampleDomainForRoute,
  selectTrafficView,
  summarizeTrafficStats,
  type TimeRangeKey,
  type TopDeviceSummary,
} from "@/lib/domain/overview";
import { cn, formatBitRate, formatBitRateInline, formatLatency } from "@/lib/utils";
import { DeviceDetailDrawer } from "./DeviceDetailDrawer";
import { DnsCard, EventsCard, LocalNetworkCard, RouterStatusCard } from "./OverviewGroundGrid";
import { LatencyPlot, ThroughputPlot } from "./TrafficPlots";
import { WanDetailDrawer } from "./WanDetailDrawer";
import { WanSelector } from "./WanSelector";
import { WatershedFlow } from "./WatershedFlow";
import { useOverviewQuery } from "./useOverviewQuery";

type OverviewDrawer =
  | { kind: "wan"; id: string }
  | { kind: "device"; device: TopDeviceSummary }
  | { kind: "trace"; domain: string; device: TopDeviceSummary | null; flowId?: number };

const MINIMUM_ROUTER_VERSION = `v${MIN_SUPPORTED_LANDSCAPE_VERSION}`;

export function OverviewPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { data, isLoading, isError, refetch } = useOverviewQuery();
  const { status, notice } = useRouterSystem();
  const [drawer, setDrawer] = useState<OverviewDrawer | null>(null);
  const [timeRange, setTimeRange] = useState<TimeRangeKey>("15m");
  const [wanFilter, setWanFilter] = useState<string>("all");
  const guide = useContext(GuideNavigation);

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
    return (
      <div className="mx-auto w-full max-w-[104rem] px-4 py-6 sm:px-6 lg:px-8">
        <Card>
          <p className="py-12 text-center text-xs text-muted">{t("common.loading")}</p>
        </Card>
      </div>
    );
  }

  if (isError || !data) {
    const outdated = !__VISTA_MOCK__ && status === "outdated";
    const errorDesc = __VISTA_MOCK__
      ? t("common.demoErrorDesc")
      : outdated
        ? t("common.errorOutdatedDesc", { minimum: MINIMUM_ROUTER_VERSION })
        : t("common.errorDesc");

    return (
      <div className="mx-auto w-full max-w-[104rem] px-4 py-6 sm:px-6 lg:px-8">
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

  const dlRate = formatBitRate(trafficView.downloadBps);
  const ulRate = formatBitRate(trafficView.uploadBps);

  const selectedWan = drawer?.kind === "wan" && data.wanLinks.find((link) => link.id === drawer.id);
  const selectedDevice = drawer?.kind === "device" ? drawer.device : null;
  const openDevice = (device: TopDeviceSummary) => setDrawer({ kind: "device", device });
  const openWan = (id: string) => setDrawer({ kind: "wan", id });
  const openTrace = (domain: string, device: TopDeviceSummary | null = null, flowId?: number) =>
    setDrawer({ kind: "trace", domain, device, flowId });
  const closeDrawer = () => setDrawer(null);

  return (
    <div className="@container/workspace mx-auto w-full max-w-[104rem] px-4 py-3 sm:px-6 lg:px-7 lg:py-3.5">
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

        {/* Row 1: Watershed Flow Hero Card (clean KPI header; filters live in Row 2 chart card) */}
        <section className="rounded-card border border-hairline bg-surface px-4 py-3.5 shadow-card sm:px-5 lg:px-6 lg:py-3.5">
          <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2.5">
            <div className="flex flex-wrap items-baseline gap-x-6 gap-y-2 sm:gap-x-8 tabular-nums">
              <div className="flex items-baseline gap-2.5">
                <div className="flex items-center gap-1.5 text-xs font-medium text-muted">
                  <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-download" />
                  <GuideHoverCard
                    topic="traffic"
                    tip={data.capture ? t("overview.capture.scope") : undefined}
                    facts={[
                      { label: t("overview.download"), value: formatBitRateInline(trafficView.downloadBps) },
                      { label: t("overview.upload"), value: formatBitRateInline(trafficView.uploadBps) },
                    ]}
                  >
                    {t("overview.download")}
                  </GuideHoverCard>
                </div>
                <div className="flex items-baseline">
                  <strong className="text-[2rem] leading-none font-semibold tracking-[-0.025em] text-ink sm:text-[2.25rem] lg:text-[2.5rem]">
                    {dlRate.value}
                  </strong>
                  {dlRate.unit ? (
                    <span className="ml-1 text-xs font-medium text-hint sm:text-sm">
                      {dlRate.unit}
                    </span>
                  ) : null}
                </div>
              </div>

              <span aria-hidden="true" className="hidden h-7 w-px self-center bg-hairline sm:block" />

              <div className="flex items-baseline gap-2.5">
                <div className="flex items-center gap-1.5 text-xs font-medium text-muted">
                  <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-upload" />
                  <span>{t("overview.upload")}</span>
                </div>
                <div className="flex items-baseline">
                  <strong className="text-[2rem] leading-none font-semibold tracking-[-0.025em] text-ink sm:text-[2.25rem] lg:text-[2.5rem]">
                    {ulRate.value}
                  </strong>
                  {ulRate.unit ? (
                    <span className="ml-1 text-xs font-medium text-hint sm:text-sm">
                      {ulRate.unit}
                    </span>
                  ) : null}
                </div>
              </div>
            </div>

            <p className="text-xs text-hint tabular-nums">
              {data.capture
                ? `${t("overview.capture.period", { minutes: data.capture.minutes })} · ${t("overview.peakDownload", { rate: formatBitRateInline(trafficStats.peakDownloadMbps === null ? null : trafficStats.peakDownloadMbps * 1_000_000) })}`
                : t("overview.peakDownload", { rate: formatBitRateInline(trafficStats.peakDownloadMbps === null ? null : trafficStats.peakDownloadMbps * 1_000_000) })}
            </p>
          </div>

          <WatershedFlow
            data={data}
            onSelectDevice={openDevice}
            onSelectWan={(link) => openWan(link.id)}
            onTraceRoute={(domain, flowId) => openTrace(domain, null, flowId)}
            onConfigureNetwork={() => navigate("/network/topology")}
          />
        </section>

        {/* Row 2: Live Traffic & Latency Chart (8 cols) + Router Vitals (4 cols) */}
        <div className="grid grid-cols-1 gap-3.5 lg:gap-4 @min-[64rem]/workspace:grid-cols-12">
          <section className="flex min-w-0 flex-col justify-between rounded-card border border-hairline bg-surface p-3.5 shadow-card @min-[64rem]/workspace:col-span-8">
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
              <div className="flex min-w-0 flex-wrap items-baseline gap-x-4 gap-y-1">
                <h2 className="text-[0.875rem] font-semibold text-ink">
                  {t(data.capture ? "overview.capture.traffic" : "overview.liveTraffic")}
                </h2>
                <span className="inline-flex items-center gap-3 text-xs text-muted tabular-nums">
                  <span className="inline-flex items-center gap-1.5">
                    <span aria-hidden="true" className="size-2 rounded-full bg-download" />
                    {t("overview.download")}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span aria-hidden="true" className="size-2 rounded-full bg-upload" />
                    {t("overview.upload")}
                  </span>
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
              hideXAxis={!probeOff}
              tall={probeOff}
            />

            {probeOff ? (
              <p className="mt-2 flex h-8 items-center gap-2 rounded-[8px] bg-surface-subtle px-3 text-xs text-muted">
                <Radio className="size-3.5 shrink-0 text-hint" aria-hidden="true" />
                <span className="truncate">{t("overview.noLatency")}</span>
              </p>
            ) : (
              <div className="mt-1.5 border-t border-hairline pt-2">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs tabular-nums">
                  <span className="inline-flex items-center gap-1.5 text-muted">
                    <span
                      aria-hidden="true"
                      className={cn(
                        "size-2 rounded-full",
                        latencyOffline ? "bg-danger" : latencyHot ? "bg-warn" : "bg-latency",
                      )}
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
                />
              </div>
            )}
          </section>

          <RouterStatusCard data={data} className="@min-[64rem]/workspace:col-span-4" />
        </div>

        {/* Row 3: Local Network + DNS + Recent Events (natural content height via items-start) */}
        <div className="grid grid-cols-1 items-start gap-3.5 lg:gap-4 md:grid-cols-2 @min-[64rem]/workspace:grid-cols-3">
          <LocalNetworkCard lan={data.lan} />
          <DnsCard dns={data.kpis.dns} status={data.vitals.dnsStatus} />
          <EventsCard data={data} />
        </div>
      </div>

      {selectedWan ? (
        <WanDetailDrawer
          key={selectedWan.id}
          link={selectedWan}
          capture={!!data.capture}
          onClose={closeDrawer}
        />
      ) : null}
      {selectedDevice ? (
        <DeviceDetailDrawer
          device={selectedDevice}
          capture={!!data.capture}
          onClose={closeDrawer}
          onTrace={() => openTrace(sampleDomainForRoute(selectedDevice.routeLabel, data), selectedDevice)}
        />
      ) : null}
      {drawer?.kind === "trace" ? (
        <DomainTraceDrawer
          open
          onOpenChange={(open) => { if (!open) closeDrawer(); }}
          snapshot={data}
          initialDomain={drawer.domain}
          deviceContext={drawer.device}
          flowId={drawer.flowId}
          onManageNetwork={() => navigate("/network/flows")}
        />
      ) : null}
    </div>
  );
}
