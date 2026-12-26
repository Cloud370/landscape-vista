import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { PageStateCard } from "@/components/ui/page-state";
import { useToast } from "@/components/ui/toast";
import { CakeShaperModal } from "./CakeShaperModal";
import { DstIpRuleModal } from "./DstIpRuleModal";
import { ExitCrossbarStrip } from "./ExitCrossbarStrip";
import { FlowRuleModal } from "./FlowRuleModal";
import { FlowsStageHeader } from "./FlowsStageHeader";
import { PolicySwimlaneCard } from "./PolicySwimlaneCard";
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
  laneMatchesExitFilter,
  parseDstIpList,
  resolveVerdictHighlight,
  summarizeFlowsWorkbench,
  type CrossbarExitItem,
  type DstIpRuleConfig,
  type FlowMatchRequestInput,
  type FlowMatchResponse,
  type FlowRuleConfig,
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

const IPV4_RE = /^(?:25[0-5]|2[0-4]\d|1?\d?\d)(?:\.(?:25[0-5]|2[0-4]\d|1?\d?\d)){3}$/;
const IPV6_RE = /^[0-9a-fA-F:]+$/;
const MAC_RE = /^(?:[0-9a-fA-F]{2}[:-]){5}[0-9a-fA-F]{2}$/;

