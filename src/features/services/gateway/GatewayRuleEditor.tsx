import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Plus, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { GatewayPathGroup, GatewayRuleConfig } from "@/lib/domain/domains";
import { Button } from "@/components/ui/button";
import { ModalDialog } from "@/components/ui/dialog";
import { FormError, FormField } from "@/components/ui/input";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { SelectMenu } from "@/components/ui/select-menu";
import { SwitchRow } from "@/components/ui/switch";
import { useToast } from "@/components/ui/toast";
import { fetchGatewayRule, saveGatewayRule } from "@/lib/api/domains";
import { useEditorSession } from "@/lib/hooks/useEditorSession";
import { GatewayInput, GatewayUpstreamFields } from "./GatewayUpstreamFields";
import { duplicateGatewayRule, gatewayRuleEdit, newGatewayRule, newGatewayTarget, type GatewayMode } from "./gateway-model";

export type GatewayEditorRequest = { kind: "new" } | { kind: "edit" | "duplicate"; id: string };

function GatewayPathGroupFields({ group, onChange, onRemove, number }: {
  group: GatewayPathGroup;
  onChange: (group: GatewayPathGroup) => void;
  onRemove: () => void;
  number: number;
}) {
  const { t } = useTranslation();
  const rewriteId = useId();
  return (
    <fieldset className="min-w-0 space-y-3 border-t border-hairline pt-2">
      <legend className="text-xs font-medium text-muted">{t("servicesGateway.editor.pathNumber", { number })}</legend>
      <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-start gap-2">
        <GatewayInput label={t("servicesGateway.editor.prefix")} value={group.prefix} placeholder={t("servicesGateway.editor.prefixPlaceholder")}
          onValue={(prefix) => onChange({ ...group, prefix })} />
        <FormField htmlFor={rewriteId} label={t("servicesGateway.editor.rewrite")}>
          <SelectMenu id={rewriteId} variant="field" label={t("servicesGateway.editor.rewrite")}
            options={[
              { value: "preserve", label: t("servicesGateway.rewrite.preserve") },
              { value: "strip_prefix", label: t("servicesGateway.rewrite.strip_prefix") },
            ]}
            value={group.rewrite_mode ?? "preserve"}
            onChange={(rewrite_mode) => onChange({ ...group, rewrite_mode })} />
        </FormField>
        <Button type="button" variant="ghost" size="icon-sm" className="mt-5"
          aria-label={t("servicesGateway.editor.removePath", { number })} onClick={onRemove}>
          <X className="size-3.5" aria-hidden="true" />
        </Button>
      </div>
      <GatewayUpstreamFields upstream={group.upstream} http
        onChange={(upstream) => onChange({ ...group, upstream })} />
    </fieldset>
  );
}

type SaveFeedback = { kind: "validation" | "stale" | "conflict" | "error"; issues: string[] };

type EditorLoad =
  | { kind: "loading" | "unavailable" | "failed" }
  | { kind: "ready"; original: GatewayRuleConfig | null; draft: GatewayRuleConfig };

