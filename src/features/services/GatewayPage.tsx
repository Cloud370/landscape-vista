import { useEffect, useId, useMemo, useRef, useState, type RefObject } from "react";
import { useQuery } from "@tanstack/react-query";
import { useSearchParams } from "react-router";
import { Plus, RotateCw, Search, TriangleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";
import { WorkspaceFrame } from "@/components/layout/WorkspaceFrame";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { Input } from "@/components/ui/input";
import { LedgerFrame } from "@/components/ui/ledger-frame";
import { ScopePicker, type ScopePickerOption } from "@/components/ui/scope-picker";
import { Tooltip } from "@/components/ui/tooltip";
import { WorkbenchBar } from "@/components/ui/workbench-bar";
import { useToast } from "@/components/ui/toast";
import { useRouterSystem } from "@/features/system/useRouterSystemQuery";
import { deleteGatewayRule, fetchDomainsAndGatewayBundle, fetchGatewayLastError, fetchGatewayRule, restartGateway, saveGatewayRule } from "@/lib/api/domains";
import { useSearchShortcut } from "@/lib/hooks/useSearchShortcut";
import { queryKeys } from "@/lib/query-keys";
import { cn } from "@/lib/utils";
import { GatewayInspector, GatewayLedger } from "./gateway/GatewayLedger";
import { GatewayRuleEditor, type GatewayEditorRequest } from "./gateway/GatewayRuleEditor";
import {
  gatewayCertificateIndex, isGatewayRuleEditable, matchesGatewayRule, matchesGatewayScope, readGatewayScope, supportsGateway,
  type GatewayBundle, type GatewayRule, type GatewaySummary,
} from "./gateway/gateway-model";

function LastError({ id }: { id: string }) {
  const { t } = useTranslation();
  const [detail, setDetail] = useState<string | null>();
  useEffect(() => {
    const controller = new AbortController();
    void fetchGatewayLastError(controller.signal).then((message) => {
      if (!controller.signal.aborted) setDetail(message);
    }).catch(() => {
      if (!controller.signal.aborted) setDetail(null);
    });
    return () => controller.abort();
  }, []);
  return (
    <p id={id} role="status" className="border-b border-hairline bg-surface-subtle/50 px-2 py-2 text-xs whitespace-pre-wrap text-muted [overflow-wrap:anywhere]">
      {detail === undefined ? t("servicesGateway.readingError") : detail || t("servicesGateway.noErrorDetail")}
    </p>
  );
}

type RuleScope = "all" | "enabled" | "paused";

function GatewayBar({ summary, search, searchRef, scope, busy, onSearch, onScope, onNew, onRestart }: {
  summary: GatewaySummary;
  search: string;
  searchRef: RefObject<HTMLInputElement | null>;
  scope: RuleScope;
  busy: boolean;
  onSearch: (search: string) => void;
  onScope: (scope: RuleScope) => void;
  onNew: () => void;
  onRestart: () => void;
}) {
  const { t } = useTranslation();
  const [errorOpen, setErrorOpen] = useState(false);
  const errorId = useId();
  const enabled = summary.rules.filter((rule) => rule.enabled).length;
  const scopes: ScopePickerOption<RuleScope>[] = [
    { value: "enabled", label: t("servicesGateway.scope.enabled"), count: enabled },
    { value: "paused", label: t("servicesGateway.paused"), count: summary.rules.length - enabled },
  ];
  const stateTone = summary.state === "running" ? "bg-healthy"
    : summary.state === "failed" ? "bg-danger"
    : summary.state === "staring" || summary.state === "stopping" ? "bg-warn" : "bg-muted";
  const exposeError = summary.hasError && errorOpen;
  if (!summary.hasError && errorOpen) setErrorOpen(false);

  return (
    <div data-slot="proxy-status">
      <WorkbenchBar
        scope={
          <ScopePicker<RuleScope>
            label={t("servicesGateway.scope.label")} value={scope} onChange={onScope}
            all={{ value: "all", label: t("servicesGateway.scope.all") }}
            options={scopes}
          />
        }
        search={
          <Input size="sm" ref={searchRef} type="search" aria-label={t("servicesGateway.search")} placeholder={t("servicesGateway.search")}
            leading={<Search className="size-3.5 shrink-0" aria-hidden="true" />}
            trailing={<kbd aria-hidden="true" className="hidden font-mono text-xs sm:inline">{"/"}</kbd>}
            value={search} onChange={(event) => onSearch(event.target.value)} />
        }
        heading={<h1 className="text-sm font-semibold text-ink">
          <GuideHoverCard topic="gatewayReverseProxy" facts={[
            { label: t("servicesGateway.http"), value: summary.httpPort > 0 ? `:${summary.httpPort}` : "--" },
            { label: t("servicesGateway.https"), value: summary.httpsPort > 0 ? `:${summary.httpsPort}` : "--" },
            { label: t("servicesGateway.columns.cert"), value: t(summary.httpsReady ? "servicesGateway.tlsReady" : "servicesGateway.tlsNotReady") },
          ]}>
            {t("servicesGateway.title")}
          </GuideHoverCard>
        </h1>}
        headingMeta={
          <div className="flex min-w-0 flex-wrap items-center gap-1">
            <span className="flex min-w-0 flex-wrap items-center gap-1.5">
              <span aria-hidden="true" className={cn("size-1.5 shrink-0 rounded-full", stateTone)} />
              <span>
                <strong className="font-medium text-ink">
                  {t(`servicesGateway.state.${summary.state}`, { defaultValue: t("status.unknownService") })}
                </strong>
                {` · ${t("servicesGateway.ruleRatio", { enabled, total: summary.rules.length })}`}
              </span>
            </span>
            {summary.hasError && (
              <Tooltip content={t("servicesGateway.lastError")}>
                <Button variant={exposeError ? "subtle" : "ghost"} size="sm" type="button"
                  aria-label={t("servicesGateway.lastError")} aria-expanded={exposeError}
                  aria-controls={exposeError ? errorId : undefined} onClick={() => setErrorOpen((open) => !open)}>
                  <TriangleAlert className="size-3.5 text-danger" aria-hidden="true" />
                  <span className="hidden sm:inline">{t("servicesGateway.lastError")}</span>
                </Button>
              </Tooltip>
            )}
          </div>
        }
        actions={
          <>
            <Tooltip content={t("servicesGateway.restartLabel")}>
              <Button type="button" size="sm" variant="secondary" disabled={busy}
                aria-label={t("servicesGateway.restartLabel")} onClick={onRestart}>
                <RotateCw className="size-3.5" aria-hidden="true" />{t("servicesGateway.restart")}
              </Button>
            </Tooltip>
            <Button type="button" size="sm" variant="primary" onClick={onNew}>
              <Plus className="size-3.5" aria-hidden="true" />
              {t("servicesGateway.editor.new")}
            </Button>
          </>
        }
      />
      {exposeError && <LastError id={errorId} />}
    </div>
  );
}

function GatewayWorkbench({ summary, chains, onReload }: {
  summary: GatewaySummary;
  chains: GatewayBundle["chains"];
  onReload: () => Promise<unknown>;
}) {
  const { t } = useTranslation();
  const { notify } = useToast();
  const [search, setSearch] = useState("");
  const [scope, setScope] = useState<RuleScope>("all");
  const [params, setParams] = useSearchParams();
  const linkScope = readGatewayScope(params);
  const hasLinkScope = linkScope.host !== null || linkScope.ruleId !== null;
  const [editor, setEditor] = useState<GatewayEditorRequest | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [confirmation, setConfirmation] = useState<{ kind: "restart" } | { kind: "delete"; id: string; name: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const writeLock = useRef(false);
  const searchRef = useRef<HTMLInputElement>(null);
  useSearchShortcut(searchRef);

  const certificates = useMemo(() => gatewayCertificateIndex(chains), [chains]);
  const visibleRules = summary.rules.filter((rule) => matchesGatewayScope(rule, linkScope)
    && matchesGatewayRule(rule, search)
    && (scope === "all" || rule.enabled === (scope === "enabled")));
  const inspected = selected === null ? null : summary.rules.find((rule, index) => (rule.id ?? `row-${index}`) === selected) ?? null;

  async function perform(work: () => Promise<{ kind: string }>, successKey: string) {
    if (writeLock.current) return;
    writeLock.current = true;
    setBusy(true);
    try {
      const result = await work();
      if (result.kind === "success") {
        await onReload();
        notify(t(successKey), "success");
      } else if (result.kind === "stale" || result.kind === "conflict") {
        await onReload();
        notify(t(result.kind === "stale" ? "servicesGateway.quickStale" : "servicesGateway.editor.result.conflict"), "error");
      } else {
        notify(t("servicesGateway.actionFailed"), "error");
      }
    } catch {
      notify(t("servicesGateway.actionFailed"), "error");
    } finally {
      writeLock.current = false;
      setBusy(false);
    }
  }

  function toggle(rule: GatewayRule, enable: boolean) {
    const id = rule.id;
    if (!id || !isGatewayRuleEditable(rule)) return;
    void perform(async () => {
      const full = await fetchGatewayRule(id);
      if (!full || full.match_rule.t === "legacy_path_prefix") return { kind: "stale" };
      // A different operator already applied the requested value.
      return full.enable === enable ? { kind: "success" } : saveGatewayRule(full, { enable });
    }, "servicesGateway.saved");
  }

  function openEditor(rule: GatewayRule, kind: "edit" | "duplicate") {
    if (rule.id && isGatewayRuleEditable(rule)) setEditor({ kind, id: rule.id });
  }

  function confirm() {
    if (!confirmation) return;
    setConfirmation(null);
    if (confirmation.kind === "restart") void perform(restartGateway, "servicesGateway.restarted");
    else {
      const { id } = confirmation;
      void perform(() => deleteGatewayRule(id), "servicesGateway.deleted");
    }
  }

  function clearFilters() {
    setSearch("");
    setScope("all");
    if (hasLinkScope) {
      const next = new URLSearchParams(params);
      next.delete("host");
      next.delete("rule");
      setParams(next, { replace: true });
    }
  }

  const filtered = hasLinkScope || search.trim() !== "" || scope !== "all";
  const rawGuide = params.get("guide");
  const linkedGuide =
    rawGuide === "gatewayPathForks"
      ? "gatewayPathForks"
      : rawGuide === "gatewayUpstreamHeaders" && visibleRules.length === 0
        ? "gatewayUpstreamHeaders"
        : rawGuide === "gatewayLegacyPrefix" && !visibleRules.some((rule) => !isGatewayRuleEditable(rule))
          ? "gatewayLegacyPrefix"
          : null;

  return (
    <WorkspaceFrame bar={
      <GatewayBar summary={summary} search={search} searchRef={searchRef} onSearch={setSearch}
        scope={scope} onScope={setScope} busy={busy}
        onNew={() => setEditor({ kind: "new" })} onRestart={() => setConfirmation({ kind: "restart" })} />
    }>
      {linkedGuide && (
        <div className="flex items-center gap-1 border-b border-hairline bg-surface-subtle/40 px-4 py-1.5 text-xs text-muted sm:px-5">
          <GuideHoverCard topic={linkedGuide} facts={[]}>
            {t(`guide.${linkedGuide}.title`)}
          </GuideHoverCard>
        </div>
      )}
      {hasLinkScope && (
        <div data-slot="proxy-link-scope" className="flex items-center gap-2 border-b border-hairline px-4 py-2 sm:px-5 text-xs text-muted">
          <span className="min-w-0 [overflow-wrap:anywhere]">{[linkScope.host, linkScope.ruleId].filter(Boolean).join(" · ")}</span>
          <Button type="button" variant="ghost" size="xs" onClick={clearFilters}>{t("domains.clearFilters")}</Button>
        </div>
      )}
      {visibleRules.length ? (
        <GatewayLedger rules={visibleRules} certificates={certificates} busy={busy}
          onInspect={(rule) => setSelected(rule.id ?? `row-${summary.rules.indexOf(rule)}`)}
          onToggle={toggle}
          onEdit={(rule) => openEditor(rule, "edit")}
          onDuplicate={(rule) => openEditor(rule, "duplicate")}
          onDelete={(rule) => {
            if (rule.id) setConfirmation({ kind: "delete", id: rule.id, name: rule.name || rule.domains[0] || t("servicesGateway.unnamed") });
          }} />
      ) : (
        <LedgerFrame label={t("servicesGateway.ledger")} state={{
          kind: filtered ? "filteredEmpty" : "unconfigured",
          message: t(filtered ? "servicesGateway.noMatches" : "servicesGateway.empty"),
          action: filtered && !hasLinkScope
            ? <Button size="xs" type="button" onClick={clearFilters}>{t("domains.clearFilters")}</Button>
            : undefined,
        }} />
      )}
      <GatewayInspector rule={inspected} certificates={certificates} onClose={() => setSelected(null)} />
      <GatewayRuleEditor request={editor} onClose={() => setEditor(null)} />
      <ConfirmDialog open={confirmation !== null} onOpenChange={(open) => { if (!open) setConfirmation(null); }}
        title={t(confirmation?.kind === "delete" ? "servicesGateway.confirmDelete" : "servicesGateway.confirmRestart")}
        description={confirmation?.kind === "delete"
          ? t("servicesGateway.deleteHint", { name: confirmation.name }) : t("servicesGateway.restartHint")}
        confirmLabel={t(confirmation?.kind === "delete" ? "servicesGateway.delete" : "servicesGateway.restart")}
        onConfirm={confirm} />
    </WorkspaceFrame>
  );
}

export function GatewayPage() {
  const { t } = useTranslation();
  const system = useRouterSystem();
  const hasGatewayCapability = supportsGateway(system.capabilities);
  const bundle = useQuery({
    queryKey: queryKeys.gateway.all,
    enabled: hasGatewayCapability,
    queryFn: ({ signal }) => fetchDomainsAndGatewayBundle(signal, { includeGateway: hasGatewayCapability }),
  });
  const summary = hasGatewayCapability ? bundle.data?.gateway : null;
  const pending = system.capabilities === undefined || (hasGatewayCapability && bundle.isPending);
  const failed = system.capabilitiesError || (hasGatewayCapability && bundle.isError);

  if (summary && bundle.data) {
    return <GatewayWorkbench summary={summary} chains={bundle.data.chains} onReload={() => bundle.refetch({ cancelRefetch: false })} />;
  }

  return (
    <WorkspaceFrame>
      <div data-slot="proxy-unavailable" className="border-b border-hairline py-3 text-sm font-semibold">
        <GuideHoverCard topic="gatewayReverseProxy" facts={[]}>
          {t("servicesGateway.title")}
        </GuideHoverCard>
      </div>
      <LedgerFrame label={t("servicesGateway.ledger")} state={{
        kind: failed ? "error" : pending ? "loading" : "unavailable",
        message: t(failed ? "servicesGateway.loadFailed" : pending ? "servicesGateway.loading" : "servicesGateway.unavailable"),
        action: failed ? (
          <Button size="sm" type="button"
            onClick={() => { if (hasGatewayCapability) void bundle.refetch(); else system.refresh(); }}>
            {t("servicesGateway.retry")}
          </Button>
        ) : undefined,
      }} />
    </WorkspaceFrame>
  );
}
