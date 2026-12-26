import { useEffect, useRef, type ReactNode } from "react";
import { ArrowDownLeft, ArrowDownToLine, ArrowLeft, ArrowRight, ArrowUpRight, Ban, Box, Cable, Pencil, RotateCcw, Plus, Trash2, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ResponsiveDrawer } from "@/components/ui/drawer";
import { RowActionMenu } from "@/components/ui/row-action-menu";
import { Switch } from "@/components/ui/switch";
import { ToastActionHost } from "@/components/ui/toast";
import { Tooltip } from "@/components/ui/tooltip";
import { WorkbenchViewTabs } from "@/components/ui/workbench-bar";
import { cn } from "@/lib/utils";
import { FlowEditControl, FlowIdentity, FlowSwitch, type FlowControls } from "./FlowDirectory";
import { FlowExitRoutes } from "./FlowExitRoutes";
import {
  dnsRuleMatch, flowBalanceLabel, flowStateLabel, ipRuleMatch, laneExits, laneIncoming, laneOutgoing,
  type FlowDirectoryContext, type FlowDnsRule, type FlowLocation, type FlowTab,
} from "./flow-directory-model";
import {
  dnsFlowRuleKey, dstRuleKey, flowMatchLabel, formatKbpsRate,
  type DstIpRuleConfig, type FlowLane, type FlowsContextIndex,
} from "./flows-workbench-model";

const ruleTracks = "grid grid-cols-[2rem_minmax(0,1fr)_3.9rem_6rem] items-center gap-1 px-3";

interface InspectorRules {
  busyDnsIds: ReadonlySet<string>;
  busyIpKeys: ReadonlySet<string>;
  onDnsEdit: (rule: FlowDnsRule | null) => void;
  onIpEdit: (rule: DstIpRuleConfig | null) => void;
  onDnsToggle: (rule: FlowDnsRule) => void;
  onIpToggle: (rule: DstIpRuleConfig) => void;
  onDnsDelete: (rule: FlowDnsRule) => void;
  onIpDelete: (rule: DstIpRuleConfig) => void;
}

interface FlowInspectorProps {
  lane: FlowLane;
  location: FlowLocation;
  returnFlowId?: number;
  docked: boolean;
  context: FlowDirectoryContext;
  contextIndex: FlowsContextIndex;
  controls: FlowControls;
  rules: InspectorRules;
  dnsPriorities?: ReadonlySet<number>;
  ipPriorities?: ReadonlySet<number>;
  onSelectTab: (tab: FlowTab) => void;
  onClose: () => void;
  onBack: () => void;
  onFollow: (id: number, from: FlowLocation, target?: { tab: FlowTab; ruleKey: string }) => void;
  onEditShaper: (id: string) => void;
  onRetryDns: () => void;
}

