import { ArrowUpRight, Crosshair, Pencil, Plus } from "lucide-react";
import { FlowNumber } from "./FlowVisuals";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { WorkbenchPopover } from "@/components/ui/workbench-popover";
import { Tooltip } from "@/components/ui/tooltip";
import { useMediaQuery } from "@/lib/hooks/useMediaQuery";
import { cn } from "@/lib/utils";
import {
  exitName, flowLaneKey, flowStateLabel, redirectLabel, routeExit, routeRules,
  type FlowDirectoryContext, type RuleStatus, type RuleTab,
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
  ruleStatus: RuleStatus;
  selectedId?: number;
}

const interactive = "cursor-pointer rounded-control outline-accent transition-colors duration-150 hover:text-accent focus-visible:outline-2 motion-reduce:transition-none";
const tracks = "grid gap-x-3 md:@min-[36rem]/routes:grid-cols-2 md:@min-[61rem]/routes:grid-cols-3";

function FlowActions({ lane, dnsReady, inspect, push }: {
  lane: FlowLane; dnsReady: boolean; inspect: (tab: RuleTab) => void; push: OpenView;
}) {
  const { t } = useTranslation();
  const { flow, flowId: id } = lane;
  const button = cn(interactive, "flex min-h-11 shrink-0 items-center justify-center gap-1 text-xs whitespace-nowrap text-muted hover:bg-surface-subtle hover:text-ink md:min-h-8");
  return <div data-slot="flow-actions" className="flex min-w-0 items-center max-md:justify-between md:h-10">
    <button type="button" data-action="inspect-dns" className={cn(button, "w-16")} onClick={() => inspect("dns")}>
      <span>{t("networkFlows.detail.dns")}</span><strong className="font-mono font-semibold tabular-nums text-ink">{dnsReady ? lane.dnsRules.length : "?"}</strong>
    </button>
    <button type="button" data-action="inspect-destination" className={cn(button, "w-20")} onClick={() => inspect("destination")}>
      <span>{t("networkFlows.detail.destination")}</span><strong className="font-mono font-semibold tabular-nums text-ink">{lane.destinations.length}</strong>
    </button>
    <button type="button" data-action="probe-flow" className={cn(button, "w-14 md:ml-auto")} onClick={() => push({ view: "probe", id })}>
      <Crosshair className="size-3" aria-hidden="true" />{t("networkFlows.ui.test")}
    </button>
    {id !== 0 && <button type="button" data-action={flow ? "edit-flow" : "adopt-flow"} className={cn(button, "w-14", !flow && "text-accent")}
      onClick={() => push({ view: "config", flow, id })}>
      {flow ? <Pencil className="size-3" aria-hidden="true" /> : <Plus className="size-3" aria-hidden="true" />}
      {t(flow ? "networkFlows.ui.edit" : "networkFlows.ui.adopt")}
    </button>}
  </div>;
}

