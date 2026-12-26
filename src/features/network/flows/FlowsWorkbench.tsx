import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Network, Plus, Radar, RefreshCw, RotateCcw, Search, SlidersHorizontal, X } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { useSearchParams } from "react-router";
import { WorkspaceFrame } from "@/components/layout/WorkspaceFrame";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { LedgerFrame } from "@/components/ui/ledger-frame";
import { RowActionMenu } from "@/components/ui/row-action-menu";
import { Tooltip } from "@/components/ui/tooltip";
import { WorkbenchBar } from "@/components/ui/workbench-bar";
import { fetchDnsConfigBundle } from "@/lib/api/dns";
import { queryKeys } from "@/lib/query-keys";
import type { VistaSectionMeta } from "@/router/routes";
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
import { CakeShaperModal } from "./CakeShaperModal";
import { DstIpRuleModal } from "./DstIpRuleModal";
import { ExitCrossbarStrip } from "./ExitCrossbarStrip";
import { FlowRuleModal } from "./FlowRuleModal";
import { flowLedgerColumns, PolicySwimlaneCard } from "./PolicySwimlaneCard";
import {
  VerdictProbeBar,
  type FlowProbeState,
  type ProbeEntryMode,
  type ProbeProtocolOption,
} from "./VerdictProbeBar";
import {
  buildExitCrossbar,
  buildRedirectGraph,
  colorForFlowLane,
  flowMatchLabel,
  laneMatchesExitFilter,
  parseDstIpList,
  resolveVerdictHighlight,
  resolveFlowExitScope,
  revealVerdictFlows,
  type CrossbarExitItem,
  type DstIpRuleConfig,
  type FlowMatchRequestInput,
  type FlowMatchResponse,
  type FlowRuleConfig,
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

export function FlowsWorkbench({ section }: { section: VistaSectionMeta }) {
  const { t } = useTranslation();
  const { notify } = useToast();

  const {
    bundle,
    isLoading,
    isError,
    isFetching,
    refetch,
    devices,
    enrolledDevices,
    contextIndex,
  } = useFlowsData();

  const dnsQuery = useQuery({
    queryKey: queryKeys.dns.all,
    queryFn: ({ signal }) => fetchDnsConfigBundle(signal),
    staleTime: 5_000,
    retry: 1,
  });
  const dnsCounts = useMemo(() => {
    const counts = new Map<number, number>();
    for (const rule of dnsQuery.data?.rules ?? []) counts.set(rule.flowId, (counts.get(rule.flowId) ?? 0) + 1);
    return counts;
  }, [dnsQuery.data]);

  const [params, setParams] = useSearchParams();
  const desktopBar = useMediaQuery("(min-width: 768px)");
  const [expandedFlows, setExpandedFlows] = useState<ReadonlySet<number>>(() => new Set());
  const [exitsOpen, setExitsOpen] = useState(false);
  const [probeOpen, setProbeOpen] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const ledgerRef = useRef<HTMLDivElement>(null);

  const [filtersOpen, setFiltersOpen] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const [search, setSearch] = useState("");
  const [deviceFilter, setDeviceFilter] = useState("");
  const [actionFilter, setActionFilter] = useState("");
  useSearchShortcut(searchRef, Boolean(bundle));
  const [deleteRequest, setDeleteRequest] = useState<{
    flow: FlowRuleConfig;
    counts: Awaited<ReturnType<typeof fetchFlowDeleteCounts>>;
  } | null>(null);
  const [redirectHover, setRedirectHover] = useState<{
    targetFlowId: number;
    sourceFlowId: number;
  } | null>(null);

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
  const [busyFlowId, setBusyFlowId] = useState<number | null>(null);
  const [busyRuleId, setBusyRuleId] = useState<string | null>(null);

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
    }, { replace: true });
  }, [setParams]);

  const activeShaperExit = useMemo<CrossbarExitItem | null>(() => {
    if (!shaperModalExitId) return null;
    return crossbarExits.find((exit) => exit.kind === "interface" && exit.id === shaperModalExitId) ?? null;
  }, [crossbarExits, shaperModalExitId]);

  const verdictHighlight = useMemo(() => {
    if (!probeOpen || probe.status !== "done" || probe.entryFlowId === null) return null;
    return resolveVerdictHighlight(probe.entryFlowId, probe.verdict, probe.flowMatch);
  }, [probeOpen, probe]);

  useEffect(() => {
    if (!verdictHighlight) return;
    const rows = ledgerRef.current?.querySelectorAll<HTMLElement>('[data-verdict-hit="true"]');
    if (!rows?.length) return;
    const entry = [...rows].find((row) => Number(row.dataset.flowId) === verdictHighlight.entryFlowId);
    const target = entry?.querySelector("[data-verdict-rule-hit]")
      ?? ledgerRef.current?.querySelector("[data-verdict-rule-hit]")
      ?? entry ?? rows[0];
    target?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [verdictHighlight]);

  const flowNames = useMemo(() => new Map(bundle?.lanes.map((lane) => [lane.flowId, lane.flowId === 0
    ? t("networkFlows.lanes.defaultFlowName")
    : lane.flow?.name?.trim() || lane.flow?.remark.trim() || t("networkFlows.lanes.customFlowFallback", { id: lane.flowId }),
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
      if (actionFilter && !lane.destinations.some((rule) => rule.mark.action.t === actionFilter)) return false;
      if (device && !lane.matches.some(({ mode }) => {
        if (mode.t === "device") return mode.device_id === device.deviceId;
        if (mode.t === "mac") return mode.mac_addr.toLowerCase() === device.mac?.toLowerCase();
        const ip = mode.ip.includes(":") ? device.ipv6 : device.ipv4;
        return ip !== null && ipMatchesPrefix(ip, mode.ip, mode.prefix_len);
      })) return false;
      return !query || [
        flowNames.get(lane.flowId), `#${lane.flowId}`, lane.flow?.remark,
        ...lane.matches.map(({ mode }) => flowMatchLabel(mode, contextIndex)),
        ...lane.destinations.map((rule) => rule.remark),
        ...[...crossbarByKey.values()].filter((exit) =>
          laneMatchesExitFilter(lane, exit.exitKey, crossbarByKey)).map((exit) => exit.label),
      ].some((value) => value?.toLocaleLowerCase().includes(query));
    });
  }, [bundle?.lanes, effectiveSelectedExitKey, crossbarByKey, search, actionFilter, deviceFilter, devices, flowNames, contextIndex, verdictHighlight]);

  const clearFilters = () => {
    setSearch("");
    setSelectedExitKey(null);
    setDeviceFilter("");
    setActionFilter("");
  };

  const handleReload = useCallback(async () => {
    await refetch();
  }, [refetch]);

  const handleResetCache = useCallback(async () => {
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

        const highlight = resolveVerdictHighlight(entryFlowId, verdict, flowMatch);
        setExpandedFlows((expanded) => revealVerdictFlows(expanded, highlight));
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

  const handleToggleFlow = useCallback(
    async (flow: FlowRuleConfig) => {
      setBusyFlowId(flow.flow_id);
      const nextEnable = !flow.enable;
      const result = await saveFlowRuleConfig(flow, { ...flow, enable: nextEnable });
      setBusyFlowId(null);
      const name = flow.name?.trim() || flow.remark.trim() || `Flow #${flow.flow_id}`;
      if (result.kind === "success") {
        notify(
          t(nextEnable ? "networkFlows.lanes.flowEnabledToast" : "networkFlows.lanes.flowDisabledToast", {
            name,
          }),
          "success",
        );
      } else {
        notify(t("networkFlows.lanes.toggleFailed"), "error");
      }
    },
    [notify, t],
  );

  const requestDeleteFlow = async (flow: FlowRuleConfig) => {
    setBusyFlowId(flow.flow_id);
    try {
      setDeleteRequest({ flow, counts: await fetchFlowDeleteCounts(flow.flow_id) });
    } catch {
      notify(t("networkFlows.lanes.deleteCountsError"), "error");
    } finally {
      setBusyFlowId(null);
    }
  };

  const handleDeleteFlow = useCallback(
    async (flow: FlowRuleConfig) => {
      if (!flow.id) return;
      const result = await deleteFlowRule(flow.id);
      const name = flow.name?.trim() || flow.remark.trim() || `Flow #${flow.flow_id}`;
      if (result.kind === "success") {
        notify(t("networkFlows.lanes.flowDeletedToast", { name }), "success");
      } else {
        notify(t("networkFlows.lanes.deleteFailed"), "error");
      }
    },
    [notify, t],
  );

  const handleToggleDstRule = useCallback(
    async (rule: DstIpRuleConfig) => {
      if (!rule.id) return;
      setBusyRuleId(rule.id);
      const nextEnable = !rule.enable;
      const result = await saveDstIpRuleConfig(rule, { ...rule, enable: nextEnable });
      setBusyRuleId(null);
      if (result.kind === "success") {
        notify(
          t(nextEnable ? "networkFlows.lanes.ruleEnabledToast" : "networkFlows.lanes.ruleDisabledToast", {
            index: rule.index,
          }),
          "success",
        );
      } else {
        notify(t("networkFlows.lanes.toggleFailed"), "error");
      }
    },
    [notify, t],
  );

  const handleDeleteDstRule = useCallback(
    async (rule: DstIpRuleConfig) => {
      if (!rule.id) return;
      const result = await deleteDstIpRule(rule.id);
      if (result.kind === "success") {
        notify(t("networkFlows.lanes.ruleDeletedToast", { index: rule.index }), "success");
      } else {
        notify(t("networkFlows.lanes.deleteFailed"), "error");
      }
    },
    [notify, t],
  );

  const handleToggleExitKey = (exitKey: string) => {
    setSelectedExitKey(effectiveSelectedExitKey === exitKey ? null : exitKey);
  };

  function toggleFlowDetails(flowId: number) {
    setExpandedFlows((expanded) => {
      const next = new Set(expanded);
      if (!next.delete(flowId)) next.add(flowId);
      return next;
    });
  }

  if (!bundle) {
    return (
      <WorkspaceFrame section={section}>
        <LedgerFrame label={t("networkFlows.title")} state={{
          kind: isError ? "error" : isLoading ? "loading" : "unavailable",
          message: t(isError ? "networkFlows.loadErrorDesc" : "networkFlows.loading"),
          action: isError ? <Button type="button" size="sm" onClick={() => void refetch()}>{t("common.retry")}</Button> : undefined,
        }} />
      </WorkspaceFrame>
    );
  }

  const activeFilters = [deviceFilter, effectiveSelectedExitKey, actionFilter].filter(Boolean).length;
  const filterFields = (
    <>
      <SelectMenu variant="field" searchable value={deviceFilter} onChange={setDeviceFilter}
        label={t("networkFlows.filters.device")} options={[
          { value: "", label: t("networkFlows.filters.allDevices") },
          ...devices.map((device) => ({ value: device.id, label: device.name, meta: device.ipv4 ?? device.mac ?? undefined })),
        ]} />
      <SelectMenu variant="field" searchable value={effectiveSelectedExitKey ?? ""}
        onChange={(value) => setSelectedExitKey(value || null)}
        label={t("networkFlows.filters.exit")} options={[
          { value: "", label: t("networkFlows.filters.allExits") },
          ...(effectiveSelectedExitKey && !crossbarByKey.has(effectiveSelectedExitKey)
            ? [{ value: effectiveSelectedExitKey, label: effectiveSelectedExitKey }] : []),
          ...crossbarExits.map((exit) => ({ value: exit.exitKey, label: exit.label })),
        ]} />
      <SelectMenu variant="field" value={actionFilter} onChange={setActionFilter}
        label={t("networkFlows.filters.action")} options={[
          { value: "", label: t("networkFlows.filters.allActions") },
          ...actions.map(([value, label]) => ({ value, label })),
        ]} />
    </>
  );

  const exitLabel = effectiveSelectedExitKey
    ? crossbarByKey.get(effectiveSelectedExitKey)?.label ?? effectiveSelectedExitKey : null;
  const columns = ["flow", "entry", "exceptions", "exits", "status", "actions"] as const;

  const exitScope = exitLabel && (
    <div className="flex min-w-0 items-center gap-1">
      <span className="min-w-0 truncate text-xs text-muted">{t("networkFlows.workbench.exitScope", { name: exitLabel })}</span>
      <Button type="button" size="icon-sm" variant="ghost" aria-label={t("networkFlows.crossbar.clearFilter")}
        onClick={() => setSelectedExitKey(null)}><X className="size-3.5" aria-hidden="true" /></Button>
    </div>
  );
  const flowSearch = (
    <Input ref={searchRef} type="search" value={search} onChange={(event) => setSearch(event.target.value)}
        placeholder={t("networkFlows.filters.searchPlaceholder")} aria-label={t("networkFlows.filters.search")}
        leading={<Search className="size-3.5 shrink-0" aria-hidden="true" />} />
  );

  return (
    <WorkspaceFrame section={section} bar={
      <>
        <WorkbenchBar
          scope={desktopBar && exitScope}
          search={desktopBar && flowSearch}
          meta={<GuideHoverCard topic="flowSwimlanes" facts={[{
            label: t("networkFlows.lanes.sectionTitle"),
            value: t("networkFlows.lanes.countMeta", { shown: visibleLanes.length, total: bundle.lanes.length }),
          }]} />}
          actions={(
            <>
              <Tooltip content={t("networkFlows.filters.title")}>
                <Button type="button" size={activeFilters ? "sm" : "icon-sm"} variant="ghost"
                  aria-label={t("networkFlows.filters.title")} onClick={() => setFiltersOpen(true)}>
                  <SlidersHorizontal className="size-3.5" aria-hidden="true" />
                  {activeFilters ? <span className="font-mono">{activeFilters}</span> : null}
                </Button>
              </Tooltip>
              <Tooltip content={t("networkFlows.workbench.verdictProbe")}>
                <Button type="button" size="sm" variant={probeOpen ? "subtle" : "ghost"}
                  aria-label={t("networkFlows.workbench.verdictProbe")} aria-expanded={probeOpen} onClick={() => setProbeOpen(!probeOpen)}>
                  <Radar className="size-3.5" aria-hidden="true" />
                  <span className="hidden sm:inline">{t("networkFlows.workbench.verdictProbe")}</span>
                </Button>
              </Tooltip>
              <Tooltip content={t("networkFlows.crossbar.title")}>
                <Button type="button" size="icon-sm" variant={exitsOpen ? "subtle" : "ghost"} aria-expanded={exitsOpen}
                  aria-label={t("networkFlows.crossbar.title")} onClick={() => setExitsOpen(!exitsOpen)}>
                  <Network className="size-3.5" aria-hidden="true" />
                </Button>
              </Tooltip>
              <Button type="button" size="sm" variant="primary" data-action="create-flow"
                onClick={() => setFlowModal({ open: true, flow: null, initialFlowId: null })}>
                <Plus className="size-3.5" aria-hidden="true" />{t("networkFlows.actions.newFlow")}
              </Button>
              <RowActionMenu label={t("networkFlows.actions.more")} items={[
                { id: "add-dst-rule", icon: Plus, label: t("networkFlows.actions.newDstRule"),
                  onSelect: () => setDstModal({ open: true, rule: null, defaultFlowId: 0 }) },
                { id: "reset-route-cache", icon: RotateCcw, label: t("networkFlows.actions.resetCache"),
                  disabled: resettingCache, onSelect: () => setConfirmReset(true) },
                { id: "refresh", icon: RefreshCw, label: t("networkFlows.refresh"), disabled: isFetching,
                  onSelect: () => { void refetch(); void dnsQuery.refetch(); } },
              ]} />
            </>
          )}
        />
        {!desktopBar && (
          <div className="flex min-w-0 items-center gap-2 border-b border-hairline py-1.5">
            {exitScope && <div className="min-w-0 max-w-[44%] shrink-0">{exitScope}</div>}
            <div className="min-w-0 flex-1">{flowSearch}</div>
          </div>
        )}
        {probeOpen && (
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

        )}
        {exitsOpen && (
          <ExitCrossbarStrip exits={crossbarExits} selectedExitKey={effectiveSelectedExitKey}
            verdictSelectedIfaces={verdictHighlight?.selectedExitIfaces ?? new Set()}
            onToggleExitFilter={handleToggleExitKey} onClearExitFilter={() => setSelectedExitKey(null)}
            onEditShaper={(exit) => setShaperModalExitId(exit.id)} />
        )}
      </>
    }>
      <div ref={ledgerRef} data-slot="flows-workbench" className="@container/flow-ledger">
        <LedgerFrame label={t("networkFlows.lanes.sectionTitle")}
          headerClassName={`${flowLedgerColumns} hidden @min-[43rem]/flow-ledger:grid`}
          header={columns.map((column) => (
            <span key={column} data-ledger-actions={column === "actions" || undefined}>
              {t(`networkFlows.workbench.columns.${column}`)}
            </span>
          ))}
          state={visibleLanes.length ? undefined : {
            kind: "filteredEmpty", message: t("networkFlows.lanes.filteredEmptyDesc"),
            action: <Button type="button" size="xs" onClick={clearFilters}>{t("networkFlows.filters.clear")}</Button>,
          }}>
          {visibleLanes.map((lane) => {
            const laneColor = colorForFlowLane(lane.flowId);
            const isVerdictEntry = Boolean(verdictHighlight?.entryFlowIds.has(lane.flowId));
            const isVerdictFinal = Boolean(verdictHighlight?.finalFlowIds.has(lane.flowId));
            const matchedPriorities =
              verdictHighlight?.matchedPrioritiesByFlowId.get(lane.flowId) ?? null;
            const redirectHoverFromFlowId =
              redirectHover && redirectHover.targetFlowId === lane.flowId
                ? redirectHover.sourceFlowId
                : null;

            return (
              <PolicySwimlaneCard
                key={`${lane.flowId}-${lane.flow?.id ?? lane.state}`}
                lane={lane}
                laneColor={laneColor}
                expanded={expandedFlows.has(lane.flowId)}
                dnsRuleCount={dnsQuery.data ? dnsCounts.get(lane.flowId) ?? 0 : undefined}
                verdictDnsPriorities={verdictHighlight?.matchedDnsPrioritiesByFlowId.get(lane.flowId)}
                onExpand={() => toggleFlowDetails(lane.flowId)}
                onEditShaper={setShaperModalExitId}
                flowNames={flowNames}
                contextIndex={contextIndex}
                crossbarByKey={crossbarByKey}
                defaultExits={defaultExits}
                redirectGraph={redirectGraph}
                isVerdictEntry={isVerdictEntry}
                isVerdictFinal={isVerdictFinal}
                verdictMatchedPriorities={matchedPriorities}
                redirectHoverFromFlowId={redirectHoverFromFlowId}
                selectedExitKey={effectiveSelectedExitKey}
                busyFlowId={busyFlowId}
                busyRuleId={busyRuleId}
                onToggleFlow={(flow) => void handleToggleFlow(flow)}
                onEditFlow={(flow) => setFlowModal({ open: true, flow, initialFlowId: null })}
                onDeleteFlow={(flow) => void requestDeleteFlow(flow)}
                onAdoptFlow={(flowId) =>
                  setFlowModal({ open: true, flow: null, initialFlowId: flowId })
                }
                onAddDstRule={(flowId) =>
                  setDstModal({ open: true, rule: null, defaultFlowId: flowId })
                }
                onToggleDstRule={(rule) => void handleToggleDstRule(rule)}
                onEditDstRule={(rule) =>
                  setDstModal({ open: true, rule, defaultFlowId: rule.flow_id })
                }
                onDeleteDstRule={(rule) => void handleDeleteDstRule(rule)}
                onHoverRedirectTarget={(targetFlowId, sourceFlowId) =>
                  setRedirectHover(
                    targetFlowId !== null && sourceFlowId !== null
                      ? { targetFlowId, sourceFlowId }
                      : null,
                  )
                }
                onSelectExitKey={handleToggleExitKey}
              />
            );
          })}
        </LedgerFrame>
      </div>
      <ConfirmDialog open={confirmReset} onOpenChange={setConfirmReset}
        title={t("networkFlows.actions.resetCacheTitle")} description={t("networkFlows.actions.resetCacheDesc")}
        confirmLabel={t("networkFlows.actions.resetCacheConfirm")} onConfirm={() => void handleResetCache()} />

      <ResponsiveDrawer open={filtersOpen} onOpenChange={setFiltersOpen}
        title={t("networkFlows.filters.title")} closeLabel={t("networkFlows.filters.close")}
        footer={
          <div className="flex items-center justify-between gap-2">
            <Button type="button" variant="ghost" size="sm" onClick={clearFilters}>
              {t("networkFlows.filters.clear")}
            </Button>
            <Button type="button" variant="primary" size="sm" onClick={() => setFiltersOpen(false)}>
              {t("networkFlows.filters.done")}
            </Button>
          </div>
        }>
        <div className="grid gap-2">{filterFields}</div>
      </ResponsiveDrawer>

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

      {/* Wide Modals (Desktop Centered Dialog / Mobile 390px Bottom Sheet) */}
      <FlowRuleModal
        open={flowModal.open}
        flow={flowModal.flow}
        initialFlowId={flowModal.initialFlowId}
        lanes={bundle.lanes}
        enrolledDevices={enrolledDevices}
        crossbarExits={crossbarExits}
        onOpenChange={(open) => setFlowModal((prev) => ({ ...prev, open }))}
        onReload={handleReload}
      />

      <DstIpRuleModal
        open={dstModal.open}
        rule={dstModal.rule}
        defaultFlowId={dstModal.defaultFlowId}
        lanes={bundle.lanes}
        onOpenChange={(open) => setDstModal((prev) => ({ ...prev, open }))}
        onReload={handleReload}
      />

      <CakeShaperModal
        open={activeShaperExit !== null}
        exit={activeShaperExit}
        onOpenChange={(open) => {
          if (!open) setShaperModalExitId(null);
        }}
        onReload={handleReload}
      />
    </WorkspaceFrame>
  );
}
