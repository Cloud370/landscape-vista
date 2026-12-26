import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from "react";
import { RefreshCw } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { ModalDialog } from "@/components/ui/dialog";
import { FormError, FormField, Input } from "@/components/ui/input";
import { SegmentedControl, type SegmentedOption } from "@/components/ui/segmented-control";
import { SelectMenu } from "@/components/ui/select-menu";
import { useToast } from "@/components/ui/toast";
import { saveDnsRule } from "@/lib/api/dns";
import { ProtocolPill } from "./DnsBadges";
import { DnsSourceBuilder } from "./DnsSourceBuilder";
import {
  suggestNextRuleIndex,
  type DnsFilterKind,
  type DnsFlowMarkActionKind,
  type DnsRuleConfig,
  type DnsRuleSource,
  type DnsUpstreamIndexItem,
} from "./dns-workbench-model";

interface DnsRuleModalProps {
  open: boolean;
  rule: DnsRuleConfig | null;
  defaultFlowId: number;
  existingFlowRules: readonly { index: number }[];
  upstreams: readonly DnsUpstreamIndexItem[];
  onOpenChange: (open: boolean) => void;
  onReload: () => Promise<void>;
}

interface RuleDraft {
  name: string;
  flowId: string;
  index: string;
  enable: boolean;
  filter: DnsFilterKind;
  upstreamId: string;
  source: DnsRuleSource[];
  markAction: DnsFlowMarkActionKind;
  markFlowId: string;
  allowReusePort: boolean;
}

function buildRuleDraft(
  rule: DnsRuleConfig | null,
  defaultFlowId: number,
  existingFlowRules: readonly { index: number }[],
  upstreams: readonly DnsUpstreamIndexItem[],
): RuleDraft {
  if (rule) {
    return {
      name: rule.name,
      flowId: String(rule.flow_id),
      index: String(rule.index),
      enable: rule.enable,
      filter: rule.filter,
      upstreamId: rule.upstream_id,
      source: structuredClone(rule.source),
      markAction: rule.mark.action.t,
      markFlowId: String(rule.mark.flow_id),
      allowReusePort: rule.mark.allow_reuse_port,
    };
  }
  return {
    name: "",
    flowId: String(defaultFlowId),
    index: String(suggestNextRuleIndex(existingFlowRules)),
    enable: true,
    filter: "unfilter",
    upstreamId: upstreams[0]?.id ?? "",
    source: [],
    markAction: "keep_going",
    markFlowId: "0",
    allowReusePort: false,
  };
}

