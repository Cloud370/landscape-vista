import {
  AlertTriangle,
  Database,
  Globe,
  Play,
  Plus,
  RefreshCw,
  Square,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { StatusDot } from "@/components/ui/status-dot";
import { cn, formatNumber } from "@/lib/utils";
import type { DnsWorkbenchSummary } from "./dns-workbench-model";

interface DnsStageHeaderProps {
  summary: DnsWorkbenchSummary;
  activeTab: "pipeline" | "redirects" | "upstreams";
  isFetching: boolean;
  serviceBusy: boolean;
  onStartService: () => void;
  onStopService: () => void;
  onOpenCacheModal: () => void;
  onRefresh: () => void;
  onPrimaryCreate: () => void;
  onJumpShadowed?: () => void;
}

export function DnsStageHeader({
  summary,
  activeTab,
  isFetching,
  serviceBusy,
  onStartService,
  onStopService,
  onOpenCacheModal,
  onRefresh,
  onPrimaryCreate,
  onJumpShadowed,
}: DnsStageHeaderProps) {
  const { t } = useTranslation();
  const { service } = summary;

  const serviceStatusText = t(`networkDns.service.${service.state}`);
  const serviceBadgeVariant =
    service.state === "running"
      ? "healthy"
      : service.state === "degraded" || service.state === "starting"
        ? "warn"
        : service.state === "failed"
          ? "danger"
          : "neutral";

  const dynamicTag =
    summary.dynamicStatus === "unavailable"
      ? t("networkDns.kpi.dynamicUnavailable")
      : summary.dynamicStatus === "empty"
        ? t("networkDns.kpi.dynamicEmpty")
        : t("networkDns.kpi.dynamicCount", { count: summary.dynamicRecordCount });

  return (
    <div
      data-slot="dns-stage-header"
      className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1.5 border-b border-hairline px-3 py-1.5 sm:px-5 lg:items-center lg:px-6"
    >
      {/* Left: Title + Honest DNS Service Status + Display KPI Anchors */}
      <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1">
        <div className="flex flex-wrap items-center gap-2.5">
          <h1 className="flex items-center gap-2 text-sm font-semibold tracking-tight text-ink">
            <Globe className="size-4 shrink-0 text-accent" strokeWidth={1.75} aria-hidden="true" />
            <GuideHoverCard
              topic="dnsRouting"
              facts={[
                {
                  label: t("networkDns.service.label"),
                  value: serviceStatusText,
                },
                {
                  label: t("networkDns.kpi.activeRules"),
                  value: `${summary.activeRules} / ${summary.totalRules}`,
                },
                {
                  label: t("networkDns.kpi.upstreams"),
                  value: formatNumber(summary.upstreamsCount),
                },
              ]}
            >
              {t("networkDns.title")}
            </GuideHoverCard>
          </h1>

          {/* Honest Service Runtime Pill */}
          <div
            data-slot="dns-service-status"
            data-service-state={service.state}
            className="inline-flex flex-wrap items-center gap-1.5"
          >
            <Badge variant={serviceBadgeVariant} size="sm">
              <StatusDot
                tone={service.tone}
                size="sm"
                hollow={service.state === "unknown" || service.state === "idle"}
                pulse={service.state === "degraded" || service.state === "failed"}
              />
              <span>{serviceStatusText}</span>
            </Badge>

            {service.totalFlows > 0 ? (
              <span className="font-mono text-[0.6875rem] text-muted tabular-nums">
                {service.failedFlows > 0
                  ? t("networkDns.service.flowsFailed", { count: service.failedFlows })
                  : t("networkDns.service.flowsRunning", {
                      running: service.runningFlows,
                      total: service.totalFlows,
                    })}
              </span>
            ) : null}

            {service.advertisedDoh ? (
              <span className="hidden rounded-badge border border-hairline bg-surface-subtle px-1.5 py-0.5 font-mono text-[0.6875rem] leading-none text-muted tabular-nums sm:inline-flex">
                {t("networkDns.service.dohPort", { port: service.advertisedDoh.listen_port })}
              </span>
            ) : null}
          </div>
        </div>

        {/* Display-scale tabular-nums KPI anchors (uniform typography & baseline) */}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 tabular-nums">
          <span aria-hidden="true" className="hidden h-7 w-px bg-hairline @min-[76rem]/dns-shell:block" />

          {/* Active Rules */}
          <div className="hidden items-baseline gap-1.5 @min-[76rem]/dns-shell:flex">
            <strong className="font-mono text-2xl leading-none font-semibold tracking-tight text-ink">
              {formatNumber(summary.activeRules)}
            </strong>
            <span className="font-mono text-xs text-hint">
              {t("networkDns.kpi.ofTotal", { total: formatNumber(summary.totalRules) })}
            </span>
            <span className="text-xs text-muted">{t("networkDns.kpi.activeRules")}</span>
          </div>

          <span aria-hidden="true" className="hidden h-6 w-px bg-hairline @min-[76rem]/dns-shell:block" />

          {/* Shared Upstreams */}
          <div className="hidden items-baseline gap-1.5 @min-[76rem]/dns-shell:flex">
            <strong className="font-mono text-2xl leading-none font-semibold tracking-tight text-ink">
              {formatNumber(summary.upstreamsCount)}
            </strong>
            <span className="text-xs text-muted">{t("networkDns.kpi.upstreams")}</span>
          </div>

          <span aria-hidden="true" className="hidden h-6 w-px bg-hairline @min-[76rem]/dns-shell:block" />

          {/* Static & Dynamic Redirects */}
          <div className="hidden items-baseline gap-1.5 @min-[76rem]/dns-shell:flex">
            <strong className="font-mono text-2xl leading-none font-semibold tracking-tight text-ink">
              {formatNumber(summary.activeRedirects)}
            </strong>
            <span className="font-mono text-xs text-hint">
              {t("networkDns.kpi.ofTotal", { total: formatNumber(summary.totalRedirects) })}
            </span>
            <span className="text-xs text-muted">{t("networkDns.kpi.staticRedirects")}</span>
          </div>

          {summary.dynamicStatus === "unavailable" || summary.dynamicRecordCount > 0 ? (
            <Badge
              variant={summary.dynamicStatus === "unavailable" ? "warn" : "neutral"}
              size="sm"
            >
              {dynamicTag}
            </Badge>
          ) : null}

          {/* Honest Provably Shadowed indicator */}
          {summary.shadowedCount > 0 ? (
            <button
              type="button"
              data-action="jump-shadowed"
              onClick={onJumpShadowed}
              className="inline-flex h-6 shrink-0 cursor-pointer items-center gap-1 rounded-badge border border-warn/30 bg-warn-soft px-2 text-xs font-medium whitespace-nowrap text-warn transition-colors hover:border-warn/55 focus-visible:outline-2 focus-visible:outline-accent"
            >
              <AlertTriangle className="size-3 shrink-0" strokeWidth={2} aria-hidden="true" />
              <span>{t("networkDns.kpi.shadowedPill", { count: summary.shadowedCount })}</span>
            </button>
          ) : null}

          {summary.danglingUpstreamRuleCount > 0 ? (
            <Badge variant="danger" size="sm">
              {t("networkDns.kpi.missingUpstreamPill", {
                count: summary.danglingUpstreamRuleCount,
              })}
            </Badge>
          ) : null}
        </div>
      </div>

      {/* Right: Service Start/Stop + Cache Control + Refresh + Primary Create CTA */}
      <div className="flex shrink-0 flex-wrap items-center gap-1.5 sm:gap-2">
        {service.canStart ? (
          <Button
            type="button"
            variant="secondary"
            size="xs"
            data-action="start-dns-service"
            disabled={serviceBusy}
            onClick={onStartService}
          >
            <Play className="size-3 text-healthy" strokeWidth={2} aria-hidden="true" />
            <span>
              {t(serviceBusy ? "networkDns.service.startingAction" : "networkDns.service.start")}
            </span>
          </Button>
        ) : service.canStop ? (
          <ConfirmDialog
            trigger={
              <Button
                type="button"
                variant="secondary"
                size="xs"
                data-action="stop-dns-service"
                disabled={serviceBusy}
              >
                <Square className="size-3 text-danger" strokeWidth={2} aria-hidden="true" />
                <span>
                  {t(serviceBusy ? "networkDns.service.stoppingAction" : "networkDns.service.stop")}
                </span>
              </Button>
            }
            title={t("networkDns.service.stopConfirmTitle")}
            description={t("networkDns.service.stopConfirmDesc")}
            confirmLabel={t("networkDns.service.stopConfirmAction")}
            onConfirm={onStopService}
          />
        ) : null}

        <Button
          type="button"
          variant="secondary"
          size="xs"
          aria-label={t("networkDns.cache.button")}
          data-action="open-dns-cache"
          onClick={onOpenCacheModal}
        >
          <Database className="size-3.5 text-muted" strokeWidth={1.7} aria-hidden="true" />
          <span className="hidden sm:inline">{t("networkDns.cache.button")}</span>
        </Button>

        <Button
          type="button"
          variant="secondary"
          size="xs"
          data-action="refresh-dns-config"
          aria-label={t("networkDns.refresh")}
          disabled={isFetching}
          onClick={onRefresh}
        >
          <RefreshCw
            className={cn("size-3.5", isFetching && "motion-safe:animate-spin")}
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <span className="hidden sm:inline">{t("networkDns.refresh")}</span>
        </Button>

        <Button
          type="button"
          variant="primary"
          size="xs"
          data-action="primary-create-dns"
          onClick={onPrimaryCreate}
        >
          <Plus className="size-3.5" strokeWidth={2} aria-hidden="true" />
          <span>
            {t(
              activeTab === "pipeline" ? "networkDns.pipeline.addRule"
                : activeTab === "upstreams" ? "networkDns.upstreams.add"
                : "networkDns.redirects.addRedirect",
            )}
          </span>
        </Button>
      </div>
    </div>
  );
}
