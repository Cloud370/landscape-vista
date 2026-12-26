import type { ComponentProps, Ref } from "react";
import { ArrowDownLeft, ArrowUpRight, Box, Cable, Pencil, Plus, Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { LedgerFrame } from "@/components/ui/ledger-frame";
import { RowActionMenu } from "@/components/ui/row-action-menu";
import { Switch } from "@/components/ui/switch";
import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { FlowExitRoutes } from "./FlowExitRoutes";
import {
  colorForFlowLane, flowMatchLabel, type FlowLane, type FlowRuleConfig, type FlowsContextIndex,
} from "./flows-workbench-model";
import {
  flowBalanceLabel, flowLaneKey, flowStateLabel, laneExits, laneIncoming, laneOutgoing,
  type FlowDirectoryContext, type FlowLocation, type FlowTab,
} from "./flow-directory-model";

const columns = ["flow", "entry", "exceptions", "redirects", "exits", "actions"] as const;
const wideTracks = "@min-[864px]/flow-ledger:grid-cols-[minmax(0,1.35fr)_minmax(0,1.1fr)_7.25rem_minmax(6.25rem,.65fr)_minmax(0,1.3fr)_6.25rem]";
const wideRedirects = "@min-[864px]/flow-ledger:flex";
const tracks = "min-w-0 items-center gap-x-2 px-3 @min-[640px]/flow-ledger:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_7.25rem_minmax(0,1.25fr)_6.25rem] @min-[896px]/flow-ledger:gap-x-4 @min-[896px]/flow-ledger:px-5";
const countButton = "inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-start rounded-control px-1.5 font-mono text-xs whitespace-nowrap text-accent outline-accent hover:bg-accent-soft focus-visible:outline-2 @min-[640px]/flow-ledger:min-h-7";
const textButton = "flex min-w-0 cursor-pointer items-center gap-1 rounded-control text-left outline-accent hover:text-accent focus-visible:outline-2";

export interface FlowControls {
  busyFlowKeys: ReadonlySet<string>;
  onToggleFlow: (flow: FlowRuleConfig) => void;
  onEditFlow: (flow: FlowRuleConfig) => void;
  onDeleteFlow: (flow: FlowRuleConfig) => void;
  onAdoptFlow: (id: number) => void;
}

export function FlowIdentity({ lane, name }: { lane: FlowLane; name: string }) {
  return (
    <>
      <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: colorForFlowLane(lane.flowId) }} aria-hidden="true" />
      <span className="shrink-0 font-mono text-xs font-medium text-muted">{`#${lane.flowId}`}</span>
      <span className="min-w-0 truncate">{name}</span>
    </>
  );
}

export function FlowEditControl({ lane, controls }: { lane: FlowLane; controls: FlowControls }) {
  const { t } = useTranslation();
  if (!lane.flowId || (!lane.flow && lane.flowId > 255)) return null;
  const label = lane.flow ? t("networkFlows.lanes.editFlow") : t("networkFlows.lanes.adoptOrphan", { id: lane.flowId });
  return (
    <Tooltip content={label}>
      <Button type="button" size="icon-sm" variant="ghost" aria-label={label}
        data-action={lane.flow ? "edit-flow" : "adopt-flow"}
        onClick={() => lane.flow ? controls.onEditFlow(lane.flow) : controls.onAdoptFlow(lane.flowId)}>
        {lane.flow ? <Pencil className="size-3.5" aria-hidden="true" /> : <Plus className="size-3.5" aria-hidden="true" />}
      </Button>
    </Tooltip>
  );
}

export function FlowSwitch({ lane, controls }: { lane: FlowLane; controls: FlowControls }) {
  const { t } = useTranslation();
  const { flow, flowId } = lane;
  if (!flow || flowId === 0) return null;
  const label = t(flow.enable ? "networkFlows.lanes.toggleFlowDisable" : "networkFlows.lanes.toggleFlowEnable");
  return (
    <Tooltip content={label}>
      <Switch size="sm" checked={flow.enable} disabled={controls.busyFlowKeys.has(flowLaneKey(lane))}
        aria-label={label} onCheckedChange={() => controls.onToggleFlow(flow)} />
    </Tooltip>
  );
}

interface FlowLedgerRowProps {
  lane: FlowLane;
  context: FlowDirectoryContext;
  contextIndex: FlowsContextIndex;
  selected: FlowLocation | undefined;
  verdictHit: boolean;
  wide: boolean;
  controls: FlowControls;
  onSelect: (lane: FlowLane, tab: FlowTab, trigger: HTMLElement) => void;
  onFollow: (id: number, from: FlowLocation) => void;
}

