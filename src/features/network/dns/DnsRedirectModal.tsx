import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from "react";
import { RefreshCw } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { SelectMenu } from "@/components/ui/select-menu";
import { SwitchRow } from "@/components/ui/switch";
import { ModalDialog } from "@/components/ui/dialog";
import { FormField, Input } from "@/components/ui/input";
import { SegmentedControl, type SegmentedOption } from "@/components/ui/segmented-control";
import { useEditorSession } from "@/lib/hooks/useEditorSession";
import { useToast } from "@/components/ui/toast";
import { saveDnsRedirect } from "@/lib/api/dns";
import { dnsFlowOptions } from "./DnsFlowSelect";
import { DnsSourceBuilder } from "./DnsSourceBuilder";
import {
  parseIpListInput,
  parseDnsInteger,
  pendingDnsSource,
  toggleDnsFlowToken,
  type DnsFlowLane,
  type DnsRedirectAnswerMode,
  type DnsRedirectConfig,
  type DnsRuleSource,
  EMPTY_DNS_SOURCE_TEXT,
} from "./dns-workbench-model";

interface DnsRedirectModalProps {
  open: boolean;
  redirect: DnsRedirectConfig | null;
  flowLanes: readonly DnsFlowLane[];
  onOpenChange: (open: boolean) => void;
  onReload: () => Promise<void>;
}

type ScopeMode = "global" | "custom";

interface RedirectDraft {
  remark: string;
  enable: boolean;
  scope: ScopeMode;
  applyFlowsText: string;
  matchRules: DnsRuleSource[];
  answerMode: DnsRedirectAnswerMode;
  resultIpsText: string;
  blockMetadataQueries: boolean;
}

function buildRedirectDraft(redirect: DnsRedirectConfig | null): RedirectDraft {
  if (!redirect) {
    return {
      remark: "",
      enable: true,
      scope: "global",
      applyFlowsText: "",
      matchRules: [],
      answerMode: "static_ips",
      resultIpsText: "",
      blockMetadataQueries: true,
    };
  }
  return {
    remark: redirect.remark,
    enable: redirect.enable,
    scope: redirect.apply_flows.length === 0 ? "global" : "custom",
    applyFlowsText: redirect.apply_flows.join(", "),
    matchRules: structuredClone(redirect.match_rules),
    answerMode: redirect.answer_mode,
    resultIpsText: redirect.result_info.join(", "),
    blockMetadataQueries: redirect.block_metadata_queries ?? true,
  };
}

