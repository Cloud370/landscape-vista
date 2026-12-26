import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from "react";
import { RefreshCw } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { SwitchRow } from "@/components/ui/switch";
import { ModalDialog } from "@/components/ui/dialog";
import { FormField, Input } from "@/components/ui/input";
import { SegmentedControl, type SegmentedOption } from "@/components/ui/segmented-control";
import { SelectMenu } from "@/components/ui/select-menu";
import { useEditorSession } from "@/lib/hooks/useEditorSession";
import { useToast } from "@/components/ui/toast";
import { parseRulePriority, RULE_PRIORITY_MAX } from "@/lib/domain/policy";
import { saveDnsRule } from "@/lib/api/dns";
import { ProtocolPill } from "./DnsBadges";
import { DnsFlowSelect } from "./DnsFlowSelect";
import { DnsSourceBuilder } from "./DnsSourceBuilder";
import {
  extractApiErrorId,
  hasDnsRuleIndexConflict,
  suggestNextRuleIndex,
  validateDnsRuleDraft,
  parseDnsInteger,
  findEarlierDnsRule,
  type DnsFlowLane,
  type DnsFilterKind,
  type DnsFlowMarkActionKind,
  type DnsRuleConfig,
  type DnsRuleSource,
  EMPTY_DNS_SOURCE_TEXT,
  type DnsUpstreamIndexItem,
} from "./dns-workbench-model";

