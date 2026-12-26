import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import type { ApiDdnsJob, CertAccountConfig, CertConfig, DnsProviderProfile } from "@/lib/domain/domains";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { ModalDialog } from "@/components/ui/dialog";
import { FormError } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import {
  checkProviderCredentials, fetchCertificate, fetchCertificateAccount, fetchDdnsJob, fetchProviderProfile,
  saveCertificate, saveCertificateAccount, saveDdnsJob, saveProviderProfile,
} from "@/lib/api/domains";
import { useEditorSession } from "@/lib/hooks/useEditorSession";
import { AccountFields, CertificateFields } from "./CertificateFields";
import { DdnsFields, ProviderFields } from "./DdnsFields";
import type { EditorKind } from "./DomainLedgers";
import type { DraftFieldsProps } from "./EditorFields";
import { providerDefaults, validateAccountDraft, validateCertificateDraft, validateJobDraft, validateProviderDraft } from "./editor-model";
import type { DomainBundle } from "./workbench-model";

export interface EditorRequest { kind: EditorKind; id?: string; validate?: boolean }

interface EntityEditorProps<T extends object> {
  request: EditorRequest;
  onClose: () => void;
  initial: T;
  load: (id: string, signal: AbortSignal) => Promise<T | null>;
  validate: (draft: T) => string[];
  save: (original: T | null, draft: T) => Promise<{ kind: string; error?: unknown }>;
  fields: (props: DraftFieldsProps<T>) => ReactNode;
  verify?: (draft: T, signal: AbortSignal) => Promise<unknown>;
}

function EntityEditor<T extends object>({ request, onClose, initial, load, validate, save, verify, fields }: EntityEditorProps<T>) {
  const { t } = useTranslation();
  const { notify } = useToast();
  const formId = useId();
  const [revision, setRevision] = useState(0);
  const session = useEditorSession(revision);
  const [original, setOriginal] = useState<T | null>(null);
  const [draft, setDraft] = useState<T | null>(() => request.id ? null : initial);
  const [loadFailed, setLoadFailed] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [failure, setFailure] = useState<string>();
  const [busy, setBusy] = useState(false);
  const verifyAbort = useRef<AbortController | null>(null);
  const { id } = request;

  useEffect(() => {
    if (!id) return;
    const abort = new AbortController();
    const call = session.current;
    void load(id, abort.signal).then((loaded) => {
      if (abort.signal.aborted || call !== session.current) return;
      if (!loaded) { setLoadFailed(true); return; }
      setOriginal(loaded);
      setDraft(loaded);
    }).catch(() => {
      if (!abort.signal.aborted && call === session.current) setLoadFailed(true);
    });
    return () => abort.abort();
  }, [id, load, revision, session]);

  useEffect(() => () => verifyAbort.current?.abort(), []);

  function reload() {
    setDraft(null);
    setOriginal(null);
    setErrors([]);
    setFailure(undefined);
    setLoadFailed(false);
    setRevision(revision + 1);
  }

  async function submit(intent: "save" | "verify") {
    if (!draft || busy || (intent === "save" && failure === "stale")) return;
    const call = session.current;
    const issues = validate(draft);
    setErrors(issues);
    setFailure(undefined);
    if (issues.length) return;
    setBusy(true);
    try {
      if (intent === "verify" && verify) {
        const abort = new AbortController();
        verifyAbort.current = abort;
        await verify(draft, abort.signal);
        if (call === session.current) notify(t("domains.verified"), "success");
      } else {
        const result = await save(original, draft);
        if (call !== session.current) return;
        if (result.kind === "success") {
          notify(t("domains.saved"), "success");
          onClose();
        } else {
          setFailure(result.kind);
          if (result.kind === "validation" && result.error && typeof result.error === "object"
            && "issues" in result.error && Array.isArray(result.error.issues)) {
            setErrors(result.error.issues.filter((issue): issue is string => typeof issue === "string"));
          }
        }
      }
    } catch {
      if (call === session.current) setFailure(intent === "verify" ? "verify" : "error");
    } finally {
      if (call === session.current) setBusy(false);
    }
  }

  const title = t(request.validate ? "domains.verifyProvider" : `domains.${id ? "edit" : "create"}.${request.kind}`);
  return (
    <ModalDialog open onOpenChange={(open) => { if (!open) onClose(); }} title={title}
      size={request.kind === "ddns" || request.kind === "certificates" ? "wide" : "default"}
      description={request.validate ? t("domains.verifyProviderDetail") : undefined}
      closeLabel={t("command.close")}
      footer={<div className="flex w-full flex-wrap justify-between gap-2">
        <Button type="button" size="sm" onClick={onClose}>{t("forms.cancel")}</Button>
        <div className="flex flex-wrap justify-end gap-2">
          {verify && <Button type="button" size="sm" disabled={busy || !draft} onClick={() => void submit("verify")}>{t("domains.action.validate")}</Button>}
          <Button type="submit" variant="primary" size="sm" form={formId} disabled={busy || !draft || failure === "stale"}>{t("domains.action.save")}</Button>
        </div>
      </div>}>
      {loadFailed ? <div className="flex flex-wrap items-center justify-between gap-2">
        <FormError>{t("domains.loadEditError")}</FormError>
        <Button type="button" size="xs" onClick={reload}>{t("domains.action.retry")}</Button>
      </div> : !draft ? <p role="status" className="text-sm text-muted">{t("domains.loading")}</p> : (
        <form id={formId} className="grid min-w-0 gap-3" noValidate onSubmit={(event) => { event.preventDefault(); void submit("save"); }}>
          {failure && <div className="flex flex-wrap items-center justify-between gap-2">
            <FormError>{t(`domains.failure.${failure}`, { defaultValue: t("domains.failure.error") })}</FormError>
            {failure === "stale" && <Button type="button" size="xs" onClick={reload}>{t("domains.action.reload")}</Button>}
          </div>}
          {fields({ draft, setDraft, errors, disabled: busy })}
        </form>
      )}
    </ModalDialog>
  );
}