function FlowLedgerRow({ lane, context, contextIndex, selected, verdictHit, wide, controls, onSelect, onFollow }: FlowLedgerRowProps) {
  const { t } = useTranslation();
  const { flow, flowId, state } = lane;
  const key = flowLaneKey(lane);
  const active = selected?.laneKey === key;
  const name = (flowId !== 0 && (flow?.name?.trim() || flow?.remark.trim())) || context.names.get(flowId) || `#${flowId}`;
  const dnsReady = context.dnsRead === "ready";
  const incoming = laneIncoming(lane, context.graph, dnsReady).filter((ref) => ref.enabled).length;
  const outgoing = laneOutgoing(lane, dnsReady);
  const entry = lane.matches[0];
  const entryLabel = entry ? flowMatchLabel(entry.mode, contextIndex)
    : t(state === "default" ? "networkFlows.workbench.defaultEntry"
      : incoming ? "networkFlows.detail.redirectedEntry" : "networkFlows.workbench.noEntry");
  const { effective, mode } = laneExits(lane, context.exits, context.defaultExits);
  const exit = effective[0];
  const exitReading = exit && context.exits.get(exit.exitKey);
  const ExitIcon = exit?.kind === "netns" ? Box : Cable;
  const exitFallback = t(state === "default" ? "networkFlows.detail.systemExit" : "networkFlows.workbench.noExits");
  const exitDetail = effective.length > 1
    ? `${flowBalanceLabel(mode, t)} · ${exit?.sharePct != null ? `${exit.sharePct}%` : `+${effective.length - 1}`}`
    : state === "default" && !exit ? t(context.routingRead ? "networkFlows.detail.route.not_observed" : "networkFlows.detail.route.read_failed") : null;
  const anomaly = state !== "configured" && state !== "default";
  const warning = state === "rules_only" || state === "referenced_only";
  const statusLabel = anomaly ? flowStateLabel(lane, context.dnsRead, t) : "";
  const status = anomaly && <Badge size="sm" variant={warning ? "warn" : state === "blocked" ? "danger" : "neutral"} className="min-w-0 max-w-full">
    <span className="truncate">{statusLabel}</span>
  </Badge>;

  const redirectTargets = outgoing.length > 0 && <>
    <ArrowUpRight className="size-3 shrink-0" aria-hidden="true" />
    {outgoing.slice(0, 2).map(({ id, from }) => (
      <Tooltip key={id} content={context.names.get(id) ?? `#${id}`}>
        <button type="button" data-action="highlight-redirect-target" data-target-flow-id={id}
          onClick={() => onFollow(id, { laneKey: key, flowId, ...from })} className={cn(textButton, "font-mono text-accent")}>
          {`#${id}`}
        </button>
      </Tooltip>
    ))}
    {outgoing.length > 2 && <Tooltip content={t("networkFlows.inspector.moreTargets", { count: outgoing.length - 2 })}>
      <button type="button" className={textButton} onClick={(event) => onSelect(lane, "source", event.currentTarget)}>{`+${outgoing.length - 2}`}</button>
    </Tooltip>}
  </>;

  return (
    <article data-slot="flow-ledger-row" data-ledger-row="" data-flow-id={flowId} data-flow-key={key} data-lane-state={state}
      data-selected={active || undefined} data-verdict-hit={verdictHit || undefined}
      className={cn("grid h-[84px] grid-cols-[minmax(0,1fr)_auto] gap-y-0.5 py-0.5 @min-[640px]/flow-ledger:h-[56px] @min-[640px]/flow-ledger:py-0", tracks, wide && wideTracks,
        active ? "bg-accent-soft/70" : verdictHit ? "bg-accent-soft/45" : "hover:bg-surface-subtle/45")}>
      <div className="flex min-w-0 items-center gap-1.5">
        <Tooltip content={name}>
          <button type="button" data-action="inspect-flow" aria-expanded={active}
            onClick={(event) => onSelect(lane, "source", event.currentTarget)}
            className={cn(textButton, "min-h-8 gap-1.5 text-sm font-semibold text-ink")}>
            <FlowIdentity lane={lane} name={name} />
          </button>
        </Tooltip>
        {status && <Tooltip content={statusLabel}>
          <span className="flex min-w-0 max-w-[47%] shrink-0">{status}</span>
        </Tooltip>}
      </div>
      <div className="hidden min-w-0 @min-[640px]/flow-ledger:grid @min-[640px]/flow-ledger:gap-0.5">
        <Tooltip content={entryLabel}>
          <button type="button" onClick={(event) => onSelect(lane, "source", event.currentTarget)}
            className={cn(textButton, "text-xs text-ink")}>
            <span className="truncate">{entryLabel}</span>
            {lane.matches.length > 1 && <span className="shrink-0 font-mono text-[10px] text-hint">{`+${lane.matches.length - 1}`}</span>}
          </button>
        </Tooltip>
        {incoming > 0 && (
          <button type="button" data-action="inspect-incoming" onClick={(event) => onSelect(lane, "source", event.currentTarget)}
            className={cn(textButton, "justify-self-start text-[11px] leading-none text-accent")}>
            <ArrowDownLeft className="size-3 shrink-0" aria-hidden="true" />{t("networkFlows.inspector.incoming", { count: incoming })}
          </button>
        )}
      </div>
      <div className="col-start-1 row-start-2 flex min-w-0 flex-col items-start @min-[640px]/flow-ledger:col-start-auto @min-[640px]/flow-ledger:row-start-auto">
        <div className="grid min-w-0 max-w-full grid-cols-[3.75rem_3.25rem] items-center">
          <button type="button" data-action="inspect-dns" className={cn(countButton, !dnsReady && "text-warn")}
            aria-pressed={active && selected.tab === "dns"} onClick={(event) => onSelect(lane, "dns", event.currentTarget)}>
            <span className="truncate">{dnsReady ? t("networkFlows.inspector.dnsCount", { count: lane.dnsRules.length }) : t("networkFlows.inspector.dnsUnknown")}</span>
          </button>
          <button type="button" data-action="inspect-destination" className={countButton}
            aria-pressed={active && selected.tab === "destination"} onClick={(event) => onSelect(lane, "destination", event.currentTarget)}>
            <span className="truncate">{t("networkFlows.inspector.ipCount", { count: lane.destinations.length })}</span>
          </button>
        </div>
        {redirectTargets && <div className={cn("hidden items-center gap-1 px-1.5 text-[11px] leading-none text-muted @min-[640px]/flow-ledger:flex",
          wide && "@min-[864px]/flow-ledger:hidden")}>{redirectTargets}</div>}
      </div>
      <div className={cn("hidden min-w-0 items-center gap-1 pr-1 text-[11px] text-muted", wide && wideRedirects)}>{redirectTargets}</div>
      <div className="col-start-2 row-start-2 grid min-w-0 max-w-40 justify-self-end @min-[640px]/flow-ledger:col-start-auto @min-[640px]/flow-ledger:row-start-auto @min-[640px]/flow-ledger:w-full @min-[640px]/flow-ledger:max-w-none @min-[640px]/flow-ledger:justify-self-auto">
        <button type="button" data-action="inspect-exit" aria-label={exit?.label ?? exitFallback}
          onClick={(event) => onSelect(lane, "exit", event.currentTarget)} className={cn(textButton, "min-h-5 justify-end @min-[640px]/flow-ledger:min-h-9")}>
          {exit && <ExitIcon className="size-3.5 shrink-0 text-muted" aria-hidden="true" />}
          <span className="grid min-w-0 flex-1">
            <span className="truncate text-xs font-medium text-ink">{exit?.label ?? exitFallback}</span>
            {exitDetail && <span className="hidden truncate text-[10px] leading-tight text-muted @min-[640px]/flow-ledger:block">{exitDetail}</span>}
          </span>
          {exitReading && <FlowExitRoutes compact exit={exitReading} />}
        </button>
        <button type="button" onClick={(event) => onSelect(lane, "source", event.currentTarget)}
          className={cn(textButton, "min-h-5 justify-end text-[11px] text-muted @min-[640px]/flow-ledger:hidden")}>
          <ArrowDownLeft className="size-3 shrink-0" aria-hidden="true" />
          <span className="truncate">{entryLabel}</span>
        </button>
      </div>
      <div data-ledger-actions="" className="col-start-2 row-start-1 flex items-center justify-end gap-1 @min-[640px]/flow-ledger:col-start-auto @min-[640px]/flow-ledger:row-start-auto">
        {flowId === 0 && <span className="text-[11px] text-hint">{t("networkFlows.inspector.systemDefault")}</span>}
        <FlowSwitch lane={lane} controls={controls} />
        <FlowEditControl lane={lane} controls={controls} />
        {flow && flowId !== 0 && <RowActionMenu label={t("networkFlows.lanes.flowActions")} items={[
          { id: "delete", label: t("networkFlows.lanes.deleteFlow"), icon: Trash2, tone: "danger",
            disabled: controls.busyFlowKeys.has(key), onSelect: () => controls.onDeleteFlow(flow) },
        ]} />}
      </div>
    </article>
  );
}

