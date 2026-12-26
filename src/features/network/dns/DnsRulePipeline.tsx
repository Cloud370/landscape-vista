import { ledgerText } from "@/components/ui/table";
import { useEffect, useRef, useState } from "react";
import { AlertTriangle, Pencil, Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { FlowChip } from "@/components/ui/cells/flow-chip";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { LedgerFrame, ledgerGridRow } from "@/components/ui/ledger-frame";
import { ConfirmDialog } from "@/components/ui/dialog";
import { RowActionMenu } from "@/components/ui/row-action-menu";
import { Switch } from "@/components/ui/switch";
import { Tooltip } from "@/components/ui/tooltip";
import { flowColorForId } from "@/lib/domain/flow-colors";
import { cn } from "@/lib/utils";
import { DnsRuleActionCell, DnsSourcesCell, ProtocolPill } from "./DnsBadges";
import {
  type DnsPipelineRule,
  type DnsUpstreamIndexItem,
} from "./dns-workbench-model";

const ruleGrid = "grid min-w-0 grid-cols-[2rem_2.25rem_minmax(0,1fr)_minmax(0,0.95fr)_3.5rem] items-center gap-x-2 @min-[40rem]/dns-rules:grid-cols-[2rem_3rem_minmax(10rem,1.65fr)_minmax(5.5rem,0.75fr)_minmax(7rem,1fr)_3.5rem] @min-[40rem]/dns-rules:gap-x-3";

interface DnsRulePipelineProps {
  rules: readonly DnsPipelineRule[];
  allFlows: boolean;
  filtered: boolean;
  upstreamById: ReadonlyMap<string, DnsUpstreamIndexItem>;
  selectedUpstreamId: string | null;
  selectedRuleId: string | null;
  probedRuleId: string | null;
  busyRuleIds: ReadonlySet<string>;
  focusRequest: { ruleId: string } | null;
  onFocusHandled: () => void;
  onSelectUpstream: (upstreamId: string) => void;
  onSelectRule: (ruleId: string) => void;
  onJumpToRule: (flowId: number, ruleId: string) => void;
  onToggleRule: (rule: DnsPipelineRule) => void;
  onEditRule: (rule: DnsPipelineRule) => void;
  onDeleteRule: (rule: DnsPipelineRule) => void;
}

export function DnsRulePipeline({
  rules, allFlows, filtered, upstreamById, selectedUpstreamId, selectedRuleId, probedRuleId, busyRuleIds,
  focusRequest, onFocusHandled, onSelectUpstream, onSelectRule, onJumpToRule, onToggleRule, onEditRule, onDeleteRule,
}: DnsRulePipelineProps) {
  const { t } = useTranslation();
  const list = useRef<HTMLOListElement>(null);
  const [deleteTarget, setDeleteTarget] = useState<{ rule: DnsPipelineRule; label: string } | null>(null);

  useEffect(() => {
    if (!focusRequest) return;
    const row = list.current?.querySelector<HTMLElement>(`[data-rule-id="${CSS.escape(focusRequest.ruleId)}"]`);
    if (!row) return;
    row.focus({ preventScroll: true });
    row.scrollIntoView({ block: "nearest" });
    onFocusHandled();
  }, [focusRequest, onFocusHandled, rules]);

  const columnKeys = ["enabled", "priority", "rule", "action", "upstream", "actions"] as const;

  return (
    <div data-slot="dns-rule-pipeline" className="@container/dns-rules min-w-0">
      <div className="border-b border-hairline px-4 py-2 text-xs text-muted @min-[40rem]/dns-rules:hidden">
        <GuideHoverCard topic="dnsRuleAction" facts={[]}>{t("networkDns.columns.action")}</GuideHoverCard>
      </div>
      <LedgerFrame label={t("networkDns.pipeline.title")}
        headerClassName={cn(ruleGrid, "hidden @min-[40rem]/dns-rules:grid")}
        header={columnKeys.map((key) => {
          const guide = key === "priority" ? "dnsRouting"
            : key === "rule" ? "dnsRuleSources"
            : key === "action" ? "dnsRuleAction"
            : key === "upstream" ? "dnsUpstreams"
            : null;
          return (
            <span key={key} data-ledger-actions={key === "actions" || undefined}>
              {guide ? (
                <GuideHoverCard topic={guide} facts={[]}>
                  {t(`networkDns.columns.${key}`)}
                </GuideHoverCard>
              ) : t(`networkDns.columns.${key}`)}
            </span>
          );
        })}
        state={rules.length ? undefined : {
          kind: filtered ? "filteredEmpty" : "unconfigured",
          message: t(filtered ? "networkDns.pipeline.noResults" : "networkDns.pipeline.emptyTitle"),
        }}
      >
        <ol ref={list}>
          {rules.map((rule) => {
            const ruleName = rule.config.name.trim() || t(rule.matchesAll ? "networkDns.pipeline.catchAllRule" : "networkDns.pipeline.unnamedRule");
            const upstream = upstreamById.get(rule.config.upstream_id);
            const isProbed = probedRuleId === rule.id;
            const busy = busyRuleIds.has(rule.id);
            const shadow = rule.shadowedBy;
            const edit = t("networkDns.pipeline.editRule");
            return (
              <li key={rule.id} tabIndex={-1} aria-label={ruleName}
                data-ledger-row="" data-slot="dns-rule-step" data-flow-id={rule.flowId} data-rule-id={rule.id} data-shadowed={shadow ? "true" : undefined}
                data-probed={isProbed ? "true" : undefined} data-enabled={rule.config.enable}
                className={cn(
                  ruleGrid, ledgerGridRow, "scroll-mt-[calc(var(--workspace-content-top)+0.75rem)] gap-y-0.5 py-1.5 text-xs outline-accent focus:outline-2 focus:-outline-offset-2",
                  (isProbed || selectedRuleId === rule.id) && "bg-accent-soft/45",
                )}>
                <Switch size="sm" data-action="toggle-dns-rule"
                  checked={rule.config.enable} disabled={busy}
                  aria-label={`${t(rule.config.enable ? "networkDns.pipeline.toggleDisable" : "networkDns.pipeline.toggleEnable")} · ${ruleName}`}
                  onCheckedChange={() => onToggleRule(rule)} />
                <span className={ledgerText.secondaryReading}>{`#${rule.index}`}</span>
                <div className="col-span-2 min-w-0 leading-tight @min-[40rem]/dns-rules:col-span-1">
                  <div className="flex min-w-0 items-center gap-1">
                    <Tooltip content={ruleName}>
                      <button type="button" data-action="inspect-dns-rule" aria-pressed={selectedRuleId === rule.id}
                        onClick={() => onSelectRule(rule.id)}
                        className={cn("min-w-0 cursor-pointer truncate text-left outline-accent hover:text-accent focus-visible:outline-2", ledgerText.name, !rule.config.enable && "text-muted")}>{ruleName}</button>
                    </Tooltip>
                    {allFlows && <FlowChip label={`#${rule.flowId}`} color={flowColorForId(rule.flowId)} />}
                    {shadow ? (
                      <Tooltip content={t(shadow.reason === "earlier_catch_all"
                        ? "networkDns.pipeline.shadowedByCatchAllTip" : "networkDns.pipeline.shadowedByDuplicateTip",
                      { index: shadow.index, name: shadow.name ? ` (${shadow.name})` : "" })}>
                        <button type="button" data-slot="dns-shadowed-badge"
                          aria-label={t("networkDns.pipeline.shadowedBadge", { index: shadow.index })}
                          onClick={() => onJumpToRule(rule.flowId, shadow.id)}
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
                    <Tooltip content={`${upstream.displayName} · ${t("networkDns.workbench.inspectUpstream")}`}>
                      <button type="button" data-action="select-rule-upstream" aria-pressed={selectedUpstreamId === upstream.id}
                        onClick={() => onSelectUpstream(upstream.id)}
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
      </LedgerFrame>
      <ConfirmDialog open={deleteTarget !== null} onOpenChange={(open) => { if (!open) setDeleteTarget(null); }}
        title={t("networkDns.pipeline.deleteConfirmTitle")}
        description={t("networkDns.pipeline.deleteConfirmDesc", { name: deleteTarget?.label ?? "" })}
        confirmLabel={t("networkDns.pipeline.deleteConfirmAction")}
        onConfirm={() => { if (deleteTarget) onDeleteRule(deleteTarget.rule); }} />
    </div>
  );
}