function isValidIpLiteral(value: string): boolean {
  const trimmed = value.trim();
  if (IPV4_RE.test(trimmed)) return true;
  if (trimmed.includes(":") && IPV6_RE.test(trimmed)) return true;
  return false;
}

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
    isFetching,
    refetch,
    devices,
    enrolledDevices,
    contextIndex,
  } = useFlowsData();

  // Exit crossbar filter + redirect arc hover state
  const [selectedExitKey, setSelectedExitKey] = useState<string | null>(null);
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

  const summary = useMemo(
    () => (bundle ? summarizeFlowsWorkbench(bundle, crossbarExits) : null),
    [bundle, crossbarExits],
  );

  const effectiveSelectedExitKey = useMemo(() => {
    if (!selectedExitKey) return null;
    return crossbarByKey.has(selectedExitKey) ? selectedExitKey : null;
  }, [selectedExitKey, crossbarByKey]);

  const activeShaperExit = useMemo<CrossbarExitItem | null>(() => {
    if (!shaperModalExitId) return null;
    return crossbarExits.find((exit) => exit.kind === "interface" && exit.id === shaperModalExitId) ?? null;
  }, [crossbarExits, shaperModalExitId]);

  const verdictHighlight = useMemo(() => {
    if (probe.status !== "done" || probe.entryFlowId === null) return null;
    return resolveVerdictHighlight(probe.entryFlowId, probe.verdict);
  }, [probe]);

  const visibleLanes = useMemo(() => {
    const all = bundle?.lanes ?? [];
    if (!effectiveSelectedExitKey) return all;
    return all.filter((lane) =>
      laneMatchesExitFilter(lane, effectiveSelectedExitKey, crossbarByKey),
    );
  }, [bundle?.lanes, effectiveSelectedExitKey, crossbarByKey]);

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
      if (dstIps.length === 0 || !dstIps.every(isValidIpLiteral)) {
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

        const verdict = await traceFlowVerdict(
          {
            flow_id: entryFlowId,
            dst_ips: dstIps,
            dst_port: dstPort,
            l4_proto: l4ProtoNumber(proto),
            src_ipv4: srcIpv4,
            src_ipv6: srcIpv6,
          },
          controller.signal,
        );
        if (controller.signal.aborted) return;

        setProbe({
          status: "done",
          entryFlowId,
          flowMatch,
          verdict,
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

  const handleToggleExitKey = useCallback((exitKey: string) => {
    setSelectedExitKey((prev) => (prev === exitKey ? null : exitKey));
  }, []);

  if (isLoading && !bundle) {
    return (
      <div className="mx-auto w-full max-w-[110rem] px-3 py-6 sm:px-5 lg:px-6">
        <PageStateCard kind="loading" description={t("networkFlows.loading")} />
      </div>
    );
  }

  if (isError && !bundle) {
    return (
      <div className="mx-auto w-full max-w-[110rem] px-3 py-6 sm:px-5 lg:px-6">
        <PageStateCard
          kind="error"
          title={t("networkFlows.loadErrorTitle")}
          description={t("networkFlows.loadErrorDesc")}
          onRetry={() => void refetch()}
        />
      </div>
    );
  }

  if (!bundle || !summary) return null;

  let customColorCursor = 0;

  return (
    <div
      data-slot="flows-workbench"
      className="mx-auto w-full max-w-[110rem] px-3 py-4 sm:px-5 lg:px-6"
    >
      <div className="overflow-hidden rounded-card border border-hairline bg-surface shadow-card">
        {/* 1. Switchboard Stage Header */}
        <FlowsStageHeader
          summary={summary}
          isFetching={isFetching}
          resettingCache={resettingCache}
          onRefresh={() => void refetch()}
          onResetCache={() => void handleResetCache()}
          onCreateFlow={() => setFlowModal({ open: true, flow: null, initialFlowId: null })}
          onCreateDstRule={() => setDstModal({ open: true, rule: null, defaultFlowId: 0 })}
        />

        {/* 2. End-to-End Read-Only Route Verdict ProbeBar */}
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

        {/* 3. Exit Crossbar Strip + CAKE Egress Shaper Nameplates */}
        <ExitCrossbarStrip
          exits={crossbarExits}
          selectedExitKey={effectiveSelectedExitKey}
          verdictSelectedIfaces={verdictHighlight?.selectedExitIfaces ?? new Set()}
          onToggleExitFilter={handleToggleExitKey}
          onClearExitFilter={() => setSelectedExitKey(null)}
          onEditShaper={(exit) => setShaperModalExitId(exit.id)}
        />

        {/* 4. Policy Swimlanes Matrix */}
        <section
          data-slot="policy-swimlanes-section"
          className="px-4 py-3 sm:px-5 lg:px-6"
        >
          <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xs font-semibold tracking-tight text-ink">
              {t("networkFlows.lanes.sectionTitle")}
            </h2>
            <span className="font-mono text-[0.6875rem] text-hint tabular-nums">
              {t("networkFlows.lanes.countMeta", {
                shown: visibleLanes.length,
                total: bundle.lanes.length,
              })}
            </span>
          </div>

          {/* Desktop 4-Zone Column Header */}
          {visibleLanes.length > 0 ? (
            <div className="mb-1.5 hidden grid-cols-[13.5rem_14.5rem_minmax(0,1fr)_15.5rem] items-center gap-0 pl-[3px] text-[0.6875rem] font-medium text-hint xl:grid">
              <div className="px-3">{t("networkFlows.lanes.colSpine")}</div>
              <div className="px-3">{t("networkFlows.lanes.colInbound")}</div>
              <div className="px-3">{t("networkFlows.lanes.colDestinations")}</div>
              <div className="px-3">{t("networkFlows.lanes.colExits")}</div>
            </div>
          ) : null}

          {visibleLanes.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 rounded-control border border-dashed border-hairline px-4 py-8 text-center">
              <p className="text-sm font-medium text-ink">
                {t("networkFlows.lanes.filteredEmptyTitle")}
              </p>
              <p className="max-w-md text-xs text-muted">
                {t("networkFlows.lanes.filteredEmptyDesc")}
              </p>
              <Button
                type="button"
                variant="secondary"
                size="xs"
                onClick={() => setSelectedExitKey(null)}
              >
                {t("networkFlows.crossbar.clearFilter")}
              </Button>
            </div>
          ) : (
            <div className="space-y-2.5">
              {visibleLanes.map((lane) => {
                const colorIdx = lane.state === "routed" ? customColorCursor++ : 0;
                const laneColor = colorForFlowLane(lane.flowId, lane.state, colorIdx);
                const isVerdictEntry = verdictHighlight?.entryFlowId === lane.flowId;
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
                    onDeleteFlow={(flow) => void handleDeleteFlow(flow)}
                    onAdoptOrphanFlow={(flowId) =>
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
            </div>
          )}
        </section>
      </div>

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
    </div>
  );
}