interface FlowDirectoryProps extends Omit<FlowLedgerRowProps, "lane" | "verdictHit"> {
  lanes: readonly FlowLane[];
  ledgerRef: Ref<HTMLDivElement>;
  verdictIds?: ReadonlySet<number>;
  empty: ComponentProps<typeof LedgerFrame>["state"];
}

export function FlowDirectory({ lanes, ledgerRef, verdictIds, empty, wide, ...rowProps }: FlowDirectoryProps) {
  const { t } = useTranslation();
  return (
    <div ref={ledgerRef} data-slot="flows-workbench" className="@container/flow-ledger min-w-0">
      <LedgerFrame label={t("networkFlows.lanes.sectionTitle")} state={empty} rowSizing="fixed"
        headerClassName={cn("hidden @min-[640px]/flow-ledger:grid", tracks, wide && wideTracks)}
        header={columns.map((column) => <span key={column} data-ledger-actions={column === "actions" || undefined}
          className={column === "redirects" ? cn("hidden", wide && "@min-[864px]/flow-ledger:block") : undefined}>
          {t(`networkFlows.workbench.columns.${column}`)}
        </span>)}>
        {lanes.map((lane) => <FlowLedgerRow key={flowLaneKey(lane)} lane={lane} wide={wide} {...rowProps}
          verdictHit={Boolean(verdictIds?.has(lane.flowId))} />)}
      </LedgerFrame>
    </div>
  );
}
