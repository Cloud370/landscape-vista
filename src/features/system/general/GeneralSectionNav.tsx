import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { Activity, Clock, Database, Globe, Layers, type LucideIcon } from "lucide-react";
import { StatusDot } from "@/components/ui/status-dot";
import { Tooltip } from "@/components/ui/tooltip";
import {
  UPSTREAM_CONFIG_DEFAULTS,
  timeSyncBadgeTone,
} from "@/lib/domain/system-config-forms";
import { cn } from "@/lib/utils";
import {
  useCachedConnectMetricConfig,
  useCachedDnsCacheConfig,
  useCachedDnsMetricConfig,
  useCachedDohConfig,
  useCachedGatewayConfig,
  useCachedLanHostnameConfig,
  useCachedSelfMonitorConfig,
  useCachedTimeSyncStatus,
} from "./general-cache";

export type GeneralGroupId = "time" | "uiAndLan" | "dns" | "metrics" | "optionalModules";

export const SECTION_KEY_TO_GROUP: Record<string, GeneralGroupId> = {
  time: "time",
  ui: "uiAndLan",
  lan_hostname: "uiAndLan",
  dnsCache: "dns",
  doh: "dns",
  connectMetric: "metrics",
  dnsMetric: "metrics",
  selfMonitor: "optionalModules",
  gateway: "optionalModules",
};

interface GroupNavItemMeta {
  readonly id: GeneralGroupId;
  readonly icon: LucideIcon;
  readonly labelKey: string;
  readonly mobileLabelKey: string;
}

const ALL_GROUP_META: readonly GroupNavItemMeta[] = [
  {
    id: "time",
    icon: Clock,
    labelKey: "general.groups.time",
    mobileLabelKey: "general.nav.mobileTime",
  },
  {
    id: "uiAndLan",
    icon: Globe,
    labelKey: "general.groups.uiAndLan",
    mobileLabelKey: "general.nav.mobileUiAndLan",
  },
  {
    id: "dns",
    icon: Database,
    labelKey: "general.groups.dns",
    mobileLabelKey: "general.nav.mobileDns",
  },
  {
    id: "metrics",
    icon: Activity,
    labelKey: "general.groups.metrics",
    mobileLabelKey: "general.nav.mobileMetrics",
  },
  {
    id: "optionalModules",
    icon: Layers,
    labelKey: "general.groups.optionalModules",
    mobileLabelKey: "general.nav.mobileOptional",
  },
];

interface GroupStatusIndicator {
  readonly tone: "none" | "healthy" | "warn" | "danger" | "hint";
  readonly hollow: boolean;
}

