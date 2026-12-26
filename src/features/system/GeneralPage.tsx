import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { SectionPage } from "@/components/layout/SectionSubNav";
import type { BackendCapability } from "@/lib/domain/compatibility";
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
import { GeneralDirtyProvider } from "./general/SectionPrimitives";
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

  const sectionAnchorClass = "grid min-w-0 gap-3 scroll-mt-[calc(var(--workspace-top)+1rem)] sm:gap-4";
  const navProps = {
    activeGroupId: resolvedActiveGroupId,
    dirtyCounts,
    hasMemoryTracking,
    hasWebGateway,
    onSelect: scrollToGroup,
  };

  return (
    <GeneralDirtyProvider onDirtyChange={handleDirtyChange}>
      <div className="@container/settings">
        <SectionPage section={section}>
          <div className="min-w-0 xl:@min-[70.5rem]/settings:hidden">
            <GeneralSectionNav variant="horizontal" {...navProps} />
          </div>

          {/* Start from the shared form width. Dock into the available workspace gutters. */}
          <div className="grid min-w-0 items-start xl:@min-[70.5rem]/settings:grid-cols-[8.5rem_minmax(0,1fr)] xl:@min-[70.5rem]/settings:gap-4 xl:@min-[70.5rem]/settings:w-[calc(100%+9.5rem)] xl:@min-[70.5rem]/settings:-ml-[min(9.5rem,calc((100cqw_-_61rem)/2))] 2xl:@min-[100rem]/settings:grid-cols-[8.5rem_minmax(0,1fr)_18.5rem] 2xl:@min-[100rem]/settings:w-[calc(100%+29rem)]">
            <aside className="sticky top-[calc(var(--workspace-top)+1rem)] hidden min-w-0 max-h-[calc(var(--workspace-height)-2rem)] overflow-y-auto xl:@min-[70.5rem]/settings:block">
              <GeneralSectionNav variant="rail" {...navProps} />
            </aside>

            <div data-slot="general-config-form" className="@container/general-main grid min-w-0 gap-3 sm:gap-4">
              <div id={SECTION_DOM_ID.time} data-slot="time-section" className={sectionAnchorClass}>
                <TimeSectionCard />
              </div>

              <div id={SECTION_DOM_ID.uiAndLan} className={sectionAnchorClass}>
                <UiDefaultsCard />
                <LanHostnameCard />
              </div>

              <div id={SECTION_DOM_ID.dns} className={sectionAnchorClass}>
                <DnsCacheCard />
                <DohConfigCard />
              </div>

              <div id={SECTION_DOM_ID.metrics} className={sectionAnchorClass}>
                <RetentionTimeRuler persistentSupported={persistentSupported} variant="card" />
                <ConnectMetricCard persistentSupported={persistentSupported} />
                <DnsMetricCard persistentSupported={persistentSupported} />
              </div>

              {optionalCount > 0 ? (
                <div id={SECTION_DOM_ID.optionalModules} data-slot="optional-modules-group" className={sectionAnchorClass}>
                  {hasMemoryTracking ? (
                    <SelfMonitorCard persistentSupported={persistentSupported} />
                  ) : null}
                  {hasWebGateway ? <GatewayConfigCard /> : null}
                </div>
              ) : null}
            </div>

            <aside className="sticky top-[calc(var(--workspace-top)+1rem)] hidden min-w-0 max-h-[calc(var(--workspace-height)-2rem)] overflow-y-auto 2xl:@min-[100rem]/settings:block">
              <GeneralPostureRail
                persistentSupported={persistentSupported}
                hasMemoryTracking={hasMemoryTracking}
                hasWebGateway={hasWebGateway}
                onJumpToSection={scrollToGroup}
              />
            </aside>
          </div>
        </SectionPage>
      </div>
    </GeneralDirtyProvider>
  );
}
