import { ArrowUpRight, Plus } from "lucide-react";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { Tooltip } from "@/components/ui/tooltip";
import { FlowNumber } from "./FlowVisuals";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useMediaQuery } from "@/lib/hooks/useMediaQuery";
import { cn } from "@/lib/utils";
import { flowLaneKey, routeExit } from "./flow-directory-model";
import type { DirectoryProps } from "./FlowDirectory";

export function RedirectTable({ lanes, context, push, verdictIds, ruleStatus, selectedId }: DirectoryProps) {
  const { t } = useTranslation();
  const mobile = useMediaQuery("(max-width: 767px)");
  const [focus, setFocus] = useState<number>();
  const enabled = ruleStatus ? ruleStatus === "enabled" : undefined;
  const matchesStatus = (ref: { enabled: boolean }) => enabled === undefined || ref.enabled === enabled;
  const targets = [...context.graph.incomingByFlowId].filter(([, refs]) =>
    refs.some(matchesStatus)).map(([id]) => id).sort((a, b) => a - b);
  const active = focus !== undefined && targets.includes(focus) ? focus : undefined;
  const reference = (id: number) => context.references.get(id) ?? `#${id}`;
  const name = (id: number) => {
    const lane = context.lanes.find((lane) => lane.flowId === id);
    if (!lane) return "";
    if (lane.state === "disabled") return t("networkFlows.detail.disabled");
    const exit = routeExit(lane, context, t);
    return lane.state === "blocked" ? exit.status : exit.label;
  };
  const refs = (id: number, target: number) => (context.graph.incomingByFlowId.get(target) ?? [])
    .filter((ref) => ref.sourceFlowId === id);
  const withoutRedirects = mobile && focus === undefined ? lanes.filter(({ flowId }) =>
    !targets.some((target) => refs(flowId, target).some(matchesStatus))).length : 0;
  const unknown = context.dnsRead !== "ready";
  const heading = (
    <GuideHoverCard topic="flowRedirect" facts={[]}>
      {t("networkFlows.ui.to")}
    </GuideHoverCard>
  );
  if (!targets.length) return <div className="grid min-h-40 place-content-center justify-items-center gap-2 text-sm text-muted">
    {heading}{t(unknown ? "networkFlows.ui.incomplete" : "networkFlows.ui.noRedirect")}
  </div>;

  function cell(id: number, target: number) {
    const allRules = refs(id, target);
    const rules = allRules.filter(matchesStatus);
    const disabledCount = allRules.filter((rule) => !rule.enabled).length;
    const showDisabled = disabledCount > 0 && (enabled === undefined || !rules.length);
    const dns = rules.filter((rule) => rule.kind === "dns").length;
    const ip = rules.length - dns;
    const create = !allRules.length && !unknown;
    const counts = [dns ? t("networkFlows.inspector.dnsCount", { count: dns }) : "",
      ip ? t("networkFlows.inspector.targetIp", { count: ip }) : ""].filter(Boolean).join(" · ");
    const column = cn("flex items-center justify-center border-l border-hairline/60", active === target && "bg-accent/5");
    if (id === target) return <Tooltip key={target} content={t("networkFlows.ui.self")}>
      <span className={cn(column, "text-hint")}>{"\u2014"}</span>
    </Tooltip>;
    return <div key={target} className={mobile ? "min-w-0" : column}>
      <button type="button" data-redirect-target={target}
        aria-label={create ? t("networkFlows.ui.addTo", { route: reference(id), target: reference(target) }) : undefined}
        onClick={() => create ? push({ view: "dns", id, target })
          : push({ view: "rules", scope: { id, target, tab: "priority", enabled: rules.length ? enabled : undefined } })}
        className={cn("group flex min-h-11 w-full cursor-pointer items-center gap-1 px-2 text-xs font-medium transition-colors",
          mobile ? "justify-between text-left hover:bg-accent/5" : "h-full flex-col justify-center hover:bg-accent/5",
          !mobile && rules.length > 0 && "bg-accent/10 hover:bg-accent/16 hover:text-accent")}>
        {mobile && <span className="flex min-w-0 items-center gap-1"><ArrowUpRight className="size-3 shrink-0 text-hint" />
          <span className="truncate">{reference(target)} · {name(target)}</span></span>}
        {(counts || showDisabled) && <span className="shrink-0 tabular-nums">
          {counts}
          {showDisabled && <span className="block text-[11px] font-normal text-muted">{t("networkFlows.ui.disabledRedirects", { count: disabledCount })}</span>}
        </span>}
        {!rules.length && allRules.length > 0 && !showDisabled && <span className="text-hint">{t("networkFlows.ui.existingRedirects")}</span>}
        {unknown && <span className="text-warn">{t("networkFlows.ui.incomplete")}</span>}
        {create && <span className="flex items-center gap-1 text-muted opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 pointer-coarse:opacity-100">
          <Plus className="size-3" />{t("networkFlows.ui.add")}
        </span>}
      </button>
    </div>;
  }

  const tracks = { gridTemplateColumns: `minmax(13rem,16rem) repeat(${targets.length},minmax(7.5rem,1fr))` };
  const owner = "sticky left-0 z-10 bg-surface px-4";
  return <div data-slot="flow-redirects" className="overflow-x-auto text-[13px]">
    {mobile ? <div className="grid gap-1 p-3 text-xs text-muted [&_button]:min-h-11 [&_button]:min-w-11">
      <div>{heading}</div>
      <SegmentedControl ariaLabel={t("networkFlows.ui.redirects")} value={String(active ?? "")}
        options={[{ value: "", label: t("networkFlows.ui.allTargets") }, ...targets.map((id) => ({ value: String(id), label: reference(id) }))]}
        onChange={(value) => setFocus(value ? Number(value) : undefined)} />
      {unknown && <span className="text-warn">{t("networkFlows.ui.incomplete")}</span>}
    </div> : null}
    <div style={mobile ? undefined : { minWidth: `${13 + targets.length * 7.5}rem` }}>
      {!mobile && <div style={tracks} className="grid grid-rows-[1.75rem_2.75rem] bg-surface text-xs font-medium text-muted">
        <span className={cn(owner, "row-span-2 flex items-end pb-3")}>{t("networkFlows.ui.owner")}</span>
        <div style={{ gridColumn: "2 / -1" }} className="flex items-center justify-center border-b border-l border-hairline/60 text-[11px]">{heading}</div>
        {targets.map((id) => {
          const label = `${t("networkFlows.ui.toExit", { route: reference(id) })} · ${name(id)}`;
          return <Tooltip key={id} content={label}>
            <button type="button" data-redirect-column={id} aria-pressed={active === id} aria-label={label}
              onClick={() => setFocus(active === id ? undefined : id)}
              className={cn("relative min-w-0 cursor-pointer border-l border-hairline/60 px-2 hover:bg-accent/5",
                active === id && "bg-accent/5 text-accent after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:bg-accent")}>
              <span className="block truncate">{reference(id)}</span>
              <span className="block truncate font-mono text-[11px] font-normal">{name(id)}</span>
            </button>
          </Tooltip>;
        })}
      </div>}
      {lanes.map((lane) => {
        const id = lane.flowId;
        const shown = mobile ? targets.filter((n) => (active === undefined || active === n) && refs(id, n).some(matchesStatus)) : targets;
        if (mobile && !shown.length && !unknown) return null;
        const selected = selectedId === id || verdictIds?.has(id);
        return <div key={flowLaneKey(lane)} data-flow-id={id} data-flow-selected={selected}
          style={mobile ? undefined : tracks} className={cn("group/row grid min-h-12 border-t border-hairline hover:bg-accent/5",
            mobile && "px-3 py-1", selected && "bg-accent/5")}>
          <button type="button" onClick={() => push({ view: "rules", scope: { id, tab: "priority" } })}
            className={cn("flex min-h-11 min-w-0 cursor-pointer items-center py-1 text-left hover:text-accent",
              mobile ? "px-2" : cn(owner, "before:absolute before:inset-0 group-hover/row:before:bg-accent/5",
                selected && "before:border-l-2 before:border-accent before:bg-accent/5"))}>
            <FlowNumber lane={lane} />
            <span className="min-w-0 self-center">
              <span className="block truncate font-medium">{context.names.get(id)}</span>
              {context.names.get(id) !== name(id) && <span className="block truncate font-mono text-[11px] text-muted">{name(id)}</span>}
            </span>
          </button>
          {shown.map((target) => cell(id, target))}
          {mobile && !shown.length && <span className="px-2 text-xs text-warn">{t("networkFlows.ui.incomplete")}</span>}
        </div>;
      })}
      {!unknown && withoutRedirects > 0 && <div className="border-t border-hairline p-4 text-xs text-hint">{t("networkFlows.ui.otherRoutes", { count: withoutRedirects })}</div>}
    </div>
  </div>;
}
