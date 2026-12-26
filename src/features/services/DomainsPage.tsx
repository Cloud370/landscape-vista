import { useEffect, useId, useRef, useState } from "react";
import { useSearchParams } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { CalendarDays, RotateCw, Search } from "lucide-react";
import { useTranslation } from "react-i18next";
import { WorkspaceFrame } from "@/components/layout/WorkspaceFrame";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { LedgerFrame } from "@/components/ui/ledger-frame";
import { ScopePicker } from "@/components/ui/scope-picker";
import { Tooltip } from "@/components/ui/tooltip";
import { WorkbenchBar, WorkbenchViewTabs } from "@/components/ui/workbench-bar";
import { useToast } from "@/components/ui/toast";
import { useRouterSystem } from "@/features/system/useRouterSystemQuery";
import {
  cancelCertificate, cancelDdnsSync, deactivateCertificateAccount, deleteCertificate, deleteCertificateAccount,
  deleteDdnsJob, deleteProviderProfile, fetchDdnsJob, fetchDomainsAndGatewayBundle, issueCertificate,
  registerCertificateAccount, renewCertificate, revokeCertificate, saveDdnsJob, syncDdnsJob, verifyCertificateAccount,
} from "@/lib/api/domains";
import { useEditorSession } from "@/lib/hooks/useEditorSession";
import { useSearchShortcut } from "@/lib/hooks/useSearchShortcut";
import { queryKeys } from "@/lib/query-keys";
import { DomainEditor, type EditorRequest } from "./domains/DomainEditor";
import { DomainInspector } from "./domains/DomainInspector";
import {
  AccountLedger, CertificateLedger, CoverageLedger, DdnsLedger, LedgerCreate, ProviderLedger, type DomainAction,
} from "./domains/DomainLedgers";
import { ExpiryRuler } from "./domains/ExpiryRuler";
import {
  certificateDays, certificateKey, coverageRows, domainScopes, selectCoverageCertificate, selectDomainScope, selectExpiry,
  type DomainScope, type ExpiryFilter,
} from "./domains/workbench-model";

const views = ["coverage", "ddns", "certificates", "providers", "accounts"] as const;
type View = typeof views[number];

const operations = {
  sync: syncDdnsJob, cancelSync: cancelDdnsSync, issue: issueCertificate, renew: renewCertificate,
  cancelOrder: cancelCertificate, revoke: revokeCertificate, register: registerCertificateAccount,
  verify: verifyCertificateAccount, deactivate: deactivateCertificateAccount, deleteDdns: deleteDdnsJob,
  deleteCertificate, deleteProvider: deleteProviderProfile, deleteAccount: deleteCertificateAccount,
};
type PendingAction = { action: DomainAction; id: string; name: string; enabled?: boolean };

const needsConfirmation = new Set<DomainAction>(["revoke", "deactivate", "deleteDdns", "deleteCertificate", "deleteProvider", "deleteAccount"]);

