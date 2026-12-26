import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ArrowUpRight, Gauge } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/workbench-skeleton";
import { Card } from "@/components/ui/card";
import { StatusDot } from "@/components/ui/status-dot";
import { Tooltip } from "@/components/ui/tooltip";
import {
  UPSTREAM_CONFIG_DEFAULTS,
  resolveMetricBackend,
} from "@/lib/domain/system-config-forms";
import {
  useCachedConnectMetricConfig,
  useCachedDnsCacheConfig,
  useCachedDnsMetricConfig,
  useCachedDohConfig,
  useCachedGatewayConfig,
  useCachedLanHostnameConfig,
  useCachedSelfMonitorConfig,
  useCachedTimeConfig,
  useCachedTimeSyncStatus,
  useCachedUiConfig,
} from "./general-cache";
import type { GeneralGroupId } from "./GeneralSectionNav";
import { RetentionTimeRuler } from "./RetentionTimeRuler";
import { TimeOffsetDial, formatCompactDuration } from "./TimeOffsetDial";

function PostureRow({
  label,
  tone,
  hollow = false,
  onJump,
  children,
}: {
  label: string;
  tone?: "warn" | "hint";
  hollow?: boolean;
  onJump?: () => void;
  children: ReactNode;
}) {
  return (
    <div className="flex items-start justify-between gap-2.5 py-2 first:pt-0 last:pb-0">
      <span className="inline-flex min-w-0 items-center gap-1.5 text-xs text-muted">
        {tone ? <StatusDot tone={tone} hollow={hollow} size="sm" /> : null}
        {onJump ? (
          <button
            type="button"
            onClick={onJump}
            className="inline-flex cursor-pointer items-center gap-0.5 rounded-badge text-left hover:text-accent focus-visible:outline-2 focus-visible:outline-accent"
          >
            {label}
            <ArrowUpRight className="size-3 shrink-0" aria-hidden="true" />
          </button>
        ) : <span>{label}</span>}
      </span>
      <div className="min-w-0 text-right">{children}</div>
    </div>
  );
}

function SectionLinkHeader({
  title,
  jumpLabel,
  onJump,
}: {
  title: string;
  jumpLabel?: string;
  onJump?: () => void;
}) {
  return (
    <div className="mb-2.5 flex items-center justify-between gap-2">
      <h3 className="text-[11px] font-medium tracking-wide text-hint">{title}</h3>
      {onJump ? (
        <button
          type="button"
          onClick={onJump}
          aria-label={jumpLabel}
          className="inline-flex cursor-pointer items-center gap-0.5 rounded-badge px-1 py-0.5 text-[11px] text-muted outline-accent transition-colors hover:text-accent focus-visible:outline-2"
        >
          <ArrowUpRight className="size-3" strokeWidth={1.7} aria-hidden="true" />
        </button>
      ) : null}
    </div>
  );
}

