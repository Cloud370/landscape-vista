import { useRef, useState } from "react";
import { useSearchParams } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { Search } from "lucide-react";
import { useTranslation } from "react-i18next";
import { SectionSubNav } from "@/components/layout/SectionSubNav";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { Input } from "@/components/ui/input";
import { MetricValue } from "@/components/ui/metric-value";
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
import { cn } from "@/lib/utils";
import type { VistaSectionMeta } from "@/router/routes";
import { DomainEditor, type EditorRequest } from "./domains/DomainEditor";
import { DomainInspector } from "./domains/DomainInspector";
import {
  AccountLedger, CertificateLedger, CoverageLedger, DdnsLedger, LedgerCreate, ProviderLedger, type DomainAction,
} from "./domains/DomainLedgers";
import { ExpiryRuler } from "./domains/ExpiryRuler";
import {
  certificateDays, coverageRows, expiryBucket, selectCoverageCertificate, selectExpiry, type ExpiryFilter,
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

export function DomainsPage({ section }: { section: VistaSectionMeta }) {
  const { t, i18n } = useTranslation();
  const { capabilities } = useRouterSystem();
  const { notify } = useToast();
  const includeGateway = capabilities?.includes("gateway") ?? false;
  const query = useQuery({
    queryKey: [...queryKeys.domains.all, "workbench", includeGateway],
    queryFn: ({ signal }) => fetchDomainsAndGatewayBundle(signal, { includeGateway }),
    refetchInterval: (state) => state.state.data?.certificates.some(({ phase, status }) => phase || status === "processing")
      || state.state.data?.ddns.some(({ phase, status }) => phase || status === "syncing")
      || state.state.data?.accounts.some(({ status }) => status === "registering" || status === "deactivating")
      ? 2500 : 30_000,
  });
  const [view, setView] = useState<View>("coverage");
  const [search, setSearch] = useState("");
  const [params, setParams] = useSearchParams();
  const linkedDomain = params.get("domain")?.trim().toLowerCase().replace(/\.+$/, "") || null;
  const currentView = linkedDomain ? "coverage" : view;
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

  function clearDomainLink() {
    if (!linkedDomain) return;
    const next = new URLSearchParams(params);
    next.delete("domain");
    setParams(next, { replace: true });
  }

  const now = Date.now();
  const bundle = query.data;
  const scoped = bundle && expiry ? selectExpiry(bundle, expiry, now) : bundle;
  const text = linkedDomain ? "" : search.trim().toLocaleLowerCase(i18n.language);
  const matches = (...values: (string | number | null | undefined)[]) => values.some((value) =>
    String(value ?? "").toLocaleLowerCase(i18n.language).includes(text));
  const allCoverage = bundle ? coverageRows(bundle.chains, bundle.gateway, now) : [];
  const scopedCertificates = expiry && new Map(scoped?.chains.map(({ domain, certificates }) => [domain, certificates]));
  const filteredCoverage = allCoverage.filter((item) =>
    (!linkedDomain || item.domain.toLowerCase() === linkedDomain)
    && (!scopedCertificates || scopedCertificates.has(item.domain)) && matches(item.domain, ...item.ddns.map(({ job }) => job.name),
      ...item.certificates.map(({ name }) => name), ...(item.rules?.map(({ name }) => name) ?? [])))
    .map((item) => {
      const matching = scopedCertificates?.get(item.domain);
      if (!matching) return item;
      const certificate = selectCoverageCertificate(item, matching, now);
      return { ...item, certificate, days: certificate ? certificateDays(certificate, now) : null };
    });
  const jobs = scoped?.ddns.filter((job) => matches(job.name, job.zone, ...job.records.map(({ domain }) => domain),
    bundle?.providers.find(({ id }) => id === job.providerId)?.name)) ?? [];
  const certificates = scoped?.certificates.filter((cert) => matches(cert.name, ...cert.domains, cert.account?.name, cert.provider?.name)) ?? [];
  const providers = scoped?.providers.filter((provider) => matches(provider.name, t(`domains.providerType.${provider.type}`, { defaultValue: "" }))) ?? [];
  const accounts = scoped?.accounts.filter((account) => matches(account.name, account.email, t(`domains.accountType.${account.type}`))) ?? [];
  const total = { coverage: filteredCoverage.length, ddns: jobs.length, certificates: certificates.length, providers: providers.length, accounts: accounts.length }[currentView];
  const inspectedCoverage = inspector && "domain" in inspector
    ? filteredCoverage.find(({ domain }) => domain === inspector.domain) ?? allCoverage.find(({ domain }) => domain === inspector.domain)
    : undefined;
  const inspectedCertificate = inspector && "certificate" in inspector
    ? bundle?.certificates.find((cert) => (cert.id ?? cert.name) === inspector.certificate)
    : undefined;

  const kpis = [
    ["domains", bundle?.chains.length],
    ["certificates", bundle?.certificates.length],
    ["ddns", bundle?.ddns.length],
    ["expiring", bundle?.certificates.filter((cert) => {
      const bucket = expiryBucket(certificateDays(cert, now));
      return bucket === "urgent" || bucket === "soon";
    }).length],
  ] as const;

  return (
    <div className="min-w-0">
      <SectionSubNav section={section} />
      <section data-slot="domains-workbench" aria-label={t("nav.sub.servicesDomains")} className="@container mx-auto w-full min-w-0 max-w-[110rem] px-3 pb-6 sm:px-4 xl:px-6">
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-hairline py-1.5 @min-[43rem]:min-h-13 @min-[43rem]:flex-nowrap">
          <dl className="grid min-w-0 flex-1 grid-cols-4 gap-x-2 @min-[43rem]:flex @min-[43rem]:gap-x-4 @min-[66rem]:gap-x-7">
            {kpis.map(([label, value]) => (
              <div key={label} className="grid min-w-0 content-start gap-0.5">
                <dt className="text-[11px] leading-none text-muted @min-[43rem]:whitespace-nowrap">{t(`domains.kpi.${label}`)}</dt>
                <dd>{value === undefined ? <span className="text-muted">{t("domains.value.unknown")}</span>
                  : <MetricValue value={value.toLocaleString(i18n.language)} size="2xl" weight="semibold" />}</dd>
              </div>
            ))}
          </dl>
          <div className="flex w-full min-w-0 items-center gap-2 @min-[43rem]:w-auto">
            <Input className="flex-1 @min-[43rem]:w-56" ref={searchControl} type="search" value={linkedDomain ?? search} onChange={(event) => { clearDomainLink(); setSearch(event.target.value); }}
              aria-label={t("domains.search")} placeholder={t("domains.search")}
              leading={<Search className="size-3.5 shrink-0" aria-hidden="true" />}
              trailing={<kbd aria-hidden="true" className="shrink-0 font-mono text-xs text-muted">/</kbd>} />
            <LedgerCreate view={currentView} onCreate={(kind) => setEditor({ kind })} />
          </div>
        </div>
        {bundle && <ExpiryRuler certificates={bundle.certificates} now={now} filter={expiry} onChange={setExpiry} />}
        <div className="flex min-w-0 items-center gap-1 border-b border-hairline">
          <nav aria-label={t("domains.views.label")} className="flex min-w-0 flex-1 items-stretch gap-0.5 overflow-x-auto @min-[38rem]:gap-2">
            {views.map((item) => (
              <button type="button" key={item} aria-pressed={currentView === item} onClick={() => { clearDomainLink(); setView(item); }}
                className={cn("min-h-9 shrink-0 cursor-pointer whitespace-nowrap border-b-2 px-1.5 text-xs font-medium outline-accent focus-visible:-outline-offset-2 focus-visible:outline-2 @min-[38rem]:px-2.5",
                  currentView === item ? "border-accent text-accent" : "border-transparent text-muted hover:text-ink")}>
                {t(`domains.views.${item}`)}
              </button>
            ))}
          </nav>
          <GuideHoverCard topic="domainCoverageChain" facts={[]} />
        </div>
        {query.isError && (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline px-2 py-2 text-sm text-danger">
            {t("domains.loadError")}<Button type="button" size="sm" onClick={() => void query.refetch()}>{t("domains.action.retry")}</Button>
          </div>
        )}
        {query.isPending && <p role="status" className="px-2 py-6 text-sm text-muted">{t("domains.loading")}</p>}
        {bundle && <>
          {total === 0 && <div className="flex flex-wrap items-center gap-2 px-2 py-6 text-sm text-muted">
            {t(search.trim() || expiry || linkedDomain ? "domains.noMatches" : `domains.empty.${currentView}`)}
            {(search.trim() || expiry || linkedDomain) && <Button type="button" size="xs" onClick={() => { setSearch(""); setExpiry(null); clearDomainLink(); }}>{t("domains.clearFilters")}</Button>}
          </div>}
          {total > 0 && currentView === "coverage" && <CoverageLedger rows={filteredCoverage} onInspect={(domain) => setInspector({ domain })} />}
          {total > 0 && currentView === "ddns" && <DdnsLedger jobs={jobs} providers={bundle.providers} actions={actions} />}
          {total > 0 && currentView === "certificates" && <CertificateLedger certificates={certificates} now={now} actions={actions} onInfo={(cert) => setInspector({ certificate: cert.id ?? cert.name })} />}
          {total > 0 && currentView === "providers" && <ProviderLedger providers={providers} actions={actions} />}
          {total > 0 && currentView === "accounts" && <AccountLedger accounts={accounts} actions={actions} />}
          {editor && <DomainEditor key={`${editor.kind}:${editor.id ?? "new"}`} request={editor} bundle={bundle} onClose={() => setEditor(null)} />}
          {(inspectedCertificate || inspectedCoverage) && <DomainInspector coverage={inspectedCoverage} certificate={inspectedCertificate}
            now={now} onClose={() => setInspector(null)} />}
        </>}
        {confirmation && <ConfirmDialog open onOpenChange={(open) => { if (!open) setConfirmation(null); }}
          title={t(`domains.action.${confirmation.action}`)}
          description={t(`domains.confirm.${confirmation.action}`, { name: confirmation.name })}
          confirmLabel={t(`domains.action.${confirmation.action}`)} onConfirm={() => { void execute(confirmation); setConfirmation(null); }} />}
      </section>
    </div>
  );
}
