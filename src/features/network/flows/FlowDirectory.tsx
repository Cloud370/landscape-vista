import { ArrowDownLeft, ArrowUpRight, Crosshair, Globe, Laptop, Network, Pencil, Plus, Route, type LucideIcon } from "lucide-react";
import { ExitIcon, FamilyDots, FlowNumber } from "./FlowVisuals";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { WorkbenchPopover } from "@/components/ui/workbench-popover";
import { Tooltip } from "@/components/ui/tooltip";
import { useMediaQuery } from "@/lib/hooks/useMediaQuery";
import { cn } from "@/lib/utils";
import {
  flowLaneKey, flowStateLabel, laneIncoming, redirectLabel, routeExit, routeRules,
  type FlowDirectoryContext, type RuleTab,
} from "./flow-directory-model";
import { flowMatchLabel, type FlowLane, type FlowsContextIndex } from "./flows-workbench-model";
import type { OpenView } from "./FlowStack";
import { RedirectTable } from "./RedirectTable";

export interface DirectoryProps {
  lanes: readonly FlowLane[];
  context: FlowDirectoryContext;
  contextIndex: FlowsContextIndex;
  push: OpenView;
  verdictIds?: ReadonlySet<number>;
  disabled: boolean;
  selectedId?: number;
}

const light = "bg-accent-soft text-accent ring-1 ring-accent/30";
const interactive = "cursor-pointer rounded-control outline-accent transition-colors duration-150 hover:bg-accent-soft hover:text-accent focus-visible:outline-2 motion-reduce:transition-none";