function RuleLine({ slot, index, ruleKey, name, match, action, enabled, busy, hit, located, onToggle, onEdit, onDelete, editable }: {
  slot: string;
  index: number;
  ruleKey: string;
  name: string;
  match: string;
  action: ReactNode;
  enabled: boolean;
  busy: boolean;
  hit: boolean;
  located: boolean;
  editable: boolean;
  onToggle: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const { t } = useTranslation();
  const label = t(slot === "flow-dns-rule-row" ? "networkFlows.inspector.editDns" : "networkFlows.lanes.editRule");
  const summary = <>
    <span className="block truncate text-xs font-medium text-ink">{name || match}</span>
    {name && <span className="block truncate text-[11px] text-muted">{match}</span>}
  </>;
  return (
    <li tabIndex={-1} data-slot={slot} data-rule-key={ruleKey} data-rule-index={index} data-verdict-rule-hit={hit || undefined}
      data-located={located || undefined}
      className={cn(ruleTracks, "min-h-[50px] outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-accent/50",
        (hit || located) && "bg-accent-soft/70")}>
      <span className="font-mono text-[11px] tabular-nums text-muted">{index}</span>
      {editable ? <Tooltip content={match}>
        <button type="button" onClick={onEdit}
          className="min-w-0 cursor-pointer rounded-control py-1 text-left outline-accent hover:bg-surface-subtle focus-visible:outline-2">
          {summary}
        </button>
      </Tooltip> : <div className="min-w-0 py-1">{summary}</div>}
      <div className="min-w-0 text-[11px] leading-tight text-muted">{action}</div>
      <div className="flex items-center justify-end gap-1">
        {editable && <>
          <Switch size="sm" checked={enabled} disabled={busy}
            aria-label={t(enabled ? "networkFlows.lanes.toggleRuleDisable" : "networkFlows.lanes.toggleRuleEnable")}
            onCheckedChange={onToggle} />
          <Tooltip content={label}>
            <Button type="button" variant="ghost" size="icon-sm" data-action={slot === "flow-dns-rule-row" ? "edit-flow-dns-rule" : "edit-flow-ip-rule"}
              aria-label={label} onClick={onEdit}>
              <Pencil className="size-3.5" aria-hidden="true" />
            </Button>
          </Tooltip>
          <RowActionMenu label={t("networkFlows.lanes.ruleActions")} items={[
            { id: "delete", label: t("networkFlows.lanes.deleteRule"), icon: Trash2, tone: "danger", disabled: busy, onSelect: onDelete },
          ]} />
        </>}
      </div>
    </li>
  );
}

function InspectorRuleList({ lane, location, context, rules, dnsPriorities, ipPriorities, onFollow, onRetryDns }: FlowInspectorProps) {
  const { t } = useTranslation();
  const isDns = location.tab === "dns";
  const readFailed = isDns && context.dnsRead !== "ready";
  const entries = isDns ? lane.dnsRules : lane.destinations;
  const label = t(isDns ? "networkFlows.inspector.newDns" : "networkFlows.inspector.newIp");

  function renderMark(mark: DstIpRuleConfig["mark"], ruleKey: string) {
    const kind = mark.action.t;
    if (kind === "redirect") {
      const id = mark.flow_id;
      const name = context.names.get(id) ?? `#${id}`;
      return (
        <Tooltip content={context.graph.danglingRuleKeys.has(ruleKey) ? t("networkFlows.detail.missingTarget", { id }) : name}>
          <button type="button" data-action="highlight-redirect-target" data-target-flow-id={id}
            onClick={() => onFollow(id, { ...location, ruleKey })} className="flex cursor-pointer items-center gap-0.5 rounded-control font-mono text-xs text-accent outline-accent hover:underline focus-visible:outline-2">
            <ArrowRight className="size-3 shrink-0" aria-hidden="true" />{`#${id}`}
          </button>
        </Tooltip>
      );
    }
    const Icon = kind === "keep_going" ? RotateCcw : kind === "direct" ? ArrowDownToLine : Ban;
    return <span className={cn("flex items-center gap-0.5", kind === "drop" && "text-danger")}>
      <Icon className="size-3 shrink-0" aria-hidden="true" />
      {t(kind === "keep_going" ? "networkFlows.inspector.keep" : kind === "direct" ? "networkFlows.inspector.defaultExit" : "networkFlows.inspector.drop")}
    </span>;
  }

  return (
    <section aria-label={t(isDns ? "networkFlows.workbench.dns" : "networkFlows.detail.destination")}>
      <div className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-1 border-b border-hairline bg-surface px-3 py-2">
        <span className="text-xs font-medium text-muted">{readFailed ? t("networkFlows.workbench.dns") : t("networkFlows.detail.ruleCount", { count: entries.length })}</span>
        <Button type="button" variant="secondary" size="xs" data-action={isDns ? "add-flow-dns-rule" : "add-flow-ip-rule"}
          disabled={readFailed} onClick={() => isDns ? rules.onDnsEdit(null) : rules.onIpEdit(null)}>
          <Plus className="size-3.5" aria-hidden="true" />{label}
        </Button>
      </div>
      {readFailed ? <div className="grid justify-items-start gap-2 px-4 py-4 text-xs text-warn">
        <p role="status">{t(`networkFlows.detail.dnsRead.${context.dnsRead}`)}</p>
        {context.dnsRead === "error" && <Button type="button" size="xs" onClick={onRetryDns}>{t("common.retry")}</Button>}
      </div> : entries.length === 0 ? <p className="px-4 py-5 text-xs text-muted">
        {t(isDns ? "networkFlows.inspector.dnsZero" : "networkFlows.inspector.ipZero")}
      </p> : (
        <>
          <div className={cn(ruleTracks, "border-b border-hairline bg-surface-subtle/55 py-1.5 text-[11px] text-muted")}>
            <span aria-label={t("networkFlows.inspector.rulePriority")}>{"#"}</span>
            <span>{t("networkFlows.inspector.ruleMatch")}</span>
            <span>{t("networkFlows.inspector.ruleAction")}</span>
            <span className="text-right">{t("networkFlows.workbench.columns.actions")}</span>
          </div>
          <ol className="divide-y divide-hairline">
            {isDns ? lane.dnsRules.map((rule) => {
              const key = dnsFlowRuleKey(rule);
              return <RuleLine key={key} slot="flow-dns-rule-row" index={rule.index} ruleKey={key} name={rule.name.trim()}
                match={dnsRuleMatch(rule, t)} action={renderMark(rule.mark, key)} editable={Boolean(rule.id)} enabled={rule.enable}
                busy={Boolean(rule.id && rules.busyDnsIds.has(rule.id))} located={location.ruleKey === key}
                hit={Boolean(rule.enable && dnsPriorities?.has(rule.index))}
                onToggle={() => rules.onDnsToggle(rule)} onEdit={() => rules.onDnsEdit(rule)} onDelete={() => rules.onDnsDelete(rule)} />;
            }) : lane.destinations.map((rule) => {
              const key = dstRuleKey(rule);
              return <RuleLine key={key} slot="dst-ip-rule-row" index={rule.index} ruleKey={key} name={rule.remark.trim()}
                match={ipRuleMatch(rule, t)} action={<>
                  {renderMark(rule.mark, key)}
                  {rule.qos && rule.qos !== "best_effort" && <span className="block truncate text-hint">
                    {t(rule.qos === "bulk" ? "networkFlows.lanes.qosBulk" : rule.qos === "video" ? "networkFlows.lanes.qosVideo" : "networkFlows.lanes.qosVoice")}
                  </span>}
                </>} editable={Boolean(rule.id)} enabled={rule.enable} busy={rules.busyIpKeys.has(key)}
                located={location.ruleKey === key} hit={Boolean(rule.enable && ipPriorities?.has(rule.index))}
                onToggle={() => rules.onIpToggle(rule)} onEdit={() => rules.onIpEdit(rule)} onDelete={() => rules.onIpDelete(rule)} />;
            })}
          </ol>
        </>
      )}
    </section>
  );
}

function InspectorSources({ lane, location, context, contextIndex, controls, onFollow }: FlowInspectorProps) {
  const { t } = useTranslation();
  const incoming = laneIncoming(lane, context.graph, context.dnsRead === "ready");
  const outgoing = laneOutgoing(lane, context.dnsRead === "ready");
  return (
    <div className="divide-y divide-hairline text-xs">
      <section className="grid gap-2 px-3 py-3">
        <div className="flex flex-wrap items-center justify-between gap-1">
          <h3 className="font-semibold text-ink">{t("networkFlows.inspector.directTitle")}</h3>
          {lane.flow && lane.flowId !== 0 && <Button type="button" size="xs" variant="secondary" data-action="edit-flow-entry"
            onClick={() => lane.flow && controls.onEditFlow(lane.flow)}>
            <Pencil className="size-3" aria-hidden="true" />{t("networkFlows.inspector.editEntry")}
          </Button>}
        </div>
        {lane.matches.length > 0 ? <ul className="flex flex-wrap gap-1">
          {lane.matches.map(({ mode }, index) => <li key={index} className="max-w-full"><Badge size="sm" variant="neutral">
            <span className="min-w-0 break-all">{flowMatchLabel(mode, contextIndex)}</span>
          </Badge></li>)}
        </ul> : <p className="text-muted">{t(lane.flowId === 0 ? "networkFlows.workbench.defaultEntry" : "networkFlows.workbench.noEntry")}</p>}
      </section>
      {context.dnsRead !== "ready" && <p className="px-3 py-2 text-warn">{t("networkFlows.detail.dnsIncomingUnknown")}</p>}
      {[true, false].map((enabled) => {
        const refs = incoming.filter((ref) => ref.enabled === enabled);
        if (!refs.length) return null;
        return (
          <section key={String(enabled)} className="grid gap-1 px-3 py-3" data-slot={enabled ? "flow-incoming-active" : "flow-incoming-disabled"}>
            <h3 className="font-semibold text-ink">{t(enabled ? "networkFlows.inspector.incomingTitle" : "networkFlows.inspector.disabledIncoming")}</h3>
            <ul>
              {refs.map((ref) => <li key={ref.ruleKey}>
                <button type="button" data-action="locate-redirect-source"
                  onClick={() => onFollow(ref.sourceFlowId, location, { tab: ref.kind, ruleKey: ref.ruleKey })}
                  className="flex min-h-8 w-full cursor-pointer items-center gap-1 rounded-control text-left text-accent outline-accent hover:bg-accent-soft focus-visible:outline-2">
                  <ArrowDownLeft className="size-3.5 shrink-0" aria-hidden="true" />
                  <span className="min-w-0 truncate">{t("networkFlows.detail.incomingRule", {
                    kind: t(`networkFlows.detail.${ref.kind}`), index: ref.ruleIndex,
                    source: `#${ref.sourceFlowId} ${context.names.get(ref.sourceFlowId) ?? ""}`.trim(),
                  })}</span>
                </button>
              </li>)}
            </ul>
          </section>
        );
      })}
      {outgoing.length > 0 && <section className="grid gap-1 px-3 py-3">
        <h3 className="font-semibold text-ink">{t("networkFlows.inspector.outgoingTitle")}</h3>
        <ul className="flex flex-wrap gap-1">
          {outgoing.map(({ id, from }) => <li key={id}>
            <Button type="button" variant="link" size="xs" data-target-flow-id={id}
              onClick={() => onFollow(id, { ...location, ...from })}>
              <ArrowUpRight className="size-3" aria-hidden="true" />{`#${id}`} {context.names.get(id)}
            </Button>
          </li>)}
        </ul>
      </section>}
    </div>
  );
}

function InspectorExits({ lane, context, onEditShaper }: FlowInspectorProps) {
  const { t } = useTranslation();
  const { effective, mode, excluded } = laneExits(lane, context.exits, context.defaultExits);
  return (
    <section className="grid gap-2 px-3 py-3 text-xs" aria-label={t("networkFlows.detail.configuredExit")}>
      <div className="flex flex-wrap items-center justify-between gap-1">
        <h3 className="font-semibold text-ink">{t(lane.flowId === 0 ? "networkFlows.detail.systemExit" : "networkFlows.detail.configuredExit")}</h3>
        {lane.flowId !== 0 && effective.length > 1 && <span className="text-muted">{flowBalanceLabel(mode, t)}</span>}
      </div>
      {effective.length ? <ul className="divide-y divide-hairline" data-slot={effective.length === 1 ? "lane-single-exit" : "lane-multi-exits"}>
        {effective.map((exit, index) => {
          const reading = context.exits.get(exit.exitKey);
          const Icon = exit.kind === "netns" ? Box : Cable;
          const allocation = exit.weight === null ? null : exit.failoverRank !== null
            ? t("networkFlows.detail.exitPriority", { rank: exit.failoverRank })
            : effective.length > 1 ? `${exit.sharePct}%` : t("networkFlows.inspector.exitWeight", { weight: exit.weight });
          return (
            <li key={`${exit.exitKey}-${index}`} className="grid min-h-12 grid-cols-[minmax(0,1fr)_auto] items-center gap-2 py-2">
              <div className="grid min-w-0 gap-1">
                <div className="flex min-w-0 items-center gap-1.5">
                  <Icon className="size-3.5 shrink-0 text-muted" aria-hidden="true" />
                  <span className="min-w-0 truncate font-medium text-ink">{exit.label}</span>
                  {allocation && <span className="shrink-0 font-mono text-muted">{allocation}</span>}
                  {effective.length > 1 && exit.sharePct !== null && <span aria-hidden="true" className="h-1 w-12 shrink-0 overflow-hidden rounded-full bg-surface-subtle">
                    <span className="block h-full rounded-full bg-accent/60" style={{ width: `${exit.sharePct}%` }} />
                  </span>}
                </div>
                {reading && <FlowExitRoutes exit={reading} />}
                {exit.shaper?.enable && <span className="font-mono text-muted">{`CAKE · ↑${formatKbpsRate(exit.shaper.egress_kbps)}`}</span>}
              </div>
              {exit.kind === "interface" && <Tooltip content={t("networkFlows.crossbar.shaperEditTip")}>
                <Button type="button" size="icon-sm" variant="ghost" aria-label={t("networkFlows.crossbar.shaperConfigure")}
                  onClick={() => onEditShaper(exit.id)}><Pencil className="size-3.5" aria-hidden="true" /></Button>
              </Tooltip>}
            </li>
          );
        })}
      </ul> : <p data-slot={lane.state === "blocked" ? "lane-blocked-exit" : undefined} className={lane.state === "blocked" ? "text-danger" : "text-muted"}>
        {t(lane.state === "blocked" ? "networkFlows.inspector.blockedFallback"
          : lane.flowId === 0 ? context.routingRead ? "networkFlows.detail.noDefaultRoute" : "networkFlows.detail.route.read_failed"
            : "networkFlows.workbench.noExits")}
      </p>}
      {excluded.length > 0 && <section className="grid gap-1 border-t border-hairline pt-2 text-muted">
        <h4 className="font-medium">{t("networkFlows.inspector.excludedExits")}</h4>
        <p className="break-words">{excluded.map((exit) => exit.label).join(" · ")}</p>
      </section>}
    </section>
  );
}

export function FlowInspector(props: FlowInspectorProps) {
  const { t } = useTranslation();
  const { lane, location, returnFlowId, docked, context, controls, onSelectTab, onClose, onBack } = props;
  const body = useRef<HTMLDivElement>(null);
  const tabs = useRef<HTMLDivElement>(null);
  const name = (lane.flowId !== 0 && (lane.flow?.name?.trim() || lane.flow?.remark.trim())) || context.names.get(lane.flowId) || `#${lane.flowId}`;
  const { ruleKey, focusVerdict } = location;
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const current = body.current;
      if (!current) return;
      if (!ruleKey && !focusVerdict) {
        current.scrollTop = 0;
        return;
      }
      const rule = current.querySelector<HTMLElement>(ruleKey
        ? `[data-rule-key="${CSS.escape(ruleKey)}"]` : "[data-verdict-rule-hit]");
      if (rule) {
        current.scrollTop += rule.getBoundingClientRect().top - current.getBoundingClientRect().top - 49;
        rule.focus({ preventScroll: true });
      } else {
        tabs.current?.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus({ preventScroll: true });
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [docked, location.laneKey, location.tab, ruleKey, focusVerdict]);

  const headingActions = <>
    {returnFlowId !== undefined && <Tooltip content={t("networkFlows.inspector.returnToFlow", { id: returnFlowId })}>
      <Button type="button" variant="ghost" size="xs" data-action="return-redirect-source"
        aria-label={t("networkFlows.inspector.returnToFlow", { id: returnFlowId })} onClick={onBack}>
        <ArrowLeft className="size-3.5" aria-hidden="true" />{`#${returnFlowId}`}
      </Button>
    </Tooltip>}
    <FlowSwitch lane={lane} controls={controls} />
    <FlowEditControl lane={lane} controls={controls} />
  </>;
  const dnsLabel = context.dnsRead === "ready" ? t("networkFlows.inspector.dnsCount", { count: lane.dnsRules.length }) : t("networkFlows.inspector.dnsUnknown");
  const ipLabel = t("networkFlows.inspector.targetIp", { count: lane.destinations.length });
  const activeIncoming = laneIncoming(lane, context.graph, context.dnsRead === "ready").filter((ref) => ref.enabled).length;
  const targets = laneOutgoing(lane, context.dnsRead === "ready");
  const { effective } = laneExits(lane, context.exits, context.defaultExits);
  const exitLabel = effective[0]?.label ?? t(lane.flowId === 0 ? "networkFlows.detail.systemExit" : "networkFlows.workbench.noExits");
  const exitReading = effective[0] && context.exits.get(effective[0].exitKey);
  const direction = (
    <div data-slot="flow-path-strip" className="flex min-w-0 items-center gap-1.5 px-3 py-2 text-[11px] text-muted">
      <button type="button" onClick={() => onSelectTab("source")} className="flex shrink-0 cursor-pointer items-center gap-1 rounded-control outline-accent hover:text-accent focus-visible:outline-2">
        <ArrowDownLeft className="size-3.5 shrink-0" aria-hidden="true" />
        {lane.flowId === 0 ? t("networkFlows.workbench.defaultEntry")
          : activeIncoming ? t("networkFlows.inspector.incoming", { count: activeIncoming })
            : t("networkFlows.detail.directMatches", { count: lane.matches.length })}
      </button>
      <ArrowRight className="size-3 shrink-0 text-hint" aria-hidden="true" />
      <span className="shrink-0 font-mono text-ink">{`#${lane.flowId}`}</span>
      <ArrowRight className="size-3 shrink-0 text-hint" aria-hidden="true" />
      <button type="button" onClick={() => onSelectTab("exit")} className="min-w-0 cursor-pointer truncate rounded-control outline-accent hover:text-accent focus-visible:outline-2">
        {exitLabel}{effective.length > 1 ? ` +${effective.length - 1}` : ""}
      </button>
      {exitReading && <FlowExitRoutes compact exit={exitReading} />}
      {targets.length > 0 && <button type="button" onClick={() => onSelectTab("source")}
        aria-label={t("networkFlows.inspector.outgoingTitle")} className="ml-auto flex shrink-0 cursor-pointer items-center gap-0.5 rounded-control font-mono text-accent outline-accent focus-visible:outline-2">
        <ArrowUpRight className="size-3.5" aria-hidden="true" />{targets.length}
      </button>}
    </div>
  );
  const content = (
    <div data-slot="flow-inspector" data-flow-key={location.laneKey} data-flow-tab={location.tab}
      className={cn("flex min-h-0 min-w-0 flex-col", docked && "max-h-[calc(100dvh-var(--workspace-content-top)-1.25rem)]")}>
      {direction}
      <div ref={tabs} className="shrink-0 border-y border-hairline px-2 py-1">
        <WorkbenchViewTabs<FlowTab> label={t("networkFlows.inspector.ruleTabs")} value={location.tab} onChange={onSelectTab} items={[
          { value: "dns", label: dnsLabel }, { value: "destination", label: ipLabel },
          { value: "source", label: t("networkFlows.detail.sourceLabel") }, { value: "exit", label: t("networkFlows.detail.exitLabel") },
        ]} />
      </div>
      {context.dnsStatusUnavailable && location.tab === "dns" && <p role="status" className="px-3 py-2 text-xs text-warn">
        {t("networkFlows.detail.runtimeUnavailable")}
      </p>}
      <div ref={body} className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-[env(safe-area-inset-bottom)]">
        {location.tab === "source" ? <InspectorSources {...props} /> : location.tab === "exit" ? <InspectorExits {...props} />
          : <InspectorRuleList {...props} />}
      </div>
    </div>
  );

  if (!docked) {
    return <ResponsiveDrawer earlySide flush open onOpenChange={(open) => { if (!open) onClose(); }}
      title={`#${lane.flowId} · ${name}`} closeLabel={t("networkFlows.inspector.close")} headingActions={headingActions}
      onCloseAutoFocus={(event) => event.preventDefault()}>
      {content}
      <ToastActionHost />
    </ResponsiveDrawer>;
  }

  return (
    <aside aria-label={t("networkFlows.inspector.ruleTabs")} data-slot="flow-inspector-dock"
      className="min-w-0 self-stretch border-l border-hairline bg-surface">
      <div className="sticky top-[var(--workspace-content-top)] grid max-h-[calc(100dvh-var(--workspace-content-top)-1rem)] grid-rows-[auto_minmax(0,1fr)]">
        <header className="flex min-h-11 items-center gap-1.5 border-b border-hairline px-3">
          <h2 className="mr-auto flex min-w-0 items-center gap-1.5 text-sm font-semibold text-ink"><FlowIdentity lane={lane} name={name} /></h2>
          {lane.state !== "configured" && lane.state !== "default" && <span className="truncate text-[11px] text-warn">{flowStateLabel(lane, context.dnsRead, t)}</span>}
          {headingActions}
          <Tooltip content={t("networkFlows.inspector.close")}>
            <Button type="button" variant="ghost" size="icon-sm" aria-label={t("networkFlows.inspector.close")} onClick={onClose}>
              <X className="size-4" aria-hidden="true" />
            </Button>
          </Tooltip>
        </header>
        {content}
      </div>
    </aside>
  );
}
