import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { PageStateCard } from "@/components/ui/page-state";
import { SegmentedControl, type SegmentedOption } from "@/components/ui/segmented-control";
import { StatusDot } from "@/components/ui/status-dot";
import { useToast } from "@/components/ui/toast";
import { useOverviewQuery } from "@/features/overview/useOverviewQuery";
import {
  deleteDnsRedirect,
  deleteDnsRule,
  deleteDnsUpstream,
  fetchDnsConfigBundle,
  saveDnsRedirect,
  saveDnsRule,
  startDns,
  stopDns,
} from "@/lib/api/dns";
import { fetchDomainTrace } from "@/lib/api/trace";
import { looksLikeDomain, normalizeDomainInput } from "@/lib/domain/overview";
import { useMediaQuery } from "@/lib/hooks/useMediaQuery";
import { queryKeys } from "@/lib/query-keys";
import { cn } from "@/lib/utils";
import { DnsCacheModal } from "./DnsCacheModal";
import { DnsProbeBar, type DnsProbeState } from "./DnsProbeBar";
import { DnsRedirectModal } from "./DnsRedirectModal";
import { DnsRedirectsStage } from "./DnsRedirectsStage";
import { DnsRuleModal } from "./DnsRuleModal";
import { DnsRulePipeline } from "./DnsRulePipeline";
import { DnsStageHeader } from "./DnsStageHeader";
import { DnsUpstreamIndex } from "./DnsUpstreamIndex";
import { DnsUpstreamModal } from "./DnsUpstreamModal";
import {
  buildDynamicRedirectState,
  buildFlowLanes,
  buildStaticRedirectViews,
  buildUpstreamIndex,
  extractProbeSampleDomains,
  matchProbeOutcomeToBundle,
  summarizeDnsWorkbench,
  type DnsPipelineRule,
  type DnsRedirectConfig,
  type DnsRuleConfig,
  type DnsStaticRedirectView,
  type DnsUpstreamConfig,
  type DnsUpstreamIndexItem,
} from "./dns-workbench-model";

type WorkbenchTab = "pipeline" | "redirects" | "upstreams";

const IDLE_PROBE: DnsProbeState = {
  domain: "",
  flowId: 0,
  status: "idle",
  trace: null,
  match: null,
};

