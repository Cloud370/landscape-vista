import {
  AlertTriangle,
  ArrowRight,
  Ban,
  Box,
  Cpu,
  Gauge,
  Globe,
  Network,
  Pencil,
  Plus,
  Power,
  Trash2,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Tooltip } from "@/components/ui/tooltip";
import { DeviceIcon } from "@/features/devices/DeviceIcon";
import { cn } from "@/lib/utils";
import {
  computeExitAllocations,
  dstRuleKey,
  formatKbpsRate,
  resolveBalanceMode,
  type CrossbarExitItem,
  type DstIpRuleConfig,
  type DstIpRuleSource,
  type FlowEntryMatchRule,
  type FlowLane,
  type FlowRuleConfig,
  type FlowsContextIndex,
  type RedirectHighlightGraph,
} from "./flows-workbench-model";

const ALLOCATION_DOT_COLORS = [
  "var(--vista-flow-0)",
  "var(--vista-flow-1)",
  "var(--vista-flow-2)",
  "var(--vista-flow-3)",
  "var(--vista-flow-4)",
] as const;

const CIRCLED_NUMS = ["①", "②", "③", "④", "⑤", "⑥", "⑦", "⑧", "⑨", "⑩"] as const;

interface PolicySwimlaneCardProps {
  lane: FlowLane;
  laneColor: string;
  contextIndex: FlowsContextIndex;
  crossbarByKey: ReadonlyMap<string, CrossbarExitItem>;
  defaultExits: readonly CrossbarExitItem[];
  redirectGraph: RedirectHighlightGraph;
  isVerdictEntry: boolean;
  isVerdictFinal: boolean;
  verdictMatchedPriorities: ReadonlySet<number> | null;
  redirectHoverFromFlowId: number | null;
  selectedExitKey: string | null;
  busyFlowId: number | null;
  busyRuleId: string | null;
  onToggleFlow: (flow: FlowRuleConfig) => void;
  onEditFlow: (flow: FlowRuleConfig) => void;
  onDeleteFlow: (flow: FlowRuleConfig) => void;
  onAdoptOrphanFlow: (flowId: number) => void;
  onAddDstRule: (flowId: number) => void;
  onToggleDstRule: (rule: DstIpRuleConfig) => void;
  onEditDstRule: (rule: DstIpRuleConfig) => void;
  onDeleteDstRule: (rule: DstIpRuleConfig) => void;
  onHoverRedirectTarget: (targetFlowId: number | null, sourceFlowId: number | null) => void;
  onSelectExitKey: (exitKey: string) => void;
}

function formatDstSourceChip(source: DstIpRuleSource): { label: string; mono: boolean } {
  if (source.t === "geo_key") {
    const inv = source.inverse ? "!" : "";
    const attr = source.attribute_key ? `@${source.attribute_key}` : "";
    return { label: `${inv}GeoIP:${source.key}${attr}`, mono: true };
  }
  if (source.t === "config") {
    return { label: `${source.ip}/${source.prefix}`, mono: true };
  }
  const proto = (source.protocol ?? "any").toUpperCase();
  const range =
    source.start_port === source.end_port
      ? String(source.start_port)
      : `${source.start_port}-${source.end_port}`;
  return { label: `${proto} ${range}`, mono: true };
}

