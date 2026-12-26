import { ArrowUpRight, Globe, Route } from "lucide-react";
import { ExitIcon, FlowNumber } from "./FlowVisuals";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useMediaQuery } from "@/lib/hooks/useMediaQuery";
import { cn } from "@/lib/utils";
import { flowLaneKey, routeExit } from "./flow-directory-model";
import type { DirectoryProps } from "./FlowDirectory";

export function RedirectTable({ lanes, context, push, verdictIds, disabled, selectedId }: DirectoryProps) {
  const { t } = useTranslation();
  const mobile = useMediaQuery("(max-width: 767px)");
  const [focus, setFocus] = useState<number>();
  const targets = [...context.graph.incomingByFlowId].filter(([, refs]) =>
    refs.some((ref) => ref.enabled === !disabled)).map(([id]) => id).sort((a, b) => a - b);
  const active = focus !== undefined && targets.includes(focus) ? focus : undefined;
  const reference = (id: number) => context.references.get(id) ?? `#${id}`;
  const name = (id: number) => {
    const lane = context.lanes.find((lane) => lane.flowId === id);
    return lane ? routeExit(lane, context, t).label : "";
  };
  const refs = (id: number, target: number) => (context.graph.incomingByFlowId.get(target) ?? [])
    .filter((ref) => ref.enabled === !disabled && ref.sourceFlowId === id);
  const column = (id: number) => <button type="button" key={id} data-redirect-column={id} aria-pressed={active === id}
    onClick={() => setFocus(active === id ? undefined : id)}
    className={cn("min-h-11 cursor-pointer rounded-control px-3 py-2 text-xs text-muted hover:bg-accent-soft md:rounded-none md:px-1",
      active === id && "bg-accent-soft text-accent")}>
    <span className="inline-flex max-w-full items-center gap-1 text-balance [overflow-wrap:anywhere]"><ArrowUpRight className="size-3.5" aria-hidden="true" />{t("networkFlows.ui.toExit", { route: reference(id) })}</span><strong className="mt-1 block truncate font-mono text-[13px] text-ink">{context.lanes.find((lane) => lane.flowId === id)?.state === "disabled" ? t("networkFlows.detail.disabled") : name(id)}</strong>
  </button>;
  const cell = (id: number, target: number) => {
    const rules = refs(id, target);
    const dns = rules.filter((rule) => rule.kind === "dns").length;
    const ip = rules.length - dns;
    const unknown = context.dnsRead !== "ready";
    const create = !rules.length && !unknown;
    return <div key={target} className={cn("grid place-items-stretch p-1.5", active === target && "bg-accent-soft/65")}>
      {id !== target && <button type="button" data-redirect-target={target}
        aria-label={create ? t("networkFlows.ui.addTo", { route: reference(id), target: reference(target) }) : undefined}
        onClick={() => create ? push({ view: "dns", id, target })
          : push({ view: "rules", scope: { id, target, tab: "priority", enabled: !disabled } })}
        className={cn("group min-h-11 cursor-pointer rounded-control px-1 text-xs font-medium text-ink transition-colors hover:bg-accent-soft hover:text-accent md:min-h-10",
          rules.length > 0 && (active === target ? "bg-accent/10 text-accent" : "bg-surface-subtle"))}>
        {dns > 0 && <span className="flex items-center justify-center gap-1"><Globe className="size-3" aria-hidden="true" />{t("networkFlows.inspector.dnsCount", { count: dns })}</span>}
        {ip > 0 && <span className="flex items-center justify-center gap-1"><Route className="size-3" aria-hidden="true" />{t("networkFlows.inspector.targetIp", { count: ip })}</span>}
        {unknown && <span className="text-warn">{t("networkFlows.ui.incomplete")}</span>}
        {create && <span className="text-muted md:opacity-0 md:group-hover:opacity-100 md:group-focus-visible:opacity-100">{t("networkFlows.lanes.addDstRule")}</span>}
      </button>}
    </div>;
  };
  const tracks = { minWidth: 460 + targets.length * 126, gridTemplateColumns: `minmax(174px,1.5fr) minmax(132px,1fr) 68px 86px repeat(${targets.length},minmax(126px,1fr))` };
  if (!targets.length) return <p className="p-8 text-center text-sm text-muted">{t(context.dnsRead === "ready" ? "networkFlows.ui.noRedirect" : "networkFlows.ui.incomplete")}</p>;
  return <div data-slot="flow-redirects" className="overflow-x-auto text-[13px]">
    {mobile ? <div className="flex flex-wrap gap-1 border-b border-hairline p-2">{targets.map(column)}</div> :
      <div style={tracks} className="grid items-stretch bg-surface-subtle/70 text-xs font-medium text-muted">
        {[t("networkFlows.ui.owner"), t("networkFlows.ui.own"), t("networkFlows.detail.dns"), t("networkFlows.detail.destination")].map((label) =>
          <span key={label} className="self-center px-3">{label}</span>)}{targets.map(column)}
      </div>}
    {lanes.map((lane) => {
      const id = lane.flowId;
      const shown = active === undefined ? targets.filter((n) => refs(id, n).length) : [active];
      if (mobile && active !== undefined && !refs(id, active).length) return null;
      return <div key={flowLaneKey(lane)} data-flow-id={id} style={mobile ? undefined : tracks}
        className={cn("grid border-t border-hairline first:border-0", mobile ? "grid-cols-2 items-center p-2" : "min-h-[52px]", (selectedId === id || verdictIds?.has(id)) && "bg-accent-soft")}>
        <div className="self-center truncate px-3 font-medium"><span className="mr-2"><FlowNumber lane={lane} /></span>{lane.flow?.name || (id && !lane.flow ? t(lane.state === "referenced_only" ? "networkFlows.workbench.states.referenced_only" : "networkFlows.workbench.states.rules_only") : context.names.get(id))}
          {lane.state === "disabled" && <span className="ml-2 text-xs text-muted">{t("networkFlows.detail.disabled")}</span>}</div>
        <button type="button" className="flex min-h-11 min-w-0 cursor-pointer items-center gap-1.5 px-3 text-left font-mono text-muted hover:text-accent" onClick={() => push({ view: "exit", id })}><ExitIcon kind={routeExit(lane, context, t).kind} /><span className="truncate">{name(id)}</span></button>
        {mobile ? shown.map((target) => <div key={target} className="col-span-2 grid grid-cols-2 items-center">
          <span className="pl-3 text-xs text-muted">{t("networkFlows.ui.toExit", { route: reference(target) })}</span>{cell(id, target)}
        </div>) : <>
          {(["dns", "destination"] as const).map((tab) => <button type="button" key={tab} className="cursor-pointer px-3 text-left font-mono hover:bg-surface-subtle"
            onClick={() => push({ view: "rules", scope: { id, tab } })}>{tab === "dns" ? context.dnsRead === "ready" ? lane.dnsRules.length : "?" : lane.destinations.length}</button>)}
          {targets.map((target) => cell(id, target))}
        </>}
      </div>;
    })}
  </div>;
}