export function GatewayRuleEditor({ request, onClose }: { request: GatewayEditorRequest | null; onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const { notify } = useToast();
  const formId = useId();
  const id = request && request.kind !== "new" ? request.id : null;
  const kind = request?.kind;
  const session = useEditorSession(request ? `${kind}:${id ?? ""}` : null);
  const savingRef = useRef(false);
  const [load, setLoad] = useState<EditorLoad | null>(null);
  const [revision, setRevision] = useState(0);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<SaveFeedback>();

  useEffect(() => {
    if (!kind) return;
    const controller = new AbortController();
    const current = session.current;
    if (!id) {
      setLoad({ kind: "ready", original: null, draft: newGatewayRule() });
    } else {
      setLoad({ kind: "loading" });
      void fetchGatewayRule(id, controller.signal).then((rule) => {
        if (controller.signal.aborted || current !== session.current) return;
        if (!rule || rule.match_rule.t === "legacy_path_prefix") {
          setLoad({ kind: "unavailable" });
        } else if (kind === "duplicate") {
          setLoad({ kind: "ready", original: null, draft: duplicateGatewayRule(rule, i18n.t("servicesGateway.editor.copyName", { name: rule.name })) });
        } else {
          setLoad({ kind: "ready", original: rule, draft: rule });
        }
      }).catch(() => {
        if (!controller.signal.aborted && current === session.current) setLoad({ kind: "failed" });
      });
    }
    return () => controller.abort();
  }, [id, kind, revision, session, i18n]);

  function close() {
    session.current += 1;
    setLoad(null);
    setSaving(false);
    setFeedback(undefined);
    savingRef.current = false;
    onClose();
  }

  async function submit(draft: GatewayRuleConfig, mode: GatewayMode) {
    if (savingRef.current || load?.kind !== "ready" || feedback?.kind === "stale") return;
    const current = session.current;
    savingRef.current = true;
    setSaving(true);
    setFeedback(undefined);
    const result = await saveGatewayRule(...gatewayRuleEdit(load.original, draft, mode));
    if (current !== session.current) return;
    savingRef.current = false;
    setSaving(false);
    if (result.kind === "success") {
      notify(t("servicesGateway.saved"), "success");
      close();
    } else if (result.kind === "validation" && result.error && typeof result.error === "object" && "issues" in result.error) {
      setFeedback({ kind: "validation", issues: (result.error as { issues: string[] }).issues });
    } else {
      setFeedback({ kind: result.kind, issues: [] });
    }
  }

  function reload() {
    setFeedback(undefined);
    setLoad({ kind: "loading" });
    setRevision((current) => current + 1);
  }

  return (
    <ModalDialog open={request !== null} onOpenChange={(open) => { if (!open) close(); }} size="wide"
      title={t(`servicesGateway.editor.${kind ?? "new"}`)}
      description={t(kind === "duplicate" ? "servicesGateway.editor.duplicateHint" : "servicesGateway.editor.description")}
      closeLabel={t("servicesGateway.close")}
      footer={
        <>
          <Button type="button" size="sm" onClick={close}>{t("forms.cancel")}</Button>
          {load?.kind === "ready" && (
            <Button type="submit" form={formId} variant="primary" size="sm" disabled={saving || feedback?.kind === "stale"}>
              {t("servicesGateway.editor.save")}
            </Button>
          )}
        </>
      }>
      {request && load?.kind === "ready" ? (
        <GatewayRuleForm key={revision} formId={formId} initial={load.draft} saving={saving} feedback={feedback}
          onSubmit={submit} onReload={kind === "edit" ? reload : undefined} />
      ) : request && (
        <div role="status" className="space-y-2 text-sm text-muted">
          <p>{t(`servicesGateway.editor.load.${load?.kind ?? "loading"}`)}</p>
          {load?.kind === "failed" && <Button type="button" size="sm" onClick={reload}>{t("servicesGateway.retry")}</Button>}
        </div>
      )}
    </ModalDialog>
  );
}

function GatewayRuleForm({ formId, initial, saving, feedback, onSubmit, onReload }: {
  formId: string;
  initial: GatewayRuleConfig;
  saving: boolean;
  feedback?: SaveFeedback;
  onSubmit: (draft: GatewayRuleConfig, mode: GatewayMode) => Promise<void>;
  onReload?: () => void;
}) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState(initial);
  const [domainText, setDomainText] = useState(() => initial.domains?.join(", ") ?? "");
  const [mode, setMode] = useState<GatewayMode>(initial.match_rule.t === "sni_proxy" ? "sni_proxy" : "host");
  const groups = draft.match_rule.t === "host" ? draft.match_rule.path_groups ?? [] : [];
  const hasHttpSettings = groups.length > 0 || Boolean(draft.upstream.request_headers?.length)
    || draft.upstream.client_ip_headers === "standard";

  function updatePaths(path_groups: GatewayPathGroup[]) {
    setDraft((current) => ({ ...current, match_rule: {
      ...(current.match_rule.t === "host" ? current.match_rule : {}),
      t: "host", path_groups,
    } }));
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    void onSubmit(draft, mode);
  }

  const invalidFields = [...new Set(feedback?.issues.map((issue) => {
    if (issue.startsWith("domains")) return "domains";
    if (issue.startsWith("match_rule")) return "paths";
    if (issue.startsWith("upstream")) return "upstream";
    return "config";
  }))];

  return (
    <form id={formId} data-slot="proxy-rule-form" onSubmit={handleSubmit} className="text-ink">
      <fieldset disabled={saving} className="min-w-0 space-y-4">
        <SegmentedControl variant="field" ariaLabel={t("servicesGateway.columns.mode")} value={mode}
          options={[
            { value: "host", label: t("servicesGateway.editor.host") },
            { value: "sni_proxy", label: t("servicesGateway.mode.sni_proxy") },
          ]}
          onChange={setMode} />
        {mode === "sni_proxy" && draft.match_rule.t === "host" && hasHttpSettings && (
          <p className="text-xs text-warn">{t("servicesGateway.editor.modeChange")}</p>
        )}
        <div className="grid items-start gap-3 sm:grid-cols-2">
          <GatewayInput label={t("servicesGateway.editor.name")} value={draft.name}
            onValue={(name) => setDraft((current) => ({ ...current, name }))} />
          <SwitchRow label={t("servicesGateway.editor.enabled")} checked={draft.enable}
            info={t("servicesGateway.editor.enabledHint")}
            onChange={(enable) => setDraft((current) => ({ ...current, enable }))} />
        </div>
        <div className="space-y-1">
          <GatewayInput label={t("servicesGateway.editor.domains")} value={domainText} placeholder={t("servicesGateway.editor.domainsPlaceholder")}
            error={invalidFields.includes("domains") ? t("servicesGateway.editor.validation.domains") : undefined}
            onValue={(value) => {
              setDomainText(value);
              setDraft((current) => ({ ...current, domains: value.split(/[\s,，]+/).filter(Boolean) }));
            }} />
          <p className="text-xs text-muted">{t("servicesGateway.editor.domainsHint")}</p>
        </div>
        <section className="space-y-2 border-t border-hairline pt-3">
          <h3 className="text-sm font-semibold">{t("servicesGateway.editor.defaultUpstream")}</h3>
          <GatewayUpstreamFields upstream={draft.upstream} http={mode === "host"}
            onChange={(upstream) => setDraft((current) => ({ ...current, upstream }))} />
          {invalidFields.includes("upstream") && <FormError>{t("servicesGateway.editor.validation.upstream")}</FormError>}
        </section>
        {mode === "host" && (
          <section className="space-y-3 border-t border-hairline pt-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold">{t("servicesGateway.editor.pathGroups")}</h3>
              <Button type="button" size="xs" onClick={() => updatePaths([
                ...groups, { prefix: "", rewrite_mode: "preserve", upstream: { targets: [newGatewayTarget()] } },
              ])}>
                <Plus className="size-3.5" aria-hidden="true" />
                {t("servicesGateway.editor.addPath")}
              </Button>
            </div>
            {groups.map((group, index) => (
              <GatewayPathGroupFields key={index} group={group} number={index + 1}
                onChange={(next) => updatePaths(groups.map((item, i) => i === index ? next : item))}
                onRemove={() => updatePaths(groups.filter((_, i) => i !== index))} />
            ))}
            {invalidFields.includes("paths") && <FormError>{t("servicesGateway.editor.validation.paths")}</FormError>}
          </section>
        )}
        {feedback && (
          <div className="space-y-2">
            <FormError>{t(`servicesGateway.editor.result.${feedback.kind}`)}</FormError>
            {onReload && feedback.kind === "stale" && (
              <Button type="button" size="sm" onClick={onReload}>{t("servicesGateway.editor.reload")}</Button>
            )}
          </div>
        )}
      </fieldset>
    </form>
  );
}
