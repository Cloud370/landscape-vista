import { useState } from "react";
import { ArrowUpRight, Globe, Route, Plus, Search, Trash2, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { RowActionMenu } from "@/components/ui/row-action-menu";
import { Switch } from "@/components/ui/switch";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { WorkbenchViewTabs } from "@/components/ui/workbench-bar";
import { cn } from "@/lib/utils";
import { FlowPage, type OpenView } from "./FlowStack";
import { dnsRuleMatch, ipRuleMatch, matchingRules, redirectLabel, type FlowDirectoryContext, type RouteRule, type RuleScope } from "./flow-directory-model";

const tracks = "grid items-center gap-2 md:gap-1.5 md:grid-cols-[2.875rem_minmax(0,1fr)_minmax(7.25rem,27%)_2.25rem_5.25rem]";

export function FlowRulebook({ initial, context, push, busy, toggle, remove, retry }: {
  initial: RuleScope;
  context: FlowDirectoryContext;
  push: OpenView;
  busy: ReadonlySet<string>;
  toggle: (item: RouteRule) => void;
  remove: (item: RouteRule) => void;
  retry: () => void;
}) {
  const { t } = useTranslation();
  const [scope, setScope] = useState(initial);
  const [search, setSearch] = useState("");
  const { id, tab, target, incoming, enabled, candidates } = scope;
  const all = matchingRules(context.lanes, scope);
  const dns = all.filter(({ kind }) => kind === "dns").length;
  const subset = all.filter(({ kind }) => tab === "priority" || kind === tab);
  const unread = context.dnsRead !== "ready";
  const reference = (n: number) => context.references.get(n) ?? `#${n}`;
  const filter = incoming ? t("networkFlows.ui.incoming", { route: reference(id) })
    : target !== undefined ? t("networkFlows.ui.toExit", { route: reference(target) })
    : candidates ? t("networkFlows.ui.candidates", { count: candidates.length })
    : enabled === false ? t("networkFlows.detail.disabled") : null;
  const rows = subset.flatMap((item) => {
    const { rule } = item;
    const name = item.kind === "dns" ? item.rule.name : item.rule.remark;
    const match = item.kind === "dns" ? dnsRuleMatch(item.rule, t) : ipRuleMatch(item.rule, t);
    const { action, flow_id } = rule.mark;
    const actionText = action.t === "redirect" ? redirectLabel(flow_id, context, t, true)
      : t(action.t === "keep_going" ? "networkFlows.lanes.markKeepGoing" : action.t === "direct" ? "networkFlows.lanes.markDirect" : "networkFlows.lanes.markDrop");
    return [name, match, actionText, reference(rule.flow_id), `#${rule.flow_id}`, action.t === "redirect" ? `#${flow_id}` : "", String(rule.index)].some((value) => value.toLowerCase().includes(search.trim().toLowerCase()))
      ? [{ item, name, match, actionText }] : [];
  });
  const create = (kind: "dns" | "destination") => push({ view: kind, id, target });
  return <FlowPage title={incoming ? t("networkFlows.ui.incoming", { route: reference(id) }) : reference(id)}>
    <div data-slot="flow-rulebook" data-flow-tab={tab} className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <WorkbenchViewTabs label={t("networkFlows.inspector.ruleTabs")} value={tab}
          onChange={(next) => setScope({ ...scope, tab: next })} items={[
            { value: "dns", label: t("networkFlows.ui.dnsRules", { total: unread ? "?" : dns }) },
            { value: "destination", label: t("networkFlows.ui.ipRules", { total: all.length - dns }) },
            { value: "priority", label: t("networkFlows.ui.priority") },
          ]} />
        {(!unread || tab === "destination") && <span className="text-xs text-muted">{t("networkFlows.ui.summary", { total: subset.length, disabled: subset.filter(({ rule }) => !rule.enable).length })}</span>}
      </div>
      {unread && <div className="flex items-center gap-2 text-xs text-warn">{t("networkFlows.ui.incomplete")}<Button size="xs" onClick={retry}>{t("common.retry")}</Button></div>}
      <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-40 flex-1"><Input type="search" value={search} autoCorrect="off" autoCapitalize="none"
          placeholder={t("networkFlows.ui.searchRules")} aria-label={t("networkFlows.ui.searchRules")}
          leading={<Search className="size-4" />} onChange={(event) => setSearch(event.target.value)} /></div>
        {filter && <button type="button" className="flex min-h-11 cursor-pointer items-center gap-1 rounded-control bg-accent-soft md:min-h-8 px-2 py-2 text-xs text-accent"
          onClick={() => setScope({ id, tab })}>{filter}<X className="size-3" /></button>}
        {!incoming && (tab === "priority" ?
          <RowActionMenu primary caption={t("networkFlows.lanes.addDstRule")} icon={Plus} label={t("networkFlows.lanes.addDstRule")}
            items={[{ id: "dns", label: t("networkFlows.inspector.newDns"), onSelect: () => create("dns") },
              { id: "ip", label: t("networkFlows.inspector.newIp"), onSelect: () => create("destination") }]} /> :
          <Button variant="primary" size="sm" data-action={tab === "dns" ? "add-flow-dns-rule" : "add-flow-ip-rule"} onClick={() => create(tab)}>
            <Plus className="size-4" />{t("networkFlows.lanes.addDstRule")}
          </Button>)}
      </div>
      <div className="divide-y divide-hairline rounded-card border border-hairline">
        <div data-ledger-header="" className={cn(tracks, "hidden bg-surface-subtle px-3 py-2.5 text-xs text-muted md:grid")}>
          <GuideHoverCard topic="flowSwimlanes" facts={[]}>{t("networkFlows.inspector.rulePriority")}</GuideHoverCard>
          <span>{t("networkFlows.inspector.ruleMatch")}</span><span>{t("networkFlows.inspector.ruleAction")}</span>
          <span>{t("networkFlows.ui.enabled")}</span><span className="pl-5">{t("networkFlows.workbench.columns.actions")}</span>
        </div>
        {rows.map(({ item, name, match, actionText }) => {
          const { kind, key, rule } = item;
          const targetId = rule.mark.flow_id;
          const RuleIcon = kind === "dns" ? Globe : Route;
          const pending = !rule.id || busy.has(rule.id);
          const edit = () => item.kind === "dns" ? push({ view: "dns", id: rule.flow_id, rule: item.rule })
            : push({ view: "destination", id: rule.flow_id, rule: item.rule });
          return <div key={key} data-slot={kind === "dns" ? "flow-dns-rule-row" : "dst-ip-rule-row"} data-rule-key={key}
            className={cn(tracks, "min-h-14 grid-cols-[2.5rem_minmax(0,1fr)_auto] px-3 py-2 text-[13px] hover:bg-surface-subtle/50")}>
            <span className="font-mono font-semibold tabular-nums">{rule.index}</span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                {incoming && <strong className="text-xs text-muted">{reference(rule.flow_id)}</strong>}
                {tab === "priority" && <span className="inline-flex shrink-0 items-center gap-1 rounded-badge bg-surface-subtle px-1 py-0.5 text-[11px] text-muted"><RuleIcon className="size-3" aria-hidden="true" />{t(kind === "dns" ? "networkFlows.detail.dns" : "networkFlows.detail.destination")}</span>}
                <span className="font-medium">{name || match}</span>
              </div>
              {name && <div className="text-xs text-muted">{match}</div>}
            </div>
            <div className="max-md:col-span-2 max-md:row-start-2">
              {rule.mark.action.t === "redirect" ?
                <button type="button" className="inline-flex min-h-11 items-center gap-1 cursor-pointer rounded-control bg-surface-subtle px-1 md:min-h-7 py-1 text-left text-xs font-medium hover:bg-accent-soft hover:text-accent"
                  data-target-flow-id={targetId} onClick={() => push({ view: "exit", id: targetId })}><ArrowUpRight aria-hidden="true" className="size-3 shrink-0" />{actionText}</button> : actionText}
            </div>
            <div className="flex min-h-11 items-center justify-end pr-1 md:justify-start md:pr-0 max-md:[&_button]:relative max-md:[&_button]:after:absolute max-md:[&_button]:after:-inset-x-1 max-md:[&_button]:after:-inset-y-3 md:min-h-0">
              <Switch checked={rule.enable} disabled={pending} aria-label={t(rule.enable ? "networkFlows.lanes.toggleRuleDisable" : "networkFlows.lanes.toggleRuleEnable")} onCheckedChange={() => toggle(item)} />
            </div>
            <div className="flex items-center justify-end gap-1 max-md:col-start-3 max-md:row-start-2">
              <Button variant="ghost" size="xs" disabled={pending} data-action={kind === "dns" ? "edit-flow-dns-rule" : "edit-flow-ip-rule"} onClick={edit}>{t("networkFlows.ui.edit")}</Button>
              <RowActionMenu label={t("networkFlows.lanes.ruleActions")} disabled={pending}
                items={[{ id: "delete", tone: "danger", icon: Trash2, label: t("networkFlows.lanes.deleteRule"), onSelect: () => remove(item) }]} />
            </div>
          </div>;
        })}
        {!rows.length && <p className="p-6 text-center text-sm text-muted">{t(unread && tab !== "destination" ? "networkFlows.ui.incomplete" : "networkFlows.detail.noRules")}</p>}
      </div>
    </div>
  </FlowPage>;
}