export function PolicySwimlaneCard({
  lane,
  laneColor,
  contextIndex,
  crossbarByKey,
  defaultExits,
  redirectGraph,
  isVerdictEntry,
  isVerdictFinal,
  verdictMatchedPriorities,
  redirectHoverFromFlowId,
  selectedExitKey,
  busyFlowId,
  busyRuleId,
  onToggleFlow,
  onEditFlow,
  onDeleteFlow,
  onAdoptOrphanFlow,
  onAddDstRule,
  onToggleDstRule,
  onEditDstRule,
  onDeleteDstRule,
  onHoverRedirectTarget,
  onSelectExitKey,
}: PolicySwimlaneCardProps) {
  const { t } = useTranslation();

  const balanceMode = resolveBalanceMode(lane.flow);
  const allocations = computeExitAllocations(lane.targets, balanceMode, crossbarByKey);
  const incomingRedirects = redirectGraph.incomingByFlowId.get(lane.flowId) ?? [];

  const flowDisplayName =
    lane.flowId === 0
      ? t("networkFlows.lanes.defaultFlowName")
      : lane.flow?.name?.trim() ||
        lane.flow?.remark.trim() ||
        t("networkFlows.lanes.customFlowFallback", { id: lane.flowId });

  const balanceLabel =
    balanceMode === "failover"
      ? t("networkFlows.lanes.balanceFailover")
      : balanceMode === "five_tuple"
        ? t("networkFlows.lanes.balanceFiveTuple")
        : t("networkFlows.lanes.balanceDstIp");

  const isHighlightedByVerdict = isVerdictEntry || isVerdictFinal;
  const isRedirectTargetHighlighted = redirectHoverFromFlowId !== null;
  const isDisabled = lane.state === "disabled";
  const isOrphan = lane.state === "unknown";
  const isBlocked = lane.state === "blocked";

  const renderInboundRule = (rule: FlowEntryMatchRule, idx: number) => {
    const { mode, qos } = rule;
    let icon = <Network className="size-3 shrink-0 text-muted" strokeWidth={1.7} aria-hidden="true" />;
    let label = "";
    let tooltip = "";
    let mono = true;

    if (mode.t === "device") {
      const dev = contextIndex.deviceById.get(mode.device_id.toLowerCase());
      icon = (
        <DeviceIcon
          icon={dev?.icon ?? undefined}
          className={cn("size-3.5 shrink-0", dev?.online === false && "opacity-60")}
        />
      );
      label = dev?.name ?? t("networkFlows.lanes.deviceFallback", { id: mode.device_id.slice(0, 8) });
      tooltip = dev
        ? [dev.name, dev.ipv4, dev.mac].filter(Boolean).join(" · ")
        : mode.device_id;
      mono = !dev;
    } else if (mode.t === "mac") {
      const dev = contextIndex.deviceByMac.get(mode.mac_addr.toLowerCase());
      icon = <Cpu className="size-3 shrink-0 text-muted" strokeWidth={1.7} aria-hidden="true" />;
      label = dev ? `${dev.name} (${mode.mac_addr})` : mode.mac_addr;
      tooltip = mode.mac_addr;
      mono = !dev;
    } else {
      label = `${mode.ip}/${mode.prefix_len}`;
      tooltip = label;
      mono = true;
    }

    const chip = (
      <span
        key={idx}
        className="inline-flex max-w-full items-center gap-1.5 rounded-badge border border-hairline bg-surface-subtle/80 px-2 py-0.5 text-[0.6875rem] text-ink"
      >
        {icon}
        <span className={cn("truncate", mono && "font-mono")}>{label}</span>
        {qos !== null && qos !== undefined ? (
          <Tooltip content={t("networkFlows.lanes.qosDotTip", { qos })}>
            <span
              className="size-1.5 shrink-0 rounded-full bg-accent"
              aria-label={t("networkFlows.lanes.qosDotTip", { qos })}
            />
          </Tooltip>
        ) : null}
      </span>
    );

    return (
      <Tooltip key={idx} content={tooltip}>
        {chip}
      </Tooltip>
    );
  };

  const renderMarkPill = (rule: DstIpRuleConfig) => {
    const action = rule.mark.action.t;
    const key = dstRuleKey(rule);
    const isDangling = redirectGraph.danglingRuleKeys.has(key);

    if (action === "drop") {
      return (
        <span className="inline-flex shrink-0 items-center gap-1 rounded-badge border border-dns-block/30 bg-dns-block/10 px-1.5 py-0.5 text-[0.6875rem] font-medium text-dns-block">
          <Ban className="size-3 shrink-0" strokeWidth={2} aria-hidden="true" />
          <span>{t("networkFlows.lanes.markDrop")}</span>
        </span>
      );
    }
    if (action === "redirect") {
      const pill = (
        <button
          type="button"
          data-action="highlight-redirect-target"
          data-target-flow-id={rule.mark.flow_id}
          onMouseEnter={() => onHoverRedirectTarget(rule.mark.flow_id, lane.flowId)}
          onMouseLeave={() => onHoverRedirectTarget(null, null)}
          onFocus={() => onHoverRedirectTarget(rule.mark.flow_id, lane.flowId)}
          onBlur={() => onHoverRedirectTarget(null, null)}
          className={cn(
            "inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-badge border px-1.5 py-0.5 text-[0.6875rem] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-accent",
            isDangling
              ? "border-warn/35 bg-warn-soft text-warn"
              : "border-accent/30 bg-accent-soft text-accent hover:border-accent/60",
          )}
        >
          {isDangling ? (
            <AlertTriangle className="size-3 shrink-0" strokeWidth={2} aria-hidden="true" />
          ) : (
            <ArrowRight className="size-3 shrink-0" strokeWidth={2} aria-hidden="true" />
          )}
          <span>{t("networkFlows.lanes.markRedirect", { id: rule.mark.flow_id })}</span>
        </button>
      );
      return isDangling ? (
        <Tooltip content={t("networkFlows.lanes.danglingRedirectTip", { id: rule.mark.flow_id })}>
          {pill}
        </Tooltip>
      ) : (
        pill
      );
    }
    if (action === "direct") {
      return (
        <Badge variant="neutral" size="sm">
          {t("networkFlows.lanes.markDirect")}
        </Badge>
      );
    }
    return (
      <Badge variant="neutral" size="sm">
        {t("networkFlows.lanes.markKeepGoing")}
      </Badge>
    );
  };

  const renderQosLabel = (qos: DstIpRuleConfig["qos"]) => {
    if (!qos) return null;
    const labelKey =
      qos === "bulk"
        ? "qosBulk"
        : qos === "video"
          ? "qosVideo"
          : qos === "voice"
            ? "qosVoice"
            : "qosBestEffort";
    return (
      <span className="rounded-badge border border-hairline bg-surface px-1.5 py-0.5 font-mono text-[0.625rem] text-muted">
        {t(`networkFlows.lanes.${labelKey}`)}
      </span>
    );
  };

  const renderExitZone = () => {
    if (lane.state === "default") {
      return (
        <div className="space-y-1.5">
          {defaultExits.length > 0 ? (
            <div className="flex flex-wrap items-center gap-1.5">
              {defaultExits.map((exit) => (
                <button
                  key={exit.exitKey}
                  type="button"
                  onClick={() => onSelectExitKey(exit.exitKey)}
                  className={cn(
                    "inline-flex max-w-full cursor-pointer items-center gap-1.5 rounded-badge border px-2 py-1 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-accent",
                    selectedExitKey === exit.exitKey
                      ? "border-accent bg-accent-soft text-accent"
                      : "border-hairline bg-surface-subtle text-ink hover:border-accent/40",
                  )}
                >
                  <Globe className="size-3 shrink-0 text-accent" strokeWidth={1.75} aria-hidden="true" />
                  <span className="truncate">{exit.label}</span>
                  {exit.shaperEnabled && exit.shaper ? (
                    <span className="shrink-0 font-mono text-[0.625rem] text-muted">
                      {`↑${formatKbpsRate(exit.shaper.egress_kbps)}`}
                    </span>
                  ) : null}
                </button>
              ))}
            </div>
          ) : null}
          <p className="text-[0.6875rem] leading-4 text-hint">
            {t("networkFlows.lanes.defaultExitHint")}
          </p>
        </div>
      );
    }

    if (isOrphan) {
      return (
        <div className="flex h-full items-center text-xs text-hint">--</div>
      );
    }

    if (isBlocked) {
      const patternId = `vista-blocked-hatch-${lane.flowId}`;
      return (
        <div
          data-slot="lane-blocked-exit"
          className="relative overflow-hidden rounded-control border border-danger/30 bg-danger-soft/50 px-3 py-2"
        >
          <svg
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 h-full w-full opacity-25"
          >
            <defs>
              <pattern
                id={patternId}
                width="8"
                height="8"
                patternUnits="userSpaceOnUse"
                patternTransform="rotate(45)"
              >
                <line
                  x1="0"
                  y1="0"
                  x2="0"
                  y2="8"
                  stroke="var(--vista-danger)"
                  strokeWidth="1.5"
                />
              </pattern>
            </defs>
            <rect width="100%" height="100%" fill={`url(#${patternId})`} />
          </svg>
          <div className="relative space-y-0.5">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-danger">
              <Ban className="size-3.5 shrink-0" strokeWidth={2} aria-hidden="true" />
              <span>{t("networkFlows.lanes.blockedExitTitle")}</span>
            </div>
            <p className="text-[0.6875rem] leading-4 text-muted">
              {t("networkFlows.lanes.blockedExitDesc")}
            </p>
          </div>
        </div>
      );
    }

    if (balanceMode === "failover") {
      return (
        <div className="space-y-1.5" data-slot="lane-failover-exits">
          <div className="flex flex-wrap items-center gap-1">
            {allocations.map((alloc, idx) => (
              <div key={`${alloc.exitKey}-${idx}`} className="inline-flex max-w-full items-center gap-1">
                {idx > 0 && !alloc.excluded ? (
                  <ArrowRight className="size-3 shrink-0 text-hint" strokeWidth={1.8} aria-hidden="true" />
                ) : null}
                <button
                  type="button"
                  onClick={() => onSelectExitKey(alloc.exitKey)}
                  className={cn(
                    "inline-flex max-w-full cursor-pointer items-center gap-1 rounded-badge border px-1.5 py-0.5 text-[0.6875rem] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-accent",
                    alloc.excluded
                      ? "border-dashed border-hairline bg-transparent text-hint line-through"
                      : selectedExitKey === alloc.exitKey
                        ? "border-accent bg-accent-soft text-accent"
                        : "border-hairline bg-surface-subtle text-ink hover:border-accent/40",
                  )}
                >
                  {alloc.failoverRank !== null ? (
                    <span className="shrink-0 text-accent">
                      {CIRCLED_NUMS[alloc.failoverRank - 1] ?? `#${alloc.failoverRank}`}
                    </span>
                  ) : null}
                  {alloc.kind === "netns" ? (
                    <Box className="size-2.5 shrink-0 text-upload" strokeWidth={1.8} aria-hidden="true" />
                  ) : null}
                  <span className="truncate">{alloc.label}</span>
                  {alloc.shaper?.enable ? (
                    <span className="shrink-0 font-mono text-[0.625rem] text-muted">
                      {`↑${formatKbpsRate(alloc.shaper.egress_kbps)}`}
                    </span>
                  ) : null}
                </button>
              </div>
            ))}
          </div>
          <span className="block text-[0.6875rem] text-hint">
            {t("networkFlows.lanes.failoverHint")}
          </span>
        </div>
      );
    }

    // Weighted mode (`dst_ip` / `five_tuple`): proportional dots + exact normalized % share
    const activeAllocations = allocations.filter((a) => !a.excluded);
    const dotColors: string[] = [];
    activeAllocations.forEach((alloc, idx) => {
      const color = ALLOCATION_DOT_COLORS[idx % ALLOCATION_DOT_COLORS.length]!;
      for (let d = 0; d < alloc.dotCount; d++) dotColors.push(color);
    });

    return (
      <div className="space-y-1.5 tabular-nums" data-slot="lane-weighted-exits">
        {dotColors.length > 0 ? (
          <div className="flex items-center gap-1" aria-hidden="true">
            {dotColors.map((color, idx) => (
              <span
                key={idx}
                className="h-1.5 flex-1 rounded-full"
                style={{ backgroundColor: color }}
              />
            ))}
          </div>
        ) : null}

        <div className="space-y-1">
          {allocations.map((alloc, idx) => {
            const activeIndex = activeAllocations.findIndex((a) => a === alloc);
            const dotColor =
              activeIndex >= 0
                ? ALLOCATION_DOT_COLORS[activeIndex % ALLOCATION_DOT_COLORS.length]
                : "var(--vista-hairline)";
            return (
              <button
                key={`${alloc.exitKey}-${idx}`}
                type="button"
                onClick={() => onSelectExitKey(alloc.exitKey)}
                className={cn(
                  "flex w-full cursor-pointer items-center justify-between gap-2 rounded-badge px-1.5 py-0.5 text-left text-xs transition-colors focus-visible:outline-2 focus-visible:outline-accent",
                  selectedExitKey === alloc.exitKey
                    ? "bg-accent-soft/75 text-accent"
                    : "hover:bg-surface-subtle",
                  alloc.excluded && "opacity-55",
                )}
              >
                <span className="flex min-w-0 items-center gap-1.5">
                  <span
                    aria-hidden="true"
                    className="size-2 shrink-0 rounded-full"
                    style={{ backgroundColor: dotColor }}
                  />
                  {alloc.kind === "netns" ? (
                    <Box className="size-3 shrink-0 text-upload" strokeWidth={1.75} aria-hidden="true" />
                  ) : null}
                  <span className="truncate font-medium text-ink">{alloc.label}</span>
                  {alloc.shaper?.enable ? (
                    <span className="inline-flex shrink-0 items-center gap-0.5 font-mono text-[0.625rem] text-muted">
                      <Gauge className="size-2.5 text-accent" strokeWidth={1.8} aria-hidden="true" />
                      {formatKbpsRate(alloc.shaper.egress_kbps)}
                    </span>
                  ) : null}
                </span>
                <span className="shrink-0 font-mono text-[0.6875rem] font-semibold text-muted">
                  {alloc.excluded
                    ? t("networkFlows.lanes.excludedTarget")
                    : `${alloc.sharePct ?? 0}%`}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <article
      data-slot="policy-swimlane"
      data-flow-id={lane.flowId}
      data-lane-state={lane.state}
      data-verdict-hit={isHighlightedByVerdict ? "true" : undefined}
      data-redirect-target={isRedirectTargetHighlighted ? "true" : undefined}
      className={cn(
        "relative overflow-hidden rounded-control border transition-colors",
        isHighlightedByVerdict
          ? "border-accent bg-accent-soft/30 ring-1 ring-accent/40"
          : isRedirectTargetHighlighted
            ? "border-accent bg-accent-soft/40 ring-1 ring-accent/45"
            : isOrphan
              ? "border-warn/35 bg-warn-soft/20"
              : isDisabled
                ? "border-hairline bg-surface-subtle/35 opacity-80"
                : "border-hairline bg-surface hover:border-muted/35",
      )}
    >
      {/* Left 3px flow color rail */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 left-0 w-[3px]"
        style={{ backgroundColor: laneColor, opacity: isDisabled ? 0.4 : 1 }}
      />

      <div className="grid grid-cols-1 divide-y divide-hairline/75 pl-[3px] xl:grid-cols-[13.5rem_14.5rem_minmax(0,1fr)_15.5rem] xl:divide-x xl:divide-y-0">
        {/* Zone 1: Flow Spine */}
        <div className="flex min-w-0 flex-col justify-between gap-2 p-3">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="rounded-badge border border-hairline bg-surface-subtle px-1.5 py-0.5 font-mono text-[0.6875rem] font-semibold text-ink tabular-nums">
                {`#${lane.flowId}`}
              </span>

              {lane.state === "default" ? (
                <Badge variant="accent" size="sm">
                  {t("networkFlows.lanes.defaultBadge")}
                </Badge>
              ) : lane.state === "blocked" ? (
                <Badge variant="danger" size="sm">
                  {t("networkFlows.lanes.stateBlocked")}
                </Badge>
              ) : lane.state === "disabled" ? (
                <Badge variant="neutral" size="sm">
                  {t("networkFlows.lanes.stateDisabled")}
                </Badge>
              ) : lane.state === "unknown" ? (
                <Badge variant="warn" size="sm">
                  {t("networkFlows.lanes.stateUnknown")}
                </Badge>
              ) : (
                <Badge variant="neutral" size="sm">
                  {balanceLabel}
                </Badge>
              )}
            </div>

            <div className="min-w-0">
              <h3 className="truncate text-[0.8125rem] font-semibold text-ink">
                {flowDisplayName}
              </h3>
              {lane.flow?.remark && lane.flow.name && lane.flow.remark.trim() !== lane.flow.name.trim() ? (
                <p className="mt-0.5 truncate text-[0.6875rem] text-muted">
                  {lane.flow.remark}
                </p>
              ) : null}
            </div>

            {/* Live highlight / incoming redirect tags */}
            <div className="flex flex-wrap items-center gap-1">
              {isVerdictFinal ? (
                <Badge variant="accent" size="sm" dot>
                  {t("networkFlows.lanes.verdictHitBadge")}
                </Badge>
              ) : isVerdictEntry ? (
                <Badge variant="accent" size="sm">
                  {t("networkFlows.lanes.verdictEntryBadge")}
                </Badge>
              ) : null}

              {isRedirectTargetHighlighted ? (
                <Badge variant="accent" size="sm">
                  {t("networkFlows.lanes.redirectTargetBadge", { id: redirectHoverFromFlowId })}
                </Badge>
              ) : incomingRedirects.length > 0 ? (
                <span className="rounded-badge border border-accent/20 bg-accent-soft/50 px-1.5 py-0.5 text-[0.625rem] font-medium text-accent">
                  {t("networkFlows.lanes.incomingRedirectTag", { count: incomingRedirects.length })}
                </span>
              ) : null}
            </div>
          </div>

          {/* Spine actions (custom flow or orphan adopt) */}
          {lane.flow ? (
            <div className="flex flex-wrap items-center gap-1 pt-0.5">
              <Tooltip
                content={t(
                  lane.flow.enable
                    ? "networkFlows.lanes.toggleFlowDisable"
                    : "networkFlows.lanes.toggleFlowEnable",
                )}
              >
                <button
                  type="button"
                  disabled={busyFlowId === lane.flowId}
                  aria-label={t(
                    lane.flow.enable
                      ? "networkFlows.lanes.toggleFlowDisable"
                      : "networkFlows.lanes.toggleFlowEnable",
                  )}
                  onClick={() => onToggleFlow(lane.flow!)}
                  className={cn(
                    "inline-flex size-7 cursor-pointer items-center justify-center rounded-control border transition-colors focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50",
                    lane.flow.enable
                      ? "border-healthy/30 bg-healthy-soft text-healthy hover:border-healthy/50"
                      : "border-hairline bg-surface-subtle text-hint hover:text-ink",
                  )}
                >
                  <Power className="size-3.5" strokeWidth={1.85} aria-hidden="true" />
                </button>
              </Tooltip>

              <Tooltip content={t("networkFlows.lanes.editFlow")}>
                <button
                  type="button"
                  aria-label={t("networkFlows.lanes.editFlow")}
                  onClick={() => onEditFlow(lane.flow!)}
                  className="inline-flex size-7 cursor-pointer items-center justify-center rounded-control border border-hairline bg-surface text-muted transition-colors hover:bg-surface-subtle hover:text-ink focus-visible:outline-2 focus-visible:outline-accent"
                >
                  <Pencil className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                </button>
              </Tooltip>

              <ConfirmDialog
                trigger={
                  <button
                    type="button"
                    aria-label={t("networkFlows.lanes.deleteFlow")}
                    className="inline-flex size-7 cursor-pointer items-center justify-center rounded-control border border-hairline bg-surface text-muted transition-colors hover:border-danger/35 hover:bg-danger-soft hover:text-danger focus-visible:outline-2 focus-visible:outline-accent"
                  >
                    <Trash2 className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                  </button>
                }
                title={t("networkFlows.lanes.deleteFlowTitle")}
                description={t("networkFlows.lanes.deleteFlowDesc", {
                  id: lane.flowId,
                  name: flowDisplayName,
                })}
                confirmLabel={t("networkFlows.lanes.deleteFlowConfirm")}
                onConfirm={() => onDeleteFlow(lane.flow!)}
              />
            </div>
          ) : isOrphan ? (
            <div className="pt-0.5">
              <Button
                type="button"
                variant="secondary"
                size="xs"
                onClick={() => onAdoptOrphanFlow(lane.flowId)}
              >
                <Plus className="size-3.5" strokeWidth={2} aria-hidden="true" />
                <span>{t("networkFlows.lanes.adoptOrphan", { id: lane.flowId })}</span>
              </Button>
            </div>
          ) : null}
        </div>

        {/* Zone 2: Inbound Match Rules */}
        <div className="min-w-0 p-3">
          {lane.state === "default" ? (
            <p className="text-[0.6875rem] leading-5 text-muted">
              {t("networkFlows.lanes.defaultInboundHint")}
            </p>
          ) : isOrphan ? (
            <div className="space-y-1">
              <div className="flex items-center gap-1.5 text-xs font-medium text-warn">
                <AlertTriangle className="size-3.5 shrink-0" strokeWidth={2} aria-hidden="true" />
                <span>{t("networkFlows.lanes.orphanTitle")}</span>
              </div>
              <p className="text-[0.6875rem] leading-4 text-muted">
                {t("networkFlows.lanes.orphanDesc", {
                  id: lane.flowId,
                  count: lane.destinations.length,
                })}
              </p>
            </div>
          ) : lane.matches.length === 0 ? (
            <p className="text-[0.6875rem] leading-5 text-hint">
              {t("networkFlows.lanes.inboundEmpty")}
            </p>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {lane.matches.map((rule, idx) => renderInboundRule(rule, idx))}
            </div>
          )}
        </div>

        {/* Zone 3: Ordered Destination Rule Chain */}
        <div className="flex min-w-0 flex-col justify-between gap-2 p-3">
          {lane.destinations.length === 0 ? (
            <div className="flex items-center justify-between gap-2">
              <p className="text-[0.6875rem] text-hint">
                {t("networkFlows.lanes.dstEmpty")}
              </p>
              <Button
                type="button"
                variant="ghost"
                size="xs"
                onClick={() => onAddDstRule(lane.flowId)}
              >
                <Plus className="size-3" strokeWidth={2} aria-hidden="true" />
                <span>{t("networkFlows.lanes.addDstRule")}</span>
              </Button>
            </div>
          ) : (
            <>
              <ol className="divide-y divide-hairline/65">
                {lane.destinations.map((rule) => {
                  const key = dstRuleKey(rule);
                  const priorityMatched = Boolean(verdictMatchedPriorities?.has(rule.index));
                  const ruleTitle = rule.remark.trim() || t("networkFlows.lanes.unnamedRule");
                  const isRuleBusy = busyRuleId === rule.id;

                  return (
                    <li
                      key={key}
                      data-slot="dst-ip-rule-row"
                      data-rule-index={rule.index}
                      className={cn(
                        "flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5 py-1.5 first:pt-0 last:pb-0",
                        !rule.enable && "opacity-55",
                        priorityMatched && "rounded-badge bg-accent-soft/45 px-1.5",
                      )}
                    >
                      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
                        <span
                          className={cn(
                            "shrink-0 rounded-badge px-1.5 py-0.5 font-mono text-[0.6875rem] font-semibold tabular-nums",
                            priorityMatched
                              ? "bg-accent text-on-accent"
                              : "bg-surface-subtle text-muted",
                          )}
                        >
                          {`#${rule.index}`}
                        </span>

                        <span className="max-w-[11rem] truncate text-xs font-medium text-ink">
                          {ruleTitle}
                        </span>

                        {/* Destination sources */}
                        {rule.source.length === 0 ? (
                          <span className="rounded-badge border border-dashed border-hairline px-1.5 py-0.5 text-[0.6875rem] text-hint">
                            {t("networkFlows.lanes.catchAllSource")}
                          </span>
                        ) : (
                          rule.source.slice(0, 3).map((src, sIdx) => {
                            const formatted = formatDstSourceChip(src);
                            return (
                              <span
                                key={sIdx}
                                className={cn(
                                  "max-w-[12rem] truncate rounded-badge border border-hairline bg-surface-subtle/75 px-1.5 py-0.5 text-[0.6875rem] text-muted",
                                  formatted.mono && "font-mono",
                                )}
                              >
                                {formatted.label}
                              </span>
                            );
                          })
                        )}
                        {rule.source.length > 3 ? (
                          <span className="font-mono text-[0.6875rem] text-hint">
                            {`+${rule.source.length - 3}`}
                          </span>
                        ) : null}

                        {rule.override_dns ? (
                          <Tooltip content={t("networkFlows.lanes.overrideDnsTip")}>
                            <span className="rounded-badge border border-warn/30 bg-warn-soft px-1.5 py-0.5 text-[0.625rem] font-medium text-warn">
                              {t("networkFlows.lanes.overrideDns")}
                            </span>
                          </Tooltip>
                        ) : null}

                        {renderQosLabel(rule.qos)}
                        {renderMarkPill(rule)}
                      </div>

                      {/* Inline Rule Controls */}
                      <div className="flex shrink-0 items-center gap-1">
                        <Tooltip
                          content={t(
                            rule.enable
                              ? "networkFlows.lanes.toggleRuleDisable"
                              : "networkFlows.lanes.toggleRuleEnable",
                          )}
                        >
                          <button
                            type="button"
                            disabled={isRuleBusy}
                            aria-label={t(
                              rule.enable
                                ? "networkFlows.lanes.toggleRuleDisable"
                                : "networkFlows.lanes.toggleRuleEnable",
                            )}
                            onClick={() => onToggleDstRule(rule)}
                            className={cn(
                              "inline-flex size-6 cursor-pointer items-center justify-center rounded-badge border transition-colors focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50",
                              rule.enable
                                ? "border-healthy/30 bg-healthy-soft text-healthy"
                                : "border-hairline bg-surface-subtle text-hint hover:text-ink",
                            )}
                          >
                            <Power className="size-3" strokeWidth={1.85} aria-hidden="true" />
                          </button>
                        </Tooltip>

                        <Tooltip content={t("networkFlows.lanes.editRule")}>
                          <button
                            type="button"
                            aria-label={t("networkFlows.lanes.editRule")}
                            onClick={() => onEditDstRule(rule)}
                            className="inline-flex size-6 cursor-pointer items-center justify-center rounded-badge border border-hairline bg-surface text-muted transition-colors hover:bg-surface-subtle hover:text-ink focus-visible:outline-2 focus-visible:outline-accent"
                          >
                            <Pencil className="size-3" strokeWidth={1.75} aria-hidden="true" />
                          </button>
                        </Tooltip>

                        <ConfirmDialog
                          trigger={
                            <button
                              type="button"
                              aria-label={t("networkFlows.lanes.deleteRule")}
                              className="inline-flex size-6 cursor-pointer items-center justify-center rounded-badge border border-hairline bg-surface text-muted transition-colors hover:border-danger/35 hover:bg-danger-soft hover:text-danger focus-visible:outline-2 focus-visible:outline-accent"
                            >
                              <Trash2 className="size-3" strokeWidth={1.75} aria-hidden="true" />
                            </button>
                          }
                          title={t("networkFlows.lanes.deleteRuleTitle")}
                          description={t("networkFlows.lanes.deleteRuleDesc", {
                            flowId: rule.flow_id,
                            index: rule.index,
                            name: ruleTitle,
                          })}
                          confirmLabel={t("networkFlows.lanes.deleteRuleConfirm")}
                          onConfirm={() => onDeleteDstRule(rule)}
                        />
                      </div>
                    </li>
                  );
                })}
              </ol>

              <div className="flex justify-end pt-0.5">
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  onClick={() => onAddDstRule(lane.flowId)}
                >
                  <Plus className="size-3" strokeWidth={2} aria-hidden="true" />
                  <span>{t("networkFlows.lanes.addDstRule")}</span>
                </Button>
              </div>
            </>
          )}
        </div>

        {/* Zone 4: Exit Crossbar Allocation */}
        <div className="min-w-0 p-3">{renderExitZone()}</div>
      </div>
    </article>
  );
}