export function FlowDirectory(props: DirectoryProps & { redirects: boolean }) {
  const { lanes, context, contextIndex, push, verdictIds, ruleStatus } = props;
  const { t } = useTranslation();
  const mobile = useMediaQuery("(max-width: 767px)", false);
  const [link, setLink] = useState<{ from: number; to: number } | null>(null);
  if (props.redirects) return <RedirectTable {...props} />;

  const disabled = ruleStatus === "disabled";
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
    const { label, status, fault, exits, healthy } = routeExit(lane, context, t);
    const outbound = routeRules(lane).filter(({ kind, rule }) =>
      (kind !== "dns" || context.dnsRead === "ready") && rule.enable === !disabled
      && rule.mark.action.t === "redirect" && rule.mark.flow_id !== id);
    const targets = [...new Set(outbound.map(({ rule }) => rule.mark.flow_id))];
    const target = targets[0];
    const highlighted = link?.to === id;
    const reference = (n: number) => context.references.get(n) ?? `#${n}`;
    const to = target !== undefined ? redirectLabel(target, context, t, mobile || fallback) : "";
    const inspect = (tab: RuleTab, target?: number) =>
      push({ view: "rules", scope: { id, tab, target, enabled: target !== undefined ? !disabled : disabled ? false : undefined } });
    const actions = <FlowActions lane={lane} dnsReady={context.dnsRead === "ready"} inspect={inspect} push={push} />;
    const heading = <div className="flex min-w-0 items-center gap-1">
      <FlowNumber lane={lane} />
      {fallback ? (
        <GuideHoverCard
          topic="defaultFlowZero"
          facts={[{ label: t("networkFlows.crossbar.defaultRoute"), value: label }]}
        >
          <span className="truncate text-[15px] font-semibold leading-[22px] tracking-tight">{name}</span>
        </GuideHoverCard>
      ) : (
        <Tooltip content={name}><span tabIndex={0} className={cn("truncate leading-[22px]", primary ? "text-[15px] font-semibold tracking-tight" : "text-sm font-medium text-muted")}>{name}</span></Tooltip>
      )}
    </div>;
    const blocked = state === "blocked";
    const exit = (flow || fallback) && <Tooltip content={blocked ? status : label}>
      <button type="button" data-action="inspect-exit" data-highlighted={highlighted}
        className={cn(interactive, "relative flex h-7 min-w-0 items-center gap-1.5 px-1.5 hover:bg-surface-subtle max-md:after:absolute max-md:after:inset-x-0 max-md:after:top-0 max-md:after:h-11",
          primary || mobile ? "-mr-1.5 justify-self-end" : "-ml-1.5 justify-self-start", highlighted && "text-accent")}
        aria-label={blocked ? status : undefined} onClick={() => push({ view: "exit", id })}>
        {!blocked && <span className={cn("shrink-0 text-xs", !highlighted && "text-hint")}>{t(fallback ? "networkFlows.crossbar.defaultRoute" : "networkFlows.ui.exit")}</span>}
        <span className={cn("truncate font-mono text-sm font-medium", (blocked || (!primary && !fallback)) && "text-[13px] text-muted", blocked && "font-sans")}>{label}</span>
      </button>
    </Tooltip>;
    const relationButton = cn(interactive, "min-h-11 min-w-0 truncate text-left font-medium text-ink underline-offset-4 hover:underline hover:decoration-accent/40 md:min-h-6");
    const relations = target !== undefined && <div className={cn("grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-center gap-x-2 text-xs text-hint max-md:[&_[data-guide]]:min-h-11 max-md:[&_button]:min-w-11",
      primary ? "content-center md:py-2.5" : "md:mr-2 md:flex-1 md:@max-[32rem]/routes:basis-full")}>
      <div className="flex items-center gap-1 whitespace-nowrap">
        <ArrowUpRight className="size-3" strokeWidth={1.75} aria-hidden="true" />
        <GuideHoverCard topic="flowRedirect" facts={[{
          label: t("networkFlows.ui.configured"), kind: "path",
          chips: [{ text: reference(id) }, { text: redirectLabel(target, context, t), tone: "accent" }],
          context: t("networkFlows.detail.ruleCount", { count: outbound.filter(({ rule }) => rule.mark.flow_id === target).length }),
        }]}>{t("networkFlows.ui.to")}</GuideHoverCard>
      </div>
      <div className="flex min-w-0 items-center gap-1">
        <button type="button" data-target-flow-id={target} className={cn(relationButton, link?.from === id && link.to === target && "text-accent")}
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
      </div>
    </div>;
    const reading = !blocked && <Tooltip content={exits.length ? exits.map((item) => <div key={item.exitKey}>
      <strong>{exitName(item)} · {t(item.kind === "netns" ? "networkFlows.crossbar.netnsKind" : "networkFlows.crossbar.wanKind")}</strong>
      {[item.ipv4Route, item.ipv6Route].map((route, index) => <div key={index}>
        {index ? "IPv6" : "IPv4"} · {t(`networkFlows.detail.route.${route.state === "observed" && route.isDefault ? "defaultObserved" : route.state}`)}
        {route.state === "observed" && ` · ${t(route.health === "unhealthy" ? "networkFlows.detail.route.unhealthy" : route.health === "healthy" ? "networkFlows.ui.healthy" : "networkFlows.ui.unprobed")}`}
      </div>)}
    </div>) : status}>
      <span tabIndex={0} className={cn("flex min-w-0 items-center gap-1.5 text-xs leading-[18px]", fault ? "text-danger" : "text-muted", (primary || mobile) && "justify-self-end")}>
        <span data-slot="flow-exit-health" className={cn("size-1.5 shrink-0 rounded-full", fault ? "bg-danger" : healthy ? "bg-healthy" : "border border-hint")} />
        <span className="truncate">{status}</span>
      </span>
    </Tooltip>;
    const selected = props.selectedId === id;
    const hit = verdictIds?.has(id);
    const entryText = <Tooltip content={entryLabel}>
      <span className={cn("truncate pl-[2.75rem] text-xs leading-[18px] text-muted", blocked && "col-span-full")}>{entryLabel}</span>
    </Tooltip>;
    const count = !exit && <span className="text-xs text-muted">{lane.dnsStatus && !lane.dnsRules.length && !lane.destinations.length ? entryLabel :
      context.dnsRead === "ready" ? t("networkFlows.detail.ruleCount", { count: lane.dnsRules.length + lane.destinations.length }) : t("networkFlows.ui.incomplete")}</span>;
    return <article key={flowLaneKey(lane)} data-slot="flow-ledger-row" data-ledger-row="" data-flow-id={id} data-flow-key={flowLaneKey(lane)}
      data-lane-state={state} data-verdict-hit={hit} data-flow-selected={selected} className={cn(
        "min-w-0 scroll-mt-[var(--workspace-content-top)] bg-surface max-md:px-4 max-md:py-3.5",
        primary ? "md:row-span-3 md:grid md:grid-rows-subgrid md:gap-0 md:rounded-card md:border md:border-hairline md:shadow-card md:hover:border-muted/25"
          : cn(tracks, "items-center md:@max-[36rem]/routes:grid-cols-2", fallback ? "md:min-h-14 md:bg-transparent md:rounded-card md:border md:border-hairline" : "md:min-h-12 md:[@media(max-height:58rem)]:min-h-11"),
        selected && !hit && (primary || fallback ? "md:border-accent/60 md:ring-3 md:ring-accent-soft" : "bg-accent/5"),
        hit && "border-accent/40 bg-accent-soft/35",
      )}>
      {primary || mobile ? <>
        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_fit-content(48%)] items-center gap-x-3 gap-y-1 md:px-4 md:pt-3.5 md:[@media(max-height:58rem)]:pt-2.5">
          {heading}{exit || count}
          {(primary || fallback) && <>{entryText}{reading}</>}
        </div>
        <div className="grid min-w-0 md:min-h-11 md:px-4">{relations}</div>
        <div className="md:border-t md:border-hairline/70 md:px-1 @min-[40rem]/routes:md:px-2">{actions}</div>
      </> : <>
        <div className="grid min-w-0 pl-4">{heading}{fallback && entryText}</div>
        <div className="contents @min-[61rem]/routes:col-span-2 @min-[61rem]/routes:grid @min-[61rem]/routes:grid-cols-[minmax(0,1fr)_minmax(min(64%,27rem),1fr)] @min-[61rem]/routes:items-center @min-[61rem]/routes:gap-3">
          <div className="grid min-w-0 pl-4">{exit || count}{fallback && reading}</div>
          <div className="flex min-w-0 items-center justify-between pl-4 pr-2 @max-[61rem]/routes:col-span-full @max-[32rem]/routes:flex-wrap">
            {relations}<div className="ml-auto shrink-0">{actions}</div>
          </div>
        </div>
      </>}
    </article>;
  }

  return <div className="@container/routes"><div className="divide-y divide-hairline md:space-y-3 md:divide-y-0 md:bg-canvas md:p-4">
    {lanes.filter(({ state }) => state === "default").map(card)}
    {lanes.some(({ state }) => state === "configured" || state === "blocked") &&
      <div data-slot="flow-card-grid" className={cn(tracks, "divide-y divide-hairline md:gap-y-3 md:divide-y-0")}>
        {lanes.filter(({ state }) => state === "configured" || state === "blocked").map(card)}
      </div>}
    {(["rules_only", "disabled", "referenced_only"] as const).map((state) => {
      const group = lanes.filter((lane) => lane.state === state);
      return group.length > 0 && <section key={state} className="divide-y divide-hairline overflow-hidden bg-surface md:rounded-card md:border md:border-hairline">
        <h3 className="flex h-8 items-center md:[@media(max-height:58rem)]:h-7 bg-surface-subtle/40 px-4 text-[11px] font-medium text-hint">{t(`networkFlows.workbench.states.${state}`)} · {group.length}</h3>
        {group.map(card)}
      </section>;
    })}
  </div></div>;
}
