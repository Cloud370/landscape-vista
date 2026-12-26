import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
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

type WorkbenchTab = "pipeline" | "redirects";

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

  const dnsQuery = useQuery({
    queryKey: queryKeys.dns.all,
    queryFn: ({ signal }) => fetchDnsConfigBundle(signal),
    staleTime: 5_000,
    retry: 1,
  });

  // Read cached overview snapshot quietly for WAN links (used by fetchDomainTrace) and friendly flow names.
  const overviewQuery = useOverviewQuery({ paused: true });
  const overview = overviewQuery.data;

  const [activeTab, setActiveTab] = useState<WorkbenchTab>("pipeline");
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
  const [togglingRuleId, setTogglingRuleId] = useState<string | null>(null);
  const [togglingRedirectId, setTogglingRedirectId] = useState<string | null>(null);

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
    () => (bundle ? extractProbeSampleDomains(bundle, resolvedFlowId) : []),
    [bundle, resolvedFlowId],
  );

  const knownFlowIds = useMemo(
    () => flowLanes.map((lane) => lane.flowId),
    [flowLanes],
  );

  // Recompute probe match whenever bundle refreshes so highlights stay accurate after edits
  const activeProbeMatch = useMemo(() => {
    if (!bundle || probe.status !== "done" || !probe.trace) return null;
    return matchProbeOutcomeToBundle({
      domain: probe.domain,
      flowId: probe.flowId,
      trace: probe.trace,
      bundle,
      flowLanes,
      upstreamIndex,
    });
  }, [bundle, probe, flowLanes, upstreamIndex]);

  const tabOptions = useMemo<SegmentedOption<WorkbenchTab>[]>(
    () => [
      {
        value: "pipeline",
        label: `${t("networkDns.tabs.pipeline")} (${summary?.totalRules ?? 0})`,
      },
      {
        value: "redirects",
        label: `${t("networkDns.tabs.redirects")} (${summary?.totalRedirects ?? 0})`,
      },
    ],
    [summary?.totalRedirects, summary?.totalRules, t],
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
          trace,
          match,
        });

        if (match?.kind === "redirect") {
          setActiveTab("redirects");
        } else if (match?.kind === "rule") {
          setActiveTab("pipeline");
          setActiveFlowId(targetFlowId);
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
    if (togglingRuleId) return;
    const nextEnabled = !rule.config.enable;
    setTogglingRuleId(rule.id);
    const res = await saveDnsRule(rule.config, { enable: nextEnabled });
    setTogglingRuleId(null);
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
    if (togglingRedirectId) return;
    const nextEnabled = !item.config.enable;
    setTogglingRedirectId(item.id);
    const res = await saveDnsRedirect(item.config, { enable: nextEnabled });
    setTogglingRedirectId(null);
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

  const handleJumpShadowed = () => {
    const laneWithShadow = flowLanes.find((lane) => lane.shadowedCount > 0);
    setActiveTab("pipeline");
    setSelectedUpstreamId(null);
    if (laneWithShadow) {
      setActiveFlowId(laneWithShadow.flowId);
    }
  };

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

  return (
    <div className="mx-auto w-full max-w-[110rem] px-4 py-4 sm:px-6 lg:px-7">
      <section
        data-slot="dns-workbench"
        aria-busy={dnsQuery.isFetching}
        className="overflow-hidden rounded-card border border-hairline bg-surface shadow-card"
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
          probe={{ ...probe, match: activeProbeMatch }}
          onChangeDomain={setProbeInput}
          onChangeFlowId={(nextFlowId) => {
            probeAbortRef.current?.abort();
            setProbeFlowId(nextFlowId);
            setProbe((prev) => (prev.status === "loading" ? IDLE_PROBE : prev));
          }}
          onSubmitProbe={(domain, fid) => void handleRunProbe(domain, fid)}
          onClearProbe={() => {
            probeAbortRef.current?.abort();
            setProbe(IDLE_PROBE);
          }}
        />

        {/* 3. Segmented Section Switch + Flow Switcher Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-hairline bg-surface px-4 py-2.5 sm:px-5 lg:px-6">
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
              className="flex max-w-full flex-wrap items-center gap-1.5"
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
                    onClick={() => {
                      probeAbortRef.current?.abort();
                      setActiveFlowId(lane.flowId);
                      setProbeFlowId(lane.flowId);
                      setProbe((prev) => (prev.status === "loading" ? IDLE_PROBE : prev));
                    }}
                    className={cn(
                      "inline-flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-control border px-2.5 text-xs font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-accent",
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
                    <span>{label}</span>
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
          <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_22rem] xl:divide-x xl:divide-hairline 2xl:grid-cols-[minmax(0,1fr)_24.5rem]">
            <DnsRulePipeline
              lane={activeLane}
              upstreamById={upstreamById}
              selectedUpstream={selectedUpstream}
              hoveredUpstreamId={hoveredUpstreamId}
              probedRuleId={activeProbeMatch?.matchedRuleId ?? null}
              togglingRuleId={togglingRuleId}
              onSelectUpstream={setSelectedUpstreamId}
              onJumpToFlow={(fid) => {
                probeAbortRef.current?.abort();
                setActiveFlowId(fid);
                setProbeFlowId(fid);
                setProbe((prev) => (prev.status === "loading" ? IDLE_PROBE : prev));
              }}
              onToggleRule={(rule) => void handleToggleRule(rule)}
              onAddRule={() => setRuleModal({ open: true, rule: null })}
              onEditRule={(rule) => setRuleModal({ open: true, rule: rule.config })}
              onDeleteRule={(rule) => void handleDeleteRule(rule)}
            />

            <DnsUpstreamIndex
              upstreams={upstreamIndex}
              selectedUpstreamId={selectedUpstream?.id ?? null}
              probedUpstreamId={activeProbeMatch?.matchedUpstreamId ?? null}
              onSelectUpstream={setSelectedUpstreamId}
              onHoverUpstream={setHoveredUpstreamId}
              onAddUpstream={() => setUpstreamModal({ open: true, upstream: null })}
              onEditUpstream={(item) => setUpstreamModal({ open: true, upstream: item.config })}
              onDeleteUpstream={(item) => void handleDeleteUpstream(item)}
            />
          </div>
        ) : (
          <DnsRedirectsStage
            staticRedirects={staticRedirects}
            dynamicState={dynamicState}
            probedRedirectId={activeProbeMatch?.matchedRedirectId ?? null}
            probedDynamicSourceId={activeProbeMatch?.matchedDynamicSourceId ?? null}
            togglingRedirectId={togglingRedirectId}
            onToggleRedirect={(item) => void handleToggleRedirect(item)}
            onAddRedirect={() => setRedirectModal({ open: true, redirect: null })}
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
        existingFlowRules={activeLane.rules}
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
