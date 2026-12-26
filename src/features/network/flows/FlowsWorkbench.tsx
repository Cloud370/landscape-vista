import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Network, Plus, Radar, RefreshCw, RotateCcw, Search, SlidersHorizontal } from "lucide-react";
import { useSearchParams } from "react-router";
import { WorkspaceFrame } from "@/components/layout/WorkspaceFrame";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { LedgerFrame } from "@/components/ui/ledger-frame";
import { RowActionMenu } from "@/components/ui/row-action-menu";
import { ActiveFilterBar } from "@/components/ui/data-view/active-filters";
import { ScopePicker } from "@/components/ui/scope-picker";
import { WorkbenchPopover } from "@/components/ui/workbench-popover";
import { WorkspaceLoading } from "@/components/layout/WorkspaceLoading";
import type { ActiveCondition } from "@/lib/domain/collection";
import { WorkbenchBar, WorkbenchViewTabs } from "@/components/ui/workbench-bar";
import { useTranslation } from "react-i18next";
import { ipAddress, ipMatchesPrefix } from "@/lib/domain/policy";
import { fetchFlowDeleteCounts } from "@/lib/api/flows";
import { useMediaQuery } from "@/lib/hooks/useMediaQuery";
import { useSearchShortcut } from "@/lib/hooks/useSearchShortcut";
import { ResponsiveDrawer } from "@/components/ui/drawer";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { SelectMenu } from "@/components/ui/select-menu";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { ExitCrossbarStrip } from "./ExitCrossbarStrip";
import { FlowDirectory, type FlowControls } from "./FlowDirectory";
import { FlowInspector } from "./FlowInspector";
import { useDnsRuleActions } from "../dns/useDnsRules";
import { flowLaneKey, type FlowDnsRule, type FlowLocation, type FlowTab } from "./flow-directory-model";
import {
  VerdictProbeBar,
  type FlowProbeState,
  type ProbeEntryMode,
  type ProbeProtocolOption,
} from "./VerdictProbeBar";
import {
  buildExitCrossbar,
  buildRedirectGraph,
  flowMatchLabel,
  laneMatchesExitFilter,
  parseDstIpList,
  resolveVerdictHighlight,
  resolveFlowExitScope,
  type CrossbarExitItem,
  type DstIpRuleConfig,
  type FlowMatchRequestInput,
  type FlowMatchResponse,
  type FlowRuleConfig,
  type FlowLane,
  type FlowMarkActionKind,
} from "./flows-workbench-model";
import {
  deleteDstIpRule,
  deleteFlowRule,
  resetRouteCache,
  saveDstIpRuleConfig,
  saveFlowRuleConfig,
  traceFlowEntryMatch,
  traceFlowVerdict,
  useFlowsData,
} from "./useFlowsData";

const FlowRuleModal = lazy(() => import("./FlowRuleModal").then(({ FlowRuleModal }) => ({ default: FlowRuleModal })));
const DstIpRuleModal = lazy(() => import("./DstIpRuleModal").then(({ DstIpRuleModal }) => ({ default: DstIpRuleModal })));
const FlowDnsEditor = lazy(() => import("./FlowDnsEditor").then(({ FlowDnsEditor }) => ({ default: FlowDnsEditor })));
const CakeShaperModal = lazy(() => import("./CakeShaperModal").then(({ CakeShaperModal }) => ({ default: CakeShaperModal })));

const IDLE_PROBE: FlowProbeState = {
  status: "idle",
  entryFlowId: null,
  flowMatch: null,
  verdict: null,
};

const MAC_RE = /^(?:[0-9a-fA-F]{2}[:-]){5}[0-9a-fA-F]{2}$/;

function l4ProtoNumber(proto: ProbeProtocolOption): number | undefined {
  if (proto === "tcp") return 6;
  if (proto === "udp") return 17;
  if (proto === "icmp") return 1;
  return undefined;
}

