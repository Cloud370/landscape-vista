import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router";
import { WorkspaceFrame } from "@/components/layout/WorkspaceFrame";
import { Button } from "@/components/ui/button";
import { LedgerFrame } from "@/components/ui/ledger-frame";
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
import { useFlowDirectory } from "@/features/network/flows/useFlowsData";
import { fetchDomainTrace } from "@/lib/api/trace";
import { looksLikeDomain, normalizeDomainInput } from "@/lib/domain/overview";
import { useMediaQuery } from "@/lib/hooks/useMediaQuery";
import { queryKeys } from "@/lib/query-keys";
import { useSearchShortcut } from "@/lib/hooks/useSearchShortcut";
import { DnsCacheModal } from "./DnsCacheModal";
import { DnsProbeBar, type DnsProbeState } from "./DnsProbeBar";
import { DnsRedirectModal } from "./DnsRedirectModal";
import { DnsRedirectsStage } from "./DnsRedirectsStage";
import { DnsRuleModal } from "./DnsRuleModal";
import { DnsRulePipeline } from "./DnsRulePipeline";
import { DnsWorkbenchBar, type DnsView } from "./DnsWorkbenchBar";
import { DnsReferences, type DnsReference } from "./DnsReferences";
import { DnsUpstreamIndex } from "./DnsUpstreamIndex";
import { DnsUpstreamModal } from "./DnsUpstreamModal";
import {
  buildDynamicRedirectState,
  buildFlowLanes,
  buildStaticRedirectViews,
  buildUpstreamIndex,
  extractProbeSampleDomains,
  filterDnsRules,
  resolveDnsFlowScope,
  parseDnsInteger,
  matchProbeOutcomeToBundle,
  summarizeDnsWorkbench,
  type DnsPipelineRule,
  type DnsRedirectConfig,
  type DnsRuleConfig,
  type DnsStaticRedirectView,
  type DnsUpstreamConfig,
  type DnsUpstreamIndexItem,
} from "./dns-workbench-model";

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
  const dockInspector = useMediaQuery("(min-width: 1024px)");
  const [params, setParams] = useSearchParams();

  const dnsQuery = useQuery({
    queryKey: queryKeys.dns.all,
    queryFn: ({ signal }) => fetchDnsConfigBundle(signal),
    staleTime: 5_000,
    retry: 1,
  });

  const dnsReadings = useMemo(() => dnsQuery.data ? {
    rules: dnsQuery.data.rules.map(({ config }) => config),
    flowStatuses: dnsQuery.data.flowStatuses,
  } : undefined, [dnsQuery.data]);
  const { query: flowsQuery, bundle: flowDirectory } = useFlowDirectory(dnsReadings);
  const overview = useOverviewQuery({ paused: true }).data;

  const [activeTab, setActiveTab] = useState<DnsView>("pipeline");
  const [ruleSearch, setRuleSearch] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);
  useSearchShortcut(searchRef, activeTab === "pipeline");
  const [focusRequest, setFocusRequest] = useState<{ ruleId: string } | null>(null);
  const clearFocusRequest = useCallback(() => setFocusRequest(null), []);
  const [selection, setSelection] = useState<{ kind: "rule" | "upstream"; id: string } | null>(null);

  const [probeOpen, setProbeOpen] = useState(false);
  const [probeInput, setProbeInput] = useState("");
  const [probeScope, setProbeScope] = useState<{ scope: string; id: number } | null>(null);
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
    for (const lane of flowDirectory?.lanes ?? []) {
      const label = overview?.routes?.find((route) => route.flowId === lane.flowId)?.routeLabel?.trim();
      map.set(lane.flowId, lane.flow?.name?.trim() || lane.flow?.remark?.trim() || label || "");
    }
    return map;
  }, [overview, flowDirectory]);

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

  const scope = resolveDnsFlowScope(params.get("flow"), flowLanes);
  const resolvedFlowId = scope === "all" ? 0 : Number(scope);
  const probeFlowId = probeScope?.scope === scope
    && flowLanes.some((lane) => lane.flowId === probeScope.id) ? probeScope.id : resolvedFlowId;

  const sampleDomains = bundle ? extractProbeSampleDomains(bundle, probeFlowId) : [];
  const visibleRules = filterDnsRules(flowLanes, scope, upstreamById, ruleSearch);
  const rulesById = useMemo(() => new Map(flowLanes.flatMap((lane) => lane.rules.map((rule) => [rule.id, rule] as const))), [flowLanes]);
  const selectedUpstream = selection?.kind === "upstream" ? upstreamById.get(selection.id) : undefined;
  const selectedRule = selection?.kind === "rule" ? rulesById.get(selection.id) : undefined;
  const reference: DnsReference | null = selectedUpstream ? {
    kind: "upstream", upstream: selectedUpstream,
    rules: selectedUpstream.referencingRuleIds.flatMap((id) => {
      const rule = rulesById.get(id);
      return rule ? [rule] : [];
    }),
  } : selectedRule ? {
    kind: "rule", rule: selectedRule, upstream: upstreamById.get(selectedRule.config.upstream_id),
  } : null;
  const linkPriority = parseDnsInteger(params.get("priority") ?? "");
  const linkedRule = linkPriority === null || scope === "all" ? undefined
    : visibleRules.find((rule) => rule.index === linkPriority && rule.config.enable);
  const editRuleId = params.get("edit");
  const linkedEditRule = editRuleId ? rulesById.get(editRuleId) : undefined;
  const closeRuleModal = (open: boolean) => {
    setRuleModal((prev) => ({ open, rule: open ? prev.rule : null }));
    if (!open && editRuleId) {
      const next = new URLSearchParams(params);
      next.delete("edit");
      setParams(next, { replace: true, preventScrollReset: true });
    }
  };
  const activeProbeMatch = probe.status === "done" ? probe.match : null;

  const applyFlowScope = useCallback((value: string) => {
    const next = new URLSearchParams(params);
    next.delete("priority");
    if (value === "all") next.delete("flow");
    else next.set("flow", value);
    if (next.toString() !== params.toString()) setParams(next, { replace: true });
  }, [params, setParams]);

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
          applyFlowScope(String(targetFlowId));
          setRuleSearch("");
          setSelection(null);
          if (match.matchedRuleId) setFocusRequest({ ruleId: match.matchedRuleId });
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
      applyFlowScope,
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
      if (selection?.kind === "upstream" && selection.id === item.id) setSelection(null);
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

  function selectFlow(value: string) {
    clearProbe();
    setProbeScope(null);
    setSelection(null);
    applyFlowScope(value);
  }

  function jumpToRule(flowId: number, ruleId: string) {
    setActiveTab("pipeline");
    setRuleSearch("");
    applyFlowScope(String(flowId));
    setSelection({ kind: "rule", id: ruleId });
    if (dockInspector) setFocusRequest({ ruleId });
  }

  function jumpToUpstream(id: string) {
    setActiveTab("upstreams");
    setSelection({ kind: "upstream", id });
  }

  if (!bundle || !summary) {
    return (
      <WorkspaceFrame>
        <LedgerFrame label={t("networkDns.title")} state={{
          kind: dnsQuery.isError ? "error" : "loading",
          message: t(dnsQuery.isError ? "networkDns.loadErrorDesc" : "networkDns.loading"),
          action: dnsQuery.isError ? (
            <Button type="button" size="sm" onClick={() => void dnsQuery.refetch()}>{t("common.retry")}</Button>
          ) : undefined,
        }} />
      </WorkspaceFrame>
    );
  }

  function createForView() {
    if (activeTab === "pipeline") setRuleModal({ open: true, rule: null });
    else if (activeTab === "upstreams") setUpstreamModal({ open: true, upstream: null });
    else setRedirectModal({ open: true, redirect: null });
  }

  const inspector = reference && (
    <DnsReferences reference={reference} desktop={dockInspector} onClose={() => setSelection(null)}
      onRule={jumpToRule} onUpstream={jumpToUpstream} />
  );

  return (
    <WorkspaceFrame inspector={dockInspector ? inspector : undefined} bar={
      <>
        <DnsWorkbenchBar summary={summary} view={activeTab} lanes={flowLanes} scope={scope}
          search={ruleSearch} searchRef={searchRef} fetching={dnsQuery.isFetching} serviceBusy={serviceBusy}
          probeOpen={probeOpen} onProbe={() => setProbeOpen(!probeOpen)}
          onView={(view) => { setActiveTab(view); setSelection(null); }}
          onScope={selectFlow} onSearch={setRuleSearch} onStart={() => void handleStartService()}
          onStop={() => void handleStopService()} onCache={() => setCacheModalOpen(true)}
          onRefresh={() => { void dnsQuery.refetch(); void flowsQuery.refetch(); }} onCreate={createForView} />
        {probeOpen && (
          <DnsProbeBar inputDomain={probeInput} probeFlowId={probeFlowId} flowLanes={flowLanes}
            sampleDomains={sampleDomains} probe={probe}
            onChangeDomain={(domain) => { setProbeInput(domain); clearProbe(); }}
            onChangeFlowId={(id) => { setProbeScope({ scope, id }); clearProbe(); }}
            onSubmitProbe={(domain, id) => void handleRunProbe(domain, id)} onClearProbe={clearProbe} />
        )}
      </>
    }>
      <div data-slot="dns-workbench" aria-busy={dnsQuery.isFetching}>
        {activeTab === "pipeline" ? (
          <DnsRulePipeline rules={visibleRules} allFlows={scope === "all"} filtered={Boolean(ruleSearch.trim())}
            upstreamById={upstreamById} selectedRuleId={selectedRule?.id ?? null}
            selectedUpstreamId={selectedUpstream?.id ?? null} probedRuleId={activeProbeMatch?.matchedRuleId ?? linkedRule?.id ?? null}
            busyRuleIds={busyRuleIds} focusRequest={focusRequest} onFocusHandled={clearFocusRequest}
            onSelectUpstream={(id) => setSelection({ kind: "upstream", id })}
            onSelectRule={(id) => setSelection({ kind: "rule", id })} onJumpToRule={jumpToRule}
            onToggleRule={(rule) => void handleToggleRule(rule)}
            onEditRule={(rule) => setRuleModal({ open: true, rule: rule.config })}
            onDeleteRule={(rule) => void handleDeleteRule(rule)} />
        ) : activeTab === "upstreams" ? (
          <DnsUpstreamIndex upstreams={upstreamIndex} selectedUpstreamId={selectedUpstream?.id ?? null}
            probedUpstreamId={activeProbeMatch?.matchedUpstreamId ?? null}
            onSelectUpstream={(id) => setSelection(id ? { kind: "upstream", id } : null)}
            onEditUpstream={(item) => setUpstreamModal({ open: true, upstream: item.config })}
            onDeleteUpstream={(item) => void handleDeleteUpstream(item)} />
        ) : (
          <DnsRedirectsStage staticRedirects={staticRedirects} dynamicState={dynamicState}
            probedRedirectId={activeProbeMatch?.matchedRedirectId ?? null}
            probedDynamicSourceId={activeProbeMatch?.matchedDynamicSourceId ?? null} busyRedirectIds={busyRedirectIds}
            onToggleRedirect={(item) => void handleToggleRedirect(item)}
            onEditRedirect={(item) => setRedirectModal({ open: true, redirect: item.config })}
            onDeleteRedirect={(item) => void handleDeleteRedirect(item)} />
        )}
      </div>
      {!dockInspector && inspector}

      <DnsRuleModal
        open={ruleModal.open || Boolean(linkedEditRule)}
        rule={ruleModal.rule ?? linkedEditRule?.config ?? null}
        defaultFlowId={resolvedFlowId}
        flowLanes={flowLanes}
        upstreams={upstreamIndex}
        onOpenChange={closeRuleModal}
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
        flowLanes={flowLanes}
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
    </WorkspaceFrame>
  );
}
