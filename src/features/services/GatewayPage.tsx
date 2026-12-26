import { useEffect, useId, useMemo, useRef, useState, type RefObject } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeftRight, ChevronDown, Plus, RotateCw, Search, TriangleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";
import { SectionSubNav } from "@/components/layout/SectionSubNav";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { useRouterSystem } from "@/features/system/useRouterSystemQuery";
import { deleteGatewayRule, fetchDomainsAndGatewayBundle, fetchGatewayLastError, fetchGatewayRule, restartGateway, saveGatewayRule } from "@/lib/api/domains";
import { useSearchShortcut } from "@/lib/hooks/useSearchShortcut";
import { queryKeys } from "@/lib/query-keys";
import { cn } from "@/lib/utils";
import type { VistaSectionMeta } from "@/router/routes";
import { GatewayInspector, GatewayLedger } from "./gateway/GatewayLedger";
import { GatewayRuleEditor, type GatewayEditorRequest } from "./gateway/GatewayRuleEditor";
import {
  gatewayCertificateIndex, isGatewayRuleEditable, matchesGatewayRule, supportsGateway,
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
    <p id={id} role="status" className="border-t border-hairline bg-surface-subtle/45 px-3 py-2 text-xs break-words whitespace-pre-wrap text-muted md:px-4">
      {detail === undefined ? t("servicesGateway.readingError") : detail || t("servicesGateway.noErrorDetail")}
    </p>
  );
}

