import { ExitIcon } from "./FlowVisuals";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { cn } from "@/lib/utils";
import { computeExitAllocations, formatKbpsRate, resolveBalanceMode, type CrossbarExitItem } from "./flows-workbench-model";
import { exitName, flowBalanceLabel, laneIncoming, type FlowDirectoryContext } from "./flow-directory-model";
import { FlowPage, type OpenView } from "./FlowStack";

function Reading({ route, family }: { route: CrossbarExitItem["ipv4Route"]; family: "ipv4" | "ipv6" }) {
  const { t } = useTranslation();
  const observed = route.state === "observed";
  return <div data-family={family} data-route-state={route.state} className="text-xs leading-5">
    <span className="text-muted md:hidden">{t(`networkFlows.detail.${family}`)} · </span>
    {t(`networkFlows.detail.route.${observed && route.isDefault ? "defaultObserved" : route.state}`)}
    {observed && <div className={cn("text-muted", route.health === "unhealthy" && "text-danger")}>
      {t(route.health === "unhealthy" ? "networkFlows.detail.route.unhealthy" : route.health === "healthy" ? "networkFlows.ui.healthy" : "networkFlows.ui.unprobed")}
    </div>}
  </div>;
}

const tracks = "grid items-center gap-3 px-3 md:grid-cols-[1.6fr_1fr_1fr_1.2fr]";

