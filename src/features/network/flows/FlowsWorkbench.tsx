import { lazy, Suspense, useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Network, Plus, Radar, RotateCcw, Search, SlidersHorizontal } from "lucide-react";
import { useSearchParams } from "react-router";
import { WorkspaceFrame } from "@/components/layout/WorkspaceFrame";
import { GuideNavigation } from "@/components/ui/guide-navigation";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { FlowStack, FlowPage, useFlowStack, type FlowView } from "./FlowStack";
import { FlowRulebook } from "./FlowRulebook";
import { FlowExitRoutes } from "./FlowExitRoutes";
import { VerdictProbeBar } from "./VerdictProbeBar";
import { LedgerFrame } from "@/components/ui/ledger-frame";
import { RefreshButton } from "@/components/ui/refresh-button";
import { RowActionMenu } from "@/components/ui/row-action-menu";
import { ActiveFilterBar } from "@/components/ui/data-view/active-filters";
import { WorkbenchPopover } from "@/components/ui/workbench-popover";
import { WorkspaceLoading } from "@/components/layout/WorkspaceLoading";
import type { ActiveCondition } from "@/lib/domain/collection";
import { WorkbenchBar, WorkbenchViewTabs } from "@/components/ui/workbench-bar";
import { useTranslation } from "react-i18next";
import { ipMatchesPrefix } from "@/lib/domain/policy";
import { fetchFlowDeleteCounts } from "@/lib/api/flows";
import { useMediaQuery } from "@/lib/hooks/useMediaQuery";
import { useSearchShortcut } from "@/lib/hooks/useSearchShortcut";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { SelectMenu } from "@/components/ui/select-menu";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { useGlobalTerminal } from "@/features/terminal/GlobalTerminalProvider";
import { FlowDirectory } from "./FlowDirectory";
import { saveDnsRule } from "@/lib/api/dns";
import { useDnsRuleActions, useRuleWrites } from "../dns/useDnsRules";
import { routeReferences, type RouteRule, type RuleStatus } from "./flow-directory-model";
import {
  buildExitCrossbar,
  buildRedirectGraph,
  flowMatchLabel,
  laneMatchesExitFilter,
  resolveFlowExitScope,
  type DstIpRuleConfig,
  type FlowRuleConfig,
  type FlowMarkActionKind,
} from "./flows-workbench-model";
import {
  deleteDstIpRule,
  deleteFlowRule,
  resetRouteCache,
  saveDstIpRuleConfig,
  saveFlowRuleConfig,
  useFlowsData,
} from "./useFlowsData";

const FlowRuleModal = lazy(() => import("./FlowRuleModal").then(({ FlowRuleModal }) => ({ default: FlowRuleModal })));
const DstIpRuleModal = lazy(() => import("./DstIpRuleModal").then(({ DstIpRuleModal }) => ({ default: DstIpRuleModal })));
const FlowDnsEditor = lazy(() => import("./FlowDnsEditor").then(({ FlowDnsEditor }) => ({ default: FlowDnsEditor })));
const CakeShaperModal = lazy(() => import("./CakeShaperModal").then(({ CakeShaperModal }) => ({ default: CakeShaperModal })));