function options(records: readonly { id?: string; name: string }[]) {
  return records.flatMap(({ id, name }) => id ? [{ value: id, label: name }] : []);
}

export function DomainEditor({ request, bundle, onClose }: { request: EditorRequest; bundle: DomainBundle; onClose: () => void }) {
  const props = { request, onClose };
  const providers = options(bundle.providers.filter(({ type }) => type !== "manual"));
  switch (request.kind) {
    case "providers":
      return <EntityEditor<DnsProviderProfile> {...props}
        initial={{ name: "", provider_config: providerDefaults.cloudflare }}
        load={fetchProviderProfile} validate={validateProviderDraft} fields={(props) => <ProviderFields {...props} />}
        save={(original, draft) => original
          ? saveProviderProfile({ ...original, ddns_default_ttl: draft.ddns_default_ttl }, draft)
          : saveProviderProfile(null, draft)}
        verify={(draft, signal) => checkProviderCredentials({ provider_config: draft.provider_config }, signal)} />;
    case "ddns":
      return <EntityEditor<ApiDdnsJob> {...props}
        initial={{ name: "", zone_name: "", provider_profile_id: "", sources: [{ t: "local_wan", family: "ipv4", link_id: "" }], records: [{ name: "@", enable: true }], enable: true }}
        load={fetchDdnsJob} validate={validateJobDraft} fields={(props) => <DdnsFields {...props} providers={providers} />}
        save={(original, draft) => original
          ? saveDdnsJob({ ...original, ttl: draft.ttl, max_ips_per_record: draft.max_ips_per_record }, draft)
          : saveDdnsJob(null, draft)} />;
    case "accounts":
      return <EntityEditor<CertAccountConfig> {...props}
        initial={{ name: "", email: "", provider_config: "lets_encrypt" }}
        load={fetchCertificateAccount} validate={validateAccountDraft} fields={(props) => <AccountFields {...props} />}
        save={(original, draft) => {
          const payload = { ...draft, email: draft.email.trim() };
          return original ? saveCertificateAccount(original, payload) : saveCertificateAccount(null, payload);
        }} />;
    case "certificates":
      return <EntityEditor<CertConfig> {...props}
        initial={{ name: "", domains: [], cert_type: { t: "generated", validity_days: 365 } }}
        load={fetchCertificate} validate={validateCertificateDraft}
        fields={(props) => <CertificateFields {...props} providers={providers} accounts={options(bundle.accounts)} />}
        save={(original, draft) => {
          const payload = { ...draft, domains: draft.domains.map((domain) => domain.trim()).filter(Boolean) };
          return original ? saveCertificate(original, payload) : saveCertificate(null, payload);
        }} />;
  }
}