function useGroupStatuses({
  hasMemoryTracking,
  hasWebGateway,
}: {
  hasMemoryTracking: boolean;
  hasWebGateway: boolean;
}): Record<GeneralGroupId, GroupStatusIndicator> {
  const timeStatus = useCachedTimeSyncStatus();
  const lanQuery = useCachedLanHostnameConfig();
  const dnsCacheQuery = useCachedDnsCacheConfig();
  const dohQuery = useCachedDohConfig();
  const connectMetricQuery = useCachedConnectMetricConfig();
  const dnsMetricQuery = useCachedDnsMetricConfig();
  const selfMonitorQuery = useCachedSelfMonitorConfig();
  const gatewayQuery = useCachedGatewayConfig();

  // Keep healthy normal sections quiet (no green-dot noise); surface only attention, error, or disabled state.
  let timeIndicator: GroupStatusIndicator = { tone: "none", hollow: false };
  if (timeStatus.isError) {
    timeIndicator = { tone: "warn", hollow: false };
  } else if (timeStatus.data) {
    const tone = timeSyncBadgeTone(timeStatus.data);
    if (tone === "warn") timeIndicator = { tone: "warn", hollow: false };
    else if (tone === "danger") timeIndicator = { tone: "danger", hollow: false };
    else if (tone === "neutral") timeIndicator = { tone: "hint", hollow: true };
  }

  let uiAndLanIndicator: GroupStatusIndicator = { tone: "none", hollow: false };
  if (lanQuery.isError) {
    uiAndLanIndicator = { tone: "warn", hollow: false };
  } else if (lanQuery.data && !(lanQuery.data.lan_hostname.enable ?? UPSTREAM_CONFIG_DEFAULTS.lanHostname.enable)) {
    uiAndLanIndicator = { tone: "hint", hollow: true };
  }

  let dnsIndicator: GroupStatusIndicator = { tone: "none", hollow: false };
  if (dnsCacheQuery.isError || dohQuery.isError) {
    dnsIndicator = { tone: "warn", hollow: false };
  }

  let metricsIndicator: GroupStatusIndicator = { tone: "none", hollow: false };
  if (connectMetricQuery.isError || dnsMetricQuery.isError) {
    metricsIndicator = { tone: "warn", hollow: false };
  } else if (connectMetricQuery.data || dnsMetricQuery.data) {
    const connectOn = connectMetricQuery.data
      ? (connectMetricQuery.data.config.enabled ?? UPSTREAM_CONFIG_DEFAULTS.connectMetric.enabled)
      : false;
    const dnsOn = dnsMetricQuery.data
      ? (dnsMetricQuery.data.config.enabled ?? UPSTREAM_CONFIG_DEFAULTS.dnsMetric.enabled)
      : false;
    if (!connectOn && !dnsOn) metricsIndicator = { tone: "hint", hollow: true };
  }

  let optionalIndicator: GroupStatusIndicator = { tone: "none", hollow: false };
  if ((hasMemoryTracking && selfMonitorQuery.isError) || (hasWebGateway && gatewayQuery.isError)) {
    optionalIndicator = { tone: "warn", hollow: false };
  } else {
    const loadedOptionalStates: boolean[] = [];
    if (hasMemoryTracking && selfMonitorQuery.data) {
      loadedOptionalStates.push(
        selfMonitorQuery.data.config.enabled ?? UPSTREAM_CONFIG_DEFAULTS.selfMonitor.enabled,
      );
    }
    if (hasWebGateway && gatewayQuery.data) {
      loadedOptionalStates.push(
        gatewayQuery.data.gateway.enable ?? UPSTREAM_CONFIG_DEFAULTS.gateway.enable,
      );
    }
    if (loadedOptionalStates.length > 0 && !loadedOptionalStates.some(Boolean)) {
      optionalIndicator = { tone: "hint", hollow: true };
    }
  }

  return {
    time: timeIndicator,
    uiAndLan: uiAndLanIndicator,
    dns: dnsIndicator,
    metrics: metricsIndicator,
    optionalModules: optionalIndicator,
  };
}

