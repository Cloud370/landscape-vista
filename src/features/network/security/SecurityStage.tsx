import { useState } from "react";
import {
  AlertTriangle,
  ArrowLeftRight,
  ChevronDown,
  ChevronUp,
  DoorOpen,
  Globe,
  Plus,
  RefreshCw,
  Router,
  Server,
  Shield,
  ShieldBan,
  ShieldCheck,
  X,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { StatusDot } from "@/components/ui/status-dot";
import { Tooltip } from "@/components/ui/tooltip";
import { DeviceIcon } from "@/features/devices/DeviceIcon";
import { cn } from "@/lib/utils";
import type {
  ExposedTargetPill,
  ExposureStageSummary,
  SecurityTabId,
} from "./security-workbench-model";

interface SecurityStageProps {
  summary: ExposureStageSummary;
  activeTab: SecurityTabId;
  selectedTargetKey: string | null;
  isFetching: boolean;
  onSelectTab: (tab: SecurityTabId) => void;
  onToggleTarget: (targetKey: string) => void;
  onClearTarget: () => void;
  onRefresh: () => void;
  onCreateNatV4: () => void;
  onCreateNatV6: () => void;
  onCreateBlacklist: () => void;
}

const MAX_VISIBLE_TARGETS = 8;

function formatTargetLabel(
  target: ExposedTargetPill,
  routerLocalLabel: string,
  formatUnknownDevice: (id: string) => string,
): string {
  if (target.kind === "local") return routerLocalLabel;
  if (target.label) return target.label;
  if (target.address) return target.address;
  if (target.deviceId) return formatUnknownDevice(target.deviceId.slice(0, 8));
  return target.key;
}

function TargetGlyph({ target }: { target: ExposedTargetPill }) {
  if (target.kind === "local") {
    return <Router className="size-3.5 shrink-0 text-accent" strokeWidth={1.65} aria-hidden="true" />;
  }
  if (target.kind === "device") {
    return (
      <DeviceIcon
        icon={target.deviceIcon ?? undefined}
        className={cn("size-3.5 shrink-0", target.online === false && "opacity-60")}
      />
    );
  }
  return <Server className="size-3.5 shrink-0 text-muted" strokeWidth={1.65} aria-hidden="true" />;
}

export function SecurityStage({
  summary,
  activeTab,
  selectedTargetKey,
  isFetching,
  onSelectTab,
  onToggleTarget,
  onClearTarget,
  onRefresh,
  onCreateNatV4,
  onCreateNatV6,
  onCreateBlacklist,
}: SecurityStageProps) {
  const { t } = useTranslation();
  const [showAllTargets, setShowAllTargets] = useState(false);

  const visibleTargets = (() => {
    if (showAllTargets || summary.exposedTargets.length <= MAX_VISIBLE_TARGETS) {
      return summary.exposedTargets;
    }
    const base = summary.exposedTargets.slice(0, MAX_VISIBLE_TARGETS);
    if (selectedTargetKey && !base.some((item) => item.key === selectedTargetKey)) {
      const active = summary.exposedTargets.find((item) => item.key === selectedTargetKey);
      if (active) return [...base.slice(0, MAX_VISIBLE_TARGETS - 1), active];
    }
    return base;
  })();
  const hiddenTargetCount = Math.max(0, summary.exposedTargets.length - visibleTargets.length);

  const routerLocalLabel = t("networkSecurity.common.routerLocal");
  const formatUnknownDevice = (id: string) => t("networkSecurity.common.unknownDevice", { id });

  const handlePrimaryAdd = () => {
    if (activeTab === "nat6") onCreateNatV6();
    else if (activeTab === "blacklist") onCreateBlacklist();
    else onCreateNatV4();
  };

  const primaryAddLabel =
    activeTab === "nat6"
      ? t("networkSecurity.addNatV6")
      : activeTab === "blacklist"
        ? t("networkSecurity.addBlacklist")
        : t("networkSecurity.addNatV4");

  return (
    <div data-slot="security-stage" className="min-w-0">
      {/* Row 1: Eyebrow, Title + Guide, and Refresh / Primary Add */}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-hairline px-4 py-2.5 sm:px-5 lg:px-6 short:py-2">
        <div className="flex min-w-0 items-center gap-2.5">
          <Shield className="size-4 shrink-0 text-accent" strokeWidth={1.75} aria-hidden="true" />
          <div className="flex min-w-0 flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
            <h1 className="text-sm font-semibold tracking-tight text-ink">
              <GuideHoverCard
                topic="staticNatExposure"
                facts={[
                  {
                    label: t("networkSecurity.stage.natV4Label"),
                    value: `${summary.activeNatV4Rules}/${summary.totalNatV4Rules}`,
                  },
                  {
                    label: t("networkSecurity.stage.natV6Label"),
                    value: `${summary.activeNatV6Rules}/${summary.totalNatV6Rules}`,
                  },
                  {
                    label: t("networkSecurity.stage.blacklistLabel"),
                    value: `${summary.activeBlacklistRules}/${summary.totalBlacklistRules}`,
                  },
                ]}
              >
                {t("networkSecurity.stage.eyebrow")}
              </GuideHoverCard>
            </h1>
            <p className="hidden text-xs text-muted lg:block">
              {t("networkSecurity.stage.headline")}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-1.5 sm:gap-2">
          <Button
            type="button"
            variant="secondary"
            size="xs"
            data-action="refresh-security"
            aria-label={t("networkSecurity.refresh")}
            disabled={isFetching}
            onClick={onRefresh}
          >
            <RefreshCw
              className={cn("size-3.5", isFetching && "motion-safe:animate-spin")}
              strokeWidth={1.7}
              aria-hidden="true"
            />
            <span className="hidden sm:inline">{t("networkSecurity.refresh")}</span>
          </Button>
          <Button
            type="button"
            variant="primary"
            size="xs"
            data-action="primary-add-security"
            onClick={handlePrimaryAdd}
          >
            <Plus className="size-3.5" strokeWidth={2} aria-hidden="true" />
            <span>{primaryAddLabel}</span>
          </Button>
        </div>
      </div>

      {/* Row 2: Three Display-Scale Exposure Posture Pillars */}
      <div className="grid grid-cols-1 divide-y divide-hairline md:grid-cols-3 md:divide-x md:divide-y-0">
        {/* Pillar 1: Active IPv4 Port Forwards */}
        <button
          type="button"
          data-slot="stage-pillar-nat4"
          onClick={() => onSelectTab(activeTab === "nat4" ? "all" : "nat4")}
          className={cn(
            "group flex min-w-0 cursor-pointer flex-col justify-between gap-1.5 px-4 py-3 text-left transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent sm:px-5 lg:px-6 short:py-2",
            activeTab === "nat4"
              ? "bg-accent-soft/40"
              : "hover:bg-surface-subtle/50",
          )}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted">
              <ArrowLeftRight className="size-3.5 shrink-0 text-download" strokeWidth={1.7} aria-hidden="true" />
              <span>{t("networkSecurity.stage.natV4Label")}</span>
            </span>
            <span className="font-mono text-[0.6875rem] text-hint tabular-nums">
              {`${summary.activeNatV4Rules}/${summary.totalNatV4Rules}`}
            </span>
          </div>
          <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
            <span className="font-mono text-2xl leading-none font-semibold tracking-tight text-ink tabular-nums short:text-xl">
              {summary.exposedNatV4PortCount}
            </span>
            <span className="text-xs text-muted tabular-nums">
              {t("networkSecurity.stage.natV4Sub", {
                active: summary.activeNatV4Rules,
                total: summary.totalNatV4Rules,
                ports: summary.exposedNatV4PortCount,
              })}
            </span>
          </div>
        </button>

        {/* Pillar 2: Active IPv6 Inbound Allows (+ unmistakable All-Ports warning pill) */}
        <div
          data-slot="stage-pillar-nat6"
          className={cn(
            "flex min-w-0 flex-col justify-between gap-1.5 px-4 py-3 transition-colors sm:px-5 lg:px-6 short:py-2",
            summary.activeV6AllPortsCount > 0 && activeTab !== "nat6" && "bg-warn-soft/25",
            activeTab === "nat6" ? "bg-accent-soft/40" : "hover:bg-surface-subtle/50",
          )}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-1.5">
              <button
                type="button"
                onClick={() => onSelectTab(activeTab === "nat6" ? "all" : "nat6")}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-badge text-xs font-medium text-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-accent"
              >
                <DoorOpen className="size-3.5 shrink-0 text-upload" strokeWidth={1.7} aria-hidden="true" />
                <span>{t("networkSecurity.stage.natV6Label")}</span>
              </button>
              <GuideHoverCard
                topic="ipv6InboundAllow"
                facts={[
                  {
                    label: t("networkSecurity.stage.natV6Label"),
                    value: `${summary.activeNatV6Rules}/${summary.totalNatV6Rules}`,
                  },
                  {
                    label: t("networkSecurity.conduit.allPortsBadge"),
                    value: summary.activeV6AllPortsCount,
                  },
                ]}
              />
            </div>

            <span className="font-mono text-[0.6875rem] text-hint tabular-nums">
              {`${summary.activeNatV6Rules}/${summary.totalNatV6Rules}`}
            </span>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => onSelectTab(activeTab === "nat6" ? "all" : "nat6")}
              className="flex cursor-pointer flex-wrap items-baseline gap-x-2.5 gap-y-1 text-left focus-visible:outline-2 focus-visible:outline-accent"
            >
              <span className="font-mono text-2xl leading-none font-semibold tracking-tight text-ink tabular-nums short:text-xl">
                {summary.activeNatV6Rules}
              </span>
              <span className="text-xs text-muted tabular-nums">
                {t("networkSecurity.stage.natV6Sub", {
                  active: summary.activeNatV6Rules,
                  total: summary.totalNatV6Rules,
                  ports: summary.exposedNatV6PortCount,
                })}
              </span>
            </button>

            {summary.activeV6AllPortsCount > 0 ? (
              <Tooltip
                content={t("networkSecurity.stage.natV6AllAlertTooltip", {
                  count: summary.activeV6AllPortsCount,
                })}
              >
                <button
                  type="button"
                  data-slot="v6-all-ports-alert"
                  onClick={() => onSelectTab("nat6")}
                  className="inline-flex shrink-0 cursor-pointer items-center rounded-badge focus-visible:outline-2 focus-visible:outline-accent"
                >
                  <Badge variant="warn" size="sm">
                    <StatusDot tone="warn" size="sm" pulse />
                    <AlertTriangle className="size-3 shrink-0" strokeWidth={2} aria-hidden="true" />
                    <span>
                      {t("networkSecurity.stage.natV6AllAlert", {
                        count: summary.activeV6AllPortsCount,
                      })}
                    </span>
                  </Badge>
                </button>
              </Tooltip>
            ) : null}
          </div>
        </div>

        {/* Pillar 3: Active Firewall Blacklists */}
        <button
          type="button"
          data-slot="stage-pillar-blacklist"
          onClick={() => onSelectTab(activeTab === "blacklist" ? "all" : "blacklist")}
          className={cn(
            "group flex min-w-0 cursor-pointer flex-col justify-between gap-1.5 px-4 py-3 text-left transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent sm:px-5 lg:px-6 short:py-2",
            activeTab === "blacklist"
              ? "bg-accent-soft/40"
              : "hover:bg-surface-subtle/50",
          )}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted">
              <ShieldBan className="size-3.5 shrink-0 text-dns-block" strokeWidth={1.7} aria-hidden="true" />
              <span>{t("networkSecurity.stage.blacklistLabel")}</span>
            </span>
            <span className="font-mono text-[0.6875rem] text-hint tabular-nums">
              {`${summary.activeBlacklistRules}/${summary.totalBlacklistRules}`}
            </span>
          </div>
          <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
            <span className="font-mono text-2xl leading-none font-semibold tracking-tight text-ink tabular-nums short:text-xl">
              {summary.totalActiveBlockEntries}
            </span>
            <span className="text-xs text-muted tabular-nums">
              {t("networkSecurity.stage.blacklistSub", {
                active: summary.activeBlacklistRules,
                total: summary.totalBlacklistRules,
                cidr: summary.activeCidrCount,
                geo: summary.activeGeoCount,
              })}
            </span>
          </div>
        </button>
      </div>

      {/* Row 3: Internal Target Reverse-Filter Strip */}
      <div
        data-slot="exposure-target-strip"
        className="border-t border-hairline bg-surface-subtle/35 px-4 py-2.5 sm:px-5 lg:px-6 short:py-2"
      >
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
          <div className="flex min-w-0 items-center gap-2">
            <Globe className="size-3.5 shrink-0 text-hint" strokeWidth={1.65} aria-hidden="true" />
            <span className="text-xs font-medium text-ink">
              {t("networkSecurity.stage.targetsTitle")}
            </span>
            <span className="font-mono text-[0.6875rem] text-hint tabular-nums">
              {summary.exposedTargets.length}
            </span>
            <span className="hidden text-[0.6875rem] text-hint md:inline">
              {t("networkSecurity.stage.targetsHint")}
            </span>
          </div>

          {selectedTargetKey ? (
            <button
              type="button"
              data-action="clear-target-filter"
              onClick={onClearTarget}
              className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-badge px-1.5 py-0.5 text-xs font-medium text-accent transition-colors hover:bg-accent-soft focus-visible:outline-2 focus-visible:outline-accent"
            >
              <X className="size-3" strokeWidth={2} aria-hidden="true" />
              <span>{t("networkSecurity.stage.clearTargetFilter")}</span>
            </button>
          ) : null}
        </div>

        {summary.exposedTargets.length === 0 ? (
          <div className="mt-2 flex items-center gap-2 text-xs text-muted">
            <ShieldCheck className="size-3.5 shrink-0 text-healthy" strokeWidth={1.75} aria-hidden="true" />
            <span>{t("networkSecurity.stage.targetsEmpty")}</span>
          </div>
        ) : (
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            {visibleTargets.map((target) => {
              const selected = selectedTargetKey === target.key;
              const dimmed = selectedTargetKey !== null && !selected;
              const displayLabel = formatTargetLabel(target, routerLocalLabel, formatUnknownDevice);
              const v4CountLabel = target.v4RuleIds.length > 0 ? `v4·${target.v4RuleIds.length}` : null;
              const v6CountLabel = target.v6RuleIds.length > 0 ? `v6·${target.v6RuleIds.length}` : null;

              const pillButton = (
                <button
                  key={target.key}
                  type="button"
                  data-slot="target-filter-pill"
                  data-target-key={target.key}
                  aria-pressed={selected}
                  onClick={() => onToggleTarget(target.key)}
                  className={cn(
                    "inline-flex h-7 max-w-full cursor-pointer items-center gap-1.5 rounded-control border px-2.5 text-xs transition-colors focus-visible:outline-2 focus-visible:outline-accent",
                    selected
                      ? "border-accent bg-accent-soft/80 text-ink ring-1 ring-accent/35"
                      : target.hasActiveV6AllPorts
                        ? "border-warn/45 bg-surface text-ink hover:border-warn hover:bg-warn-soft/40"
                        : "border-hairline bg-surface text-ink hover:border-accent/45 hover:bg-surface-subtle/60",
                    dimmed && "opacity-55 hover:opacity-100",
                    target.activeRuleCount === 0 && !selected && "border-dashed text-muted",
                  )}
                >
                  <TargetGlyph target={target} />
                  <span
                    className={cn(
                      "min-w-0 truncate font-medium",
                      (target.kind === "ipv4" || target.kind === "ipv6") && "font-mono text-[0.75rem]",
                    )}
                  >
                    {displayLabel}
                  </span>
                  {target.kind === "device" && target.address ? (
                    <span className="hidden font-mono text-[0.6875rem] text-hint sm:inline">
                      {target.address}
                    </span>
                  ) : null}
                  {v4CountLabel ? (
                    <span className="shrink-0 rounded-badge bg-surface-subtle px-1 py-0.5 font-mono text-[0.625rem] leading-none font-medium text-download tabular-nums">
                      {v4CountLabel}
                    </span>
                  ) : null}
                  {v6CountLabel ? (
                    <span className="shrink-0 rounded-badge bg-surface-subtle px-1 py-0.5 font-mono text-[0.625rem] leading-none font-medium text-upload tabular-nums">
                      {v6CountLabel}
                    </span>
                  ) : null}
                  {target.hasActiveV6AllPorts ? (
                    <StatusDot tone="warn" size="sm" pulse />
                  ) : null}
                </button>
              );

              return target.hasActiveV6AllPorts ? (
                <Tooltip key={target.key} content={t("networkSecurity.stage.targetAllPortsTip")}>
                  {pillButton}
                </Tooltip>
              ) : (
                pillButton
              );
            })}
            {summary.exposedTargets.length > MAX_VISIBLE_TARGETS ? (
              <button
                type="button"
                data-action="toggle-more-targets"
                onClick={() => setShowAllTargets((prev) => !prev)}
                className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-control border border-dashed border-hairline px-2 text-xs font-medium text-muted transition-colors hover:border-accent/45 hover:text-ink focus-visible:outline-2 focus-visible:outline-accent"
              >
                {showAllTargets ? (
                  <>
                    <ChevronUp className="size-3" aria-hidden="true" />
                    <span>{t("networkSecurity.stage.collapseTargets")}</span>
                  </>
                ) : (
                  <>
                    <ChevronDown className="size-3" aria-hidden="true" />
                    <span>{t("networkSecurity.stage.moreTargets", { count: hiddenTargetCount })}</span>
                  </>
                )}
              </button>
            ) : null}
          </div>
        )}
      </div>
    </div>
  );
}