export function FlowsWorkbench() {
  const { t } = useTranslation();
  const compact = useMediaQuery("(max-width: 639px)");
  const narrow = useMediaQuery("(max-width: 1200px)");
  const { notify } = useToast();
  const { maximized, rightDocked } = useGlobalTerminal();
  const mobilePanel = !useMediaQuery("(min-width: 64rem)", false);
  const workspaceRef = useRef<HTMLDivElement>(null);
  const availableHeight = useRef<HTMLDivElement>(null);
  const [shortWorkspace, setShortWorkspace] = useState(false);
  const [narrowWorkspace, setNarrowWorkspace] = useState(false);

  const {
    bundle,
    policyUpdatedAt,
    isPolicyFetching,
    flowsStale,
    dnsStale,
    isLoading,
    isError,
    dnsRead,
    dnsStatusUnavailable,
    retryDns,
    refetch,
    devices,
    enrolledDevices,
    contextIndex,
  } = useFlowsData();

  const [params, setParams] = useSearchParams();
  const navigation = useFlowStack();
  const { open, push, back, close, stack, isTop } = navigation;
  const root = stack[0];
  const selectedId = root?.view === "rules" ? root.scope.id : root?.view === "config" ? root.flow?.flow_id ?? root.id
    : root && "id" in root ? root.id : undefined;
  const shortLabels = compact || (narrow && !!root);
  const guide = params.get("guide");
  const flowGuide = guide === "flowSwimlanes" || guide === "flowRedirect" || guide === "cakeEgressShaper"
    || guide === "routeCache" || guide === "defaultFlowZero" || guide === "flowExitBalance"
    || guide === "flowEntryMatch" || guide === "flowVerdictTest" || guide === "dstIpRouteRules";
  const workspaceReady = !!bundle && dnsRead !== "loading";
  useLayoutEffect(() => {
    const workspace = workspaceRef.current;
    if (!rightDocked || !workspaceReady || !workspace) return;
    const measure = () => {
      const scrollbar = window.innerWidth - document.documentElement.clientWidth;
      setNarrowWorkspace(workspace.clientWidth + scrollbar < 920);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(workspace);
    return () => observer.disconnect();
  }, [rightDocked, workspaceReady]);
  useLayoutEffect(() => {
    const height = availableHeight.current;
    if (!workspaceReady || !height) return;
    const measure = () => setShortWorkspace(height.clientHeight < 320);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(height);
    return () => observer.disconnect();
  }, [workspaceReady]);
  const sheet = mobilePanel || shortWorkspace || (rightDocked && narrowWorkspace);
  const [view, setView] = useState<"routes" | "redirects">("routes");
  const [verdictIds, setVerdictIds] = useState<ReadonlySet<number>>();
  const [revision, setRevision] = useState(0);
  const [confirmReset, setConfirmReset] = useState(false);
  const [ruleStatus, setRuleStatus] = useState<RuleStatus>("");
  const searchRef = useRef<HTMLInputElement>(null);
  const [search, setSearch] = useState("");
  const [deviceFilter, setDeviceFilter] = useState("");
  const [actionFilter, setActionFilter] = useState("");
  useSearchShortcut(searchRef, Boolean(bundle));
  const writes = useRuleWrites();
  const { busyKeys, runWrite } = writes;
  const resettingCache = busyKeys.has("route-cache");
  const policyChanged = () => setRevision((value) => value + 1);
  const dnsActions = useDnsRuleActions(writes, policyChanged);
  const [deletion, setDeletion] = useState<{ page: FlowView; flow: FlowRuleConfig; dns: number; destinations: number }>();
  const [ruleToDelete, setRuleToDelete] = useState<RouteRule | null>(null);
  const crossbarExits = useMemo(
    () => (bundle ? buildExitCrossbar(bundle, contextIndex) : []),
    [bundle, contextIndex],
  );

  const crossbarByKey = useMemo(
    () => new Map(crossbarExits.map((exit) => [exit.exitKey, exit])),
    [crossbarExits],
  );

  const defaultExits = useMemo(
    () => crossbarExits.filter((exit) => exit.isDefaultRoute),
    [crossbarExits],
  );

  const redirectGraph = useMemo(
    () => buildRedirectGraph(bundle?.lanes ?? []),
    [bundle?.lanes],
  );

  const effectiveSelectedExitKey = resolveFlowExitScope(params.get("exit"), crossbarExits);
  const setSelectedExitKey = useCallback((exitKey: string | null) => {
    setParams((current) => {
      const next = new URLSearchParams(current);
      if (exitKey) next.set("exit", exitKey);
      else next.delete("exit");
      return next;
    }, { replace: true, preventScrollReset: true });
  }, [setParams]);

  const flowNames = useMemo(() => new Map(bundle?.lanes.map((lane) => [lane.flowId, lane.flowId === 0
    ? t("networkFlows.lanes.defaultFlowName")
    : lane.flow?.name?.trim() || lane.flow?.remark.trim()
      || t(lane.flow ? "networkFlows.workbench.unnamedFlow" : "networkFlows.inspector.unconfigured"),
  ])), [bundle?.lanes, t]);
  const references = useMemo(() => routeReferences(bundle?.lanes ?? [], flowNames), [bundle?.lanes, flowNames]);
  const actions = [
    ["keep_going", t("networkFlows.lanes.markKeepGoing")],
    ["direct", t("networkFlows.lanes.markDirect")],
    ["redirect", t("networkFlows.lanes.redirectAction")],
    ["drop", t("networkFlows.lanes.markDrop")],
  ] as const satisfies readonly (readonly [FlowMarkActionKind, string])[];

  const visibleLanes = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    const device = devices.find(({ id }) => id === deviceFilter);
    return (bundle?.lanes ?? []).filter((lane) => {
      if (!laneMatchesExitFilter(lane, effectiveSelectedExitKey, crossbarByKey)) return false;
      if ((actionFilter || ruleStatus) && ![...lane.destinations, ...lane.dnsRules].some((rule) =>
        (!actionFilter || rule.mark.action.t === actionFilter)
        && (!ruleStatus || rule.enable === (ruleStatus === "enabled")))) return false;
      if (device && !lane.matches.some(({ mode }) => {
        if (mode.t === "device") return mode.device_id === device.deviceId;
        if (mode.t === "mac") return mode.mac_addr.toLowerCase() === device.mac?.toLowerCase();
        const ip = mode.ip.includes(":") ? device.ipv6 : device.ipv4;
        return ip !== null && ipMatchesPrefix(ip, mode.ip, mode.prefix_len);
      })) return false;
      return !query || [
        flowNames.get(lane.flowId), `#${lane.flowId}`, lane.flow?.remark,
        ...lane.matches.map(({ mode }) => flowMatchLabel(mode, contextIndex)),
        ...lane.destinations.flatMap((rule) => [
          rule.remark,
          ...rule.source.map((source) => source.t === "geo_key" ? source.key : source.t === "config" ? source.ip : String(source.start_port)),
        ]),
        ...lane.dnsRules.flatMap((rule) => [rule.name, ...rule.source.map((source) => source.t === "geo_key" ? source.key : source.value)]),
        ...[...crossbarByKey.values()].filter((exit) =>
          laneMatchesExitFilter(lane, exit.exitKey, crossbarByKey)).flatMap((exit) => [exit.label, exit.ifaceName]),
      ].some((value) => value?.toLocaleLowerCase().includes(query));
    });
  }, [bundle?.lanes, effectiveSelectedExitKey, crossbarByKey, search, actionFilter, deviceFilter, devices, flowNames, contextIndex, ruleStatus]);

  const clearFilters = () => {
    setSelectedExitKey(null);
    setDeviceFilter("");
    setActionFilter("");
    setRuleStatus("");
  };

  const handleReload = useCallback(async () => {
    await refetch();
  }, [refetch]);

  function handleResetCache() {
    return runWrite("route-cache", async () => {
      const result = await resetRouteCache();
      if (result.kind === "success") {
        policyChanged();
        notify(t("networkFlows.actions.resetCacheToast"), "success");
      } else {
        notify(t("networkFlows.actions.resetCacheFailed"), "error");
      }
    });
  }

  function handleToggleFlow(flow: FlowRuleConfig, undo = false) {
    return runWrite(flow.id ?? `flow-${flow.flow_id}`, async () => {
      const enable = !flow.enable;
      const result = await saveFlowRuleConfig(flow, { ...flow, enable });
      if (result.kind !== "success") {
        notify(t("networkFlows.lanes.toggleFailed"), "error");
        return;
      }
      policyChanged();
      const name = flow.name?.trim() || flow.remark.trim() || `#${flow.flow_id}`;
      notify(t(enable ? "networkFlows.lanes.flowEnabledToast" : "networkFlows.lanes.flowDisabledToast", { name }),
        "success", undo ? undefined : { label: t("common.undo"), onSelect: () => void handleToggleFlow(result.data, true) });
    });
  }

  function requestDeleteFlow(flow: FlowRuleConfig, page: FlowView) {
    return runWrite(flow.id ?? `flow-${flow.flow_id}`, async () => {
      try {
        const result = await fetchFlowDeleteCounts(flow.flow_id);
        if (isTop(page)) setDeletion({ page, flow, ...result });
      } catch {
        notify(t("networkFlows.lanes.deleteCountsError"), "error");
      }
    });
  }

  async function handleDeleteFlow(flow: FlowRuleConfig, page: FlowView) {
    if (!flow.id) return;
    return runWrite(flow.id, async () => {
      const result = await deleteFlowRule(flow.id!);
      if (result.kind === "success") {
        const name = flow.name?.trim() || flow.remark.trim() || `#${flow.flow_id}`;
        policyChanged();
        back(page);
        notify(t("networkFlows.lanes.flowDeletedToast", { name }), "success");
      } else {
        notify(t("networkFlows.lanes.deleteFailed"), "error");
      }
    });
  }

  function handleToggleDstRule(rule: DstIpRuleConfig, undo = false) {
    if (!rule.id) return;
    return runWrite(rule.id, async () => {
      const enable = !rule.enable;
      const result = await saveDstIpRuleConfig(rule, { ...rule, enable });
      if (result.kind !== "success") {
        notify(t("networkFlows.lanes.toggleFailed"), "error");
        return;
      }
      policyChanged();
      notify(t(enable ? "networkFlows.lanes.ruleEnabledToast" : "networkFlows.lanes.ruleDisabledToast", { index: rule.index }),
        "success", undo ? undefined : { label: t("common.undo"), onSelect: () => void handleToggleDstRule(result.data, true) });
    });
  }

  async function handleDeleteDstRule(rule: DstIpRuleConfig) {
    const id = rule.id;
    if (!id) return;
    return runWrite(id, async () => {
      const result = await deleteDstIpRule(id);
      if (result.kind === "success") {
        policyChanged();
        notify(t("networkFlows.lanes.ruleDeletedToast", { index: rule.index }), "success");
      } else {
        notify(t("networkFlows.lanes.deleteFailed"), "error");
      }
    });
  }

  if ((!bundle && isLoading) || (bundle && dnsRead === "loading")) return <WorkspaceLoading />;

  if (!bundle) {
    return (
      <WorkspaceFrame>
        <LedgerFrame label={t("networkFlows.title")} state={{
          kind: isError ? "error" : "unavailable",
          message: t(isError ? "networkFlows.loadErrorDesc" : "networkFlows.loading"),
          action: isError ? <Button type="button" size="sm" onClick={() => void refetch()}>{t("common.retry")}</Button> : undefined,
        }} />
      </WorkspaceFrame>
    );
  }

  const context = {
    lanes: bundle.lanes, names: flowNames, references, graph: redirectGraph, dnsRead, dnsStatusUnavailable,
    exits: crossbarByKey, defaultExits, routingRead: bundle.routing !== null, shapersRead: bundle.shapers !== null,
  };
  const selectedDevice = devices.find((device) => device.id === deviceFilter);
  const exitOptions = [
    ...(effectiveSelectedExitKey && !crossbarByKey.has(effectiveSelectedExitKey)
      ? [{ value: effectiveSelectedExitKey, label: effectiveSelectedExitKey }] : []),
    ...crossbarExits.map((exit) => ({ value: exit.exitKey, label: exit.label })),
  ];
  const activeConditions: ActiveCondition[] = [
    { id: "device", label: t("networkFlows.filters.device"), value: deviceFilter, valueLabel: selectedDevice?.name ?? deviceFilter },
    { id: "exit", label: t("networkFlows.filters.exit"), value: effectiveSelectedExitKey ?? "",
      valueLabel: (effectiveSelectedExitKey && crossbarByKey.get(effectiveSelectedExitKey)?.label) || effectiveSelectedExitKey || "" },
    { id: "action", label: t("networkFlows.filters.action"), value: actionFilter,
      valueLabel: actions.find(([value]) => value === actionFilter)?.[1] },
    { id: "ruleStatus", label: t("networkFlows.detail.ruleStatus"), value: ruleStatus,
      valueLabel: ruleStatus ? t(`networkFlows.detail.${ruleStatus}`) : undefined },
  ].filter(({ value }) => value).map((condition) => ({ ...condition, kind: "facet" as const, key: condition.id }));

  const filterFields = (
    <div className="grid gap-2">
      <SelectMenu variant="field" searchable value={deviceFilter} onChange={setDeviceFilter}
        label={t("networkFlows.filters.device")} options={[
          { value: "", label: t("networkFlows.filters.allDevices") },
          ...devices.map((device) => ({ value: device.id, label: device.name, meta: device.ipv4 ?? device.mac ?? undefined })),
        ]} />
      <SelectMenu variant="field" value={effectiveSelectedExitKey ?? ""}
        onChange={(value) => setSelectedExitKey(value || null)}
        label={t("networkFlows.filters.exit")} options={[
          { value: "", label: t("networkFlows.filters.allExits") }, ...exitOptions,
        ]} />
      <SelectMenu variant="field" value={actionFilter} onChange={setActionFilter}
        label={t("networkFlows.filters.action")} options={[
          { value: "", label: t("networkFlows.filters.allActions") },
          ...actions.map(([value, label]) => ({ value, label })),
        ]} />
      <SelectMenu variant="field" value={ruleStatus} onChange={setRuleStatus}
        label={t("networkFlows.detail.ruleStatus")} options={[
          { value: "", label: t("networkFlows.detail.allRuleStatuses") },
          { value: "enabled", label: t("networkFlows.detail.enabled") },
          { value: "disabled", label: t("networkFlows.detail.disabled") },
        ]} />
    </div>
  );

  const flowSearch = (
    <Input size="sm" ref={searchRef} type="search" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={search} onChange={(event) => setSearch(event.target.value)}
        placeholder={t("networkFlows.filters.searchPlaceholder")} aria-label={t("networkFlows.filters.search")}
        trailing={<kbd className="hidden text-xs text-hint md:block">/</kbd>} leading={<Search className="size-3.5 shrink-0" aria-hidden="true" />} />
  );

  function saved(origin: FlowView) {
    policyChanged();
    back(origin);
  }
  const onExit = (id: number) => push({ view: "exit", id });
  function renderPage(page: FlowView) {
    const editor = { open: true, onReload: handleReload, onOpenChange: (open: boolean) => { if (!open) back(page); } };
    switch (page.view) {
      case "rules":
        return <FlowRulebook initial={page.scope} context={context} push={push} retry={() => void retryDns()}
          busy={busyKeys} remove={setRuleToDelete}
          toggle={(item) => item.kind === "dns" ? void dnsActions.toggleRule(item.rule) : void handleToggleDstRule(item.rule)} />;
      case "exit":
      case "exits":
        return <FlowExitRoutes context={context} id={page.view === "exit" ? page.id : undefined} push={push}
          filter={(key) => { setSelectedExitKey(key); close(); }} />;
      case "probe":
        return <VerdictProbeBar id={page.id} context={context} devices={devices} push={push}
          policyVersion={`${revision}:${policyUpdatedAt}`} syncing={isPolicyFetching}
          staleCatalog={{ flows: flowsStale, dns: dnsStale || dnsRead !== "ready" }}
          onRetryCatalog={() => void refetch()}
          highlight={setVerdictIds} reset={() => setConfirmReset(true)} />;
      case "cake": {
        const exit = crossbarByKey.get(page.exitKey);
        return exit && <CakeShaperModal {...editor} references={references} exit={exit} />;
      }
      case "config": {
        const flow = page.flow;
        const menuFlow = flow?.id ? context.lanes.find((lane) => lane.flow?.id === flow.id)?.flow ?? flow : flow;
        const key = flow?.id ?? (flow ? `flow-${flow.flow_id}` : "create-flow");
        return <FlowRuleModal {...editor} onSaved={() => saved(page)} flow={flow} initialFlowId={flow ? null : page.id}
          isSaving={(id) => busyKeys.has(id ?? key)}
          save={(...args) => runWrite(args[0]?.id ?? key, () => saveFlowRuleConfig(...args))}
          directoryIncomplete={dnsRead !== "ready" || dnsStatusUnavailable}
          lanes={context.lanes} enrolledDevices={enrolledDevices} crossbarExits={crossbarExits}
          tools={menuFlow && <RowActionMenu label={t("networkFlows.lanes.flowActions")} disabled={busyKeys.has(key)}
            items={[
              { id: "toggle", label: t(menuFlow.enable ? "networkFlows.lanes.toggleFlowDisable" : "networkFlows.lanes.toggleFlowEnable"),
                onSelect: () => { void handleToggleFlow(menuFlow); back(page); } },
              { id: "delete", tone: "danger", label: t("networkFlows.lanes.deleteFlow"), onSelect: () => void requestDeleteFlow(menuFlow, page) },
            ]} />} />;
      }
      case "dns": {
        const key = page.rule?.id ?? "create-dns";
        return <FlowDnsEditor {...page} names={references} onClose={() => back(page)} onExit={onExit} onSaved={() => saved(page)}
          isSaving={(id) => busyKeys.has(id ?? key)} saveRule={(...args) => runWrite(args[0]?.id ?? key, () => saveDnsRule(...args))} />;
      }
      case "destination": {
        const key = page.rule?.id ?? "create-destination";
        return <DstIpRuleModal {...editor} references={references} rule={page.rule ?? null} defaultFlowId={page.id} target={page.target}
          lanes={context.lanes} onExit={onExit} onSaved={() => saved(page)}
          isSaving={(id) => busyKeys.has(id ?? key)} save={(...args) => runWrite(args[0]?.id ?? key, () => saveDstIpRuleConfig(...args))} />;
      }

    }
  }

  return (
    <div ref={workspaceRef} data-flows-open={!!root && !sheet && !maximized} onTransitionEnd={(event) => {
      if (root && event.target === event.currentTarget && event.propertyName === "padding-right") {
        event.currentTarget.querySelector('[data-flow-selected="true"]')?.scrollIntoView({ block: "nearest" });
      }
    }}>
    <div ref={availableHeight} aria-hidden="true" className="pointer-events-none invisible fixed top-0 h-[max(0px,var(--workspace-height))] w-0" />
    <WorkspaceFrame bar={<div className="max-md:[&_button]:min-h-11 max-md:[&_button]:min-w-11">
      {flowGuide &&
        <div className="flex items-center gap-1 px-4 pt-2 text-xs text-muted">
          <GuideHoverCard topic={guide} facts={[]}>
            {t(`guide.${guide}.title`)}
          </GuideHoverCard>
        </div>}
      <WorkbenchBar compact heading={
        <WorkbenchViewTabs label={t("networkFlows.title")} value={view} onChange={setView}
          items={[{ value: "routes", label: t("networkFlows.lanes.sectionTitle") }, { value: "redirects", label: t("networkFlows.ui.redirects") }]} />
      }
        search={flowSearch}
        tools={<>
          <WorkbenchPopover label={t("networkFlows.filters.title")} trigger={{
            "data-action": "open-flow-filters", variant: activeConditions.length ? "subtle" : "secondary",
            children: <><SlidersHorizontal className="size-3.5" aria-hidden="true" /><span className="hidden sm:inline">{t("networkFlows.filters.title")}</span></>,
            "aria-label": t("networkFlows.filters.title"),
          }}>{filterFields}</WorkbenchPopover>
          <Button size="sm" variant="secondary" aria-label={t("networkFlows.workbench.verdictProbe")} onClick={() => open({ view: "probe" })}>
            <Radar className="size-3.5" aria-hidden="true" />{t(shortLabels ? "networkFlows.ui.testShort" : "networkFlows.workbench.verdictProbe")}
          </Button>
          <Button size="sm" variant="secondary" data-action="flush-route-cache" aria-label={t("networkFlows.actions.resetCache")}
            disabled={resettingCache} onClick={() => setConfirmReset(true)}>
            <RotateCcw className="size-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">{t("networkFlows.actions.resetCache")}</span>
          </Button>
        </>}
        actions={<>
          <RefreshButton label={t("networkFlows.refresh")} onRefresh={refetch} />
          <Button size="sm" variant="primary" data-action="create-flow" aria-label={t("networkFlows.actions.newFlow")} onClick={() => open({ view: "config", flow: null })}>
            <Plus className="size-3.5" aria-hidden="true" />{t(shortLabels ? "networkFlows.ui.newShort" : "networkFlows.actions.newFlow")}
          </Button>
          <RowActionMenu toolbar label={t("networkFlows.actions.more")} items={[
            { id: "exits", icon: Network, label: t("networkFlows.detail.exitManagement"), onSelect: () => open({ view: "exits" }) },
          ]} />
        </>} />
        {activeConditions.length > 0 && <div className="border-b border-hairline px-3 py-2 sm:px-5">
          <ActiveFilterBar conditions={activeConditions}
            resultSummary={t("collection.resultCount", { count: visibleLanes.length })}
            clearAllLabel={t("networkFlows.filters.clear")}
            removeLabel={(label) => t("collection.removeCondition", { label })}
            onRemove={(id) => {
              if (id === "device") setDeviceFilter("");
              else if (id === "exit") setSelectedExitKey(null);
              else if (id === "action") setActionFilter("");
              else setRuleStatus("");
            }}
            onClearAll={clearFilters} />
        </div>}

      {(flowsStale || dnsStale || dnsRead !== "ready" || dnsStatusUnavailable) && <div className="flex items-center gap-3 px-4 py-2 text-xs text-warn">
        {t(flowsStale || dnsStale ? "networkFlows.ui.staleCatalog"
          : dnsRead !== "ready" ? "networkFlows.ui.incomplete" : "networkFlows.detail.runtimeUnavailable")}
        <Button size="xs" onClick={() => void (flowsStale || dnsStale ? refetch() : retryDns())}>{t("common.retry")}</Button>
      </div>}
    </div>}>
      <GuideNavigation.Provider value={null}>
      <div data-slot="flows-workbench">
        {visibleLanes.length ? <FlowDirectory lanes={visibleLanes} context={context} contextIndex={contextIndex} push={open} selectedId={selectedId}
          redirects={view === "redirects"} ruleStatus={ruleStatus} verdictIds={verdictIds} /> :
          <p className="p-8 text-center text-sm text-muted">{t("networkFlows.lanes.filteredEmptyDesc")}</p>}
      </div>
      </GuideNavigation.Provider>
      <FlowStack navigation={navigation} sheet={sheet} covered={maximized || (sheet && flowGuide)}>{(page) =>
        <Suspense fallback={<FlowPage title={t("common.loading")}>{t("common.loading")}</FlowPage>}>{renderPage(page)}</Suspense>}
      </FlowStack>
      {deletion && deletion.page === stack.at(-1) && <ConfirmDialog open onOpenChange={(visible) => { if (!visible) setDeletion(undefined); }}
        title={t("networkFlows.lanes.deleteFlowTitle")}
        description={t("networkFlows.lanes.deleteFlowDesc", { total: deletion.dns + deletion.destinations, dns: deletion.dns, destinations: deletion.destinations })}
        confirmLabel={t("networkFlows.lanes.deleteFlowConfirm")} onConfirm={() => void handleDeleteFlow(deletion.flow, deletion.page)}>
        <strong>{`#${deletion.flow.flow_id}  ${flowNames.get(deletion.flow.flow_id)}`}</strong>
        <p className="text-sm">{t(dnsRead === "ready" ? "networkFlows.ui.remaining" : "networkFlows.ui.incomplete",
          { count: redirectGraph.incomingByFlowId.get(deletion.flow.flow_id)?.length ?? 0 })}</p>
        <Button onClick={() => push({ view: "rules", scope: { id: deletion.flow.flow_id, tab: "priority", incoming: true } })}>{t("networkFlows.ui.related")}</Button>
      </ConfirmDialog>}
      <ConfirmDialog open={confirmReset} onOpenChange={setConfirmReset}
        title={t("networkFlows.actions.resetCacheTitle")} description={t("networkFlows.actions.resetCacheDesc")}
        confirmLabel={t("networkFlows.actions.resetCacheConfirm")} onConfirm={() => void handleResetCache()} />

      <ConfirmDialog open={ruleToDelete !== null} onOpenChange={(open) => { if (!open) setRuleToDelete(null); }}
        title={t(ruleToDelete?.kind === "dns" ? "networkFlows.inspector.deleteDnsTitle" : "networkFlows.lanes.deleteRuleTitle")}
        description={ruleToDelete?.kind === "dns"
          ? t("networkFlows.inspector.deleteDnsDesc", { id: ruleToDelete.rule.flow_id, priority: ruleToDelete.rule.index })
          : t("networkFlows.lanes.deleteRuleDesc", { flowId: ruleToDelete?.rule.flow_id, index: ruleToDelete?.rule.index, name: ruleToDelete?.rule.remark })}
        confirmLabel={t("networkFlows.lanes.deleteRuleConfirm")} onConfirm={() => {
          if (ruleToDelete?.kind === "dns") void dnsActions.deleteRule(ruleToDelete.rule);
          else if (ruleToDelete) void handleDeleteDstRule(ruleToDelete.rule);
        }} />

    </WorkspaceFrame>
    </div>
  );
}