export function FlowExitRoutes({ id, context, push, filter }: {
  id?: number; context: FlowDirectoryContext; push: OpenView; filter: (key: string) => void;
}) {
  const { t } = useTranslation();
  const lanes = context.lanes.filter((lane) => lane.flowId === id);
  const lane = lanes.length === 1 ? lanes[0] : undefined;
  const unread = context.dnsRead !== "ready";
  const incoming = lane ? laneIncoming(lane, context.graph, !unread) : [];
  const origins = [...new Set(incoming.map(({ sourceFlowId }) => sourceFlowId))];
  const mode = resolveBalanceMode(lane?.flow ?? null);
  const allocations = computeExitAllocations(lane?.targets ?? null, mode, context.exits);
  const total = allocations.reduce((sum, a) => sum + a.weight, 0);
  const exits = id === undefined ? [...context.exits.values()] : id === 0 ? context.defaultExits
    : allocations.flatMap((item) => context.exits.get(item.exitKey) ?? []);
  return <FlowPage title={id === undefined ? t("networkFlows.detail.exitManagement") : `${context.references.get(id) ?? `#${id}`} · ${t("networkFlows.ui.exit")}`}
    footer={lane && !!id && <Button onClick={() => push({ view: "config", flow: lane.flow, id })}>{t(lane.flow ? "networkFlows.lanes.editFlow" : "networkFlows.ui.adopt")}</Button>}>
    <div className="space-y-4">
      {id === 0 && <p className="text-sm text-muted">
        <GuideHoverCard topic="defaultFlowZero" facts={[]}>
          {t("networkFlows.ui.defaultHint")}
        </GuideHoverCard>
      </p>}
      {lane?.state === "disabled" && <p>{t("networkFlows.detail.disabled")}</p>}
      {allocations.length > 1 && <div className="flex flex-wrap items-center justify-between gap-2 text-sm font-medium">
        <GuideHoverCard
          topic="flowExitBalance"
          facts={[
            { label: t("networkFlows.flowModal.balanceMode"), value: flowBalanceLabel(mode, t) },
            { label: t("networkFlows.ui.exit"), value: allocations.length },
          ]}
        >
          {flowBalanceLabel(mode, t)}
        </GuideHoverCard>
        {mode === "failover" && <span className="text-xs text-muted">{t("networkFlows.lanes.failoverHint")}</span>}
      </div>}
      {!exits.length ? <p className="text-sm text-muted">{lanes.length > 1 ? t("networkFlows.inspector.selectDuplicate", { id }) :
        t(lane?.state === "blocked" ? "networkFlows.ui.blocked" : !context.routingRead ? "networkFlows.ui.unread" : id === undefined ? "networkFlows.crossbar.empty" : id === 0 ? "networkFlows.ui.noDefault" : "networkFlows.inspector.unconfigured")}</p> :
        <div className="divide-y divide-hairline rounded-card border border-hairline">
          <div className={cn(tracks, "hidden bg-surface-subtle py-3 text-xs text-muted md:grid")}>
            <span>{t("networkFlows.ui.exit")}</span><span>{t("networkFlows.detail.ipv4")}</span><span>{t("networkFlows.detail.ipv6")}</span>
            <span>
              <GuideHoverCard
                topic="cakeEgressShaper"
                facts={[
                  { label: t("networkFlows.ui.exit"), value: exits.filter((item) => item.kind === "interface").length },
                ]}
              >
                {t("networkFlows.ui.cake")}
              </GuideHoverCard>
            </span>
          </div>
          {exits.map((exit, index) => {
            const allocation = allocations[index];
            return <div key={`${exit.exitKey}-${index}`} className={cn(tracks, "grid-cols-2 py-4")}>
              <div className="space-y-1 max-md:col-span-2">
                <div className="flex items-center gap-1.5 font-mono text-base font-semibold"><ExitIcon kind={exit.kind} />{exitName(exit)}</div>
                <div className="text-xs text-muted">{exit.label !== exitName(exit) ? exit.label : t(exit.kind === "netns" ? "networkFlows.crossbar.netnsKind" : "networkFlows.crossbar.wanKind")}</div>
                {allocation && <div className="flex items-center gap-2 text-xs tabular-nums">
                  {mode !== "failover" && <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-hairline">
                    <div className="h-full rounded-full bg-accent" style={{ width: `${total ? allocation.weight / total * 100 : 0}%` }} />
                  </div>}
                  {t(mode === "failover" ? "networkFlows.detail.exitPriority" : "networkFlows.inspector.exitWeight", { rank: allocation.weight, weight: allocation.weight })}
                  {allocation.excluded && t("networkFlows.ui.excluded")}
                </div>}
                {id === undefined && <Button size="xs" variant="subtle" onClick={() => filter(exit.exitKey)}>{t("networkFlows.filters.exit")}</Button>}
              </div>
              <Reading family="ipv4" route={exit.ipv4Route} /><Reading family="ipv6" route={exit.ipv6Route} />
              <div className="space-y-1 text-xs text-muted max-md:col-span-2">
                {exit.kind === "interface" ? <>
                  <div>{!context.shapersRead ? t("networkFlows.ui.unread") : exit.shaper?.enable ? formatKbpsRate(exit.shaper.egress_kbps) : t("networkFlows.ui.cakeOff")}</div>
                  <Button size="xs" disabled={!context.shapersRead} onClick={() => push({ view: "cake", exitKey: exit.exitKey })}>{t("networkFlows.crossbar.shaperConfigure")}</Button>
                </> : t("networkFlows.crossbar.netnsNoShaper")}
              </div>
            </div>;
          })}
        </div>}
      {lane && (unread || incoming.length > 0) && <section className="flex flex-wrap items-center justify-between gap-3 border-t border-hairline pt-4">
        <div className="min-w-0 flex-1 space-y-1">
          <h3 className="text-sm font-medium">{t("networkFlows.ui.exitRedirects")}</h3>
          {origins.length > 0 && <p className="text-xs text-muted">
            {origins.slice(0, 3).map((source) => context.references.get(source) ?? `#${source}`).join(t("networkFlows.ui.separator"))}
            {origins.length > 3 && ` +${origins.length - 3}`}
          </p>}
          {unread && <p className="text-xs text-warn">{t("networkFlows.ui.incomplete")}</p>}
        </div>
        <Button size="sm" data-action="inspect-exit-redirects"
          onClick={() => push({ view: "rules", scope: { id: lane.flowId, tab: "priority", incoming: true } })}>
          {t("networkFlows.ui.related")}
        </Button>
      </section>}
    </div>
  </FlowPage>;
}
