import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { SectionSubNav } from "@/components/layout/SectionSubNav";
import type { BackendCapability } from "@/lib/domain/compatibility";
import { cn } from "@/lib/utils";
import type { VistaSectionMeta } from "@/router/routes";
import { useRouterSystem } from "./useRouterSystemQuery";
import { LanHostnameCard, UiDefaultsCard } from "./general/CoreSectionCards";
import { DnsCacheCard, DohConfigCard } from "./general/DnsSectionCards";
import { GeneralPostureRail } from "./general/GeneralPostureRail";
import {
  GeneralSectionNav,
  SECTION_KEY_TO_GROUP,
  type GeneralGroupId,
} from "./general/GeneralSectionNav";
import { ConnectMetricCard, DnsMetricCard } from "./general/MetricsSectionCards";
import { GatewayConfigCard, SelfMonitorCard } from "./general/OptionalModuleCards";
import { RetentionTimeRuler } from "./general/RetentionTimeRuler";
import { GeneralDirtyProvider, SectionGroupHeading } from "./general/SectionPrimitives";
import { TimeSectionCard } from "./general/TimeSectionCard";

const SECTION_DOM_ID: Record<GeneralGroupId, string> = {
  time: "general-section-time",
  uiAndLan: "general-section-ui-lan",
  dns: "general-section-dns",
  metrics: "general-section-metrics",
  optionalModules: "general-section-optional",
};

