import {
  AlertTriangle,
  ArrowRight,
  GitCommitHorizontal,
  Pencil,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { StatusDot } from "@/components/ui/status-dot";
import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import {
  CatchAllChip,
  FilterBadge,
  ProtocolPill,
  RuleMarkBadge,
  SourceChip,
} from "./DnsBadges";
import type {
  DnsFlowLane,
  DnsPipelineRule,
  DnsUpstreamIndexItem,
} from "./dns-workbench-model";

const MAX_VISIBLE_SOURCES = 6;

interface DnsRulePipelineProps {
  lane: DnsFlowLane;
  upstreamById: ReadonlyMap<string, DnsUpstreamIndexItem>;
  selectedUpstream: DnsUpstreamIndexItem | null;
  hoveredUpstreamId: string | null;
  probedRuleId: string | null;
  togglingRuleId: string | null;
  onSelectUpstream: (upstreamId: string | null) => void;
  onJumpToFlow: (flowId: number) => void;
  onToggleRule: (rule: DnsPipelineRule) => void;
  onAddRule: () => void;
  onEditRule: (rule: DnsPipelineRule) => void;
  onDeleteRule: (rule: DnsPipelineRule) => void;
}

export function DnsRulePipeline({
  lane,
  upstreamById,
  selectedUpstream,
  hoveredUpstreamId,
  probedRuleId,
  togglingRuleId,
  onSelectUpstream,
  onJumpToFlow,
  onToggleRule,
  onAddRule,
  onEditRule,
  onDeleteRule,
}: DnsRulePipelineProps) {
  const { t } = useTranslation();

  const visibleRules = selectedUpstream
    ? lane.rules.filter((rule) => rule.config.upstream_id === selectedUpstream.id)
    : lane.rules;

  const otherFlowsForUpstream = selectedUpstream
    ? selectedUpstream.flowIds.filter((fid) => fid !== lane.flowId)
    : [];

  const laneLabel = lane.isDefault
    ? t("networkDns.flows.defaultName")
    : lane.flowName
      ? t("networkDns.flows.customNamed", { id: lane.flowId, name: lane.flowName })
      : t("networkDns.flows.customName", { id: lane.flowId });

  const flowPhaseBadge = lane.status
    ? (() => {
        const phase = lane.status.phase;
        const variant =
          phase === "running"
            ? "healthy"
            : phase === "failed"
              ? "danger"
              : phase === "starting"
                ? "warn"
                : "neutral";
        const key =
          phase === "running"
            ? "phaseRunning"
            : phase === "failed"
              ? "phaseFailed"
              : phase === "starting"
                ? "phaseStarting"
                : phase === "idle"
                  ? "phaseIdle"
                  : "phaseStopped";
        const err =
          lane.status.last_error || lane.status.tcp_error || lane.status.doh_error || null;
        const badge = (
          <Badge variant={variant} size="sm" dot>
            {t(`networkDns.flows.${key}`)}
          </Badge>
        );
        return err ? (
          <Tooltip content={t("networkDns.flows.errorDetail", { error: err })}>
            <span className="inline-flex">{badge}</span>
          </Tooltip>
        ) : (
          badge
        );
      })()
    : null;

  return (
    <div data-slot="dns-rule-pipeline" className="min-w-0">
      {/* Pipeline sub-header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline px-4 py-2.5 sm:px-5 lg:px-6">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <span
            aria-hidden="true"
            className="size-2 shrink-0 rounded-full"
            style={{ backgroundColor: lane.color }}
          />
          <h2 className="text-[0.8125rem] font-semibold text-ink">{laneLabel}</h2>
          {flowPhaseBadge}
          <span className="text-xs text-hint">{t("networkDns.pipeline.orderHint")}</span>
        </div>

        <Button
          type="button"
          variant="ghost"
          size="xs"
          data-action="pipeline-add-rule"
          onClick={onAddRule}
        >
          <Plus className="size-3.5" strokeWidth={2} aria-hidden="true" />
          <span>{t("networkDns.pipeline.addRule")}</span>
        </Button>
      </div>

      {/* Active Upstream Reverse-Filter Banner */}
      {selectedUpstream ? (
        <div
          data-slot="dns-upstream-filter-bar"
          className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline bg-accent-soft/50 px-4 py-2 text-xs sm:px-5 lg:px-6"
        >
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <ProtocolPill mode={selectedUpstream.modeKind} />
            <span className="font-medium text-accent">
              {t("networkDns.pipeline.filteringByUpstream", {
                name: selectedUpstream.displayName,
              })}
            </span>
            {otherFlowsForUpstream.length > 0 ? (
              <div className="flex flex-wrap items-center gap-1">
                {otherFlowsForUpstream.map((fid) => (
                  <button
                    key={fid}
                    type="button"
                    onClick={() => onJumpToFlow(fid)}
                    className="cursor-pointer rounded-badge border border-accent/25 bg-surface px-1.5 py-0.5 font-mono text-[0.6875rem] text-accent transition-colors hover:bg-accent-soft"
                  >
                    {t("networkDns.pipeline.jumpToFlow", { id: fid })}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            data-action="clear-upstream-filter"
            onClick={() => onSelectUpstream(null)}
          >
            <X className="size-3" strokeWidth={2} aria-hidden="true" />
            <span>{t("networkDns.pipeline.clearUpstreamFilter")}</span>
          </Button>
        </div>
      ) : null}

      {/* Sequential Rule Steps */}
      {visibleRules.length === 0 ? (
        <div className="flex flex-col items-center gap-2.5 px-5 py-12 text-center">
          <GitCommitHorizontal className="size-5 text-hint" strokeWidth={1.6} aria-hidden="true" />
          <p className="text-sm font-medium text-ink">
            {t(
              selectedUpstream
                ? "networkDns.pipeline.filteredEmptyTitle"
                : "networkDns.pipeline.emptyTitle",
            )}
          </p>
          <p className="max-w-md text-xs leading-relaxed text-muted">
            {t(
              selectedUpstream
                ? "networkDns.pipeline.filteredEmptyDesc"
                : "networkDns.pipeline.emptyDesc",
            )}
          </p>
          <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
            {selectedUpstream ? (
              <>
                <Button
                  type="button"
                  variant="secondary"
                  size="xs"
                  onClick={() => onSelectUpstream(null)}
                >
                  {t("networkDns.pipeline.clearUpstreamFilter")}
                </Button>
                {otherFlowsForUpstream.map((fid) => (
                  <Button
                    key={fid}
                    type="button"
                    variant="primary"
                    size="xs"
                    onClick={() => onJumpToFlow(fid)}
                  >
                    {t("networkDns.pipeline.jumpToFlow", { id: fid })}
                  </Button>
                ))}
              </>
            ) : (
              <Button type="button" variant="primary" size="xs" onClick={onAddRule}>
                <Plus className="size-3.5" strokeWidth={2} aria-hidden="true" />
                <span>{t("networkDns.pipeline.addRule")}</span>
              </Button>
            )}
          </div>
        </div>
      ) : (
        <ol className="relative divide-y divide-hairline">
          {visibleRules.map((rule, idx) => {
            const ruleName =
              rule.config.name.trim() ||
              (rule.matchesAll
                ? t("networkDns.pipeline.catchAllRule")
                : t("networkDns.pipeline.unnamedRule"));
            const upstreamItem = upstreamById.get(rule.config.upstream_id) ?? null;
            const isProbed = probedRuleId === rule.id;
            const isUpstreamHovered =
              hoveredUpstreamId !== null && rule.config.upstream_id === hoveredUpstreamId;
            const isUpstreamDimmed =
              hoveredUpstreamId !== null &&
              !selectedUpstream &&
              rule.config.upstream_id !== hoveredUpstreamId &&
              !isProbed;
            const isToggling = togglingRuleId === rule.id;
            const hiddenSources = rule.config.source.slice(MAX_VISIBLE_SOURCES);
            const isLast = idx === visibleRules.length - 1;

            const shadowedTooltip = rule.shadowedBy
              ? t(
                  rule.shadowedBy.reason === "earlier_catch_all"
                    ? "networkDns.pipeline.shadowedByCatchAllTip"
                    : "networkDns.pipeline.shadowedByDuplicateTip",
                  {
                    index: rule.shadowedBy.index,
                    name: rule.shadowedBy.name ? ` (${rule.shadowedBy.name})` : "",
                  },
                )
              : null;

            return (
              <li
                key={rule.id}
                data-slot="dns-rule-step"
                data-rule-id={rule.id}
                data-shadowed={rule.shadowedBy ? "true" : undefined}
                data-probed={isProbed ? "true" : undefined}
                className={cn(
                  "group relative flex flex-col gap-2.5 px-4 py-3 transition-colors sm:px-5 lg:flex-row lg:items-center lg:justify-between lg:gap-4 lg:px-6",
                  isProbed
                    ? "bg-accent-soft/60 border-l-2 border-l-accent"
                    : isUpstreamHovered
                      ? "bg-accent-soft/35"
                      : "hover:bg-surface-subtle/45",
                  !rule.config.enable && !isProbed && "opacity-65 hover:opacity-95",
                  isUpstreamDimmed && "opacity-45",
                )}
              >
                {/* Left Order Rail + Rule Identity & Sources */}
                <div className="flex min-w-0 flex-1 items-start gap-3">
                  {/* Sequential Evaluation Spine Node */}
                  <div className="relative flex w-16 shrink-0 items-center pt-0.5">
                    {!isLast ? (
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute top-6 bottom-[-1.75rem] left-2.5 hidden w-px bg-hairline lg:block"
                      />
                    ) : null}

                    <div className="relative z-[1] flex items-center gap-1.5">
                      <Tooltip
                        content={t(
                          rule.config.enable
                            ? "networkDns.pipeline.toggleDisable"
                            : "networkDns.pipeline.toggleEnable",
                        )}
                      >
                        <button
                          type="button"
                          data-action="toggle-rule-enable"
                          aria-pressed={rule.config.enable}
                          aria-label={t(
                            rule.config.enable
                              ? "networkDns.pipeline.toggleDisable"
                              : "networkDns.pipeline.toggleEnable",
                          )}
                          disabled={isToggling}
                          onClick={() => onToggleRule(rule)}
                          className="grid size-5 shrink-0 cursor-pointer place-items-center rounded-full border border-hairline bg-surface transition-colors hover:border-accent/50 focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50"
                        >
                          <StatusDot
                            tone={
                              !rule.config.enable
                                ? "hint"
                                : rule.shadowedBy || rule.upstreamMissing
                                  ? "warn"
                                  : "healthy"
                            }
                            size="sm"
                            hollow={!rule.config.enable}
                          />
                        </button>
                      </Tooltip>

                      <span
                        className={cn(
                          "rounded-badge border px-1.5 py-0.5 font-mono text-[0.6875rem] leading-none font-semibold tabular-nums",
                          isProbed
                            ? "border-accent/35 bg-accent text-on-accent"
                            : rule.config.enable
                              ? "border-hairline bg-surface-subtle text-ink"
                              : "border-dashed border-hairline bg-transparent text-hint",
                        )}
                      >
                        {`#${rule.index}`}
                      </span>
                    </div>
                  </div>

                  {/* Rule Title, Badges & Match Sources */}
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                      <span
                        className={cn(
                          "min-w-0 truncate text-[0.8125rem] font-semibold",
                          rule.config.name.trim() ? "text-ink" : "text-muted italic",
                        )}
                      >
                        {ruleName}
                      </span>

                      {isProbed ? (
                        <Badge variant="accent" size="sm">
                          {t("networkDns.probe.matchedBadge")}
                        </Badge>
                      ) : null}

                      {!rule.config.enable ? (
                        <Badge variant="neutral" size="sm">
                          {t("networkDns.pipeline.disabledBadge")}
                        </Badge>
                      ) : null}

                      {rule.shadowedBy && shadowedTooltip ? (
                        <Tooltip content={shadowedTooltip}>
                          <span
                            data-slot="dns-shadowed-badge"
                            className="inline-flex shrink-0 items-center gap-1 rounded-badge border border-warn/30 bg-warn-soft px-1.5 py-0.5 text-[0.6875rem] leading-tight font-medium whitespace-nowrap text-warn"
                          >
                            <AlertTriangle
                              className="size-3 shrink-0"
                              strokeWidth={2}
                              aria-hidden="true"
                            />
                            <span>
                              {t("networkDns.pipeline.shadowedBadge", {
                                index: rule.shadowedBy.index,
                              })}
                            </span>
                          </span>
                        </Tooltip>
                      ) : null}

                      <RuleMarkBadge mark={rule.config.mark} />
                    </div>

                    {/* Match Source Chips */}
                    <div className="flex flex-wrap items-center gap-1.5">
                      {rule.matchesAll ? (
                        <CatchAllChip />
                      ) : (
                        <>
                          {rule.config.source.slice(0, MAX_VISIBLE_SOURCES).map((src, sIdx) => (
                            <SourceChip key={sIdx} source={src} />
                          ))}
                          {hiddenSources.length > 0 ? (
                            <Tooltip
                              content={hiddenSources
                                .map((src) =>
                                  src.t === "geo_key"
                                    ? `GeoSite:${src.key}`
                                    : `${src.match_type}:${src.value}`,
                                )
                                .join(" · ")}
                            >
                              <span className="inline-flex shrink-0 items-center rounded-badge border border-hairline bg-surface-subtle px-1.5 py-0.5 font-mono text-[0.6875rem] text-muted tabular-nums">
                                {t("networkDns.pipeline.moreSources", {
                                  count: hiddenSources.length,
                                })}
                              </span>
                            </Tooltip>
                          ) : null}
                        </>
                      )}
                    </div>
                  </div>
                </div>

                {/* Right Resolution Flow: Filter -> Arrow -> Upstream Pill + Edit/Delete */}
                <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 pl-[4.25rem] lg:justify-end lg:pl-0">
                  <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                    <FilterBadge filter={rule.config.filter} />

                    <ArrowRight
                      className="size-3.5 shrink-0 text-hint"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />

                    {upstreamItem ? (
                      <Tooltip content={t("networkDns.upstreams.filterTip")}>
                        <button
                          type="button"
                          data-action="select-rule-upstream"
                          aria-pressed={selectedUpstream?.id === upstreamItem.id}
                          onClick={() =>
                            onSelectUpstream(
                              selectedUpstream?.id === upstreamItem.id ? null : upstreamItem.id,
                            )
                          }
                          className={cn(
                            "inline-flex max-w-[16rem] cursor-pointer items-center gap-1.5 rounded-control border px-2 py-1 text-left text-xs transition-colors focus-visible:outline-2 focus-visible:outline-accent",
                            selectedUpstream?.id === upstreamItem.id || isProbed
                              ? "border-accent/40 bg-accent-soft/75 text-ink"
                              : "border-hairline bg-surface text-ink hover:border-accent/40 hover:bg-surface-subtle",
                          )}
                        >
                          <ProtocolPill mode={upstreamItem.modeKind} />
                          <span className="min-w-0 truncate font-medium">
                            {upstreamItem.displayName}
                          </span>
                        </button>
                      </Tooltip>
                    ) : (
                      <Tooltip content={t("networkDns.pipeline.missingUpstreamTip")}>
                        <span className="inline-flex items-center gap-1 rounded-control border border-danger/30 bg-danger-soft px-2 py-1 text-xs font-medium text-danger">
                          <AlertTriangle className="size-3 shrink-0" strokeWidth={2} aria-hidden="true" />
                          <span>{t("networkDns.pipeline.missingUpstream")}</span>
                        </span>
                      </Tooltip>
                    )}
                  </div>

                  {/* Quick Edit & Delete */}
                  <div className="flex shrink-0 items-center gap-0.5">
                    <Tooltip content={t("networkDns.pipeline.editRule")}>
                      <button
                        type="button"
                        data-action="edit-dns-rule"
                        aria-label={t("networkDns.pipeline.editRule")}
                        onClick={() => onEditRule(rule)}
                        className="grid size-7 shrink-0 cursor-pointer place-items-center rounded-control text-muted transition-colors hover:bg-surface-subtle hover:text-ink focus-visible:outline-2 focus-visible:outline-accent"
                      >
                        <Pencil className="size-3.5" strokeWidth={1.7} aria-hidden="true" />
                      </button>
                    </Tooltip>

                    <ConfirmDialog
                      trigger={
                        <button
                          type="button"
                          data-action="delete-dns-rule"
                          aria-label={t("networkDns.pipeline.deleteRule")}
                          className="grid size-7 shrink-0 cursor-pointer place-items-center rounded-control text-muted transition-colors hover:bg-danger-soft hover:text-danger focus-visible:outline-2 focus-visible:outline-accent"
                        >
                          <Trash2 className="size-3.5" strokeWidth={1.7} aria-hidden="true" />
                        </button>
                      }
                      title={t("networkDns.pipeline.deleteConfirmTitle")}
                      description={t("networkDns.pipeline.deleteConfirmDesc", {
                        name: ruleName,
                      })}
                      confirmLabel={t("networkDns.pipeline.deleteConfirmAction")}
                      onConfirm={() => onDeleteRule(rule)}
                    />
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