interface DnsRuleModalProps {
  open: boolean;
  rule: DnsRuleConfig | null;
  defaultFlowId: number;
  flowLanes: readonly DnsFlowLane[];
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
  existingFlowRules: DnsFlowLane["rules"],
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
  flowLanes,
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
    buildRuleDraft(rule, defaultFlowId, flowLanes.find((lane) => lane.flowId === defaultFlowId)?.rules ?? [], upstreams),
  );
  const [sourceText, setSourceText] = useState(EMPTY_DNS_SOURCE_TEXT);
  const [pendingError, setPendingError] = useState<"domain" | "geo" | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<string, string>>>({});
  const [submitError, setSubmitError] = useState<{ kind: "stale" | "error"; message: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [reloading, setReloading] = useState(false);

  const openKey = open ? (rule?.id ?? "new") : null;
  const sessionRef = useEditorSession(openKey);
  const lastInitKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (!openKey) {
      lastInitKeyRef.current = null;
      return;
    }
    if (lastInitKeyRef.current === openKey) return;
    lastInitKeyRef.current = openKey;
    setSnapshot(rule);
    setDraft(buildRuleDraft(rule, defaultFlowId, flowLanes.find((lane) => lane.flowId === defaultFlowId)?.rules ?? [], upstreams));
    setFieldErrors({});
    setSourceText(EMPTY_DNS_SOURCE_TEXT);
    setPendingError(null);
    setSubmitError(null);
    setSaving(false);
    setReloading(false);
  }, [openKey, rule, defaultFlowId, flowLanes, upstreams]);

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
      { value: "redirect", label: t("networkDns.workbench.redirectMark") },
      { value: "drop", label: t("networkDns.probe.markDrop") },
    ],
    [t],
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

  const currentFlow = parseDnsInteger(draft.flowId, 255);
  const currentIndex = parseRulePriority(draft.index);
  const currentFlowRules = useMemo(
    () => (currentFlow === null ? [] : flowLanes.find((lane) => lane.flowId === currentFlow)?.rules ?? []),
    [currentFlow, flowLanes],
  );
  const indexConflict = currentFlow !== null && currentIndex !== null
    && hasDnsRuleIndexConflict(currentFlow, currentIndex, currentFlowRules, snapshot);
  const indexError = currentIndex === null
    ? t("networkDns.errors.invalidIndex")
    : indexConflict
      ? t("networkDns.errors.indexConflict", { index: currentIndex })
      : fieldErrors.index;
  const earlierRule = draft.enable && currentIndex !== null && !indexConflict
    ? findEarlierDnsRule(currentFlowRules, currentIndex, draft.source, snapshot?.id)
    : undefined;

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (saving || reloading) return;
    setFieldErrors({});
    setSubmitError(null);

    const { flowId: parsedFlow, index: parsedIndex, pendingSource } = validateDnsRuleDraft(
      draft.index, draft.flowId, sourceText,
    );
    const parsedMarkFlow = draft.markAction === "redirect" ? parseDnsInteger(draft.markFlowId, 255) : 0;
    const nextErrors: Partial<Record<string, string>> = {};

    if (parsedFlow === null) {
      nextErrors.flow_id = t("networkDns.errors.invalidFlowId");
    }
    if (parsedIndex === null) {
      nextErrors.index = t("networkDns.errors.invalidIndex");
    } else if (
      parsedFlow !== null
      && hasDnsRuleIndexConflict(
        parsedFlow,
        parsedIndex,
        flowLanes.find((lane) => lane.flowId === parsedFlow)?.rules ?? [],
        snapshot,
      )
    ) {
      nextErrors.index = t("networkDns.errors.indexConflict", { index: parsedIndex });
    }
    if (!draft.upstreamId) {
      nextErrors.upstream_id = t("networkDns.errors.invalidUpstream");
    }
    if (parsedMarkFlow === null) {
      nextErrors.mark_flow_id = t("networkDns.errors.invalidFlowId");
    }

    setPendingError(pendingSource);
    if (parsedFlow === null || parsedIndex === null || parsedMarkFlow === null || pendingSource || Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      return;
    }

    const mark = {
      action: { t: draft.markAction },
      flow_id: parsedMarkFlow,
      allow_reuse_port: draft.allowReusePort,
    };

    const callSession = sessionRef.current;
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
    if (sessionRef.current !== callSession) return;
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
        (res.error as { issues?: readonly string[]; errorId?: string } | undefined);
      const validation = issues?.issues ?? (issues?.errorId ? [issues.errorId] : []);
      const mapped: Partial<Record<string, string>> = {};
      for (const issue of validation) {
        if (issue === "dns_rule.cannot_change_flow") {
          mapped.flow_id = t("networkDns.errors.cannotChangeFlow");
        } else if (issue.startsWith("mark.flow_id")) {
          mapped.mark_flow_id = t("networkDns.errors.invalidFlowId");
        } else if (issue.startsWith("source")) {
          mapped.source = t("networkDns.errors.validationFailed");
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
      if (extractApiErrorId(res.error) === "dns_rule.index_conflict") {
        setFieldErrors({ index: t("networkDns.errors.indexConflict", { index: parsedIndex }) });
        void onReload();
      } else {
        setSubmitError({ kind: "error", message: t("networkDns.errors.conflict") });
      }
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
            guideTopic="dnsRouting"
            error={indexError}
          >
            <Input
              id={`${formId}-index`}
              type="number"
              min={0}
              max={RULE_PRIORITY_MAX}
              step={1}
              disabled={saving}
              aria-invalid={Boolean(indexError)}
              aria-describedby={indexError ? `${formId}-index-error` : undefined}
              value={draft.index}
              onChange={(event) => {
                setDraft((prev) => ({ ...prev, index: event.target.value }));
                setFieldErrors((prev) => ({ ...prev, index: undefined }));
              }}
            />
            <p className="text-xs text-muted">{t("networkDns.ruleModal.indexHint")}</p>
            {earlierRule ? (
              <p role="status" className="text-xs text-warn">{t("networkDns.ruleModal.shadowWarning", { index: earlierRule.index })}</p>
            ) : null}
          </FormField>
        </div>

        <div className="grid grid-cols-1 items-start gap-3.5 sm:grid-cols-2">
          <FormField
            htmlFor={`${formId}-flow`}
            label={t("networkDns.ruleModal.flowId")}
            error={fieldErrors.flow_id}
          >
            <DnsFlowSelect id={`${formId}-flow`} label={t("networkDns.ruleModal.flowId")} value={draft.flowId}
              lanes={flowLanes} disabled={saving || isEdit} invalid={Boolean(fieldErrors.flow_id)}
              onChange={(flowId) => {
                const rules = flowLanes.find((lane) => String(lane.flowId) === flowId)?.rules ?? [];
                const previous = flowLanes.find((lane) => String(lane.flowId) === draft.flowId)?.rules ?? [];
                setDraft((prev) => ({
                  ...prev, flowId,
                  index: prev.index === String(suggestNextRuleIndex(previous)) ? String(suggestNextRuleIndex(rules)) : prev.index,
                }));
                setFieldErrors((prev) => ({ ...prev, flow_id: undefined, index: undefined }));
              }} />
            {isEdit ? (
              <p className="text-[0.6875rem] text-hint">
                {t("networkDns.ruleModal.flowLockedHint")}
              </p>
            ) : null}
          </FormField>

          <FormField htmlFor={`${formId}-upstream`} label={t("networkDns.ruleModal.upstream")} guideTopic="dnsUpstreams" error={fieldErrors.upstream_id}>
            {upstreamOptions.length > 0 ? (
              <SelectMenu id={`${formId}-upstream`} variant="field"
                aria-invalid={Boolean(fieldErrors.upstream_id)}
                aria-describedby={fieldErrors.upstream_id ? `${formId}-upstream-error` : undefined}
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
          </FormField>
        </div>

        <div className="grid items-start gap-3 sm:grid-cols-2">
          <SwitchRow
            label={t("networkDns.ruleModal.enable")}
            checked={draft.enable}
            disabled={saving}
            onChange={(enable) => setDraft((prev) => ({ ...prev, enable }))}
          />
          <div className="grid min-w-0 gap-1.5">
            <div className="text-[13px] font-medium">
              <GuideHoverCard
                topic="dnsIpFilter"
                facts={[{
                  label: t("networkDns.ruleModal.filter"),
                  value: filterOptions.find((option) => option.value === draft.filter)?.label ?? draft.filter,
                }]}
                triggerSlot="field-hint"
              >
                {t("networkDns.ruleModal.filter")}
              </GuideHoverCard>
            </div>
            <SegmentedControl
              variant="field"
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
          text={sourceText}
          onTextChange={(next) => {
            setSourceText(next);
            setPendingError(null);
          }}
          pendingError={pendingError}
          sources={draft.source}
          error={fieldErrors.source}
          emptyHintKey="networkDns.sourceBuilder.emptyRuleHint"
          disabled={saving}
          onChange={(next) => setDraft((prev) => ({ ...prev, source: next }))}
        />

        {/* Flow Mark / Routing Action */}
        <div className="space-y-2.5 border-t border-hairline pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-medium text-ink">
              <GuideHoverCard
                topic="dnsRuleAction"
                facts={[{
                  label: t("networkDns.ruleModal.markAction"),
                  value: markActionOptions.find((option) => option.value === draft.markAction)?.label ?? draft.markAction,
                }]}
                triggerSlot="field-hint"
              >
                {t("networkDns.ruleModal.markSection")}
              </GuideHoverCard>
            </div>
            <SegmentedControl
              variant="field"
              options={markActionOptions}
              value={draft.markAction}
              onChange={(next) => setDraft((prev) => ({ ...prev, markAction: next }))}
              ariaLabel={t("networkDns.ruleModal.markAction")}
              disabled={saving}
            />
          </div>

          <div className="grid gap-2">
            {draft.markAction === "redirect" ? (
              <FormField htmlFor={`${formId}-mark-flow`} label={t("networkDns.ruleModal.markTargetFlow")} error={fieldErrors.mark_flow_id}>
                <DnsFlowSelect id={`${formId}-mark-flow`} label={t("networkDns.ruleModal.markTargetFlow")}
                  value={draft.markFlowId} lanes={flowLanes} allowCustom disabled={saving} invalid={Boolean(fieldErrors.mark_flow_id)}
                  onChange={(markFlowId) => setDraft((prev) => ({ ...prev, markFlowId }))} />
              </FormField>
            ) : null}

            <SwitchRow
              label={t("networkDns.ruleModal.markReusePort")}
              guideTopic="dnsRuleAction"
              checked={draft.allowReusePort}
              disabled={saving}
              onChange={(allowReusePort) => setDraft((prev) => ({ ...prev, allowReusePort }))}
            />
          </div>
        </div>
      </form>
    </ModalDialog>
  );
}