export function DnsRuleModal({
  open,
  rule,
  defaultFlowId,
  existingFlowRules,
  upstreams,
  onOpenChange,
  onReload,
}: DnsRuleModalProps) {
  const { t } = useTranslation();
  const { notify } = useToast();
  const formId = useId();
  const isEdit = Boolean(rule?.id);

  const [snapshot, setSnapshot] = useState<DnsRuleConfig | null>(rule);
  const [draft, setDraft] = useState<RuleDraft>(() =>
    buildRuleDraft(rule, defaultFlowId, existingFlowRules, upstreams),
  );
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<string, string>>>({});
  const [submitError, setSubmitError] = useState<{ kind: "stale" | "error"; message: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [reloading, setReloading] = useState(false);

  const openKey = open ? (rule?.id ?? "new") : null;
  const lastInitKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (!openKey) {
      lastInitKeyRef.current = null;
      return;
    }
    if (lastInitKeyRef.current === openKey) return;
    lastInitKeyRef.current = openKey;
    setSnapshot(rule);
    setDraft(buildRuleDraft(rule, defaultFlowId, existingFlowRules, upstreams));
    setFieldErrors({});
    setSubmitError(null);
    setSaving(false);
  }, [openKey, rule, defaultFlowId, existingFlowRules, upstreams]);

  const filterOptions = useMemo<SegmentedOption<DnsFilterKind>[]>(
    () => [
      { value: "unfilter", label: t("networkDns.pipeline.filterUnfilter") },
      { value: "only_ipv4", label: t("networkDns.pipeline.filterIpv4") },
      { value: "only_ipv6", label: t("networkDns.pipeline.filterIpv6") },
    ],
    [t],
  );

  const markActionOptions = useMemo<SegmentedOption<DnsFlowMarkActionKind>[]>(
    () => [
      { value: "keep_going", label: t("networkDns.probe.markKeepGoing") },
      { value: "direct", label: t("networkDns.probe.markDirect") },
      { value: "redirect", label: t("networkDns.probe.markRedirect", { id: draft.markFlowId || "0" }) },
      { value: "drop", label: t("networkDns.probe.markDrop") },
    ],
    [draft.markFlowId, t],
  );

  const upstreamOptions = useMemo(
    () =>
      upstreams.map((item) => ({
        value: item.id,
        label: item.displayName,
        icon: <ProtocolPill mode={item.modeKind} />,
        description: item.endpointSummary,
      })),
    [upstreams],
  );

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (saving) return;
    setFieldErrors({});
    setSubmitError(null);

    const parsedFlow = Number(draft.flowId);
    const parsedIndex = Number(draft.index);
    const parsedMarkFlow = Number(draft.markFlowId || "0");
    const nextErrors: Partial<Record<string, string>> = {};

    if (!Number.isInteger(parsedFlow) || parsedFlow < 0 || parsedFlow > 255) {
      nextErrors.flow_id = t("networkDns.errors.invalidFlowId");
    }
    if (!Number.isInteger(parsedIndex) || parsedIndex < 0) {
      nextErrors.index = t("networkDns.errors.invalidIndex");
    }
    if (!draft.upstreamId) {
      nextErrors.upstream_id = t("networkDns.errors.invalidUpstream");
    }
    if (
      draft.markAction === "redirect" &&
      (!Number.isInteger(parsedMarkFlow) || parsedMarkFlow < 0 || parsedMarkFlow > 255)
    ) {
      nextErrors.mark_flow_id = t("networkDns.errors.invalidFlowId");
    }

    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      return;
    }

    const mark = {
      action: { t: draft.markAction },
      flow_id: draft.markAction === "redirect" ? parsedMarkFlow : 0,
      allow_reuse_port: draft.allowReusePort,
    };

    setSaving(true);
    const res = snapshot
      ? await saveDnsRule(snapshot, {
          name: draft.name.trim(),
          index: parsedIndex,
          enable: draft.enable,
          filter: draft.filter,
          upstream_id: draft.upstreamId,
          source: draft.source,
          mark,
        })
      : await saveDnsRule(null, {
          name: draft.name.trim(),
          flow_id: parsedFlow,
          index: parsedIndex,
          enable: draft.enable,
          filter: draft.filter,
          upstream_id: draft.upstreamId,
          source: draft.source,
          qos: null,
          mark,
        });
    setSaving(false);

    if (res.kind === "success") {
      const displayName = draft.name.trim() || `#${parsedIndex}`;
      notify(
        t(isEdit ? "networkDns.ruleModal.savedToast" : "networkDns.ruleModal.createdToast", {
          name: displayName,
        }),
        "success",
      );
      onOpenChange(false);
      return;
    }

    if (res.kind === "validation") {
      const issues =
        (res.error as { issues?: readonly string[] } | undefined)?.issues ?? [];
      const mapped: Partial<Record<string, string>> = {};
      for (const issue of issues) {
        if (issue === "dns_rule.cannot_change_flow") {
          mapped.flow_id = t("networkDns.errors.cannotChangeFlow");
        } else if (issue.startsWith("index")) {
          mapped.index = t("networkDns.errors.invalidIndex");
        } else if (issue.startsWith("flow_id")) {
          mapped.flow_id = t("networkDns.errors.invalidFlowId");
        } else if (issue.startsWith("upstream_id")) {
          mapped.upstream_id = t("networkDns.errors.invalidUpstream");
        }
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
    setReloading(true);
    try {
      await onReload();
      onOpenChange(false);
    } finally {
      setReloading(false);
    }
  };

  return (
    <ModalDialog
      open={open}
      onOpenChange={onOpenChange}
      size="wide"
      title={t(isEdit ? "networkDns.ruleModal.editTitle" : "networkDns.ruleModal.createTitle")}
      description={t(isEdit ? "networkDns.ruleModal.editDesc" : "networkDns.ruleModal.createDesc")}
      closeLabel={t("networkDns.ruleModal.close")}
      footer={
        <>
          <Button
            type="button"
            variant="secondary"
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
            data-action="submit-dns-rule"
            disabled={saving || upstreams.length === 0}
          >
            {t(
              saving
                ? "networkDns.ruleModal.saving"
                : isEdit
                  ? "networkDns.ruleModal.save"
                  : "networkDns.ruleModal.create",
            )}
          </Button>
        </>
      }
    >
      <form id={formId} noValidate onSubmit={(event) => void handleSubmit(event)} className="space-y-4">
        {submitError ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-danger/30 bg-danger-soft px-3 py-2 text-xs text-danger">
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
          <FormField htmlFor={`${formId}-name`} label={t("networkDns.ruleModal.name")}>
            <Input
              id={`${formId}-name`}
              type="text"
              disabled={saving}
              value={draft.name}
              onChange={(event) => setDraft((prev) => ({ ...prev, name: event.target.value }))}
              placeholder={t("networkDns.ruleModal.namePlaceholder")}
            />
          </FormField>

          <FormField
            htmlFor={`${formId}-index`}
            label={t("networkDns.ruleModal.index")}
            error={fieldErrors.index}
          >
            <Input
              id={`${formId}-index`}
              type="number"
              min={0}
              step={1}
              disabled={saving}
              aria-invalid={Boolean(fieldErrors.index)}
              aria-describedby={fieldErrors.index ? `${formId}-index-error` : undefined}
              value={draft.index}
              onChange={(event) => setDraft((prev) => ({ ...prev, index: event.target.value }))}
            />
            <p className="text-[0.6875rem] text-hint">{t("networkDns.ruleModal.indexHint")}</p>
          </FormField>
        </div>

        <div className="grid grid-cols-1 items-start gap-3.5 sm:grid-cols-2">
          <FormField
            htmlFor={`${formId}-flow`}
            label={t("networkDns.ruleModal.flowId")}
            error={fieldErrors.flow_id}
          >
            <Input
              id={`${formId}-flow`}
              type="number"
              min={0}
              max={255}
              step={1}
              disabled={saving || isEdit}
              aria-invalid={Boolean(fieldErrors.flow_id)}
              aria-describedby={fieldErrors.flow_id ? `${formId}-flow-error` : undefined}
              value={draft.flowId}
              onChange={(event) => setDraft((prev) => ({ ...prev, flowId: event.target.value }))}
            />
            {isEdit ? (
              <p className="text-[0.6875rem] text-hint">
                {t("networkDns.ruleModal.flowLockedHint")}
              </p>
            ) : null}
          </FormField>

          <div className="grid min-w-0 content-start gap-1.5">
            <span className="text-[13px] font-medium text-ink">
              {t("networkDns.ruleModal.upstream")}
            </span>
            {upstreamOptions.length > 0 ? (
              <SelectMenu
                variant="field"
                label={t("networkDns.ruleModal.upstream")}
                value={draft.upstreamId}
                options={upstreamOptions}
                onChange={(next) => {
                  setDraft((prev) => ({ ...prev, upstreamId: next }));
                  setFieldErrors((prev) => ({ ...prev, upstream_id: undefined }));
                }}
                disabled={saving}
              />
            ) : (
              <p className="rounded-control border border-warn/30 bg-warn-soft px-3 py-2 text-xs text-warn">
                {t("networkDns.ruleModal.upstreamEmpty")}
              </p>
            )}
            {fieldErrors.upstream_id ? <FormError>{fieldErrors.upstream_id}</FormError> : null}
          </div>
        </div>

        {/* Enable toggle & Answer filter */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-control border border-hairline bg-surface-subtle/30 px-3 py-2.5">
          <div className="flex items-center gap-2.5">
            <Switch
              checked={draft.enable}
              aria-label={t("networkDns.ruleModal.enable")}
              disabled={saving}
              onCheckedChange={(checked) => setDraft((prev) => ({ ...prev, enable: checked }))}
            />
            <span className="text-xs font-medium text-ink">{t("networkDns.ruleModal.enable")}</span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-muted">{t("networkDns.ruleModal.filter")}</span>
            <SegmentedControl
              options={filterOptions}
              value={draft.filter}
              onChange={(next) => setDraft((prev) => ({ ...prev, filter: next }))}
              ariaLabel={t("networkDns.ruleModal.filter")}
              disabled={saving}
            />
          </div>
        </div>

        {/* Interactive Match Source Builder */}
        <DnsSourceBuilder
          sources={draft.source}
          emptyHintKey="networkDns.sourceBuilder.emptyRuleHint"
          disabled={saving}
          onChange={(next) => setDraft((prev) => ({ ...prev, source: next }))}
        />

        {/* Flow Mark / Routing Action */}
        <div className="space-y-2.5 rounded-control border border-hairline bg-surface-subtle/20 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-medium text-ink">
              {t("networkDns.ruleModal.markSection")}
            </span>
            <SegmentedControl
              options={markActionOptions}
              value={draft.markAction}
              onChange={(next) => setDraft((prev) => ({ ...prev, markAction: next }))}
              ariaLabel={t("networkDns.ruleModal.markAction")}
              disabled={saving}
            />
          </div>

          <div className="flex flex-wrap items-end justify-between gap-3">
            {draft.markAction === "redirect" ? (
              <div className="w-40">
                <FormField
                  htmlFor={`${formId}-mark-flow`}
                  label={t("networkDns.ruleModal.markTargetFlow")}
                  error={fieldErrors.mark_flow_id}
                >
                  <Input
                    id={`${formId}-mark-flow`}
                    type="number"
                    min={0}
                    max={255}
                    step={1}
                    disabled={saving}
                    value={draft.markFlowId}
                    onChange={(event) =>
                      setDraft((prev) => ({ ...prev, markFlowId: event.target.value }))
                    }
                  />
                </FormField>
              </div>
            ) : null}

            <div className="flex items-center gap-2.5">
              <Switch
                checked={draft.allowReusePort}
                aria-label={t("networkDns.ruleModal.markReusePort")}
                disabled={saving}
                onCheckedChange={(checked) =>
                  setDraft((prev) => ({ ...prev, allowReusePort: checked }))
                }
              />
              <span className="text-xs text-muted">{t("networkDns.ruleModal.markReusePort")}</span>
            </div>
          </div>
        </div>
      </form>
    </ModalDialog>
  );
}