export function DomainsPage() {
  const { t, i18n } = useTranslation();
  const { capabilities } = useRouterSystem();
  const { notify } = useToast();
  const includeGateway = capabilities?.includes("gateway") ?? false;
  const query = useQuery({
    queryKey: [...queryKeys.domains.all, "workbench", includeGateway],
    enabled: capabilities !== undefined,
    queryFn: ({ signal }) => fetchDomainsAndGatewayBundle(signal, { includeGateway }),
    refetchInterval: (state) => state.state.data?.certificates.some(({ phase, status }) => phase || status === "processing")
      || state.state.data?.ddns.some(({ phase, status }) => phase || status === "syncing")
      || state.state.data?.accounts.some(({ status }) => status === "registering" || status === "deactivating")
      ? 2500 : 30_000,
  });
  const [params, setParams] = useSearchParams();
  const linkedGuide = params.get("guide");
  const initialGuideView: View =
    linkedGuide === "dynamicDns" ? "ddns"
    : linkedGuide === "acmeAccounts" ? "accounts"
    : linkedGuide === "dnsProviders" ? "providers"
    : "coverage";
  const [view, setView] = useState<View>(initialGuideView);
  const [search, setSearch] = useState("");
  const linkedDomain = params.get("domain")?.trim().toLowerCase().replace(/\.+$/, "") || null;
  const linkedCertificate = params.get("cert")?.trim() || null;
  const currentView = linkedCertificate ? "certificates" : linkedDomain ? "coverage" : view;
  const [scope, setScope] = useState<DomainScope>("all");
  const [timelineOpen, setTimelineOpen] = useState(true);
  useEffect(() => {
    if (linkedGuide === "dynamicDns") setView("ddns");
    else if (linkedGuide === "acmeAccounts") setView("accounts");
    else if (linkedGuide === "dnsProviders") setView("providers");
    else if (linkedGuide === "domainCoverageChain") setView("coverage");
    else if (linkedGuide === "certExpiryRuler") setTimelineOpen(true);
  }, [linkedGuide]);
  const timelineId = useId();
  const [expiry, setExpiry] = useState<ExpiryFilter | null>(null);
  const [editor, setEditor] = useState<EditorRequest | null>(null);
  const [inspector, setInspector] = useState<{ domain: string } | { certificate: string } | null>(null);
  const [confirmation, setConfirmation] = useState<PendingAction | null>(null);
  const activeWrites = useRef(new Set<string>());
  const [busy, setBusy] = useState<ReadonlySet<string>>(() => new Set());
  const session = useEditorSession(true);
  const searchControl = useRef<HTMLInputElement>(null);
  useSearchShortcut(searchControl);

  async function execute({ id, action, enabled }: PendingAction) {
    if (activeWrites.current.has(id)) return;
    const call = session.current;
    activeWrites.current.add(id);
    setBusy(new Set(activeWrites.current));
    try {
      const result = await (action === "toggle" ? (async () => {
        const original = await fetchDdnsJob(id);
        if (!original || session.current !== call) return { kind: "error" };
        return saveDdnsJob(original, { enable: enabled });
      })() : operations[action](id));
      if (session.current !== call) return;
      if (result.kind === "success") notify(t("domains.actionDone"), "success");
      else {
        notify(t(`domains.failure.${result.kind}`, { defaultValue: t("domains.failure.error") }), "error");
        if (result.kind === "stale") void query.refetch();
      }
    } catch {
      if (session.current === call) notify(t("domains.failure.error"), "error");
    } finally {
      activeWrites.current.delete(id);
      if (session.current === call) setBusy(new Set(activeWrites.current));
    }
  }

  const actions = {
    busy,
    edit(kind: EditorRequest["kind"], id: string, validate?: boolean) { setEditor({ kind, id, validate }); },
    run(action: DomainAction, id: string, name: string, enabled?: boolean) {
      const pending = { action, id, name, enabled };
      if (needsConfirmation.has(action)) setConfirmation(pending);
      else void execute(pending);
    },
  };

  function clearLink() {
    if (!linkedDomain && !linkedCertificate) return;
    const next = new URLSearchParams(params);
    next.delete("domain");
    next.delete("cert");
    setView(currentView);
    setParams(next, { replace: true });
  }

  function clearFilters() {
    setSearch("");
    setScope("all");
    setExpiry(null);
    clearLink();
  }

  const now = Date.now();
  const bundle = query.data;
  const hasCertificates = (bundle?.certificates.length ?? 0) > 0;
  const allCoverage = bundle ? coverageRows(bundle.chains, bundle.gateway, now) : [];
  const scopeOptions = domainScopes.map((value) => ({
    value,
    label: t(`domains.scope.${value}`),
    readings: bundle ? selectDomainScope(bundle, allCoverage, value, now) : undefined,
  }));
  const scoped = scopeOptions.find(({ value }) => value === scope)?.readings;
  const timeline = bundle && expiry ? selectExpiry(bundle, expiry, now) : null;
  const byDomain = timeline && new Map(timeline.chains.map(({ domain, certificates }) => [domain, certificates]));
  const timelineCertificateKeys = timeline && new Set(timeline.certificates.map(certificateKey));
  const scopedCertificateKeys = scope === "expiring" && new Set(scoped?.certificates.map(certificateKey));
  const text = linkedDomain || linkedCertificate ? "" : search.trim().toLocaleLowerCase(i18n.language);
  const matches = (...values: (string | null | undefined)[]) => values.some((value) =>
    (value ?? "").toLocaleLowerCase(i18n.language).includes(text));
  const filteredCoverage = (linkedDomain ? allCoverage : scoped?.coverage ?? []).filter((item) =>
    linkedDomain ? item.domain === linkedDomain : (!byDomain || byDomain.has(item.domain))
      && matches(item.domain, ...item.ddns.map(({ job }) => job.name),
        ...item.certificates.map(({ name }) => name), ...(item.rules?.map(({ name }) => name) ?? [])))
    .map((item) => {
      const matching = linkedDomain ? undefined : byDomain?.get(item.domain)
        ?? (scopedCertificateKeys ? item.certificates.filter((cert) => scopedCertificateKeys.has(certificateKey(cert))) : undefined);
      if (!matching) return item;
      const certificate = selectCoverageCertificate(item, matching, now);
      return { ...item, certificate, days: certificate ? certificateDays(certificate, now) : null };
    });
  const jobs = scoped?.ddns.filter((job) => (!timeline || timeline.ddns.some(({ id }) => id === job.id))
    && matches(job.name, job.zone, ...job.records.map(({ domain }) => domain),
      bundle?.providers.find(({ id }) => id === job.providerId)?.name)) ?? [];
  const certificates = linkedCertificate ? bundle?.certificates.filter(({ id }) => id === linkedCertificate) ?? []
    : scoped?.certificates.filter((cert) => (!timelineCertificateKeys || timelineCertificateKeys.has(certificateKey(cert)))
      && matches(cert.name, ...cert.domains, cert.account?.name, cert.provider?.name)) ?? [];
  const providers = scoped?.providers.filter((provider) => (!timeline || timeline.providers.includes(provider))
    && matches(provider.name, t(`domains.providerType.${provider.type}`, { defaultValue: "" }))) ?? [];
  const accounts = scoped?.accounts.filter((account) => (!timeline || timeline.accounts.includes(account))
    && matches(account.name, account.email, t(`domains.accountType.${account.type}`))) ?? [];
  const total = { coverage: filteredCoverage.length, ddns: jobs.length, certificates: certificates.length, providers: providers.length, accounts: accounts.length }[currentView];
  const inspectedCoverage = !linkedCertificate && inspector && "domain" in inspector
    ? filteredCoverage.find(({ domain }) => domain === inspector.domain) ?? allCoverage.find(({ domain }) => domain === inspector.domain)
    : undefined;
  const inspectedCertificate = linkedCertificate ? certificates[0] : inspector && "certificate" in inspector
    ? bundle?.certificates.find((cert) => (cert.id ?? cert.name) === inspector.certificate)
    : undefined;
  const linked = Boolean(linkedDomain || linkedCertificate);
  const filtered = Boolean(search.trim() || expiry || scope !== "all" || linked);
  const label = t("nav.sub.servicesDomains");
  const certificateReadings = bundle?.certificates.map((certificate) => certificateDays(certificate, now));
  const expired = certificateReadings?.filter((days) => days !== null && days <= 0).length ?? 0;
  const unknownExpiry = certificateReadings?.filter((days) => days === null).length ?? 0;
  const expiringSoon = certificateReadings?.filter((days) => days !== null && days > 0 && days <= 30).length ?? 0;

  const headingTopic =
    linkedGuide === "certExpiryRuler" && !hasCertificates ? "certExpiryRuler"
    : currentView === "ddns" ? "dynamicDns"
    : currentView === "accounts" ? "acmeAccounts"
    : currentView === "providers" ? "dnsProviders"
    : "domainCoverageChain";
  const headingFacts =
    headingTopic === "dynamicDns"
      ? [
          { label: t("domains.views.ddns"), value: String(bundle?.ddns.length ?? 0) },
          { label: t("domains.views.providers"), value: String(bundle?.providers.length ?? 0) },
        ]
      : headingTopic === "acmeAccounts"
        ? [
            { label: t("domains.views.accounts"), value: String(bundle?.accounts.length ?? 0) },
            { label: t("domains.views.certificates"), value: String(bundle?.certificates.length ?? 0) },
          ]
        : headingTopic === "dnsProviders"
          ? [
              { label: t("domains.views.providers"), value: String(bundle?.providers.length ?? 0) },
              { label: t("domains.views.ddns"), value: String(bundle?.ddns.length ?? 0) },
            ]
          : [
              { label: t("domains.views.coverage"), value: String(allCoverage.length) },
              { label: t("domains.views.certificates"), value: String(bundle?.certificates.length ?? 0) },
              ...(expired > 0 ? [{ label: t("domains.bucket.expired"), value: String(expired) }] : []),
            ];

  return (
    <WorkspaceFrame bar={
      <WorkbenchBar
        heading={<h1 className="text-sm font-semibold text-ink">
          <GuideHoverCard topic={headingTopic} facts={headingFacts}>
            {label}
          </GuideHoverCard>
        </h1>}
        headingMeta={certificateReadings && <div data-slot="certificate-expiry-summary" className="flex flex-wrap gap-x-3 gap-y-1">
          <span>{t("domains.expirySoon", { count: expiringSoon })}</span>
          {expired > 0 && <span className="font-medium text-warn">{t("domains.expiryExpired", { count: expired })}</span>}
          {unknownExpiry > 0 && <span>{t("domains.expiryUnknown", { count: unknownExpiry })}</span>}
        </div>}
        views={
          <WorkbenchViewTabs<View> label={t("domains.views.label")} items={views.map((value) => ({ value, label: t(`domains.views.${value}`) }))}
            value={currentView} onChange={(next) => { clearLink(); setView(next); }} />
        }
        scope={<ScopePicker<DomainScope> label={t("domains.scope.label")} value={linked ? "all" : scope}
          onChange={(value) => { clearLink(); setExpiry(null); setScope(value); }}
          options={scopeOptions.map(({ readings, ...option }) => ({ ...option, count: readings?.[currentView].length }))} />}
        search={<Input size="sm" ref={searchControl} type="search" value={linkedDomain ?? linkedCertificate ?? search}
          onChange={(event) => { clearLink(); setSearch(event.target.value); }}
          aria-label={t("domains.search")} placeholder={t("domains.search")}
          leading={<Search className="size-3.5 shrink-0" aria-hidden="true" />}
          trailing={<kbd aria-hidden="true" className="hidden font-mono text-xs sm:inline">{"/"}</kbd>} />}
        actions={<>
          <Tooltip content={t("domains.ruler")}>
            <Button type="button" variant={timelineOpen ? "subtle" : "secondary"} size="sm"
              aria-label={t("domains.timeline")} aria-expanded={timelineOpen && hasCertificates} aria-controls={hasCertificates && timelineOpen ? timelineId : undefined}
              disabled={!hasCertificates} onClick={() => { if (timelineOpen) setExpiry(null); setTimelineOpen(!timelineOpen); }}>
              <CalendarDays className="size-3.5" aria-hidden="true" />{t("domains.timeline")}
            </Button>
          </Tooltip>
          <Tooltip content={t("domains.action.refresh")}>
            <Button type="button" size="icon" variant="ghost" aria-label={t("domains.action.refresh")}
              disabled={query.isFetching} onClick={() => void query.refetch()}>
              <RotateCw className="size-3.5" aria-hidden="true" />
            </Button>
          </Tooltip>
          <LedgerCreate view={currentView} disabled={!bundle} onCreate={(kind) => setEditor({ kind })} />
        </>}
      />
    }>
      <section data-slot="domains-workbench" aria-label={label} className="@container min-w-0">
        {bundle && hasCertificates && timelineOpen && <div id={timelineId}>
          <ExpiryRuler certificates={bundle.certificates} now={now} filter={expiry} onChange={(next) => { clearLink(); setScope("all"); setExpiry(next); }} />
        </div>}
        {query.isError && <LedgerFrame label={label} state={{ kind: "error", message: t("domains.loadError"),
          action: <Button type="button" size="xs" onClick={() => void query.refetch()}>{t("domains.action.retry")}</Button>,
        }} />}
        {query.isPending && <LedgerFrame label={label} state={{ kind: "loading", message: t("domains.loading") }} />}
        {bundle && <>
          {total === 0 && <LedgerFrame label={label} state={{ kind: filtered ? "filteredEmpty" : "unconfigured",
            message: t(filtered ? "domains.noMatches" : `domains.empty.${currentView}`),
            action: filtered ? <Button type="button" size="xs" onClick={clearFilters}>{t("domains.clearFilters")}</Button> : undefined,
          }} />}
          {total > 0 && currentView === "coverage" && <CoverageLedger rows={filteredCoverage} onInspect={(domain) => setInspector({ domain })} />}
          {total > 0 && currentView === "ddns" && <DdnsLedger jobs={jobs} providers={bundle.providers} actions={actions} />}
          {total > 0 && currentView === "certificates" && <CertificateLedger certificates={certificates} now={now} actions={actions} onInfo={(cert) => setInspector({ certificate: cert.id ?? cert.name })} />}
          {total > 0 && currentView === "providers" && <ProviderLedger providers={providers} actions={actions} />}
          {total > 0 && currentView === "accounts" && <AccountLedger accounts={accounts} actions={actions} />}
          {editor && <DomainEditor key={`${editor.kind}:${editor.id ?? "new"}`} request={editor} bundle={bundle} onClose={() => setEditor(null)} />}
          {(inspectedCertificate || inspectedCoverage) && <DomainInspector coverage={inspectedCoverage} certificate={inspectedCertificate}
            now={now} onClose={() => { setInspector(null); if (linkedCertificate) clearLink(); }} />}
        </>}
        {confirmation && <ConfirmDialog open onOpenChange={(open) => { if (!open) setConfirmation(null); }}
          title={t(`domains.action.${confirmation.action}`)}
          description={t(`domains.confirm.${confirmation.action}`, { name: confirmation.name })}
          confirmLabel={t(`domains.action.${confirmation.action}`)} onConfirm={() => { void execute(confirmation); setConfirmation(null); }} />}
      </section>
    </WorkspaceFrame>
  );
}
