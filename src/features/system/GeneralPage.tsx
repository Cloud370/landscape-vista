import { useState } from "react";
import { useTranslation } from "react-i18next";
import { SectionPage } from "@/components/layout/SectionSubNav";
import type { BackendCapability } from "@/lib/domain/compatibility";
import { cn } from "@/lib/utils";
import type { VistaSectionMeta } from "@/router/routes";
import { useRouterSystem } from "./useRouterSystemQuery";
import { LanHostnameCard, UiDefaultsCard } from "./general/CoreSectionCards";
import { DnsCacheCard, DohConfigCard } from "./general/DnsSectionCards";
import { ConnectMetricCard, DnsMetricCard } from "./general/MetricsSectionCards";
import { GatewayConfigCard, SelfMonitorCard } from "./general/OptionalModuleCards";
import { SectionGroupHeading } from "./general/SectionPrimitives";
import { TimeSectionCard } from "./general/TimeSectionCard";

export function GeneralPage({ section }: { section: VistaSectionMeta }) {
  const { t } = useTranslation();
  const { capabilities } = useRouterSystem();

  // Retain the last confirmed capability list so transient refetch errors never unmount dirty cards
  // or falsely report built-in persistence as absent.
  const [knownCapabilities, setKnownCapabilities] = useState<readonly BackendCapability[] | undefined>(
    () => (Array.isArray(capabilities) ? capabilities : undefined),
  );
  if (Array.isArray(capabilities) && capabilities !== knownCapabilities) {
    setKnownCapabilities(capabilities);
  }
  const effectiveCapabilities = Array.isArray(capabilities) ? capabilities : knownCapabilities;

  const persistentSupported: boolean | null =
    effectiveCapabilities === undefined
      ? null
      : effectiveCapabilities.includes("metric_persistent");
  const hasMemoryTracking = Boolean(effectiveCapabilities?.includes("mem_track"));
  const hasWebGateway = Boolean(effectiveCapabilities?.includes("gateway"));
  const optionalCount = Number(hasMemoryTracking) + Number(hasWebGateway);

  return (
    <SectionPage section={section}>
      <section className="grid min-w-0 gap-2.5">
        <SectionGroupHeading>{t("general.groups.time")}</SectionGroupHeading>
        <TimeSectionCard />
      </section>

      <section className="grid min-w-0 gap-2.5">
        <SectionGroupHeading>{t("general.groups.uiAndLan")}</SectionGroupHeading>
        <div className="grid min-w-0 gap-3 sm:gap-4 lg:grid-cols-2">
          <UiDefaultsCard />
          <LanHostnameCard />
        </div>
      </section>

      <section className="grid min-w-0 gap-2.5">
        <SectionGroupHeading>{t("general.groups.dns")}</SectionGroupHeading>
        <div className="grid min-w-0 gap-3 sm:gap-4 lg:grid-cols-2">
          <DnsCacheCard />
          <DohConfigCard />
        </div>
      </section>

      <section className="grid min-w-0 gap-2.5">
        <SectionGroupHeading>{t("general.groups.metrics")}</SectionGroupHeading>
        <div className="grid min-w-0 gap-3 sm:gap-4 lg:grid-cols-2">
          <ConnectMetricCard persistentSupported={persistentSupported} />
          <DnsMetricCard persistentSupported={persistentSupported} />
        </div>
      </section>

      {optionalCount > 0 ? (
        <section className="grid min-w-0 gap-2.5" data-slot="optional-modules-group">
          <SectionGroupHeading>{t("general.groups.optionalModules")}</SectionGroupHeading>
          <div className={cn("grid min-w-0 gap-3 sm:gap-4", optionalCount > 1 && "lg:grid-cols-2")}>
            {hasMemoryTracking ? <SelfMonitorCard persistentSupported={persistentSupported} /> : null}
            {hasWebGateway ? <GatewayConfigCard /> : null}
          </div>
        </section>
      ) : null}
    </SectionPage>
  );
}
