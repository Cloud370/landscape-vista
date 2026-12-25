import { useContext, useLayoutEffect, useState } from "react";
import { AlertTriangle, RefreshCw } from "lucide-react";
import { useNavigate } from "react-router";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { GuideNavigation } from "@/components/ui/guide-navigation";
import { DomainTraceDrawer } from "@/features/diagnostics/DomainTraceDrawer";
import { CompatibilityDetails } from "@/features/system/RouterCompatibility";
import { useRouterSystem } from "@/features/system/useRouterSystemQuery";
import { MIN_SUPPORTED_LANDSCAPE_VERSION } from "@/lib/domain/compatibility";
import { sampleDomainForRoute, type TopDeviceSummary } from "@/lib/domain/overview";
import { DeviceDetailDrawer } from "./DeviceDetailDrawer";
import { DnsSummaryCard } from "./DnsSummaryCard";
import { LiveDockPanel } from "./LiveDockPanel";
import { LocalNetworkCard } from "./LocalNetworkCard";
import { PerformanceCard } from "./PerformanceCard";
import { RouteDistributionCard } from "./RouteDistributionCard";
import { TrafficChartCard } from "./TrafficChartCard";
import { WanDetailDrawer } from "./WanDetailDrawer";
import { WanLinksSection } from "./WanLinksSection";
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
  const guide = useContext(GuideNavigation);

  // Release any prior modal focus trap before a guide scrolls to the underlying page.
  useLayoutEffect(() => {
    if (guide) setDrawer(null);
  }, [guide]);

  if (isLoading) {
    return (
      <div className="mx-auto w-full max-w-[1440px] p-4 xl:p-6">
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
      <div className="mx-auto w-full max-w-[1440px] p-4 xl:p-6">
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

  const selectedWan = drawer?.kind === "wan" && data.wanLinks.find((link) => link.id === drawer.id);
  const selectedDevice = drawer?.kind === "device" ? drawer.device : null;
  const openDevice = (device: TopDeviceSummary) => setDrawer({ kind: "device", device });
  const openTrace = (domain: string, device: TopDeviceSummary | null = null) => setDrawer({ kind: "trace", domain, device });
  const closeDrawer = () => setDrawer(null);

  return (
    <div className="flex flex-col xl:min-h-(--workspace-height) xl:flex-row">
      {/* Left Primary Telemetry Canvas */}
      <div className="@container/workspace min-w-0 flex-1 p-3 sm:p-4 md:short:py-3 2xl:tall:p-5">
        <div className="mx-auto flex w-full max-w-[102rem] flex-col gap-3 sm:gap-4 sm:short:gap-3 @min-[65rem]/workspace:min-h-[min(88rem,calc(var(--workspace-height)-2rem))] @min-[65rem]/workspace:tall:min-h-[min(88rem,calc(var(--workspace-height)-2.5rem))] @min-[65rem]/workspace:short:min-h-[calc(var(--workspace-height)-1.5rem)]">
          {/* Compact notice bar */}
          {data.isStale ? (
            <div className="flex items-center gap-2 rounded-[var(--radius-card)] border border-warn/35 bg-warn-soft/60 px-3.5 py-2 text-xs font-medium text-warn">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>{t("overview.staleNotice")}</span>
            </div>
          ) : null}

          {data.needsInitialSetup ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-card)] border border-hairline bg-surface-subtle/70 px-3.5 py-2">
              <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                <span className="font-semibold text-ink">
                  {t("overview.onboardingBannerTitle")}
                </span>
                <span className="text-muted">·</span>
                <span className="text-muted">{t(data.wanLinks.some((link) => link.state !== "unconfigured")
                    ? "overview.onboardingBannerDesc" : "overview.setupWan")}</span>
              </div>
              <Button variant="secondary" size="xs" onClick={() => navigate("/network/topology")}>
                {t("overview.configureNetwork")}
              </Button>
            </div>
          ) : null}
          <WanLinksSection links={data.wanLinks} onSelect={(link) => setDrawer({ kind: "wan", id: link.id })} />

          <section className="grid min-w-0 grid-cols-1 gap-3 @min-[65rem]/workspace:grow @min-[65rem]/workspace:grid-cols-3 sm:gap-4 md:short:gap-3">
            <TrafficChartCard data={data} onSelectDevice={openDevice} />
            <PerformanceCard vitals={data.vitals} kpis={data.kpis} />
          </section>

          {/* Routing and DNS details */}
          <section className="grid grid-cols-1 gap-3 @min-[41rem]/workspace:grid-cols-2 @min-[65rem]/workspace:grid-cols-3 sm:gap-4 md:short:gap-3">
            <LocalNetworkCard lan={data.lan} />
            <RouteDistributionCard data={data} onTrace={(domain, flowId) => setDrawer({ kind: "trace", domain, flowId, device: null })} />
            <DnsSummaryCard dns={data.kpis.dns} status={data.vitals.dnsStatus} />
          </section>

        </div>
      </div>

      <LiveDockPanel data={data} onSelectDevice={openDevice} onTrace={openTrace} />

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
