import { lazy, Suspense, useState } from "react";
import { RefreshCw } from "lucide-react";
import { useNavigate } from "react-router";
import { useTranslation } from "react-i18next";
import { SectionSubNav } from "@/components/layout/SectionSubNav";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { DomainTraceDrawer } from "@/features/diagnostics/DomainTraceDrawer";
import { DeviceDetailDrawer } from "@/features/overview/DeviceDetailDrawer";
import { WanDetailDrawer } from "@/features/overview/WanDetailDrawer";
import { useOverviewQuery } from "@/features/overview/useOverviewQuery";

const WatershedFlow = lazy(() =>
  import("@/features/overview/WatershedFlow").then((mod) => ({ default: mod.WatershedFlow })),
);
import { CompatibilityDetails } from "@/features/system/RouterCompatibility";
import { useRouterSystem } from "@/features/system/useRouterSystemQuery";
import { MIN_SUPPORTED_LANDSCAPE_VERSION } from "@/lib/domain/compatibility";
import {
  sampleDomainForRoute,
  selectTrafficView,
  summarizeTrafficStats,
  type TopDeviceSummary,
} from "@/lib/domain/overview";
import { formatBitRate, formatBitRateInline } from "@/lib/utils";
import type { VistaSectionMeta } from "@/router/routes";

type TrafficDrawer =
  | { kind: "wan"; id: string }
  | { kind: "device"; device: TopDeviceSummary }
  | { kind: "trace"; domain: string; device: TopDeviceSummary | null; flowId?: number };

const MINIMUM_ROUTER_VERSION = `v${MIN_SUPPORTED_LANDSCAPE_VERSION}`;

export function TrafficInsightsPage({ section }: { section: VistaSectionMeta }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { data, isLoading, isError, refetch } = useOverviewQuery();
  const { status, notice } = useRouterSystem();
  const [drawer, setDrawer] = useState<TrafficDrawer | null>(null);

  if (isLoading) {
    return (
      <div className="min-w-0">
        <SectionSubNav section={section} />
        <div className="mx-auto w-full max-w-[110rem] px-4 py-6 sm:px-6 lg:px-7">
          <Card>
            <p className="py-12 text-center text-xs text-muted">{t("common.loading")}</p>
          </Card>
        </div>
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
      <div className="min-w-0">
        <SectionSubNav section={section} />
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
      </div>
    );
  }

  const trafficView = selectTrafficView(data, "15m", "all");
  const trafficStats = summarizeTrafficStats(trafficView.series);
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
    <div className="min-w-0">
      <SectionSubNav section={section} />
      <div className="mx-auto w-full max-w-[110rem] space-y-3.5 px-4 py-4 sm:px-6 lg:px-7">
        <section className="rounded-card border border-hairline bg-surface px-4 py-4 shadow-card sm:px-5 lg:px-6">
          <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2.5">
            <div className="space-y-1">
              <h2 className="text-sm font-semibold text-ink">{t("insights.traffic.title")}</h2>
              <p className="text-xs text-muted">{t("insights.traffic.subtitle")}</p>
            </div>

            <div className="flex flex-wrap items-baseline gap-x-6 gap-y-2 tabular-nums">
              <div className="flex items-baseline gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted">
                  <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-download" />
                  {t("overview.download")}
                </span>
                <strong className="text-2xl leading-none font-semibold tracking-tight text-ink">
                  {dlRate.value}
                </strong>
                {dlRate.unit ? <span className="text-xs font-medium text-hint">{dlRate.unit}</span> : null}
              </div>

              <span aria-hidden="true" className="hidden h-5 w-px self-center bg-hairline sm:block" />

              <div className="flex items-baseline gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted">
                  <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-upload" />
                  {t("overview.upload")}
                </span>
                <strong className="text-2xl leading-none font-semibold tracking-tight text-ink">
                  {ulRate.value}
                </strong>
                {ulRate.unit ? <span className="text-xs font-medium text-hint">{ulRate.unit}</span> : null}
              </div>

              {trafficStats.peakDownloadMbps !== null ? (
                <span className="text-xs text-hint">
                  {t("overview.peakDownload", {
                    rate: formatBitRateInline(trafficStats.peakDownloadMbps * 1_000_000),
                  })}
                </span>
              ) : null}
            </div>
          </div>

          <Suspense fallback={<p className="py-12 text-center text-xs text-muted">{t("common.loading")}</p>}>
            <WatershedFlow
              data={data}
              onSelectDevice={openDevice}
              onSelectWan={(link) => openWan(link.id)}
              onTraceRoute={(domain, flowId) => openTrace(domain, null, flowId)}
              onConfigureNetwork={() => navigate("/network/topology")}
            />
          </Suspense>
        </section>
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