export function GeneralPostureRail({
  persistentSupported,
  hasMemoryTracking,
  hasWebGateway,
  onJumpToSection,
}: {
  persistentSupported: boolean | null;
  hasMemoryTracking: boolean;
  hasWebGateway: boolean;
  onJumpToSection: (id: GeneralGroupId) => void;
}) {
  const { t } = useTranslation();

  // Read-only TanStack Query cache subscriptions (enabled: false). Never reads unsaved drafts.
  const timeStatusQuery = useCachedTimeSyncStatus();
  const timeConfigQuery = useCachedTimeConfig();
  const uiConfigQuery = useCachedUiConfig();
  const lanQuery = useCachedLanHostnameConfig();
  const dnsCacheQuery = useCachedDnsCacheConfig();
  const dohQuery = useCachedDohConfig();
  const connectMetricQuery = useCachedConnectMetricConfig();
  const dnsMetricQuery = useCachedDnsMetricConfig();
  const selfMonitorQuery = useCachedSelfMonitorConfig();
  const gatewayQuery = useCachedGatewayConfig();

  const lanCfg = lanQuery.data?.lan_hostname;
  const lanEnabled = lanCfg ? (lanCfg.enable ?? UPSTREAM_CONFIG_DEFAULTS.lanHostname.enable) : null;
  const lanSuffix =
    lanCfg?.lan_suffix?.trim().replace(/^\.+|\.+$/g, "") ||
    UPSTREAM_CONFIG_DEFAULTS.lanHostname.lanSuffix;
  const lanSampleHost = `nas.${lanSuffix}`;

  const cacheCfg = dnsCacheQuery.data?.cache;
  const cacheCap = cacheCfg ? (cacheCfg.capacity ?? UPSTREAM_CONFIG_DEFAULTS.dnsCache.capacity) : null;
  const cacheTtl = cacheCfg ? (cacheCfg.ttl ?? UPSTREAM_CONFIG_DEFAULTS.dnsCache.ttl) : null;
  const cacheTtlText = cacheTtl !== null ? formatCompactDuration(t, cacheTtl) : null;

  const dohCfg = dohQuery.data?.doh;
  const dohPort = dohCfg ? (dohCfg.listen_port ?? UPSTREAM_CONFIG_DEFAULTS.doh.listenPort) : null;
  const dohEndpoint = dohCfg?.http_endpoint?.trim() || UPSTREAM_CONFIG_DEFAULTS.doh.httpEndpoint;
  const dohTargetText =
    dohPort === null
      ? null
      : dohPort === 0
        ? t("general.posture.dohAutoEndpoint", { endpoint: dohEndpoint })
        : `:${dohPort}${dohEndpoint}`;

  const connectCfg = connectMetricQuery.data?.config;
  const dnsMetricCfg = dnsMetricQuery.data?.config;
  const connectBackend = connectCfg
    ? resolveMetricBackend(connectCfg.store?.backend, persistentSupported)
    : null;
  const dnsBackend = dnsMetricCfg
    ? resolveMetricBackend(dnsMetricCfg.store?.backend, persistentSupported)
    : null;

  let backendSummary: string | null = null;
  if (connectBackend && dnsBackend) {
    if (connectBackend === dnsBackend) {
      backendSummary = t(
        connectBackend === "sqlite"
          ? "general.metrics.backendSqlite"
          : "general.metrics.backendMemory",
      );
    } else {
      backendSummary = t("general.posture.backendMixed");
    }
  } else if (connectBackend || dnsBackend) {
    const single = connectBackend ?? dnsBackend;
    backendSummary = t(
      single === "sqlite" ? "general.metrics.backendSqlite" : "general.metrics.backendMemory",
    );
  }

  const selfMonitorCfg = hasMemoryTracking ? selfMonitorQuery.data?.config : undefined;
  const selfMonitorEnabled = selfMonitorCfg
    ? (selfMonitorCfg.enabled ?? UPSTREAM_CONFIG_DEFAULTS.selfMonitor.enabled)
    : null;
  const selfMonitorHistory = selfMonitorCfg
    ? (selfMonitorCfg.history_enabled ?? UPSTREAM_CONFIG_DEFAULTS.selfMonitor.historyEnabled)
    : false;
  const selfMonitorDays =
    selfMonitorCfg?.retention_days ?? UPSTREAM_CONFIG_DEFAULTS.selfMonitor.retentionDays;

  const gatewayCfg = hasWebGateway ? gatewayQuery.data?.gateway : undefined;
  const gatewayEnabled = gatewayCfg
    ? (gatewayCfg.enable ?? UPSTREAM_CONFIG_DEFAULTS.gateway.enable)
    : null;
  const gatewayHttpPort = gatewayCfg?.http_port ?? UPSTREAM_CONFIG_DEFAULTS.gateway.httpPort;
  const gatewayHttpsPort = gatewayCfg?.https_port ?? UPSTREAM_CONFIG_DEFAULTS.gateway.httpsPort;

  const stepThresholdMs =
    timeConfigQuery.data?.time.step_threshold_ms ?? UPSTREAM_CONFIG_DEFAULTS.time.stepThresholdMs;

  const anyError =
    timeStatusQuery.isError
    || timeConfigQuery.isError
    || lanQuery.isError
    || dnsCacheQuery.isError
    || dohQuery.isError
    || connectMetricQuery.isError
    || dnsMetricQuery.isError
    || (hasMemoryTracking && selfMonitorQuery.isError)
    || (hasWebGateway && gatewayQuery.isError);

  const anyStaleData =
    (timeStatusQuery.isError && Boolean(timeStatusQuery.data))
    || (lanQuery.isError && Boolean(lanQuery.data))
    || (dnsCacheQuery.isError && Boolean(dnsCacheQuery.data))
    || (dohQuery.isError && Boolean(dohQuery.data))
    || (connectMetricQuery.isError && Boolean(connectMetricQuery.data))
    || (dnsMetricQuery.isError && Boolean(dnsMetricQuery.data))
    || (hasMemoryTracking && selfMonitorQuery.isError && Boolean(selfMonitorQuery.data))
    || (hasWebGateway && gatewayQuery.isError && Boolean(gatewayQuery.data));

  const lanState = lanQuery.isError && !lanCfg ? "error" : lanEnabled === null ? "pending" : "ready";
  const cacheState = dnsCacheQuery.isError && !cacheCfg ? "error" : cacheCap === null ? "pending" : "ready";
  const dohState = dohQuery.isError && !dohCfg ? "error" : dohTargetText === null ? "pending" : "ready";
  const metricsBothError = connectMetricQuery.isError && dnsMetricQuery.isError && !connectCfg && !dnsMetricCfg;
  const metricsState = metricsBothError ? "error" : backendSummary === null ? "pending" : "ready";
  const selfMonitorState = selfMonitorQuery.isError && !selfMonitorCfg ? "error" : selfMonitorEnabled === null ? "pending" : "ready";
  const gatewayState = gatewayQuery.isError && !gatewayCfg ? "error" : gatewayEnabled === null ? "pending" : "ready";

  return (
    <Card padding="none" data-slot="general-posture-rail" className="min-w-0 overflow-hidden">
      {/* Rail Header */}
      <div className="flex items-center justify-between gap-2 border-b border-hairline bg-surface-subtle/40 px-4 py-3">
        <h2 className="flex min-w-0 items-center gap-1.5 text-xs font-semibold text-ink">
          <Gauge className="size-3.5 shrink-0 text-accent" strokeWidth={1.7} aria-hidden="true" />
          <span className="truncate">{t("general.posture.title")}</span>
        </h2>
        <Badge variant={anyError ? "warn" : "neutral"}>
          {t(
            anyStaleData
              ? "general.posture.staleTag"
              : anyError
                ? "general.posture.unavailableTag"
                : "general.posture.savedTag",
          )}
        </Badge>
      </div>

      {/* Block 1: Time Calibration Dial (Primary visual focus) */}
      <div className="border-b border-hairline px-4 py-3.5">
        <SectionLinkHeader
          title={t("general.posture.timeSection")}
          jumpLabel={t("general.groups.time")}
          onJump={() => onJumpToSection("time")}
        />
        <TimeOffsetDial
          variant="rail"
          status={timeStatusQuery.data}
          isPending={timeStatusQuery.isPending}
          isError={timeStatusQuery.isError}
          stepThresholdMs={stepThresholdMs}
          routerTimeZone={uiConfigQuery.data?.ui.timezone}
        />
      </div>

      {/* Block 2: Applied Service Configuration Posture */}
      <div className="border-b border-hairline px-4 py-3.5">
        <SectionLinkHeader
          title={t("general.posture.servicesSection")}
        />
        <div className="divide-y divide-hairline/70">
          <PostureRow
            label={t("general.posture.localDomain")}
            onJump={() => onJumpToSection("uiAndLan")}
            tone={lanQuery.isError ? "warn" : lanEnabled !== true ? "hint" : undefined}
            hollow={lanState === "pending"}
          >
            {lanState === "error" ? (
              <span className="text-xs text-warn">{t("general.posture.unavailableTag")}</span>
            ) : lanState === "pending" ? (
              <div role="status" aria-label={t("about.loading")}><Skeleton size="text" className="w-16" /></div>
            ) : lanEnabled ? (
              <div className="min-w-0">
                <Tooltip content={t("general.lanHostname.example", { host: lanSampleHost })}>
                  <span className="block truncate font-mono text-xs font-medium text-ink">
                    {lanSampleHost}
                  </span>
                </Tooltip>
                <span className="block text-[11px] text-hint">
                  {t("general.posture.sampleSuffix", { suffix: `.${lanSuffix}` })}
                </span>
              </div>
            ) : (
              <span className="text-xs text-muted">{t("status.disabled")}</span>
            )}
          </PostureRow>

          <PostureRow
            label={t("general.dnsCache.title")}
            onJump={() => onJumpToSection("dns")}
            tone={dnsCacheQuery.isError ? "warn" : cacheState === "pending" ? "hint" : undefined}
            hollow={cacheState === "pending"}
          >
            {cacheState === "error" ? (
              <span className="text-xs text-warn">{t("general.posture.unavailableTag")}</span>
            ) : cacheState === "pending" ? (
              <div role="status" aria-label={t("about.loading")}><Skeleton size="text" className="w-16" /></div>
            ) : (
              <div className="font-mono text-xs tabular-nums">
                <span className="font-medium text-ink">{cacheCap!.toLocaleString()}</span>
                {cacheTtlText ? (
                  <span className="block text-[11px] text-hint">
                    {t("general.posture.ttlSummary", { ttl: cacheTtlText })}
                  </span>
                ) : null}
              </div>
            )}
          </PostureRow>

          <PostureRow
            label={t("general.doh.title")}
            onJump={() => onJumpToSection("dns")}
            tone={dohQuery.isError ? "warn" : dohState === "pending" ? "hint" : undefined}
            hollow={dohState === "pending"}
          >
            {dohState === "error" ? (
              <span className="text-xs text-warn">{t("general.posture.unavailableTag")}</span>
            ) : dohState === "pending" ? (
              <div role="status" aria-label={t("about.loading")}><Skeleton size="text" className="w-16" /></div>
            ) : (
              <Tooltip content={dohTargetText!}>
                <span className="block max-w-[9.5rem] truncate font-mono text-xs font-medium text-ink tabular-nums">
                  {dohTargetText}
                </span>
              </Tooltip>
            )}
          </PostureRow>

          <PostureRow
            label={t("general.posture.metricsStore")}
            onJump={() => onJumpToSection("metrics")}
            tone={connectMetricQuery.isError || dnsMetricQuery.isError ? "warn" : metricsState === "pending" ? "hint" : undefined}
            hollow={metricsState === "pending"}
          >
            {metricsState === "error" ? (
              <span className="text-xs text-warn">{t("general.posture.unavailableTag")}</span>
            ) : metricsState === "pending" ? (
              <div role="status" aria-label={t("about.loading")}><Skeleton size="text" className="w-16" /></div>
            ) : (
              <span className="text-xs font-medium text-ink">{backendSummary}</span>
            )}
          </PostureRow>

          {hasMemoryTracking ? (
            <PostureRow
              label={t("general.selfMonitor.title")}
              onJump={() => onJumpToSection("optionalModules")}
              tone={selfMonitorQuery.isError ? "warn" : selfMonitorEnabled !== true ? "hint" : undefined}
              hollow={selfMonitorState === "pending"}
            >
              {selfMonitorState === "error" ? (
                <span className="text-xs text-warn">{t("general.posture.unavailableTag")}</span>
              ) : selfMonitorState === "pending" ? (
                <div role="status" aria-label={t("about.loading")}><Skeleton size="text" className="w-16" /></div>
              ) : selfMonitorEnabled ? (
                <span className="font-mono text-xs font-medium text-ink tabular-nums">
                  {selfMonitorHistory && persistentSupported !== false
                    ? t("general.ruler.daysShort", { count: selfMonitorDays })
                    : t("general.posture.enabled")}
                </span>
              ) : (
                <span className="text-xs text-muted">{t("status.disabled")}</span>
              )}
            </PostureRow>
          ) : null}

          {hasWebGateway ? (
            <PostureRow
              label={t("general.gateway.title")}
              onJump={() => onJumpToSection("optionalModules")}
              tone={gatewayQuery.isError ? "warn" : gatewayEnabled !== true ? "hint" : undefined}
              hollow={gatewayState === "pending"}
            >
              {gatewayState === "error" ? (
                <span className="text-xs text-warn">{t("general.posture.unavailableTag")}</span>
              ) : gatewayState === "pending" ? (
                <div role="status" aria-label={t("about.loading")}><Skeleton size="text" className="w-16" /></div>
              ) : gatewayEnabled ? (
                <span className="font-mono text-xs font-medium text-ink tabular-nums">
                  {gatewayHttpPort} / {gatewayHttpsPort}
                </span>
              ) : (
                <span className="text-xs text-muted">{t("status.disabled")}</span>
              )}
            </PostureRow>
          ) : null}
        </div>
      </div>

      {/* Block 3: Compact Metric Retention Horizon */}
      <div className="px-4 py-3.5">
        <SectionLinkHeader
          title={t("general.posture.retentionSection")}
          jumpLabel={t("general.groups.metrics")}
          onJump={() => onJumpToSection("metrics")}
        />
        <RetentionTimeRuler persistentSupported={persistentSupported} variant="compact" />
      </div>
    </Card>
  );
}