export function DnsWorkbench() {
  const { t } = useTranslation();
  const { notify } = useToast();
  const queryClient = useQueryClient();
  const wide = useMediaQuery("(min-width: 1280px)");

  const dnsQuery = useQuery({
    queryKey: queryKeys.dns.all,
    queryFn: ({ signal }) => fetchDnsConfigBundle(signal),
    staleTime: 5_000,
    retry: 1,
  });

  // Read cached overview snapshot quietly for WAN links (used by fetchDomainTrace) and friendly flow names.
  const overviewQuery = useOverviewQuery({ paused: true });
  const overview = overviewQuery.data;

  const [storedTab, setActiveTab] = useState<WorkbenchTab>("pipeline");
  const activeTab = wide && storedTab === "upstreams" ? "pipeline" : storedTab;
  const [ruleSearch, setRuleSearch] = useState("");
  const [focusRequest, setFocusRequest] = useState<{ ruleId: string } | null>(null);
  const clearFocusRequest = useCallback(() => setFocusRequest(null), []);
  const [activeFlowId, setActiveFlowId] = useState<number>(0);
  const [selectedUpstreamId, setSelectedUpstreamId] = useState<string | null>(null);
  const [hoveredUpstreamId, setHoveredUpstreamId] = useState<string | null>(null);

  // Domain probe state
  const [probeInput, setProbeInput] = useState("");
  const [probeFlowId, setProbeFlowId] = useState<number>(0);
  const [probe, setProbe] = useState<DnsProbeState>(IDLE_PROBE);
  const probeAbortRef = useRef<AbortController | null>(null);

  // Action busy states
  const [serviceBusy, setServiceBusy] = useState(false);
  const [busyRuleIds, setBusyRuleIds] = useState<ReadonlySet<string>>(() => new Set());
  const [busyRedirectIds, setBusyRedirectIds] = useState<ReadonlySet<string>>(() => new Set());

  // Modals
  const [ruleModal, setRuleModal] = useState<{ open: boolean; rule: DnsRuleConfig | null }>({
    open: false,
    rule: null,
  });
  const [upstreamModal, setUpstreamModal] = useState<{
    open: boolean;
    upstream: DnsUpstreamConfig | null;
  }>({ open: false, upstream: null });
  const [redirectModal, setRedirectModal] = useState<{
    open: boolean;
    redirect: DnsRedirectConfig | null;
  }>({ open: false, redirect: null });
  const [cacheModalOpen, setCacheModalOpen] = useState(false);

  useEffect(() => {
    return () => {
      probeAbortRef.current?.abort();
    };
  }, []);

  const clearProbe = useCallback(() => {
    probeAbortRef.current?.abort();
    setProbe(IDLE_PROBE);
  }, []);

  useEffect(() => {
    const cache = queryClient.getQueryCache();
    return cache.subscribe((event) => {
      if (event.type === "updated" && (event.action.type === "invalidate" || event.action.type === "success")
        && event.query === cache.find({ queryKey: queryKeys.dns.all, exact: true })) clearProbe();
    });
  }, [clearProbe, queryClient]);

  const flowNameById = useMemo(() => {
    const map = new Map<number, string>();
    for (const route of overview?.routes ?? []) {
      if (route.flowId !== undefined && route.flowId > 0 && route.routeLabel?.trim()) {
        map.set(route.flowId, route.routeLabel.trim());
      }
    }
    return map;
  }, [overview]);

  const bundle = dnsQuery.data ?? null;

  const flowLanes = useMemo(
    () => (bundle ? buildFlowLanes(bundle, flowNameById) : []),
    [bundle, flowNameById],
  );
  const upstreamIndex = useMemo(
    () => (bundle ? buildUpstreamIndex(bundle) : []),
    [bundle],
  );
  const upstreamById = useMemo(
    () => new Map(upstreamIndex.map((item) => [item.id, item])),
    [upstreamIndex],
  );
  const staticRedirects = useMemo(
    () => (bundle ? buildStaticRedirectViews(bundle) : []),
    [bundle],
  );
  const dynamicState = useMemo(
    () =>
      bundle
        ? buildDynamicRedirectState(bundle)
        : ({ status: "empty", batches: [], totalRecords: 0 } as const),
    [bundle],
  );
  const summary = useMemo(
    () => (bundle ? summarizeDnsWorkbench(bundle, flowLanes) : null),
    [bundle, flowLanes],
  );

  // Reconcile activeFlowId and selectedUpstreamId when data updates
  const activeLane = useMemo(
    () => flowLanes.find((lane) => lane.flowId === activeFlowId) ?? flowLanes[0] ?? null,
    [flowLanes, activeFlowId],
  );
  const resolvedFlowId = activeLane?.flowId ?? 0;

  const selectedUpstream = useMemo(
    () => (selectedUpstreamId ? upstreamById.get(selectedUpstreamId) ?? null : null),
    [selectedUpstreamId, upstreamById],
  );

  const sampleDomains = useMemo(
    () => (bundle ? extractProbeSampleDomains(bundle, probeFlowId) : []),
    [bundle, probeFlowId],
  );

  const knownFlowIds = useMemo(
    () => flowLanes.map((lane) => lane.flowId),
    [flowLanes],
  );

  const activeProbeMatch = probe.status === "done" ? probe.match : null;

  const tabOptions = useMemo<SegmentedOption<WorkbenchTab>[]>(
    () => {
      const options: SegmentedOption<WorkbenchTab>[] = [{
        value: "pipeline",
        label: `${t("networkDns.tabs.pipeline")} (${summary?.totalRules ?? 0})`,
      },
      {
        value: "redirects",
        label: `${t("networkDns.tabs.redirects")} (${summary?.totalRedirects ?? 0})`,
      }];
      if (!wide) options.push({ value: "upstreams", label: t("networkDns.tabs.upstreams") });
      return options;
    },
    [summary?.totalRedirects, summary?.totalRules, t, wide],
  );

  const handleReload = useCallback(async () => {
    await dnsQuery.refetch();
  }, [dnsQuery]);

  const handleRunProbe = useCallback(
    async (rawDomain?: string, flowOverride?: number) => {
      const targetFlowId = flowOverride ?? probeFlowId;
      const normalized = normalizeDomainInput(rawDomain ?? probeInput);
      probeAbortRef.current?.abort();

      if (!looksLikeDomain(normalized)) {
        setProbe({
          domain: normalized,
          flowId: targetFlowId,
          status: "invalid",
          trace: null,
          match: null,
        });
        return;
      }

      const controller = new AbortController();
      probeAbortRef.current = controller;
      setProbe({
        domain: normalized,
        flowId: targetFlowId,
        status: "loading",
        trace: null,
        match: null,
      });

      try {
        const trace = await fetchDomainTrace(
          normalized,
          overview?.wanLinks ?? [],
          controller.signal,
          null,
          targetFlowId,
        );
        if (controller.signal.aborted) return;

        const match = bundle
          ? matchProbeOutcomeToBundle({
              domain: normalized,
              flowId: targetFlowId,
              trace,
              bundle,
              flowLanes,
              upstreamIndex,
            })
          : null;

        setProbe({
          domain: normalized,
          flowId: targetFlowId,
          status: "done",
          checkedAt: Date.now(),
          trace,
          match,
        });

        if (match?.kind === "redirect") {
          setActiveTab("redirects");
        } else if (match?.kind === "rule") {
          setActiveTab("pipeline");
          setActiveFlowId(targetFlowId);
          setRuleSearch("");
          if (selectedUpstreamId && match.matchedUpstreamId && selectedUpstreamId !== match.matchedUpstreamId) {
            setSelectedUpstreamId(null);
          }
        }
      } catch {
        if (controller.signal.aborted) return;
        setProbe({
          domain: normalized,
          flowId: targetFlowId,
          status: "error",
          trace: null,
          match: null,
        });
      }
    },
    [
      bundle,
      flowLanes,
      overview?.wanLinks,
      probeFlowId,
      probeInput,
      selectedUpstreamId,
      upstreamIndex,
    ],
  );

  const handleStartService = async () => {
    if (serviceBusy) return;
    setServiceBusy(true);
    const res = await startDns();
    setServiceBusy(false);
    if (res.kind === "success") {
      notify(t("networkDns.service.startedToast"), "success");
    } else {
      notify(t("networkDns.service.startFailed"), "error");
    }
  };

  const handleStopService = async () => {
    if (serviceBusy) return;
    setServiceBusy(true);
    const res = await stopDns();
    setServiceBusy(false);
    if (res.kind === "success") {
      notify(t("networkDns.service.stoppedToast"), "info");
    } else {
      notify(t("networkDns.service.stopFailed"), "error");
    }
  };

  const handleToggleRule = async (rule: DnsPipelineRule) => {
    if (busyRuleIds.has(rule.id)) return;
    const nextEnabled = !rule.config.enable;
    setBusyRuleIds((prev) => new Set(prev).add(rule.id));
    try {
      const res = await saveDnsRule(rule.config, { enable: nextEnabled });
      const name = rule.config.name.trim() || `#${rule.index}`;
      if (res.kind === "success") {
        notify(
          t(
            nextEnabled
              ? "networkDns.pipeline.ruleEnabledToast"
              : "networkDns.pipeline.ruleDisabledToast",
            { name },
          ),
          "success",
        );
      } else {
        notify(t("networkDns.pipeline.toggleFailed"), "error");
      }
    } finally {
      setBusyRuleIds((prev) => {
        const next = new Set(prev);
        next.delete(rule.id);
        return next;
      });
    }
  };

  const handleDeleteRule = async (rule: DnsPipelineRule) => {
    if (!rule.config.id) return;
    const name = rule.config.name.trim() || `#${rule.index}`;
    const res = await deleteDnsRule(rule.config.id);
    if (res.kind === "success") {
      notify(t("networkDns.pipeline.ruleDeletedToast", { name }), "success");
    } else {
      notify(t("networkDns.pipeline.deleteFailed"), "error");
    }
  };

  const handleDeleteUpstream = async (item: DnsUpstreamIndexItem) => {
    if (!item.config.id) return;
    const res = await deleteDnsUpstream(item.config.id);
    if (res.kind === "success") {
      if (selectedUpstreamId === item.id) setSelectedUpstreamId(null);
      notify(t("networkDns.upstreams.deletedToast", { name: item.displayName }), "success");
    } else {
      notify(t("networkDns.upstreams.deleteFailed"), "error");
    }
  };

  const handleToggleRedirect = async (item: DnsStaticRedirectView) => {
    if (busyRedirectIds.has(item.id)) return;
    const nextEnabled = !item.config.enable;
    setBusyRedirectIds((prev) => new Set(prev).add(item.id));
    try {
      const res = await saveDnsRedirect(item.config, { enable: nextEnabled });
      if (res.kind === "success") {
        notify(
          t(
            nextEnabled
              ? "networkDns.redirects.enabledToast"
              : "networkDns.redirects.disabledToast",
            { name: item.displayName },
          ),
          "success",
        );
      } else {
        notify(t("networkDns.redirects.toggleFailed"), "error");
      }
    } finally {
      setBusyRedirectIds((prev) => {
        const next = new Set(prev);
        next.delete(item.id);
        return next;
      });
    }
  };

  const handleDeleteRedirect = async (item: DnsStaticRedirectView) => {
    if (!item.config.id) return;
    const res = await deleteDnsRedirect(item.config.id);
    if (res.kind === "success") {
      notify(t("networkDns.redirects.deletedToast", { name: item.displayName }), "success");
    } else {
      notify(t("networkDns.redirects.deleteFailed"), "error");
    }
  };

  function selectFlow(flowId: number) {
    if (flowId !== resolvedFlowId || flowId !== probeFlowId) clearProbe();
    setActiveFlowId(flowId);
    setProbeFlowId(flowId);
  }

  function jumpToRule(flowId: number, ruleId: string) {
    setActiveTab("pipeline");
    setSelectedUpstreamId(null);
    setRuleSearch("");
    selectFlow(flowId);
    setFocusRequest({ ruleId });
  }

  function handleJumpShadowed() {
    const lane = flowLanes.find((candidate) => candidate.shadowedCount > 0);
    const rule = lane?.rules.find((candidate) => candidate.shadowedBy);
    if (lane && rule) jumpToRule(lane.flowId, rule.id);
  }

  if (dnsQuery.isLoading) {
    return <PageStateCard kind="loading" description={t("networkDns.loading")} />;
  }

  if (dnsQuery.isError || !bundle || !summary || !activeLane) {
    return (
      <PageStateCard
        kind="error"
        title={t("networkDns.loadErrorTitle")}
        description={t("networkDns.loadErrorDesc")}
        retryLabel={t("common.retry")}
        onRetry={() => void dnsQuery.refetch()}
      />
    );
  }

  const upstreamRail = (
    <DnsUpstreamIndex
      upstreams={upstreamIndex}
      selectedUpstreamId={selectedUpstream?.id ?? null}
      probedUpstreamId={activeProbeMatch?.matchedUpstreamId ?? null}
      onSelectUpstream={(id) => {
        setSelectedUpstreamId(id);
        setHoveredUpstreamId(null);
        if (!wide) setActiveTab("pipeline");
      }}
      onHoverUpstream={setHoveredUpstreamId}
      onAddUpstream={wide ? () => setUpstreamModal({ open: true, upstream: null }) : undefined}
      onEditUpstream={(item) => setUpstreamModal({ open: true, upstream: item.config })}
      onDeleteUpstream={(item) => void handleDeleteUpstream(item)}
    />
  );

  return (
    <div className="mx-auto w-full max-w-[110rem] px-3 py-2 sm:px-6 sm:py-4 lg:px-7">
      <section
        data-slot="dns-workbench"
        aria-busy={dnsQuery.isFetching}
        className="@container/dns-shell overflow-hidden rounded-card border border-hairline bg-surface shadow-card"
      >
        {/* 1. Top Visual Stage + Honest DNS Service Status Bar */}
        <DnsStageHeader
          summary={summary}
          activeTab={activeTab}
          isFetching={dnsQuery.isFetching}
          serviceBusy={serviceBusy}
          onStartService={() => void handleStartService()}
          onStopService={() => void handleStopService()}
          onOpenCacheModal={() => setCacheModalOpen(true)}
          onRefresh={() => void dnsQuery.refetch()}
          onPrimaryCreate={() => {
            if (activeTab === "pipeline") {
              setRuleModal({ open: true, rule: null });
            } else if (activeTab === "upstreams") {
              setUpstreamModal({ open: true, upstream: null });
            } else {
              setRedirectModal({ open: true, redirect: null });
            }
          }}
          onJumpShadowed={handleJumpShadowed}
        />

        {/* 2. Read-Only Domain ProbeBar */}
        <DnsProbeBar
          inputDomain={probeInput}
          probeFlowId={probeFlowId}
          flowLanes={flowLanes}
          sampleDomains={sampleDomains}
          probe={probe}
          onChangeDomain={(domain) => { setProbeInput(domain); clearProbe(); }}
          onChangeFlowId={(nextFlowId) => { setProbeFlowId(nextFlowId); clearProbe(); }}
          onSubmitProbe={(domain, fid) => void handleRunProbe(domain, fid)}
          onClearProbe={clearProbe}
        />

        {/* 3. Segmented Section Switch + Flow Switcher Bar */}
        <div className="flex min-w-0 flex-wrap items-center gap-1.5 border-b border-hairline bg-surface px-3 py-1.5 lg:flex-nowrap lg:gap-3 sm:px-5">
          <SegmentedControl
            options={tabOptions}
            value={activeTab}
            onChange={setActiveTab}
            ariaLabel={t("networkDns.tabs.ariaLabel")}
            size="sm"
          />

          {activeTab === "pipeline" ? (
            <div
              data-slot="dns-flow-switcher"
              role="group"
              aria-label={t("networkDns.flows.switcherLabel")}
              className="flex min-w-0 max-w-full items-center gap-1.5 overflow-x-auto overscroll-x-contain p-0.5"
            >
              {flowLanes.map((lane) => {
                const isActive = lane.flowId === resolvedFlowId;
                const label = lane.isDefault
                  ? t("networkDns.flows.defaultName")
                  : lane.flowName
                    ? t("networkDns.flows.customNamed", { id: lane.flowId, name: lane.flowName })
                    : t("networkDns.flows.customName", { id: lane.flowId });

                return (
                  <button
                    key={lane.flowId}
                    type="button"
                    data-slot="dns-flow-pill"
                    data-flow-id={lane.flowId}
                    aria-pressed={isActive}
                    onClick={() => selectFlow(lane.flowId)}
                    className={cn(
                      "inline-flex h-7 max-w-44 shrink-0 cursor-pointer items-center gap-1.5 rounded-control border px-2.5 text-xs font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-accent",
                      isActive
                        ? "border-accent/40 bg-accent-soft text-accent"
                        : "border-hairline bg-surface-subtle/50 text-muted hover:border-muted/40 hover:text-ink",
                    )}
                  >
                    <span
                      aria-hidden="true"
                      className="size-1.5 shrink-0 rounded-full"
                      style={{ backgroundColor: lane.color }}
                    />
                    <span className="min-w-0 truncate">{label}</span>
                    <span className="font-mono text-[0.6875rem] opacity-75 tabular-nums">
                      {`${lane.enabledCount}/${lane.totalCount}`}
                    </span>
                    {lane.status?.phase === "failed" ? (
                      <StatusDot tone="danger" size="sm" />
                    ) : lane.shadowedCount > 0 ? (
                      <StatusDot tone="warn" size="sm" />
                    ) : null}
                  </button>
                );
              })}
            </div>
          ) : null}
        </div>

        {/* 4. Linked Primary Content: Pipeline + Shared Upstreams OR Redirects */}
        {activeTab === "pipeline" ? (
          <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_minmax(17rem,25%)]">
            <DnsRulePipeline
              lane={activeLane}
              upstreamById={upstreamById}
              selectedUpstream={selectedUpstream}
              hoveredUpstreamId={hoveredUpstreamId}
              probedRuleId={activeProbeMatch?.matchedRuleId ?? null}
              busyRuleIds={busyRuleIds}
              focusRequest={focusRequest}
              onFocusHandled={clearFocusRequest}
              search={ruleSearch}
              onSearch={setRuleSearch}
              onSelectUpstream={setSelectedUpstreamId}
              onJumpToFlow={selectFlow}
              onJumpToRule={jumpToRule}
              onToggleRule={(rule) => void handleToggleRule(rule)}
              onEditRule={(rule) => setRuleModal({ open: true, rule: rule.config })}
              onDeleteRule={(rule) => void handleDeleteRule(rule)}
            />

            {wide ? upstreamRail : null}
          </div>
        ) : activeTab === "upstreams" ? upstreamRail : (
          <DnsRedirectsStage
            staticRedirects={staticRedirects}
            dynamicState={dynamicState}
            probedRedirectId={activeProbeMatch?.matchedRedirectId ?? null}
            probedDynamicSourceId={activeProbeMatch?.matchedDynamicSourceId ?? null}
            busyRedirectIds={busyRedirectIds}
            onToggleRedirect={(item) => void handleToggleRedirect(item)}
            onEditRedirect={(item) => setRedirectModal({ open: true, redirect: item.config })}
            onDeleteRedirect={(item) => void handleDeleteRedirect(item)}
          />
        )}
      </section>

      {/* Modals (Centered ModalDialog size="wide", Bottom Sheet on 390px) */}
      <DnsRuleModal
        open={ruleModal.open}
        rule={ruleModal.rule}
        defaultFlowId={resolvedFlowId}
        flowLanes={flowLanes}
        upstreams={upstreamIndex}
        onOpenChange={(open) => setRuleModal((prev) => ({ ...prev, open }))}
        onReload={handleReload}
      />

      <DnsUpstreamModal
        open={upstreamModal.open}
        upstream={upstreamModal.upstream}
        onOpenChange={(open) => setUpstreamModal((prev) => ({ ...prev, open }))}
        onReload={handleReload}
      />

      <DnsRedirectModal
        open={redirectModal.open}
        redirect={redirectModal.redirect}
        knownFlowIds={knownFlowIds}
        onOpenChange={(open) => setRedirectModal((prev) => ({ ...prev, open }))}
        onReload={handleReload}
      />

      <DnsCacheModal
        open={cacheModalOpen}
        defaultDomain={probeInput || sampleDomains[0] || ""}
        defaultFlowId={resolvedFlowId}
        flowLanes={flowLanes}
        onOpenChange={setCacheModalOpen}
      />
    </div>
  );
}
