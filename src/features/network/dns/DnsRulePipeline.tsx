import { useEffect, useRef, useState } from "react";
import { AlertTriangle, Pencil, Search, Trash2, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { ChipOverflow } from "@/components/ui/chip-overflow";
import { ConfirmDialog } from "@/components/ui/dialog";
import { RowActionMenu } from "@/components/ui/row-action-menu";
import { StatusDot } from "@/components/ui/status-dot";
import { Switch } from "@/components/ui/switch";
import { Tooltip } from "@/components/ui/tooltip";
import { useSearchShortcut } from "@/lib/hooks/useSearchShortcut";
import { cn } from "@/lib/utils";
import { DnsRuleActionCell, DnsSourcesCell, ProtocolPill } from "./DnsBadges";
import {
  matchesDnsRuleSearch,
  type DnsFlowLane,
  type DnsPipelineRule,
  type DnsUpstreamIndexItem,
} from "./dns-workbench-model";

const ruleGrid = "grid min-w-0 grid-cols-[2rem_2.25rem_minmax(0,1fr)_minmax(0,0.95fr)_3.5rem] items-center gap-x-2 px-3 @min-[40rem]/dns-rules:grid-cols-[2rem_3rem_minmax(10rem,1.65fr)_minmax(5.5rem,0.75fr)_minmax(7rem,1fr)_3.5rem] @min-[40rem]/dns-rules:gap-x-3 sm:px-4";

interface DnsRulePipelineProps {
  lane: DnsFlowLane;
  upstreamById: ReadonlyMap<string, DnsUpstreamIndexItem>;
  selectedUpstream: DnsUpstreamIndexItem | null;
  hoveredUpstreamId: string | null;
  probedRuleId: string | null;
  busyRuleIds: ReadonlySet<string>;
  focusRequest: { ruleId: string } | null;
  onFocusHandled: () => void;
  search: string;
  onSearch: (search: string) => void;
  onSelectUpstream: (upstreamId: string | null) => void;
  onJumpToFlow: (flowId: number) => void;
  onJumpToRule: (flowId: number, ruleId: string) => void;
  onToggleRule: (rule: DnsPipelineRule) => void;
  onEditRule: (rule: DnsPipelineRule) => void;
  onDeleteRule: (rule: DnsPipelineRule) => void;
}

export function DnsRulePipeline({
  lane, upstreamById, selectedUpstream, hoveredUpstreamId, probedRuleId, busyRuleIds, focusRequest, onFocusHandled, search,
  onSearch, onSelectUpstream, onJumpToFlow, onJumpToRule, onToggleRule, onEditRule, onDeleteRule,
}: DnsRulePipelineProps) {
  const { t } = useTranslation();
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLOListElement>(null);
  const [deleteTarget, setDeleteTarget] = useState<{ rule: DnsPipelineRule; label: string } | null>(null);
  useSearchShortcut(input);

  useEffect(() => {
    if (!focusRequest) return;
    const row = list.current?.querySelector<HTMLElement>(`[data-rule-id="${CSS.escape(focusRequest.ruleId)}"]`);
    row?.focus({ preventScroll: true });
    row?.scrollIntoView({ block: "nearest" });
    onFocusHandled();
  }, [focusRequest, onFocusHandled]);

  const visibleRules = lane.rules.filter((rule) => (
    (!selectedUpstream || rule.config.upstream_id === selectedUpstream.id)
    && matchesDnsRuleSearch(rule, upstreamById.get(rule.config.upstream_id), search)
  ));
  const otherFlows = selectedUpstream?.flowIds.filter((id) => id !== lane.flowId) ?? [];
  const failed = lane.status?.phase === "failed";
  const failure = lane.status?.last_error || lane.status?.tcp_error || lane.status?.doh_error;
  const columnKeys = ["enabled", "priority", "rule", "action", "upstream", "actions"] as const;

  return (
    <div data-slot="dns-rule-pipeline" className="@container/dns-rules min-w-0">
      <div className="flex min-w-0 items-center gap-2 border-b border-hairline px-3 py-1.5 sm:px-4">
        <div className="flex h-8 min-w-0 flex-1 items-center gap-2 rounded-control border border-hairline bg-surface px-2.5 focus-within:border-accent">
          <Search className="size-3.5 shrink-0 text-muted" aria-hidden="true" />
          <input
            ref={input}
            type="search"
            value={search}
            onChange={(event) => onSearch(event.target.value)}
            aria-label={t("networkDns.pipeline.search")}
            placeholder={t("networkDns.pipeline.search")}
            className="h-full min-w-0 flex-1 bg-transparent text-base text-ink outline-none placeholder:text-xs placeholder:text-muted md:text-xs"
          />
          {search ? (
            <button type="button" aria-label={t("networkDns.pipeline.clearSearch")} onClick={() => onSearch("")}
              className="grid size-5 shrink-0 cursor-pointer place-items-center rounded-sm text-muted outline-accent hover:text-ink">
              <X className="size-3.5" aria-hidden="true" />
            </button>
          ) : <kbd aria-hidden="true" className="font-mono text-xs text-muted">{"/"}</kbd>}
        </div>
        {lane.status ? (
          <Tooltip content={failure ? t("networkDns.flows.errorDetail", { error: failure }) : t("networkDns.pipeline.orderHint")}>
            <span className={cn("flex shrink-0 items-center gap-1 text-xs", failed ? "text-danger" : "text-muted")}>
              <StatusDot size="sm" tone={failed ? "danger" : lane.status.phase === "running" ? "healthy" : "hint"} />
              {t(lane.status.phase === "running" ? "networkDns.flows.phaseRunning"
                : failed ? "networkDns.flows.phaseFailed"
                : lane.status.phase === "starting" ? "networkDns.flows.phaseStarting"
                : lane.status.phase === "idle" ? "networkDns.flows.phaseIdle" : "networkDns.flows.phaseStopped")}
            </span>
          </Tooltip>
        ) : null}
      </div>

      {selectedUpstream ? (
        <div data-slot="dns-upstream-filter-bar" className="flex flex-wrap items-center gap-2 border-b border-hairline px-3 py-1.5 text-xs sm:px-4">
          <span className="min-w-0 font-medium text-ink">
            {t("networkDns.pipeline.filteringByUpstream", { name: selectedUpstream.displayName })}
          </span>
          <ChipOverflow maxVisible={2} items={otherFlows.map((id) => ({
            key: String(id),
            content: (
              <Button type="button" variant="ghost" size="xs" onClick={() => onJumpToFlow(id)}>
                {t("networkDns.pipeline.jumpToFlow", { id })}
              </Button>
            ),
          }))} />
          <Button type="button" variant="ghost" size="xs" data-action="clear-upstream-filter" onClick={() => onSelectUpstream(null)}>
            {t("networkDns.pipeline.clearUpstreamFilter")}
          </Button>
        </div>
      ) : null}

      {visibleRules.length === 0 ? (
        <div className="space-y-1 px-4 py-8 text-center">
          <p className="text-sm font-medium">{t(search.trim() ? "networkDns.pipeline.noResults"
            : selectedUpstream ? "networkDns.pipeline.filteredEmptyTitle" : "networkDns.pipeline.emptyTitle")}</p>
          {!search.trim() ? <p className="text-xs text-muted">{t(selectedUpstream
            ? "networkDns.pipeline.filteredEmptyDesc" : "networkDns.pipeline.emptyDesc")}</p> : null}
        </div>
      ) : (
        <>
          <div aria-hidden="true" className={cn(ruleGrid, "hidden border-b border-hairline bg-surface-subtle/45 py-1.5 text-xs text-muted @min-[40rem]/dns-rules:grid")}>
            {columnKeys.map((key) => <span key={key} className={cn(key === "actions" && "text-right")}>{t(`networkDns.columns.${key}`)}</span>)}
          </div>
          <ol ref={list} className="divide-y divide-hairline">
            {visibleRules.map((rule) => {
              const ruleName = rule.config.name.trim() || t(rule.matchesAll ? "networkDns.pipeline.catchAllRule" : "networkDns.pipeline.unnamedRule");
              const upstream = upstreamById.get(rule.config.upstream_id);
              const isProbed = probedRuleId === rule.id;
              const busy = busyRuleIds.has(rule.id);
              const shadow = rule.shadowedBy;
              const edit = t("networkDns.pipeline.editRule");
              return (
                <li key={rule.id} tabIndex={-1} aria-label={ruleName}
                  data-slot="dns-rule-step" data-rule-id={rule.id} data-shadowed={shadow ? "true" : undefined}
                  data-probed={isProbed ? "true" : undefined} data-enabled={rule.config.enable}
                  className={cn(
                    ruleGrid, "min-h-14 gap-y-0.5 py-1.5 text-xs outline-accent focus:outline-2 focus:-outline-offset-2",
                    isProbed || hoveredUpstreamId === rule.config.upstream_id ? "bg-accent-soft/45" : "hover:bg-surface-subtle/45",
                  )}>
                  <Switch size="sm" data-action="toggle-dns-rule"
                    checked={rule.config.enable} disabled={busy}
                    aria-label={`${t(rule.config.enable ? "networkDns.pipeline.toggleDisable" : "networkDns.pipeline.toggleEnable")} · ${ruleName}`}
                    onCheckedChange={() => onToggleRule(rule)} />
                  <span className="font-mono font-medium text-muted tabular-nums">{`#${rule.index}`}</span>
                  <div className="col-span-2 min-w-0 leading-tight @min-[40rem]/dns-rules:col-span-1">
                    <div className="flex min-w-0 items-center gap-1">
                      <Tooltip content={ruleName}>
                        <span className={cn("min-w-0 truncate text-[13px] font-semibold", !rule.config.enable && "text-muted")}>{ruleName}</span>
                      </Tooltip>
                      {shadow ? (
                        <Tooltip content={t(shadow.reason === "earlier_catch_all"
                          ? "networkDns.pipeline.shadowedByCatchAllTip" : "networkDns.pipeline.shadowedByDuplicateTip",
                        { index: shadow.index, name: shadow.name ? ` (${shadow.name})` : "" })}>
                          <button type="button" data-slot="dns-shadowed-badge"
                            aria-label={t("networkDns.pipeline.shadowedBadge", { index: shadow.index })}
                            onClick={() => onJumpToRule(lane.flowId, rule.id)}
                            className="inline-flex shrink-0 cursor-pointer items-center gap-0.5 rounded-sm text-xs font-medium text-warn outline-accent hover:underline focus-visible:outline-2">
                            <AlertTriangle className="size-3.5" aria-hidden="true" />
                            {`#${shadow.index}`}
                          </button>
                        </Tooltip>
                      ) : null}
                    </div>
                    <DnsSourcesCell sources={rule.config.source} empty={t("networkDns.pipeline.catchAllChip")} />
                  </div>
                  <div className="col-span-3 col-start-1 row-start-2 min-w-0 @min-[40rem]/dns-rules:col-span-1 @min-[40rem]/dns-rules:col-start-4 @min-[40rem]/dns-rules:row-start-1">
                    <DnsRuleActionCell mark={rule.config.mark} filter={rule.config.filter} />
                  </div>
                  <div className="col-span-2 col-start-4 row-start-2 min-w-0 @min-[40rem]/dns-rules:col-span-1 @min-[40rem]/dns-rules:col-start-5 @min-[40rem]/dns-rules:row-start-1">
                    {upstream ? (
                      <Tooltip content={`${upstream.displayName} · ${t("networkDns.upstreams.filterTip")}`}>
                        <button type="button" data-action="select-rule-upstream" aria-pressed={selectedUpstream?.id === upstream.id}
                          onClick={() => onSelectUpstream(selectedUpstream?.id === upstream.id ? null : upstream.id)}
                          className="grid max-w-full min-w-0 cursor-pointer grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-1.5 rounded-sm text-left leading-tight outline-accent hover:text-accent focus-visible:outline-2 @min-[40rem]/dns-rules:grid-cols-1">
                          <span className="truncate font-medium">{upstream.displayName}</span>
                          <ProtocolPill mode={upstream.modeKind} />
                        </button>
                      </Tooltip>
                    ) : (
                      <Tooltip content={t("networkDns.pipeline.missingUpstreamTip")}>
                        <span className="font-medium text-danger">{t("networkDns.pipeline.missingUpstream")}</span>
                      </Tooltip>
                    )}
                  </div>
                  <div className="col-start-5 row-start-1 flex justify-end @min-[40rem]/dns-rules:col-start-6">
                    <Tooltip content={edit}>
                      <Button type="button" variant="ghost" size="icon-sm" data-action="edit-dns-rule"
                        aria-label={`${edit} · ${ruleName}`} disabled={busy} onClick={() => onEditRule(rule)}>
                        <Pencil className="size-3.5" aria-hidden="true" />
                      </Button>
                    </Tooltip>
                    <RowActionMenu label={`${t("networkDns.columns.actions")} · ${ruleName}`} disabled={busy}
                      items={[{ id: "delete", tone: "danger", icon: Trash2, label: t("networkDns.pipeline.deleteRule"),
                        onSelect: () => setDeleteTarget({ rule, label: ruleName }) }]} />
                  </div>
                </li>
              );
            })}
          </ol>
        </>
      )}
      <ConfirmDialog open={deleteTarget !== null} onOpenChange={(open) => { if (!open) setDeleteTarget(null); }}
        title={t("networkDns.pipeline.deleteConfirmTitle")}
        description={t("networkDns.pipeline.deleteConfirmDesc", { name: deleteTarget?.label ?? "" })}
        confirmLabel={t("networkDns.pipeline.deleteConfirmAction")}
        onConfirm={() => { if (deleteTarget) onDeleteRule(deleteTarget.rule); }} />
    </div>
  );
}