export function GeneralSectionNav({
  variant,
  activeGroupId,
  dirtyCounts,
  hasMemoryTracking,
  hasWebGateway,
  onSelect,
}: {
  variant: "rail" | "horizontal";
  activeGroupId: GeneralGroupId;
  dirtyCounts: Record<GeneralGroupId, number>;
  hasMemoryTracking: boolean;
  hasWebGateway: boolean;
  onSelect: (id: GeneralGroupId) => void;
}) {
  const { t } = useTranslation();
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const statuses = useGroupStatuses({ hasMemoryTracking, hasWebGateway });
  const hasOptional = hasMemoryTracking || hasWebGateway;

  const visibleGroups = hasOptional
    ? ALL_GROUP_META
    : ALL_GROUP_META.filter((group) => group.id !== "optionalModules");

  const totalDirty = visibleGroups.reduce((sum, group) => sum + (dirtyCounts[group.id] ?? 0), 0);

  // Center the active section within the horizontal scroller.
  useEffect(() => {
    if (variant !== "horizontal") return;
    const container = scrollContainerRef.current;
    if (!container) return;
    const activeBtn = container.querySelector<HTMLElement>('[aria-current="location"]');
    if (!activeBtn) return;
    const targetLeft =
      activeBtn.offsetLeft - container.clientWidth / 2 + activeBtn.clientWidth / 2;
    container.scrollTo({ left: Math.max(0, targetLeft), behavior: "auto" });
  }, [activeGroupId, variant]);

  if (variant === "horizontal") {
    return (
      <nav
        data-slot="general-section-nav-mobile"
        aria-label={t("general.nav.ariaLabel")}
        className="mb-3 min-w-0 max-w-full xl:hidden"
      >
        <div
          ref={scrollContainerRef}
          className="relative flex flex-nowrap items-center gap-1.5 overflow-x-auto p-0.5"
        >
          {visibleGroups.map((group) => {
            const isActive = activeGroupId === group.id;
            const status = statuses[group.id];
            const dirtyCount = dirtyCounts[group.id] ?? 0;
            return (
              <button
                key={group.id}
                type="button"
                aria-current={isActive ? "location" : undefined}
                onClick={() => onSelect(group.id)}
                className={cn(
                  "inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-control border px-2.5 py-1.5 text-xs whitespace-nowrap outline-accent transition-colors focus-visible:outline-2",
                  isActive
                    ? "border-accent/35 bg-accent-soft font-medium text-accent"
                    : "border-hairline bg-surface text-muted hover:text-ink",
                )}
              >
                {status.tone !== "none" ? (
                  <StatusDot
                    tone={status.tone}
                    hollow={status.hollow}
                    size="sm"
                    pulse={status.tone === "warn" || status.tone === "danger"}
                  />
                ) : null}
                <span className="md:hidden">{t(group.mobileLabelKey)}</span>
                <span className="hidden md:inline">{t(group.labelKey)}</span>
                {dirtyCount > 0 ? (
                  <span
                    data-slot="nav-dirty-dot"
                    aria-label={t("general.nav.unsavedCount", { count: dirtyCount })}
                    className="size-1.5 shrink-0 rounded-full bg-accent"
                  />
                ) : null}
              </button>
            );
          })}
        </div>
      </nav>
    );
  }

  return (
    <nav
      data-slot="general-section-nav"
      aria-label={t("general.nav.ariaLabel")}
      className="min-w-0 space-y-2"
    >
      <p className="px-2.5 text-[11px] font-medium tracking-wide text-hint">
        {t("general.nav.title")}
      </p>

      <ul className="space-y-1">
        {visibleGroups.map((group) => {
          const Icon = group.icon;
          const isActive = activeGroupId === group.id;
          const status = statuses[group.id];
          const dirtyCount = dirtyCounts[group.id] ?? 0;
          return (
            <li key={group.id} className="min-w-0">
              <button
                type="button"
                aria-current={isActive ? "location" : undefined}
                onClick={() => onSelect(group.id)}
                className={cn(
                  "relative flex w-full cursor-pointer items-center gap-2 overflow-hidden rounded-control border px-2.5 py-2 text-left text-[13px] outline-accent transition-colors focus-visible:outline-2",
                  isActive
                    ? "border-hairline bg-surface font-medium text-ink shadow-card"
                    : "border-transparent text-muted hover:bg-surface/65 hover:text-ink",
                )}
              >
                {isActive ? (
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-y-1.5 left-0 w-0.5 rounded-full bg-accent"
                  />
                ) : null}
                <Icon
                  className={cn(
                    "size-3.5 shrink-0",
                    isActive ? "text-accent" : "text-hint",
                  )}
                  strokeWidth={isActive ? 1.85 : 1.6}
                  aria-hidden="true"
                />
                <span className="min-w-0 flex-1">{t(group.labelKey)}</span>
                <span className="flex shrink-0 items-center gap-1.5">
                  {dirtyCount > 0 ? (
                    <Tooltip content={t("general.nav.unsavedCount", { count: dirtyCount })}>
                      <span
                        data-slot="nav-dirty-dot"
                        aria-label={t("general.nav.unsavedCount", { count: dirtyCount })}
                        className="inline-flex size-4 items-center justify-center rounded-full bg-accent-soft font-mono text-[10px] font-semibold text-accent tabular-nums"
                      >
                        {dirtyCount}
                      </span>
                    </Tooltip>
                  ) : null}
                  {status.tone !== "none" ? (
                    <StatusDot
                      tone={status.tone}
                      hollow={status.hollow}
                      size="sm"
                      pulse={status.tone === "warn" || status.tone === "danger"}
                    />
                  ) : null}
                </span>
              </button>
            </li>
          );
        })}
      </ul>

      {totalDirty > 0 ? (
        <div
          data-slot="general-nav-unsaved-summary"
          className="flex items-center gap-2 rounded-control border border-accent/20 bg-accent-soft/70 px-2.5 py-2 text-xs font-medium text-accent"
        >
          <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-accent" />
          <span className="min-w-0 truncate">
            {t("general.nav.totalUnsaved", { count: totalDirty })}
          </span>
        </div>
      ) : null}
    </nav>
  );
}