const DOM_ID_TO_GROUP: Record<string, GeneralGroupId> = {
  "general-section-time": "time",
  "general-section-ui-lan": "uiAndLan",
  "general-section-dns": "dns",
  "general-section-metrics": "metrics",
  "general-section-optional": "optionalModules",
};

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

  const [dirtyMap, setDirtyMap] = useState<Record<string, boolean>>({});
  const handleDirtyChange = useCallback((sectionKey: string, dirty: boolean) => {
    setDirtyMap((prev) => {
      const current = Boolean(prev[sectionKey]);
      if (current === dirty) return prev;
      return { ...prev, [sectionKey]: dirty };
    });
  }, []);

  const dirtyCounts = useMemo<Record<GeneralGroupId, number>>(() => {
    const counts: Record<GeneralGroupId, number> = {
      time: 0,
      uiAndLan: 0,
      dns: 0,
      metrics: 0,
      optionalModules: 0,
    };
    for (const [key, isDirty] of Object.entries(dirtyMap)) {
      if (!isDirty) continue;
      const group = SECTION_KEY_TO_GROUP[key];
      if (group) counts[group] += 1;
    }
    return counts;
  }, [dirtyMap]);

  const activeGroupOrder = useMemo<readonly GeneralGroupId[]>(
    () =>
      optionalCount > 0
        ? ["time", "uiAndLan", "dns", "metrics", "optionalModules"]
        : ["time", "uiAndLan", "dns", "metrics"],
    [optionalCount],
  );

  const [activeGroupId, setActiveGroupId] = useState<GeneralGroupId>("time");
  const manualScrollUntilRef = useRef<number>(0);

  const resolvedActiveGroupId: GeneralGroupId = activeGroupOrder.includes(activeGroupId)
    ? activeGroupId
    : "time";

  useEffect(() => {
    const elements = activeGroupOrder
      .map((id) => document.getElementById(SECTION_DOM_ID[id]))
      .filter((el): el is HTMLElement => el !== null);
    if (elements.length === 0) return;

    const visibleSet = new Set<GeneralGroupId>();

    const pickActive = () => {
      if (Date.now() < manualScrollUntilRef.current) return;
      const nearBottom =
        window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 24;
      if (nearBottom) {
        const lastGroup = activeGroupOrder[activeGroupOrder.length - 1];
        if (lastGroup) setActiveGroupId(lastGroup);
        return;
      }
      for (const groupId of activeGroupOrder) {
        if (visibleSet.has(groupId)) {
          setActiveGroupId(groupId);
          return;
        }
      }
    };

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const groupId = DOM_ID_TO_GROUP[entry.target.id];
          if (!groupId) continue;
          if (entry.isIntersecting) visibleSet.add(groupId);
          else visibleSet.delete(groupId);
        }
        pickActive();
      },
      { rootMargin: "-16% 0px -62% 0px", threshold: 0 },
    );

    for (const el of elements) observer.observe(el);
    window.addEventListener("scroll", pickActive, { passive: true });
    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", pickActive);
    };
  }, [activeGroupOrder]);

  const scrollToGroup = useCallback((groupId: GeneralGroupId) => {
    setActiveGroupId(groupId);
    const target = document.getElementById(SECTION_DOM_ID[groupId]);
    if (!target) return;
    manualScrollUntilRef.current = Date.now() + 500;
    const reduceMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    target.scrollIntoView({
      behavior: reduceMotion ? "auto" : "smooth",
      block: "start",
    });
  }, []);

  const sectionAnchorClass = "grid min-w-0 gap-3 scroll-mt-[calc(var(--workspace-top)+1rem)]";

  return (
    <GeneralDirtyProvider onDirtyChange={handleDirtyChange}>
      <div className="min-w-0">
        <SectionSubNav section={section} />

        <div className="mx-auto w-full max-w-[92rem] px-3 py-3 sm:px-5 sm:py-5 xl:px-6 xl:py-6">
          {/* Mobile (< lg): compact single-line horizontal section jump bar */}
          <GeneralSectionNav
            variant="mobile"
            activeGroupId={resolvedActiveGroupId}
            dirtyCounts={dirtyCounts}
            hasMemoryTracking={hasMemoryTracking}
            hasWebGateway={hasWebGateway}
            onSelect={scrollToGroup}
          />

          {/* Adaptive 3-tier workbench: 1-col (< lg) | 2-col (lg..2xl) | 3-col (2xl+) */}
          <div className="grid min-w-0 gap-4 lg:grid-cols-[196px_minmax(0,1fr)] lg:items-start lg:gap-5 2xl:grid-cols-[210px_minmax(0,1fr)_296px] 2xl:gap-6">
            {/* Left sticky section index rail (lg+) */}
            <aside className="sticky top-[calc(var(--workspace-top)+1rem)] hidden min-w-0 max-h-[calc(var(--workspace-height)-2rem)] overflow-y-auto lg:block">
              <GeneralSectionNav
                variant="rail"
                activeGroupId={resolvedActiveGroupId}
                dirtyCounts={dirtyCounts}
                hasMemoryTracking={hasMemoryTracking}
                hasWebGateway={hasWebGateway}
                onSelect={scrollToGroup}
              />
            </aside>

            {/* Center continuously mounted configuration cards */}
            <div className="@container/general-main grid min-w-0 gap-6 sm:gap-7">
              <section
                id={SECTION_DOM_ID.time}
                data-slot="time-section"
                className={sectionAnchorClass}
              >
                <SectionGroupHeading>{t("general.groups.time")}</SectionGroupHeading>
                <TimeSectionCard />
              </section>

              <section id={SECTION_DOM_ID.uiAndLan} className={sectionAnchorClass}>
                <SectionGroupHeading>{t("general.groups.uiAndLan")}</SectionGroupHeading>
                <div className="grid min-w-0 gap-3 sm:gap-4 @min-[46rem]/general-main:grid-cols-2">
                  <UiDefaultsCard />
                  <LanHostnameCard />
                </div>
              </section>

              <section id={SECTION_DOM_ID.dns} className={sectionAnchorClass}>
                <SectionGroupHeading>{t("general.groups.dns")}</SectionGroupHeading>
                <div className="grid min-w-0 gap-3 sm:gap-4 @min-[46rem]/general-main:grid-cols-2">
                  <DnsCacheCard />
                  <DohConfigCard />
                </div>
              </section>

              <section id={SECTION_DOM_ID.metrics} className={sectionAnchorClass}>
                <SectionGroupHeading>{t("general.groups.metrics")}</SectionGroupHeading>
                <RetentionTimeRuler persistentSupported={persistentSupported} variant="card" />
                <div className="grid min-w-0 gap-3 sm:gap-4 @min-[46rem]/general-main:grid-cols-2">
                  <ConnectMetricCard persistentSupported={persistentSupported} />
                  <DnsMetricCard persistentSupported={persistentSupported} />
                </div>
              </section>

              {optionalCount > 0 ? (
                <section
                  id={SECTION_DOM_ID.optionalModules}
                  data-slot="optional-modules-group"
                  className={sectionAnchorClass}
                >
                  <SectionGroupHeading>{t("general.groups.optionalModules")}</SectionGroupHeading>
                  <div
                    className={cn(
                      "grid min-w-0 gap-3 sm:gap-4",
                      optionalCount > 1 && "@min-[46rem]/general-main:grid-cols-2",
                    )}
                  >
                    {hasMemoryTracking ? (
                      <SelfMonitorCard persistentSupported={persistentSupported} />
                    ) : null}
                    {hasWebGateway ? <GatewayConfigCard /> : null}
                  </div>
                </section>
              ) : null}
            </div>

            {/* Right sticky live posture rail (2xl+ only) */}
            <aside className="sticky top-[calc(var(--workspace-top)+1rem)] hidden min-w-0 max-h-[calc(var(--workspace-height)-2rem)] overflow-y-auto 2xl:block">
              <GeneralPostureRail
                persistentSupported={persistentSupported}
                hasMemoryTracking={hasMemoryTracking}
                hasWebGateway={hasWebGateway}
                onJumpToSection={scrollToGroup}
              />
            </aside>
          </div>
        </div>
      </div>
    </GeneralDirtyProvider>
  );
}