export function FlowsWorkbench() {
  const { t } = useTranslation();
  const { notify } = useToast();

  const {
    bundle,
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
  const desktopBar = useMediaQuery("(min-width: 768px)");
  const [auxiliary, setAuxiliary] = useState<"probe" | "exits" | null>(null);
  const [workspace, setWorkspace] = useState<HTMLDivElement | null>(null);
  const [workspaceWidth, setWorkspaceWidth] = useState(0);
  const openerRef = useRef<HTMLElement | null>(null);
  const auxiliaryOpener = useRef<HTMLElement | null>(null);
  const showVerdictRules = useRef(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const ledgerRef = useRef<HTMLDivElement>(null);

  const searchRef = useRef<HTMLInputElement>(null);
  const [search, setSearch] = useState("");
  const [deviceFilter, setDeviceFilter] = useState("");
  const [actionFilter, setActionFilter] = useState("");
  useSearchShortcut(searchRef, Boolean(bundle));
  const [deleteRequest, setDeleteRequest] = useState<{
    flow: FlowRuleConfig;
    counts: Awaited<ReturnType<typeof fetchFlowDeleteCounts>>;
  } | null>(null);
  const [locationTrail, setLocationTrail] = useState<FlowLocation[]>([]);
  const selected = locationTrail.at(-1);
  const [ruleStatus, setRuleStatus] = useState("");

  useEffect(() => {
    if (!workspace) return;
    const measure = () => setWorkspaceWidth(workspace.getBoundingClientRect().width);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(workspace);
    return () => observer.disconnect();
  }, [workspace]);

  const restoreFocus = () => {
    const opener = openerRef.current;
    requestAnimationFrame(() => {
      if (opener?.isConnected) opener.focus({ preventScroll: true });
      else searchRef.current?.focus({ preventScroll: true });
    });
  };

  const closeInspector = () => {
    setLocationTrail([]);
    restoreFocus();
  };

  function inspectFlow(lane: FlowLane, tab: FlowTab, trigger: HTMLElement) {
    openerRef.current = trigger;
    setLocationTrail([{ laneKey: flowLaneKey(lane), flowId: lane.flowId, tab }]);
  }

  function locateFlow(flowId: number, from: FlowLocation, target?: { tab: FlowTab; ruleKey: string }) {
    const matches = bundle?.lanes.filter((lane) => lane.flowId === flowId);
    if (!matches?.length) return;
    const currentLane = from.flowId === flowId ? matches.find((lane) => flowLaneKey(lane) === from.laneKey) : null;
    const match = currentLane ?? (matches.length === 1 ? matches[0] : null);
    if (!match) {
      notify(t("networkFlows.inspector.selectDuplicate", { id: flowId }), "info");
      return;
    }
    if (!selected) {
      const row = ledgerRef.current?.querySelector<HTMLElement>(`[data-flow-key="${CSS.escape(from.laneKey)}"]`);
      openerRef.current = row?.querySelector<HTMLElement>('[data-action="inspect-flow"]') ?? null;
    }
    const to = { tab: "source" as FlowTab, ...target, laneKey: flowLaneKey(match), flowId };
    setLocationTrail((previous) => [
      ...(previous.at(-1)?.laneKey === from.laneKey ? previous.slice(0, -1) : []), from, to,
    ]);
  }

  // End-to-end verdict probe state
  const [probeEntryMode, setProbeEntryMode] = useState<ProbeEntryMode>("source");
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>("__custom__");
  const [customSource, setCustomSource] = useState("");
  const [probeFlowId, setProbeFlowId] = useState<number>(0);
  const [dstIpInput, setDstIpInput] = useState("");
  const [dstPortInput, setDstPortInput] = useState("");
  const [probeProtocol, setProbeProtocol] = useState<ProbeProtocolOption>("tcp");
  const [probe, setProbe] = useState<FlowProbeState>(IDLE_PROBE);
  const probeAbortRef = useRef<AbortController | null>(null);

  // Action busy flags
  const [resettingCache, setResettingCache] = useState(false);
  const busyWrites = useRef(new Set<string>());
  const [busyKeys, setBusyKeys] = useState<ReadonlySet<string>>(() => new Set());
  const dnsActions = useDnsRuleActions();
  const [ruleToDelete, setRuleToDelete] = useState<{ kind: "dns"; rule: FlowDnsRule } | { kind: "destination"; rule: DstIpRuleConfig } | null>(null);
  const [dnsModal, setDnsModal] = useState<{ rule: FlowDnsRule | null; flowId: number } | null>(null);

  // Modals
  const [flowModal, setFlowModal] = useState<{
    open: boolean;
    flow: FlowRuleConfig | null;
    initialFlowId: number | null;
  }>({ open: false, flow: null, initialFlowId: null });

  const [dstModal, setDstModal] = useState<{
    open: boolean;
    rule: DstIpRuleConfig | null;
    defaultFlowId: number;
  }>({ open: false, rule: null, defaultFlowId: 0 });

  const [shaperModalExitId, setShaperModalExitId] = useState<string | null>(null);

  useEffect(() => {
    return () => probeAbortRef.current?.abort();
  }, []);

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

  const activeShaperExit = useMemo<CrossbarExitItem | null>(() => {
    if (!shaperModalExitId) return null;
    return crossbarExits.find((exit) => exit.kind === "interface" && exit.id === shaperModalExitId) ?? null;
  }, [crossbarExits, shaperModalExitId]);

  const verdictHighlight = useMemo(() => {
    if (probe.status !== "done" || probe.entryFlowId === null) return null;
    return resolveVerdictHighlight(probe.entryFlowId, probe.verdict, probe.flowMatch);
  }, [probe]);

  function locateVerdict() {
    if (!verdictHighlight || !bundle) return;
    const { entryFlowId, matchedPrioritiesByFlowId, matchedDnsPrioritiesByFlowId } = verdictHighlight;
    const flowId = [entryFlowId, ...verdictHighlight.entryFlowIds].find((id) =>
      matchedPrioritiesByFlowId.has(id) || matchedDnsPrioritiesByFlowId.has(id)) ?? entryFlowId;
    const matches = bundle.lanes.filter((lane) => lane.flowId === flowId);
    if (matches.length !== 1) {
      if (matches.length > 1) notify(t("networkFlows.inspector.selectDuplicate", { id: flowId }), "info");
      return;
    }
    showVerdictRules.current = true;
    const lane = matches[0]!;
    const row = ledgerRef.current?.querySelector<HTMLElement>(`[data-flow-key="${CSS.escape(flowLaneKey(lane))}"]`);
    const trigger = row?.querySelector<HTMLElement>('[data-action="inspect-flow"]');
    if (trigger) {
      const tab = matchedPrioritiesByFlowId.has(flowId) ? "destination" : matchedDnsPrioritiesByFlowId.has(flowId) ? "dns" : "exit";
      row?.scrollIntoView({ block: "nearest" });
      openerRef.current = trigger;
      setLocationTrail([{ laneKey: flowLaneKey(lane), flowId, tab, focusVerdict: true }]);
    }
    setAuxiliary(null);
  }

  const flowNames = useMemo(() => new Map(bundle?.lanes.map((lane) => [lane.flowId, lane.flowId === 0
    ? t("networkFlows.lanes.defaultFlowName")
    : lane.flow?.name?.trim() || lane.flow?.remark.trim()
      || t(lane.flow ? "networkFlows.workbench.unnamedFlow" : "networkFlows.inspector.unconfigured"),
  ])), [bundle?.lanes, t]);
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
      if (verdictHighlight?.highlightedFlowIds.has(lane.flowId)) return true;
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
          laneMatchesExitFilter(lane, exit.exitKey, crossbarByKey)).map((exit) => exit.label),
      ].some((value) => value?.toLocaleLowerCase().includes(query));
    });
  }, [bundle?.lanes, effectiveSelectedExitKey, crossbarByKey, search, actionFilter, deviceFilter, devices, flowNames, contextIndex, verdictHighlight, ruleStatus]);

  const clearFilters = () => {
    setSelectedExitKey(null);
    setDeviceFilter("");
    setActionFilter("");
    setRuleStatus("");
  };

  const handleReload = useCallback(async () => {
    await refetch();
  }, [refetch]);

  const handleResetCache = useCallback(async () => {
    setResettingCache(true);
    setResettingCache(true);
    const result = await resetRouteCache();
    setResettingCache(false);
    if (result.kind === "success") {
      notify(t("networkFlows.actions.resetCacheToast"), "success");
    } else {
      notify(t("networkFlows.actions.resetCacheFailed"), "error");
    }
  }, [notify, t]);

  const handleRunProbe = useCallback(
    async (overrides?: {
      dstIp?: string;
      dstPort?: string;
      protocol?: ProbeProtocolOption;
      flowId?: number;
      entryMode?: ProbeEntryMode;
    }) => {
      probeAbortRef.current?.abort();

      const rawDst = overrides?.dstIp ?? dstIpInput;
      const rawPort = overrides?.dstPort ?? dstPortInput;
      const proto = overrides?.protocol ?? probeProtocol;
      const mode = overrides?.entryMode ?? probeEntryMode;

      const dstIps = parseDstIpList(rawDst);
      if (dstIps.length === 0 || !dstIps.every((ip) => ipAddress.safeParse(ip).success)) {
        setProbe({ status: "invalid_ip", entryFlowId: null, flowMatch: null, verdict: null });
        return;
      }

      let dstPort: number | undefined;
      if (rawPort.trim() !== "") {
        const parsedPort = Number(rawPort.trim());
        if (!Number.isInteger(parsedPort) || parsedPort < 1 || parsedPort > 65535) {
          setProbe({ status: "invalid_port", entryFlowId: null, flowMatch: null, verdict: null });
          return;
        }
        dstPort = parsedPort;
      }

      const controller = new AbortController();
      probeAbortRef.current = controller;
      setProbe({ status: "loading", entryFlowId: null, flowMatch: null, verdict: null });

      try {
        let entryFlowId = overrides?.flowId ?? probeFlowId;
        let flowMatch: FlowMatchResponse | null = null;
        let srcIpv4: string | undefined;
        let srcIpv6: string | undefined;

        if (mode === "source") {
          const matchReq: FlowMatchRequestInput = {};
          if (selectedDeviceId !== "__custom__") {
            const dev = devices.find((d) => d.id === selectedDeviceId);
            if (dev?.ipv4) {
              matchReq.src_ipv4 = dev.ipv4;
              srcIpv4 = dev.ipv4;
            }
            if (dev?.ipv6) {
              matchReq.src_ipv6 = dev.ipv6;
              srcIpv6 = dev.ipv6;
            }
            if (dev?.mac) matchReq.src_mac = dev.mac;
          } else {
            const src = customSource.trim();
            if (src) {
              if (MAC_RE.test(src)) {
                matchReq.src_mac = src;
              } else if (src.includes(":")) {
                matchReq.src_ipv6 = src;
                srcIpv6 = src;
              } else {
                matchReq.src_ipv4 = src;
                srcIpv4 = src;
              }
            }
          }

          if (matchReq.src_ipv4 || matchReq.src_ipv6 || matchReq.src_mac) {
            flowMatch = await traceFlowEntryMatch(matchReq, controller.signal);
            if (controller.signal.aborted) return;
            const wantsV6 = dstIps.every((ip) => ip.includes(":"));
            entryFlowId = wantsV6 ? flowMatch.effective_flow_id_v6 : flowMatch.effective_flow_id_v4;
          } else {
            entryFlowId = 0;
          }
        }

        const groups = [false, true].flatMap((ipv6) => {
          const ips = dstIps.filter((ip) => ip.includes(":") === ipv6);
          if (!ips.length) return [];
          const flowId = flowMatch
            ? (ipv6 ? flowMatch.effective_flow_id_v6 : flowMatch.effective_flow_id_v4)
            : entryFlowId;
          const source = ipv6 ? srcIpv6 : srcIpv4;
          return [{ ipv6, ips, flowId, source }];
        });
        const results = await Promise.all(groups.map(({ ipv6, ips, flowId, source }) =>
          traceFlowVerdict({
            flow_id: flowId,
            dst_ips: ips,
            dst_port: dstPort,
            l4_proto: proto === "icmp" && ipv6 ? 58 : l4ProtoNumber(proto),
            src_ipv4: ipv6 ? undefined : source,
            src_ipv6: ipv6 ? source : undefined,
          }, controller.signal),
        ));
        const verdict = { verdicts: results.flatMap((result) => result.verdicts) };
        if (controller.signal.aborted) return;

        setProbe({
          status: "done",
          entryFlowId,
          flowMatch,
          verdict,
          checkedCache: { ipv4: Boolean(srcIpv4), ipv6: Boolean(srcIpv6) },
        });
      } catch {
        if (controller.signal.aborted) return;
        setProbe({ status: "error", entryFlowId: null, flowMatch: null, verdict: null });
      }
    },
    [
      customSource,
      devices,
      dstIpInput,
      dstPortInput,
      probeEntryMode,
      probeFlowId,
      probeProtocol,
      selectedDeviceId,
    ],
  );

  async function runWrite(key: string, action: () => Promise<void>) {
    if (busyWrites.current.has(key)) return;
    busyWrites.current.add(key);
    setBusyKeys(new Set(busyWrites.current));
    try {
      await action();
    } finally {
      busyWrites.current.delete(key);
      setBusyKeys(new Set(busyWrites.current));
    }
  }

  function handleToggleFlow(flow: FlowRuleConfig, undo = false) {
    return runWrite(flow.id ?? `flow-${flow.flow_id}`, async () => {
      const enable = !flow.enable;
      const result = await saveFlowRuleConfig(flow, { ...flow, enable });
      if (result.kind !== "success") {
        notify(t("networkFlows.lanes.toggleFailed"), "error");
        return;
      }
      const name = flow.name?.trim() || flow.remark.trim() || `#${flow.flow_id}`;
      notify(t(enable ? "networkFlows.lanes.flowEnabledToast" : "networkFlows.lanes.flowDisabledToast", { name }),
        "success", undo ? undefined : { label: t("common.undo"), onSelect: () => void handleToggleFlow(result.data, true) });
    });
  }

  function requestDeleteFlow(flow: FlowRuleConfig) {
    return runWrite(flow.id ?? `flow-${flow.flow_id}`, async () => {
      try {
        setDeleteRequest({ flow, counts: await fetchFlowDeleteCounts(flow.flow_id) });
      } catch {
        notify(t("networkFlows.lanes.deleteCountsError"), "error");
      }
    });
  }

  async function handleDeleteFlow(flow: FlowRuleConfig) {
    if (!flow.id) return;
    return runWrite(flow.id, async () => {
      const result = await deleteFlowRule(flow.id!);
      if (result.kind === "success") {
        const name = flow.name?.trim() || flow.remark.trim() || `#${flow.flow_id}`;
        setLocationTrail((trail) => trail.filter((location) => location.laneKey !== flow.id));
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
        notify(t("networkFlows.lanes.ruleDeletedToast", { index: rule.index }), "success");
      } else {
        notify(t("networkFlows.lanes.deleteFailed"), "error");
      }
    });
  }

  function openAuxiliary(panel: "probe" | "exits", trigger: HTMLElement) {
    auxiliaryOpener.current = trigger;
    setAuxiliary(panel);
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

  const selectedLane = selected && (bundle.lanes.find((lane) => flowLaneKey(lane) === selected.laneKey)
    ?? (selected.laneKey === `flow-${selected.flowId}` ? bundle.lanes.find((lane) => lane.flowId === selected.flowId) : undefined));
  const docked = workspaceWidth >= 1040;
  const context = {
    names: flowNames, graph: redirectGraph, dnsRead, dnsStatusUnavailable,
    exits: crossbarByKey, defaultExits, routingRead: bundle.routing !== null,
  };
  const controls: FlowControls = {
    busyFlowKeys: busyKeys,
    onToggleFlow: (flow) => void handleToggleFlow(flow),
    onEditFlow: (flow) => setFlowModal({ open: true, flow, initialFlowId: null }),
    onDeleteFlow: (flow) => void requestDeleteFlow(flow),
    onAdoptFlow: (flowId) => setFlowModal({ open: true, flow: null, initialFlowId: flowId }),
  };
  const configuredCount = new Set(bundle.lanes.filter((lane) => lane.flowId !== 0 && lane.flow).map(({ flowId }) => flowId)).size;
  const incompleteCount = bundle.lanes.filter((lane) => lane.flowId !== 0 && !lane.flow).length;
  const selectedDevice = devices.find((device) => device.id === deviceFilter);
  const exitOptions = [
    ...(effectiveSelectedExitKey && !crossbarByKey.has(effectiveSelectedExitKey)
      ? [{ value: effectiveSelectedExitKey, label: effectiveSelectedExitKey }] : []),
    ...crossbarExits.map((exit) => ({ value: exit.exitKey, label: exit.label })),
  ];
  const exitScope = <ScopePicker label={t("networkFlows.filters.exit")} value={effectiveSelectedExitKey ?? ""}
    all={{ value: "", label: t("networkFlows.filters.allExits") }} options={exitOptions}
    onChange={(value) => setSelectedExitKey(value || null)} />;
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
      {!desktopBar && <SelectMenu variant="field" value={effectiveSelectedExitKey ?? ""}
        onChange={(value) => setSelectedExitKey(value || null)}
        label={t("networkFlows.filters.exit")} options={[
          { value: "", label: t("networkFlows.filters.allExits") }, ...exitOptions,
        ]} />}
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
    <Input ref={searchRef} type="search" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={search} onChange={(event) => setSearch(event.target.value)}
        placeholder={t("networkFlows.filters.searchPlaceholder")} aria-label={t("networkFlows.filters.search")}
        leading={<Search className="size-3.5 shrink-0" aria-hidden="true" />} />
  );

  const inspector = selected && selectedLane && (
    <FlowInspector lane={selectedLane} location={selected} docked={docked}
    returnFlowId={locationTrail.at(-2)?.flowId} context={context} contextIndex={contextIndex} controls={controls}
    dnsPriorities={verdictHighlight?.matchedDnsPrioritiesByFlowId.get(selected.flowId)}
    ipPriorities={verdictHighlight?.matchedPrioritiesByFlowId.get(selected.flowId)}
    onSelectTab={(tab) => setLocationTrail((trail) => [...trail.slice(0, -1), { ...selected, ruleKey: undefined, focusVerdict: false, tab }])}
    onBack={() => setLocationTrail((trail) => trail.slice(0, -1))} onClose={closeInspector}
    onFollow={locateFlow} onRetryDns={() => void retryDns()} onEditShaper={setShaperModalExitId}
    rules={{
      busyDnsIds: dnsActions.busyRuleIds, busyIpKeys: busyKeys,
      onDnsEdit: (rule) => setDnsModal({ rule, flowId: selected.flowId }),
      onIpEdit: (rule) => setDstModal({ open: true, rule, defaultFlowId: selected.flowId }),
      onDnsToggle: (rule) => void dnsActions.toggleRule(rule),
      onIpToggle: (rule) => void handleToggleDstRule(rule),
      onDnsDelete: (rule) => setRuleToDelete({ kind: "dns", rule }),
      onIpDelete: (rule) => setRuleToDelete({ kind: "destination", rule }),
    }} />
  );

  return (
    <WorkspaceFrame bodyRef={setWorkspace} inspector={docked ? inspector : undefined}
      inspectorLayout={workspaceWidth >= 1280 ? "fluid" : "wide"} bar={
      <>
        <WorkbenchBar compact
          heading={
            <h1 className="text-sm font-semibold text-ink">
              <GuideHoverCard topic="flowSwimlanes" facts={[]}>{t("networkFlows.lanes.sectionTitle")}</GuideHoverCard>
            </h1>
          }
          headingMeta={
            <span data-slot="flow-directory-summary" className="text-xs tabular-nums text-muted">
              {t("networkFlows.detail.directorySummary", { configured: configuredCount, incomplete: incompleteCount })}
            </span>
          }
          scope={desktopBar ? exitScope : undefined}
          search={flowSearch}
          tools={<>
            <WorkbenchPopover label={t("networkFlows.filters.title")} trigger={{
              "data-action": "open-flow-filters",
              variant: activeConditions.length ? "subtle" : "secondary",
              children: <><SlidersHorizontal className="size-3.5" aria-hidden="true" />{t("networkFlows.filters.title")}</>,
            }}>{filterFields}</WorkbenchPopover>
            <Button type="button" size="sm" variant="ghost" aria-expanded={auxiliary === "exits"}
              onClick={(event) => openAuxiliary("exits", event.currentTarget)}>
              <Network className="size-3.5" aria-hidden="true" />{t("networkFlows.detail.exitManagement")}
            </Button>
            <Button type="button" size="sm" variant={verdictHighlight ? "subtle" : "ghost"} aria-expanded={auxiliary === "probe"}
              onClick={(event) => openAuxiliary("probe", event.currentTarget)}>
              <Radar className="size-3.5" aria-hidden="true" />{t("networkFlows.workbench.verdictProbe")}
            </Button>
          </>}
          actions={<>
            <Button type="button" size="sm" variant="primary" data-action="create-flow" onClick={() => setFlowModal({ open: true, flow: null, initialFlowId: null })}>
              <Plus className="size-3.5" aria-hidden="true" />{t("networkFlows.actions.newFlow")}
            </Button>
            <RowActionMenu label={t("networkFlows.actions.more")} items={[
              { id: "refresh-flows", icon: RefreshCw, label: t("networkFlows.refresh"), onSelect: () => void refetch() },
              { id: "reset-route-cache", icon: RotateCcw, label: t("networkFlows.actions.resetCache"),
                disabled: resettingCache, onSelect: () => setConfirmReset(true) },
            ]} />
          </>}
        />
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
      </>
    }>
      <FlowDirectory wide={workspaceWidth >= 1040} lanes={visibleLanes} ledgerRef={ledgerRef} context={context} contextIndex={contextIndex}
        controls={controls} selected={selected} verdictIds={verdictHighlight?.highlightedFlowIds}
        onSelect={inspectFlow} onFollow={locateFlow}
        empty={visibleLanes.length ? undefined : {
          kind: "filteredEmpty", message: t("networkFlows.lanes.filteredEmptyDesc"),
          action: activeConditions.length > 0
            ? <Button type="button" size="xs" onClick={clearFilters}>{t("networkFlows.filters.clear")}</Button>
            : search && <Button type="button" size="xs" onClick={() => setSearch("")}>{t("collection.searchClear")}</Button>,
        }} />
      {!docked && inspector}

      <ResponsiveDrawer earlySide open={auxiliary !== null} onOpenChange={(open) => { if (!open) setAuxiliary(null); }}
        title={t("networkFlows.inspector.auxiliary")} closeLabel={t("networkFlows.inspector.dismiss")}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          if (showVerdictRules.current) {
            showVerdictRules.current = false;
            requestAnimationFrame(() => document.querySelector<HTMLElement>('[data-slot="flow-inspector"] [data-verdict-rule-hit]')?.focus({ preventScroll: true }));
          } else auxiliaryOpener.current?.focus({ preventScroll: true });
        }}>
        {auxiliary && <>
          <WorkbenchViewTabs<"probe" | "exits"> label={t("networkFlows.inspector.auxiliary")} value={auxiliary} onChange={setAuxiliary} items={[
            { value: "probe", label: t("networkFlows.workbench.verdictProbe") },
            { value: "exits", label: t("networkFlows.detail.exitManagement") },
          ]} />
          {auxiliary === "probe" ? <>
        <VerdictProbeBar
          lanes={bundle.lanes}
          devices={devices}
          entryMode={probeEntryMode}
          selectedDeviceId={selectedDeviceId}
          customSource={customSource}
          selectedFlowId={probeFlowId}
          dstIpInput={dstIpInput}
          dstPortInput={dstPortInput}
          protocol={probeProtocol}
          probe={probe}
          onChangeEntryMode={setProbeEntryMode}
          onChangeDeviceId={setSelectedDeviceId}
          onChangeCustomSource={setCustomSource}
          onChangeFlowId={setProbeFlowId}
          onChangeDstIp={setDstIpInput}
          onChangeDstPort={setDstPortInput}
          onChangeProtocol={setProbeProtocol}
          onSubmitProbe={(overrides) => void handleRunProbe(overrides)}
          onClearProbe={() => {
            probeAbortRef.current?.abort();
            setProbe(IDLE_PROBE);
          }}
        />
            {verdictHighlight && <div className="flex justify-end px-2 py-2">
              <Button type="button" size="sm" variant="secondary" data-action="inspect-verdict" onClick={locateVerdict}>
                {t("networkFlows.inspector.showProbeHit")}
              </Button>
            </div>}
          </> : <ExitCrossbarStrip exits={crossbarExits} selectedExitKey={effectiveSelectedExitKey}
            verdictSelectedIfaces={verdictHighlight?.selectedExitIfaces ?? new Set()}
            onToggleExitFilter={(key) => {
              setSelectedExitKey(effectiveSelectedExitKey === key ? null : key);
              setAuxiliary(null);
            }} onClearExitFilter={() => setSelectedExitKey(null)}
            onEditShaper={(exit) => setShaperModalExitId(exit.id)} />}
        </>}
      </ResponsiveDrawer>

      <ConfirmDialog open={confirmReset} onOpenChange={setConfirmReset}
        title={t("networkFlows.actions.resetCacheTitle")} description={t("networkFlows.actions.resetCacheDesc")}
        confirmLabel={t("networkFlows.actions.resetCacheConfirm")} onConfirm={() => void handleResetCache()} />

      <ConfirmDialog open={deleteRequest !== null}
        onOpenChange={(open) => { if (!open) setDeleteRequest(null); }}
        title={t("networkFlows.lanes.deleteFlowTitle")}
        description={t("networkFlows.lanes.deleteFlowDesc", {
          name: deleteRequest ? flowNames.get(deleteRequest.flow.flow_id) : "",
          dns: deleteRequest?.counts.dns,
          destinations: deleteRequest?.counts.destinations,
        })}
        confirmLabel={t("networkFlows.lanes.deleteFlowConfirm")}
        onConfirm={() => { if (deleteRequest) void handleDeleteFlow(deleteRequest.flow); }} />

      <ConfirmDialog open={ruleToDelete !== null} onOpenChange={(open) => { if (!open) setRuleToDelete(null); }}
        title={t(ruleToDelete?.kind === "dns" ? "networkFlows.inspector.deleteDnsTitle" : "networkFlows.lanes.deleteRuleTitle")}
        description={ruleToDelete?.kind === "dns"
          ? t("networkFlows.inspector.deleteDnsDesc", { id: ruleToDelete.rule.flow_id, priority: ruleToDelete.rule.index })
          : t("networkFlows.lanes.deleteRuleDesc", { flowId: ruleToDelete?.rule.flow_id, index: ruleToDelete?.rule.index, name: ruleToDelete?.rule.remark })}
        confirmLabel={t("networkFlows.lanes.deleteRuleConfirm")} onConfirm={() => {
          if (ruleToDelete?.kind === "dns") void dnsActions.deleteRule(ruleToDelete.rule);
          else if (ruleToDelete) void handleDeleteDstRule(ruleToDelete.rule);
        }} />

      <Suspense fallback={null}>
        {dnsModal && <FlowDnsEditor flowId={dnsModal.flowId} rule={dnsModal.rule} names={flowNames}
          onClose={() => setDnsModal(null)} onReload={handleReload} />}
        {flowModal.open && <FlowRuleModal
          open
          flow={flowModal.flow}
          initialFlowId={flowModal.initialFlowId}
          directoryIncomplete={dnsRead !== "ready" || dnsStatusUnavailable}
          lanes={bundle.lanes}
          enrolledDevices={enrolledDevices}
          crossbarExits={crossbarExits}
          onOpenChange={(open) => setFlowModal((prev) => ({ ...prev, open }))}
          onReload={handleReload}
        />}
        {dstModal.open && <DstIpRuleModal
          open
          rule={dstModal.rule}
          defaultFlowId={dstModal.defaultFlowId}
          lanes={bundle.lanes}
          onOpenChange={(open) => setDstModal((prev) => ({ ...prev, open }))}
          onReload={handleReload}
        />}
        {activeShaperExit && <CakeShaperModal
          open
          exit={activeShaperExit}
          onOpenChange={(open) => { if (!open) setShaperModalExitId(null); }}
          onReload={handleReload}
        />}
      </Suspense>
    </WorkspaceFrame>
  );
}