function parseFlowIds(raw: string): { ok: true; ids: number[] } | { ok: false } {
  const tokens = raw
    .split(/[\s,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const ids: number[] = [];
  for (const token of tokens) {
    const num = parseDnsInteger(token, 255);
    if (num === null) return { ok: false };
    if (!ids.includes(num)) ids.push(num);
  }
  return { ok: true, ids };
}

export function DnsRedirectModal({
  open,
  redirect,
  flowLanes,
  onOpenChange,
  onReload,
}: DnsRedirectModalProps) {
  const { t } = useTranslation();
  const { notify } = useToast();
  const formId = useId();
  const isEdit = Boolean(redirect?.id);

  const [snapshot, setSnapshot] = useState<DnsRedirectConfig | null>(redirect);
  const [draft, setDraft] = useState<RedirectDraft>(() => buildRedirectDraft(redirect));
  const [sourceText, setSourceText] = useState(EMPTY_DNS_SOURCE_TEXT);
  const [pendingError, setPendingError] = useState<"domain" | "geo" | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<string, string>>>({});
  const [submitError, setSubmitError] = useState<{ kind: "stale" | "error"; message: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [reloading, setReloading] = useState(false);

  const openKey = open ? (redirect?.id ?? "new") : null;
  const sessionRef = useEditorSession(openKey);
  const lastInitKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (!openKey) {
      lastInitKeyRef.current = null;
      return;
    }
    if (lastInitKeyRef.current === openKey) return;
    lastInitKeyRef.current = openKey;
    setSnapshot(redirect);
    setDraft(buildRedirectDraft(redirect));
    setFieldErrors({});
    setSourceText(EMPTY_DNS_SOURCE_TEXT);
    setPendingError(null);
    setSubmitError(null);
    setSaving(false);
    setReloading(false);
  }, [openKey, redirect]);

  const scopeOptions = useMemo<SegmentedOption<ScopeMode>[]>(
    () => [
      { value: "global", label: t("networkDns.redirectModal.scopeGlobal") },
      { value: "custom", label: t("networkDns.redirectModal.scopeCustom") },
    ],
    [t],
  );

  const answerModeOptions = useMemo<SegmentedOption<DnsRedirectAnswerMode>[]>(
    () => [
      { value: "static_ips", label: t("networkDns.redirectModal.answerStatic") },
      { value: "all_local_ips", label: t("networkDns.redirectModal.answerLocal") },
    ],
    [t],
  );

  const parsedCustomFlowSet = useMemo(
    () => new Set(draft.applyFlowsText.split(/[\s,;]+/).map((token) => parseDnsInteger(token, 255))),
    [draft.applyFlowsText],
  );

  const toggleKnownFlow = (flowId: number) => {
    setDraft((prev) => ({ ...prev, applyFlowsText: toggleDnsFlowToken(prev.applyFlowsText, flowId) }));
    setFieldErrors((prev) => ({ ...prev, apply_flows: undefined }));
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (saving || reloading) return;
    setFieldErrors({});
    setSubmitError(null);

    const nextErrors: Partial<Record<string, string>> = {};
    let applyFlows: number[] = [];
    if (draft.scope === "custom") {
      const parsedFlows = parseFlowIds(draft.applyFlowsText);
      if (!parsedFlows.ok || parsedFlows.ids.length === 0) {
        nextErrors.apply_flows = t("networkDns.errors.invalidApplyFlows");
      } else {
        applyFlows = parsedFlows.ids;
      }
    }

    const pendingSource = pendingDnsSource(sourceText);
    setPendingError(pendingSource);
    if (!pendingSource && draft.enable && draft.matchRules.length === 0) {
      nextErrors.match_rules = t("networkDns.errors.missingMatchRules");
    }

    if (pendingSource || Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      return;
    }

    const resultInfo =
      draft.answerMode === "static_ips" ? parseIpListInput(draft.resultIpsText) : [];

    const callSession = sessionRef.current;
    setSaving(true);
    const payload = {
      remark: draft.remark.trim(),
      enable: draft.enable,
      apply_flows: applyFlows,
      match_rules: draft.matchRules,
      answer_mode: draft.answerMode,
      result_info: resultInfo,
      block_metadata_queries: draft.blockMetadataQueries,
    };

    const res = snapshot
      ? await saveDnsRedirect(snapshot, payload)
      : await saveDnsRedirect(null, payload);
    if (sessionRef.current !== callSession) return;
    setSaving(false);

    if (res.kind === "success") {
      const firstSource = draft.matchRules[0];
      const fallback = firstSource
        ? firstSource.t === "geo_key"
          ? firstSource.key
          : firstSource.value
        : "";
      const displayName = draft.remark.trim() || fallback;
      notify(
        t(
          isEdit
            ? "networkDns.redirectModal.savedToast"
            : "networkDns.redirectModal.createdToast",
          { name: displayName },
        ),
        "success",
      );
      onOpenChange(false);
      return;
    }

    if (res.kind === "validation") {
      const issues =
        (res.error as { issues?: readonly string[]; errorId?: string } | undefined);
      const validation = issues?.issues ?? (issues?.errorId ? [issues.errorId] : []);
      const mapped: Partial<Record<string, string>> = {};
      for (const issue of validation) {
        if (issue.startsWith("match_rules")) mapped.match_rules = t("networkDns.errors.missingMatchRules");
        else if (issue.startsWith("result_info")) mapped.result_info = t("networkDns.errors.invalidResultIps");
        else if (issue.startsWith("apply_flows")) mapped.apply_flows = t("networkDns.errors.invalidApplyFlows");
      }
      setFieldErrors(mapped);
      if (Object.keys(mapped).length === 0) {
        setSubmitError({ kind: "error", message: t("networkDns.errors.validationFailed") });
      }
      return;
    }

    if (res.kind === "stale") {
      setSubmitError({ kind: "stale", message: t("networkDns.errors.stale") });
    } else if (res.kind === "conflict") {
      setSubmitError({ kind: "error", message: t("networkDns.errors.conflict") });
    } else {
      setSubmitError({ kind: "error", message: t("networkDns.errors.saveFailed") });
    }
  };

  const handleReload = async () => {
    const callSession = sessionRef.current;
    setReloading(true);
    try {
      await onReload();
      if (sessionRef.current === callSession) onOpenChange(false);
    } finally {
      if (sessionRef.current === callSession) setReloading(false);
    }
  };

  const isEmptyStaticIps =
    draft.answerMode === "static_ips" && parseIpListInput(draft.resultIpsText).length === 0;

  return (
    <ModalDialog
      open={open}
      onOpenChange={onOpenChange}
      size="wide"
      title={t(
        isEdit
          ? "networkDns.redirectModal.editTitle"
          : "networkDns.redirectModal.createTitle",
      )}
      description={t(
        isEdit
          ? "networkDns.redirectModal.editDesc"
          : "networkDns.redirectModal.createDesc",
      )}
      closeLabel={t("networkDns.redirectModal.close")}
      footer={
        <>
          <Button
            type="button"
            variant="secondary" className="mr-auto"
            size="sm"
            disabled={saving}
            onClick={() => onOpenChange(false)}
          >
            {t("forms.cancel")}
          </Button>
          <Button
            type="submit"
            form={formId}
            variant="primary"
            size="sm"
            data-action="submit-dns-redirect"
            disabled={saving}
          >
            {t(
              saving
                ? "networkDns.redirectModal.saving"
                : isEdit
                  ? "networkDns.redirectModal.save"
                  : "networkDns.redirectModal.create",
            )}
          </Button>
        </>
      }
    >
      <form id={formId} noValidate onSubmit={(event) => void handleSubmit(event)} className="space-y-4">
        {submitError ? (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-danger/30 bg-danger-soft px-3 py-2 text-xs text-danger">
            <span>{submitError.message}</span>
            {submitError.kind === "stale" ? (
              <Button
                type="button"
                variant="secondary"
                size="xs"
                disabled={reloading}
                onClick={() => void handleReload()}
              >
                <RefreshCw className="size-3" strokeWidth={1.8} aria-hidden="true" />
                <span>{t("networkDns.errors.reload")}</span>
              </Button>
            ) : null}
          </div>
        ) : null}

        <div className="grid grid-cols-1 items-start gap-3.5 sm:grid-cols-2">
          <FormField htmlFor={`${formId}-remark`} label={t("networkDns.redirectModal.remark")}>
            <Input
              id={`${formId}-remark`}
              type="text"
              disabled={saving}
              value={draft.remark}
              onChange={(event) => setDraft((prev) => ({ ...prev, remark: event.target.value }))}
              placeholder={t("networkDns.redirectModal.remarkPlaceholder")}
            />
          </FormField>

          <SwitchRow
            label={t("networkDns.redirectModal.enable")}
            disabled={saving}
            checked={draft.enable}
            onChange={(enable) => setDraft((prev) => ({ ...prev, enable }))}
          />
        </div>

        {/* Scope: Global vs Specific Flows */}
        <div className="space-y-2.5 border-t border-hairline pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-medium text-ink">
              {t("networkDns.redirectModal.scope")}
            </span>
            <SegmentedControl
              variant="field"
              options={scopeOptions}
              value={draft.scope}
              onChange={(next) => {
                setDraft((prev) => ({ ...prev, scope: next }));
                setFieldErrors((prev) => ({ ...prev, apply_flows: undefined }));
              }}
              ariaLabel={t("networkDns.redirectModal.scope")}
              disabled={saving}
            />
          </div>

          {draft.scope === "custom" ? (
            <div className="grid items-start gap-2 sm:grid-cols-2">
              <FormField htmlFor={`${formId}-flow-picker`} label={t("networkDns.workbench.addScopeFlow")}>
                <SelectMenu id={`${formId}-flow-picker`} variant="field" searchable
                  label={t("networkDns.workbench.addScopeFlow")} value="" disabled={saving}
                  options={dnsFlowOptions(flowLanes, t).map((option) => ({
                    ...option,
                    label: parsedCustomFlowSet.has(Number(option.value))
                      ? t("networkDns.workbench.removeScopeFlow", { name: option.label }) : option.label,
                  }))}
                  onChange={(value) => toggleKnownFlow(Number(value))} />
              </FormField>
              <FormField
                htmlFor={`${formId}-flows`}
                label={t("networkDns.redirectModal.applyFlows")}
                error={fieldErrors.apply_flows}
              >
                <Input
                  id={`${formId}-flows`}
                  type="text"
                  disabled={saving}
                  aria-invalid={Boolean(fieldErrors.apply_flows)}
                  aria-describedby={fieldErrors.apply_flows ? `${formId}-flows-error` : undefined}
                  value={draft.applyFlowsText}
                  onChange={(event) =>
                    setDraft((prev) => ({ ...prev, applyFlowsText: event.target.value }))
                  }
                  placeholder={t("networkDns.redirectModal.applyFlowsPlaceholder")}
                />
              </FormField>
            </div>
          ) : null}
        </div>

        {/* Match Rules Builder */}
        <DnsSourceBuilder
          text={sourceText}
          onTextChange={(next) => {
            setSourceText(next);
            setPendingError(null);
          }}
          pendingError={pendingError}
          sources={draft.matchRules}
          emptyHintKey="networkDns.sourceBuilder.emptyRedirectHint"
          error={fieldErrors.match_rules}
          disabled={saving}
          onChange={(next) => {
            setDraft((prev) => ({ ...prev, matchRules: next }));
            setFieldErrors((prev) => ({ ...prev, match_rules: undefined }));
          }}
        />

        {/* Answer Mode & Result IPs */}
        <div className="space-y-3 border-t border-hairline pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-1 text-xs font-medium text-ink">
              <GuideHoverCard topic="dnsRedirects" facts={[]}>
                {t("networkDns.redirectModal.answerMode")}
              </GuideHoverCard>
            </span>
            <SegmentedControl
              variant="field"
              options={answerModeOptions}
              value={draft.answerMode}
              onChange={(next) => {
                setDraft((prev) => ({ ...prev, answerMode: next }));
                setFieldErrors((prev) => ({ ...prev, result_info: undefined }));
              }}
              ariaLabel={t("networkDns.redirectModal.answerMode")}
              disabled={saving}
            />
          </div>

          {draft.answerMode === "static_ips" ? (
            <div className="space-y-1.5">
              <FormField
                htmlFor={`${formId}-result-ips`}
                label={t("networkDns.redirectModal.resultIps")}
                error={fieldErrors.result_info}
              >
                <Input
                  id={`${formId}-result-ips`}
                  type="text"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  disabled={saving}
                  aria-invalid={Boolean(fieldErrors.result_info)}
                  aria-describedby={
                    fieldErrors.result_info ? `${formId}-result-ips-error` : undefined
                  }
                  value={draft.resultIpsText}
                  onChange={(event) =>
                    setDraft((prev) => ({ ...prev, resultIpsText: event.target.value }))
                  }
                  placeholder={t("networkDns.redirectModal.resultIpsPlaceholder")}
                />
              </FormField>
              {isEmptyStaticIps ? (
                <p className="text-[0.6875rem] text-dns-block">
                  {t("networkDns.redirectModal.resultIpsBlockHint")}
                </p>
              ) : null}
            </div>
          ) : null}

          <SwitchRow
            label={t("networkDns.redirectModal.blockMetadata")}
            info={t("networkDns.redirectModal.blockMetadataHint")}
            guideTopic="dnsRedirects"
            disabled={saving}
            checked={draft.blockMetadataQueries}
            onChange={(blockMetadataQueries) => setDraft((prev) => ({ ...prev, blockMetadataQueries }))}
          />
        </div>
      </form>
    </ModalDialog>
  );
}