function GatewayStatusStrip({ summary, search, searchRef, busy, onSearch, onNew, onRestart }: {
  summary: GatewaySummary;
  search: string;
  searchRef: RefObject<HTMLInputElement | null>;
  busy: boolean;
  onSearch: (search: string) => void;
  onNew: () => void;
  onRestart: () => void;
}) {
  const { t } = useTranslation();
  const [errorOpen, setErrorOpen] = useState(false);
  const errorId = useId();
  const enabled = summary.rules.filter((rule) => rule.enabled).length;
  const stateTone = summary.state === "running" ? "bg-healthy"
    : summary.state === "staring" || summary.state === "stopping" || summary.state === "failed" ? "bg-warn" : "bg-muted";
  const exposeError = summary.hasError && errorOpen;
  if (!summary.hasError && errorOpen) setErrorOpen(false);

  return (
    <div className="@container/proxy-strip border-b border-hairline">
      <div data-slot="proxy-status" className="flex min-h-[52px] flex-wrap items-center gap-x-4 gap-y-2 px-3 py-1.5 md:px-4 @min-[44rem]/proxy-strip:py-0">
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-xs whitespace-nowrap @min-[67rem]/proxy-strip:gap-x-4">
          <span className="inline-flex items-center gap-1.5 font-medium text-ink">
            <span aria-hidden="true" className={cn("size-1.5 shrink-0 rounded-full", stateTone)} />
            {t(`servicesGateway.state.${summary.state}`, { defaultValue: t("status.unknownService") })}
          </span>
          <span className="text-muted">
            {t("servicesGateway.http")} <span className="font-mono text-ink">{summary.httpPort > 0 ? `:${summary.httpPort}` : "\u2014"}</span>
          </span>
          <span className="text-muted">
            {t("servicesGateway.https")} <span className="font-mono text-ink">{summary.httpsPort > 0 ? `:${summary.httpsPort}` : "\u2014"}</span>
          </span>
          <span className="inline-flex items-center gap-0.5 text-muted">
            {t(summary.httpsReady ? "servicesGateway.tlsReady" : "servicesGateway.tlsNotReady")}
            <span className="@min-[44rem]/proxy-strip:hidden"><GuideHoverCard topic="gatewayReverseProxy" facts={[]} /></span>
          </span>
          <span className="inline-flex items-baseline gap-1 text-muted">
            <strong className="font-mono font-semibold tracking-tight text-ink">{t("servicesGateway.ruleRatio", { enabled, total: summary.rules.length })}</strong>
            {t("servicesGateway.rulesEnabled")}
          </span>
          {summary.hasError && (
            <Button variant={exposeError ? "subtle" : "secondary"} size="xs" type="button"
              aria-expanded={exposeError} aria-controls={exposeError ? errorId : undefined}
              onClick={() => setErrorOpen((open) => !open)}>
              <TriangleAlert className="size-3.5 text-warn" aria-hidden="true" />
              {t("servicesGateway.lastError")}
              <ChevronDown className={cn("size-3", exposeError && "rotate-180")} aria-hidden="true" />
            </Button>
          )}
        </div>
        <div className="ml-auto flex min-w-0 flex-1 flex-wrap items-center justify-end gap-1.5 @min-[54rem]/proxy-strip:flex-initial">
          <Input ref={searchRef} type="search" aria-label={t("servicesGateway.search")} placeholder={t("servicesGateway.search")}
            leading={<Search className="size-3.5" aria-hidden="true" />}
            trailing={<kbd aria-hidden="true" className="hidden font-mono text-xs @min-[54rem]/proxy-strip:inline">{" / "}</kbd>}
            className="min-w-[7rem] flex-1 @min-[54rem]/proxy-strip:w-44"
            value={search} onChange={(event) => onSearch(event.target.value)} />
          <Button type="button" size="sm" disabled={busy} aria-label={t("servicesGateway.restartLabel")} onClick={onRestart}>
            <RotateCw className="size-3.5" aria-hidden="true" />
            {t("servicesGateway.restart")}
          </Button>
          <Button type="button" size="sm" variant="primary" onClick={onNew}>
            <Plus className="size-3.5" aria-hidden="true" />
            {t("servicesGateway.editor.new")}
          </Button>
        </div>
      </div>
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
  const [editor, setEditor] = useState<GatewayEditorRequest | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [confirmation, setConfirmation] = useState<{ kind: "restart" } | { kind: "delete"; id: string; name: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const writeLock = useRef(false);
  const searchRef = useRef<HTMLInputElement>(null);
  useSearchShortcut(searchRef);

  const certificates = useMemo(() => gatewayCertificateIndex(chains), [chains]);
  const visibleRules = summary.rules.filter((rule) => matchesGatewayRule(rule, search));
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

  return (
    <div className="min-w-0 rounded-card border border-hairline bg-surface text-ink">
      <GatewayStatusStrip summary={summary} search={search} searchRef={searchRef} onSearch={setSearch} busy={busy}
        onNew={() => setEditor({ kind: "new" })} onRestart={() => setConfirmation({ kind: "restart" })} />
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
        <p role="status" className="px-4 py-8 text-center text-sm text-muted">
          {t(search.trim() ? "servicesGateway.noMatches" : "servicesGateway.empty")}
        </p>
      )}
      <GatewayInspector rule={inspected} certificates={certificates} onClose={() => setSelected(null)} />
      <GatewayRuleEditor request={editor} onClose={() => setEditor(null)} />
      <ConfirmDialog open={confirmation !== null} onOpenChange={(open) => { if (!open) setConfirmation(null); }}
        title={t(confirmation?.kind === "delete" ? "servicesGateway.confirmDelete" : "servicesGateway.confirmRestart")}
        description={confirmation?.kind === "delete"
          ? t("servicesGateway.deleteHint", { name: confirmation.name }) : t("servicesGateway.restartHint")}
        confirmLabel={t(confirmation?.kind === "delete" ? "servicesGateway.delete" : "servicesGateway.restart")}
        onConfirm={confirm} />
    </div>
  );
}

export function GatewayPage({ section }: { section: VistaSectionMeta }) {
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

  return (
    <div className="min-w-0">
      <SectionSubNav section={section} />
      <div className="mx-auto w-full max-w-[102rem] p-3 md:px-4 xl:px-6">
        {summary && bundle.data ? (
          <GatewayWorkbench summary={summary} chains={bundle.data.chains} onReload={() => bundle.refetch({ cancelRefetch: false })} />
        ) : (
          <section data-slot="proxy-unavailable" className="rounded-card border border-hairline bg-surface px-4 py-6">
            <div className="flex items-center gap-2">
              <ArrowLeftRight className="size-4 shrink-0 text-muted" aria-hidden="true" />
              <h2 className="text-sm font-semibold text-ink">{t("servicesGateway.title")}</h2>
              <GuideHoverCard topic="gatewayReverseProxy" facts={[]} />
            </div>
            <p role="status" className="mt-1 text-sm text-muted">
              {t(pending ? "servicesGateway.loading" : failed ? "servicesGateway.loadFailed" : "servicesGateway.unavailable")}
            </p>
            {failed && (
              <Button size="sm" className="mt-3" type="button"
                onClick={() => { if (hasGatewayCapability) void bundle.refetch(); else system.refresh(); }}>
                {t("servicesGateway.retry")}
              </Button>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
