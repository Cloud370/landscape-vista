import {
  AlertTriangle,
  Cable,
  Globe,
  Grid2x2,
  HelpCircle,
  Network,
  Plus,
  RefreshCw,
  ShieldCheck,
  Tags,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { StatusDot } from "@/components/ui/status-dot";
import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import type {
  CallerStatusSummary,
  TopologyHeaderKpis,
  TopologyViewMode,
} from "./topology-workbench-model";

interface TopologyHeaderProps {
  kpis: TopologyHeaderKpis;
  callerSummary: CallerStatusSummary;
  mode: TopologyViewMode;
  isFetching: boolean;
  onModeChange: (mode: TopologyViewMode) => void;
  onRefresh: () => void;
  onNewLan: () => void;
  onNewWan: () => void;
  onCreateVlan: () => void;
}

export function TopologyHeader({
  kpis,
  callerSummary,
  mode,
  isFetching,
  onModeChange,
  onRefresh,
  onNewLan,
  onNewWan,
  onCreateVlan,
}: TopologyHeaderProps) {
  const { t } = useTranslation();

  const callerTip =
    callerSummary.status === "critical"
      ? t("networkTopology.caller.criticalTip", {
          iface: callerSummary.callerIface ?? "",
          ip: callerSummary.callerIp ?? "",
        })
      : callerSummary.status === "high"
        ? t("networkTopology.caller.highTip", {
            iface: callerSummary.callerIface ?? "",
            ip: callerSummary.callerIp ?? "",
          })
        : t("networkTopology.caller.unknownTip");

  const callerLabel =
    callerSummary.status === "critical"
      ? t("networkTopology.caller.criticalBadge")
      : callerSummary.status === "high"
        ? t("networkTopology.caller.highBadge")
        : t("networkTopology.caller.unknownBadge");

  const modeTabs: {
    id: TopologyViewMode;
    label: string;
    Icon: typeof Network;
    badge?: number;
    hasWarning?: boolean;
  }[] = [
    { id: "logical", label: t("networkTopology.modes.logical"), Icon: Network },
    {
      id: "physical",
      label: t("networkTopology.modes.physical"),
      Icon: Cable,
      badge: kpis.unmanagedCount > 0 ? kpis.unmanagedCount : undefined,
    },
    {
      id: "ipv6-pd",
      label: t("networkTopology.modes.ipv6Pd"),
      Icon: Grid2x2,
      badge: kpis.pdActiveCount,
      hasWarning: kpis.pdMismatchCount > 0,
    },
  ];

  return (
    <header
      data-slot="topology-header"
      className="border-b border-hairline bg-surface"
    >
      {/* Row 1: Title + Honest Caller Identity + Quick Create Actions */}
      <div className="mx-auto flex w-full max-w-[110rem] flex-wrap items-center justify-between gap-x-4 gap-y-2.5 px-4 py-3 sm:px-6 lg:px-7">
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5">
          <div className="flex min-w-0 items-center gap-2">
            <Network className="size-4 shrink-0 text-accent" strokeWidth={1.75} aria-hidden="true" />
            <h1 className="text-sm font-semibold tracking-tight text-ink">
              <GuideHoverCard
                topic="topologyGuard"
                facts={[
                  {
                    label: t("networkTopology.kpi.managedInterfaces"),
                    value: `${kpis.managedUp}/${kpis.managedTotal}`,
                  },
                  {
                    label: t("networkTopology.kpi.wanLinks"),
                    value: `${kpis.wanOnline}/${kpis.wanTotal}`,
                  },
                  {
                    label: t("networkTopology.kpi.lanNetworks"),
                    value: kpis.lanCount,
                  },
                ]}
              >
                {t("networkTopology.title")}
              </GuideHoverCard>
            </h1>
          </div>

          <Tooltip content={callerTip}>
            <span
              data-slot="caller-identity"
              data-caller-status={callerSummary.status}
              className="inline-flex max-w-full cursor-help items-center gap-1.5"
            >
              <Badge
                variant={
                  callerSummary.status === "critical"
                    ? "accent"
                    : callerSummary.status === "high"
                      ? "warn"
                      : "neutral"
                }
                size="sm"
              >
                {callerSummary.status === "critical" ? (
                  <ShieldCheck className="size-3 shrink-0" strokeWidth={2} aria-hidden="true" />
                ) : callerSummary.status === "high" ? (
                  <AlertTriangle className="size-3 shrink-0" strokeWidth={2} aria-hidden="true" />
                ) : (
                  <HelpCircle className="size-3 shrink-0" strokeWidth={2} aria-hidden="true" />
                )}
                <span>{callerLabel}</span>
                {callerSummary.callerIface && callerSummary.status !== "unknown" ? (
                  <span className="font-mono text-[11px] opacity-85">
                    {callerSummary.callerIface}
                  </span>
                ) : null}
              </Badge>
            </span>
          </Tooltip>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-1.5 sm:gap-2">
          <Button type="button" variant="secondary" size="xs" onClick={onNewLan}>
            <Plus className="size-3.5" strokeWidth={1.9} aria-hidden="true" />
            <span>{t("networkTopology.actions.newLan")}</span>
          </Button>
          <Button type="button" variant="secondary" size="xs" onClick={onNewWan}>
            <Globe className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
            <span>{t("networkTopology.actions.newWan")}</span>
          </Button>
          <Button type="button" variant="secondary" size="xs" onClick={onCreateVlan}>
            <Tags className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
            <span>{t("networkTopology.actions.createVlan")}</span>
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            disabled={isFetching}
            aria-label={t("networkTopology.actions.refresh")}
            onClick={onRefresh}
          >
            <RefreshCw
              className={cn("size-3.5", isFetching && "motion-safe:animate-spin")}
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <span className="hidden sm:inline">{t("networkTopology.actions.refresh")}</span>
          </Button>
        </div>
      </div>

      {/* Row 2: Display-Scale Tabular-Nums Anchors + Triple Mode Switcher */}
      <div className="border-t border-hairline/75 bg-surface-subtle/45">
        <div className="mx-auto flex w-full max-w-[110rem] flex-col gap-3 px-4 py-2.5 sm:px-6 lg:flex-row lg:items-center lg:justify-between lg:px-7">
          {/* 4 KPI Anchors */}
          <div className="grid grid-cols-2 gap-x-5 gap-y-2 tabular-nums sm:grid-cols-4 lg:flex lg:items-center lg:gap-7">
            <button
              type="button"
              onClick={() => onModeChange("physical")}
              className="group min-w-0 cursor-pointer text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/35"
            >
              <span className="block text-[11px] font-medium text-hint transition-colors group-hover:text-muted">
                {t("networkTopology.kpi.managedInterfaces")}
              </span>
              <span className="mt-0.5 flex items-baseline gap-1 text-lg leading-tight font-semibold text-ink">
                <span>{kpis.managedUp}</span>
                <span className="text-xs font-normal text-hint">/ {kpis.managedTotal}</span>
              </span>
            </button>

            <button
              type="button"
              onClick={() => onModeChange("logical")}
              className="group min-w-0 cursor-pointer text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/35 lg:border-l lg:border-hairline lg:pl-6"
            >
              <span className="block text-[11px] font-medium text-hint transition-colors group-hover:text-muted">
                {t("networkTopology.kpi.wanLinks")}
              </span>
              <span className="mt-0.5 flex items-baseline gap-1.5 text-lg leading-tight font-semibold text-ink">
                <StatusDot
                  size="sm"
                  tone={
                    kpis.wanTotal === 0
                      ? "hint"
                      : kpis.wanOnline === kpis.wanTotal
                        ? "healthy"
                        : kpis.wanOnline > 0
                          ? "warn"
                          : "danger"
                  }
                />
                <span>{kpis.wanOnline}</span>
                <span className="text-xs font-normal text-hint">/ {kpis.wanTotal}</span>
              </span>
            </button>

            <button
              type="button"
              onClick={() => onModeChange("logical")}
              className="group min-w-0 cursor-pointer text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/35 lg:border-l lg:border-hairline lg:pl-6"
            >
              <span className="block text-[11px] font-medium text-hint transition-colors group-hover:text-muted">
                {t("networkTopology.kpi.lanNetworks")}
              </span>
              <span className="mt-0.5 block text-lg leading-tight font-semibold text-ink">
                {kpis.lanCount}
              </span>
            </button>

            <button
              type="button"
              onClick={() => onModeChange("physical")}
              className="group min-w-0 cursor-pointer text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/35 lg:border-l lg:border-hairline lg:pl-6"
            >
              <span className="block text-[11px] font-medium text-hint transition-colors group-hover:text-muted">
                {t("networkTopology.kpi.unmanagedCandidates")}
              </span>
              <span
                className={cn(
                  "mt-0.5 block text-lg leading-tight font-semibold",
                  kpis.unmanagedCount > 0 ? "text-accent" : "text-ink",
                )}
              >
                {kpis.unmanagedCount}
              </span>
            </button>
          </div>

          {/* Triple Mode Switcher */}
          <div
            role="tablist"
            aria-label={t("networkTopology.modes.ariaLabel")}
            data-slot="topology-mode-switcher"
            className="inline-flex max-w-full items-center gap-0.5 overflow-x-auto rounded-control border border-hairline bg-surface p-0.5 shadow-card"
          >
            {modeTabs.map(({ id, label, Icon, badge, hasWarning }) => {
              const active = mode === id;
              return (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => onModeChange(id)}
                  className={cn(
                    "inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-badge px-2.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/35",
                    active
                      ? "bg-accent-soft text-accent"
                      : "text-muted hover:bg-surface-subtle hover:text-ink",
                  )}
                >
                  <Icon className="size-3.5 shrink-0" strokeWidth={1.7} aria-hidden="true" />
                  <span>{label}</span>
                  {badge !== undefined ? (
                    <span
                      className={cn(
                        "inline-flex min-w-4 items-center justify-center rounded-badge px-1 py-0.5 font-mono text-[10px] leading-none tabular-nums",
                        hasWarning
                          ? "bg-warn-soft text-warn"
                          : active
                            ? "bg-surface text-accent"
                            : "bg-surface-subtle text-muted",
                      )}
                    >
                      {badge}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </header>
  );
}