export function FlowDirectory(props: DirectoryProps & { redirects: boolean }) {
  const { lanes, context, contextIndex, push, verdictIds, disabled } = props;
  const { t, i18n } = useTranslation();
  const mobile = useMediaQuery("(max-width: 767px)", false);
  const [link, setLink] = useState<{ from: number; to: number } | null>(null);
  if (props.redirects) return <RedirectTable {...props} />;

  function card(lane: FlowLane) {
    const { flowId: id, state, flow, matches } = lane;
    const primary = state === "configured" || state === "blocked";
    const fallback = state === "default";
    const name = flow?.name?.trim() || flow?.remark.trim() || context.names.get(id);
    const entry = matches[0] ? flowMatchLabel(matches[0].mode, contextIndex) : null;
    const entryLabel = fallback ? t("networkFlows.workbench.defaultEntry")
      : !primary ? flowStateLabel(lane, context.dnsRead, t)
      : entry ? t("networkFlows.ui.entry", { value: entry }) + (matches.length > 1 ? ` +${matches.length - 1}` : "")
      : t("networkFlows.workbench.noEntry");
    const EntryIcon = fallback ? Globe : matches[0]?.mode.t === "ip" ? Network : Laptop;
    const { label, status, fault, kind, single } = routeExit(lane, context, t);
    const incoming = laneIncoming(lane, context.graph, context.dnsRead === "ready").filter((ref) => ref.enabled === !disabled);
    const sources = [...new Set(incoming.map((ref) => ref.sourceFlowId))];
    const outbound = routeRules(lane).filter(({ kind, rule }) =>
      (kind !== "dns" || context.dnsRead === "ready") && rule.enable === !disabled
      && rule.mark.action.t === "redirect" && rule.mark.flow_id !== id);
    const targets = [...new Set(outbound.map(({ rule }) => rule.mark.flow_id))];
    const target = targets[0];
    const highlighted = link?.to === id;
    const reference = (n: number) => context.references.get(n) ?? `#${n}`;
    const listedSources = sources.slice(0, 2).map(reference).join(i18n.language === "zh-CN" ? "、" : ", ");
    const from = t(mobile ? "networkFlows.ui.fromShort" : "networkFlows.ui.from", { routes: listedSources + (sources.length > 2 ? ` +${sources.length - 2}` : "") });
    const to = target !== undefined ? redirectLabel(target, context, t, mobile) : "";
    const inspect = (tab: RuleTab, target?: number, incoming = false) =>
      push({ view: "rules", scope: { id, tab, target, incoming, enabled: target !== undefined || incoming ? !disabled : disabled ? false : undefined } });
    const config = () => push({ view: "config", flow, id });
    const action = (key: string, Icon: LucideIcon, text: string, run: () => void, count?: number | string) =>
      <button type="button" data-action={key} className="flex min-h-11 min-w-0 cursor-pointer items-center justify-center gap-1 rounded-control px-0.5 text-xs font-medium whitespace-nowrap text-muted outline-accent transition-colors hover:bg-surface hover:text-ink hover:shadow-control focus-visible:outline-2 md:min-h-8" onClick={run}>
        <Icon aria-hidden="true" strokeWidth={1.75} className="size-[13px] shrink-0" />
        <span className="truncate">{text}</span>{count !== undefined && <strong className="font-mono font-semibold text-ink">{count}</strong>}
      </button>;
    const actions = <div className={cn("grid grid-flow-col auto-cols-fr gap-0.5 rounded-control bg-surface-subtle md:p-0.5",
      !fallback && "grid-cols-[.85fr_1fr_1.35fr_.85fr]",
      !primary && "@min-[56rem]/routes:w-[19rem]")}>
      {!fallback && action(flow ? "edit-flow" : "adopt-flow", flow ? Pencil : Plus, t(flow ? "networkFlows.ui.edit" : "networkFlows.ui.adopt"), config)}
      {action("inspect-dns", Globe, t("networkFlows.detail.dns"), () => inspect("dns"), context.dnsRead === "ready" ? lane.dnsRules.length : "?")}
      {action("inspect-destination", Route, t("networkFlows.detail.destination"), () => inspect("destination"), lane.destinations.length)}
      {action("probe-flow", Crosshair, t("networkFlows.ui.test"), () => push({ view: "probe", id }))}
    </div>;
    const heading = <div className="flex min-w-0 items-center gap-2">
      <FlowNumber lane={lane} />
      <Tooltip content={name}><span tabIndex={0} className="truncate text-[15px] font-semibold tracking-tight text-ink 2xl:text-base">{name}</span></Tooltip>
    </div>;
    const exit = (flow || fallback) && <button type="button" data-action="inspect-exit" data-highlighted={highlighted}
      className={cn(interactive, "relative flex min-h-6 min-w-0 items-center justify-end gap-1.5 bg-surface-subtle px-2 ring-1 ring-hairline/80 ring-inset after:absolute after:inset-x-0 after:top-0 after:h-11 md:min-h-8 md:after:hidden", !primary && !fallback && "max-md:min-h-11", highlighted && light)}
      onClick={() => push({ view: "exit", id })}>
      <ExitIcon kind={kind} />
      <span className="shrink-0 text-xs text-muted @max-[19rem]/card:sr-only">{t(fallback ? "networkFlows.crossbar.defaultRoute" : "networkFlows.ui.exit")}</span>
      <span className="truncate font-mono text-[15px] font-semibold tracking-tight 2xl:text-base">{label}</span>
    </button>;
    const relations = <div className={cn("flex min-w-0 items-center justify-between gap-1 text-xs text-muted max-md:has-[button]:min-h-11 max-md:[&_button]:min-w-11 max-md:[&_[data-guide]]:min-h-11 max-md:[&_[data-slot=button]]:min-h-11",
      "md:@max-[28rem]/card:flex-col md:@max-[28rem]/card:items-start md:@max-[28rem]/card:gap-0",
      i18n.language !== "zh-CN" && "max-md:flex-col max-md:items-start max-md:gap-0")}>
      {target !== undefined && <div className="flex min-w-0 max-w-full items-center gap-0.5 whitespace-nowrap">
        <ArrowUpRight className="size-3.5 shrink-0 text-muted" aria-hidden="true" />
        <GuideHoverCard topic="flowRedirect" facts={[{ label: t("networkFlows.ui.configured"), value: <span className="inline-block max-w-52 text-wrap">{t("networkFlows.ui.example", {
          from: reference(id), target: redirectLabel(target, context, t), count: outbound.filter(({ rule }) => rule.mark.flow_id === target).length,
        })}</span> }]}>{t("networkFlows.ui.to")}</GuideHoverCard>
        <button type="button" data-target-flow-id={target} className={cn(interactive, "relative min-h-7 min-w-0 bg-surface-subtle px-1 font-medium text-ink after:absolute after:inset-x-0 after:top-1/2 after:h-11 after:-translate-y-1/2 md:after:hidden", link?.from === id && link.to === target && light)}
          onMouseEnter={() => setLink({ from: id, to: target })} onMouseLeave={() => setLink(null)}
          onFocus={() => setLink({ from: id, to: target })} onBlur={() => setLink(null)}
          onClick={() => inspect("priority", target)}>
          <span className="block truncate">{targets.length > 1 ? reference(target) : to}</span>
        </button>
        {targets.length > 1 && <WorkbenchPopover label={t("networkFlows.ui.redirects")}
          trigger={{ size: "xs", variant: "ghost", children: `+${targets.length - 1}` }}>
          {(close) => targets.slice(1).map((to) => <button key={to} type="button"
            className={cn(interactive, "block min-h-11 w-full px-2 text-left md:min-h-8")}
            onMouseEnter={() => setLink({ from: id, to })} onMouseLeave={() => setLink(null)}
            onFocus={() => setLink({ from: id, to })} onBlur={() => setLink(null)}
            onClick={() => { close(); inspect("priority", to); }}>{redirectLabel(to, context, t)}</button>)}
        </WorkbenchPopover>}
      </div>}
      {sources.length > 0 && <button type="button" data-action="incoming" data-highlighted={highlighted}
        className={cn(interactive, "ml-auto flex min-h-11 max-w-[48%] shrink-0 items-center gap-0.5 px-0.5 md:min-h-7",
          "md:@max-[28rem]/card:ml-0 md:@max-[28rem]/card:max-w-full",
          i18n.language !== "zh-CN" && "max-md:ml-0 max-md:max-w-full", highlighted && light)}
        onClick={() => inspect("priority", undefined, true)}>
        <ArrowDownLeft className="size-3.5 shrink-0" aria-hidden="true" />
        <span className="truncate">{from}</span>
      </button>}
    </div>;
    const dual = single?.ipv4Route.state === "observed" && single.ipv6Route.state === "observed";
    const reading = <span className={cn("flex min-w-0 items-center gap-2 text-right text-xs", fault ? "text-danger" : "text-muted")}>
      {single && dual && !fault && <FamilyDots exit={single} />}
      <span className="truncate">{dual && !fault ? t("networkFlows.detail.route.observed") : status}</span>
    </span>;
    return <article key={flowLaneKey(lane)} data-slot="flow-ledger-row" data-ledger-row="" data-flow-id={id} data-flow-key={flowLaneKey(lane)}
      data-lane-state={state} data-verdict-hit={verdictIds?.has(id)} className={cn(
        "@container/card min-w-0 bg-surface px-3 py-1 @min-[65rem]/routes:px-4",
        props.selectedId === id && "ring-1 ring-accent/55 ring-inset",
        primary ? "flex flex-col justify-between md:h-[172px] md:rounded-card md:border md:border-hairline md:py-3 md:shadow-card" :
          "grid items-center gap-x-3 md:gap-y-1.5 md:py-1.5 @min-[56rem]/routes:grid-cols-[minmax(11rem,1fr)_minmax(8rem,.85fr)_minmax(11rem,1.1fr)_auto]",
        fallback && "md:rounded-card md:border md:border-hairline md:shadow-card",
        verdictIds?.has(id) && "bg-accent-soft/40 outline-1 -outline-offset-1 outline-accent/70",
      )}>
      {primary || fallback ? <>
        <div className={cn("grid min-w-0 grid-cols-[minmax(0,1fr)_minmax(0,auto)] items-center gap-x-1 md:gap-y-1",
          fallback && "@min-[56rem]/routes:col-span-2 @min-[56rem]/routes:grid-cols-2 @min-[56rem]/routes:gap-x-3 @min-[56rem]/routes:gap-y-0 @min-[56rem]/routes:[&>div]:justify-start")}>
          {heading}
          <div className="flex min-w-0 justify-end">{exit}</div>
          <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted">
            <EntryIcon className="size-[13px] shrink-0" aria-hidden="true" /><span className="truncate">{entryLabel}</span>
          </span>
          <div className="flex min-w-0 justify-end pr-1.5">{reading}</div>
        </div>
        {relations}{actions}
      </> : <>
        <div className="flex min-w-0 items-center gap-3">{heading}<span className="shrink-0 rounded-badge bg-surface-subtle px-1.5 py-1 text-xs text-muted">{entryLabel}</span></div>
        <div className="flex min-w-0 items-center">
          {exit || <span className="text-xs text-muted">{context.dnsRead === "ready" ? t("networkFlows.detail.ruleCount", { count: lane.dnsRules.length + lane.destinations.length }) : t("networkFlows.ui.incomplete")}</span>}
        </div>
        {relations}{actions}
      </>}
    </article>;
  }

  const compact = lanes.filter(({ state }) => state !== "default" && state !== "configured" && state !== "blocked");
  return <div className="@container/routes divide-y divide-hairline md:space-y-2.5 md:divide-y-0 md:bg-canvas md:p-2.5">
    {lanes.filter(({ state }) => state === "default").map(card)}
    <div data-slot="flow-card-grid" className="grid divide-y divide-hairline @min-[36rem]/routes:grid-cols-2 md:gap-2.5 md:divide-y-0 @min-[61rem]/routes:grid-cols-3 @min-[67rem]/routes:gap-3">
      {lanes.filter(({ state }) => state === "configured" || state === "blocked").map(card)}
    </div>
    {!!compact.length && <div className="divide-y divide-hairline overflow-hidden md:rounded-card md:border md:border-hairline">{compact.map(card)}</div>}
  </div>;
}
