import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from "react";
import { Plus, RefreshCw, Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { SwitchRow } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { routeOptions } from "./flow-directory-model";
import { FlowPage } from "./FlowStack";
import { FormError, FormField, Input } from "@/components/ui/input";
import { SegmentedControl, type SegmentedOption } from "@/components/ui/segmented-control";
import { SelectMenu } from "@/components/ui/select-menu";
import { GeoSourceFields } from "../dns/PolicyCatalogField";
import {
  hasUnsupportedGeoIpOption,
  parsePrefixLength,
  parseRulePriority,
  PORT_RULE_PRIORITY_MAX,
  RULE_PRIORITY_MAX,
} from "@/lib/domain/policy";
import { countFlowPorts, FLOW_PORT_LIMIT, makeDstGeoSource } from "@/lib/domain/flows";
import { useEditorSession } from "@/lib/hooks/useEditorSession";
import { useToast } from "@/components/ui/toast";
import {
  extractValidationIssues,
  suggestNextDstRuleIndex,
  type DstIpRuleConfig,
  type DstIpRuleSource,
  type FlowLane,
  type FlowMarkActionKind,
  type QosClassKind,
} from "./flows-workbench-model";
import type { saveDstIpRuleConfig } from "./useFlowsData";

interface DstIpRuleModalProps {
  references: ReadonlyMap<number, string>;
  target?: number;
  onExit: (id: number) => void;
  onSaved: () => void;
  isSaving: (id?: string) => boolean;
  save: (...args: Parameters<typeof saveDstIpRuleConfig>) => Promise<Awaited<ReturnType<typeof saveDstIpRuleConfig>> | undefined>;
  open: boolean;
  rule: DstIpRuleConfig | null;
  defaultFlowId: number;
  lanes: readonly FlowLane[];
  onOpenChange: (open: boolean) => void;
  onReload: () => Promise<void>;
}

type QosSelectOption = "none" | QosClassKind;
type PortProtocol = "any" | "tcp" | "udp";

interface SourceDraftRow {
  uid: string;
  kind: DstIpRuleSource["t"];
  // geo_key
  geoName: string;
  geoKey: string;
  legacyGeoUnsupported?: boolean;
  // config CIDR
  ip: string;
  prefix: string;
  // port
  protocol: PortProtocol;
  startPort: string;
  endPort: string;
}

interface DstFormDraft {
  flowId: string;
  index: string;
  remark: string;
  enable: boolean;
  qos: QosSelectOption;
  markAction: FlowMarkActionKind;
  markFlowId: string;
  allowReusePort: boolean;
  sources: SourceDraftRow[];
}

let dstRowSeq = 1;
function nextSrcUid() {
  return `src-${dstRowSeq++}`;
}

function sourceToDraft(src: DstIpRuleSource): SourceDraftRow {
  if (src.t === "geo_key") {
    return {
      uid: nextSrcUid(),
      kind: "geo_key",
      geoName: src.name,
      geoKey: src.key,
      legacyGeoUnsupported: hasUnsupportedGeoIpOption(src),
      ip: "",
      prefix: "24",
      protocol: "tcp",
      startPort: "443",
      endPort: "443",
    };
  }
  if (src.t === "config") {
    return {
      uid: nextSrcUid(),
      kind: "config",
      geoName: "geoip.dat",
      geoKey: "",
      ip: src.ip,
      prefix: String(src.prefix),
      protocol: "tcp",
      startPort: "443",
      endPort: "443",
    };
  }
  return {
    uid: nextSrcUid(),
    kind: "port",
    geoName: "geoip.dat",
    geoKey: "",
    ip: "",
    prefix: "24",
    protocol: src.protocol ?? "any",
    startPort: String(src.start_port),
    endPort: String(src.end_port),
  };
}

function buildInitialDraft(
  rule: DstIpRuleConfig | null,
  defaultFlowId: number,
  lanes: readonly FlowLane[],
  target?: number,
): DstFormDraft {
  if (rule) {
    return {
      flowId: String(rule.flow_id),
      index: String(rule.index),
      remark: rule.remark,
      enable: rule.enable,
      qos: rule.qos ?? "none",
      markAction: rule.mark.action.t,
      markFlowId: String(rule.mark.flow_id),
      allowReusePort: rule.mark.allow_reuse_port,
      sources: rule.source.map(sourceToDraft),
    };
  }
  const lane = lanes.find((item) => item.flowId === defaultFlowId);
  const firstRedirectTarget = lanes.find((item) => item.flowId > 0 && item.flowId !== defaultFlowId)?.flowId ?? 0;
  return {
    flowId: String(defaultFlowId),
    index: String(suggestNextDstRuleIndex(lane?.destinations ?? [])),
    remark: "",
    enable: true,
    qos: "none",
    markAction: target !== undefined ? "redirect" : "direct",
    markFlowId: String(target ?? firstRedirectTarget),
    allowReusePort: false,
    sources: [],
  };
}

export function DstIpRuleModal({
  open, target, onExit, onSaved, references,
  rule,
  defaultFlowId,
  lanes,
  onOpenChange, isSaving, save,
  onReload,
}: DstIpRuleModalProps) {
  const { t } = useTranslation();
  const { notify } = useToast();
  const formId = useId();

  const [snapshot, setSnapshot] = useState<DstIpRuleConfig | null>(rule);
  const isEdit = Boolean(snapshot?.id);
  const saving = isSaving(snapshot?.id);
  const [draft, setDraft] = useState<DstFormDraft>(() =>
    buildInitialDraft(rule, defaultFlowId, lanes, target),
  );
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<string, string>>>({});
  const [submitError, setSubmitError] = useState<{ kind: "stale" | "error"; message: string } | null>(null);
  const [reloading, setReloading] = useState(false);

  const openKey = open ? rule?.id ?? "new" : null;
  const sessionRef = useEditorSession(openKey);
  const initialized = useRef<string | null>(null);

  useEffect(() => {
    if (initialized.current === openKey) return;
    initialized.current = openKey;
    if (!openKey) return;
    setSnapshot(rule);
    setDraft(buildInitialDraft(rule, defaultFlowId, lanes, target));
    setFieldErrors({});
    setSubmitError(null);
    setReloading(false);
  }, [openKey, rule, defaultFlowId, lanes, target]);

  const flowMenuOptions = routeOptions(references);

  const markActionOptions = useMemo<SegmentedOption<FlowMarkActionKind>[]>(
    () => [
      { value: "direct", label: t("networkFlows.lanes.markDirect") },
      { value: "keep_going", label: t("networkFlows.lanes.markKeepGoing") },
      { value: "redirect", label: t("networkFlows.lanes.redirectAction") },
      { value: "drop", label: t("networkFlows.lanes.markDrop") },
    ],
    [t],
  );

  const qosOptions = useMemo<SegmentedOption<QosSelectOption>[]>(
    () => [
      { value: "none", label: t("networkFlows.dstModal.qosNone") },
      { value: "bulk", label: t("networkFlows.lanes.qosBulk") },
      { value: "best_effort", label: t("networkFlows.lanes.qosBestEffort") },
      { value: "video", label: t("networkFlows.lanes.qosVideo") },
      { value: "voice", label: t("networkFlows.lanes.qosVoice") },
    ],
    [t],
  );

  const portProtoOptions = useMemo<SegmentedOption<PortProtocol>[]>(
    () => [
      { value: "any", label: t("networkFlows.dstModal.portAny") },
      { value: "tcp", label: t("networkFlows.probe.protoTcp") },
      { value: "udp", label: t("networkFlows.probe.protoUdp") },
    ],
    [t],
  );

  const hasPortSource = draft.sources.some((row) => row.kind === "port");
  const maxPriority = hasPortSource ? PORT_RULE_PRIORITY_MAX : RULE_PRIORITY_MAX;
  const priorityErrorKey = hasPortSource ? "networkFlows.errors.portIndexLimit" : "networkFlows.errors.invalidIndex";
  const indexError = parseRulePriority(draft.index, maxPriority) === null ? t(priorityErrorKey) : fieldErrors.index;
  const otherRules = (lanes.find((lane) => lane.flowId === Number(draft.flowId))?.destinations ?? [])
    .filter((item) => item.id !== snapshot?.id);
  const portSources = draft.sources.flatMap((row): DstIpRuleSource[] => {
    if (row.kind !== "port") return [];
    const start = Number(row.startPort);
    const end = Number(row.endPort);
    return Number.isInteger(start) && Number.isInteger(end) && start >= 1 && start <= end && end <= 65535
      ? [{ t: "port", protocol: row.protocol, start_port: start, end_port: end }] : [];
  });
  const distinctPortCount = countFlowPorts([...otherRules, { enable: draft.enable, source: portSources }]);

  const addSource = (kind: DstIpRuleSource["t"]) => {
    setDraft((prev) => ({
      ...prev,
      sources: [
        ...prev.sources,
        {
          uid: nextSrcUid(),
          kind,
          geoName: "geoip.dat",
          geoKey: "",
          ip: "",
          prefix: "24",
          protocol: "tcp",
          startPort: "443",
          endPort: "443",
        },
      ],
    }));
  };

  const handleReload = async () => {
    const session = sessionRef.current;
    setReloading(true);
    try {
      await onReload();
      if (sessionRef.current === session) onOpenChange(false);
    } finally {
      if (sessionRef.current === session) setReloading(false);
    }
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (saving || reloading) return;
    const errors: Partial<Record<string, string>> = {};

    const parsedFlowId = Number(draft.flowId.trim());
    if (!Number.isInteger(parsedFlowId) || parsedFlowId < 0 || parsedFlowId > 255) {
      errors.flowId = t("networkFlows.errors.invalidDstFlowId");
    }

    const parsedIndex = parseRulePriority(draft.index, maxPriority);
    if (parsedIndex === null) errors.index = t(priorityErrorKey);

    const parsedTargetFlowId =
      draft.markAction === "redirect" ? Number(draft.markFlowId.trim()) : 0;
    if (
      draft.markAction === "redirect" &&
      (!Number.isInteger(parsedTargetFlowId) || parsedTargetFlowId < 0 || parsedTargetFlowId > 255)
    ) {
      errors.markFlowId = t("networkFlows.errors.invalidDstFlowId");
    }

    const parsedSources: DstIpRuleSource[] = [];
    for (const row of draft.sources) {
      if (row.kind === "geo_key") {
        const name = row.geoName.trim();
        const key = row.geoKey.trim();
        if (!name || !key) {
          errors[row.uid] = t("networkFlows.errors.invalidGeoSource");
          continue;
        }
        if (row.legacyGeoUnsupported) {
          errors.sources = t("networkFlows.dstModal.geoLegacyWarning");
          continue;
        }
        parsedSources.push(makeDstGeoSource(name, key));
      } else if (row.kind === "config") {
        const ip = row.ip.trim();
        const prefix = parsePrefixLength(ip, row.prefix);
        if (!ip || prefix === null) {
          errors[row.uid] = t("networkFlows.errors.invalidIpPrefix");
          continue;
        }
        parsedSources.push({ t: "config", ip, prefix });
      } else {
        const startPort = Number(row.startPort.trim());
        const endPort = Number(row.endPort.trim());
        if (
          !Number.isInteger(startPort) ||
          !Number.isInteger(endPort) ||
          startPort < 1 ||
          endPort > 65535 ||
          startPort > endPort
        ) {
          errors[row.uid] = t("networkFlows.errors.portRangeInvalid");
          continue;
        }
        parsedSources.push({
          t: "port",
          protocol: row.protocol,
          start_port: startPort,
          end_port: endPort,
        });
      }
    }

    const hasPorts = parsedSources.some((source) => source.t === "port");
    if (draft.enable && hasPorts && distinctPortCount > FLOW_PORT_LIMIT) {
      errors.sources = t("networkFlows.errors.portTupleLimit");
    }
    if (parsedIndex === null || Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      setSubmitError(null);
      return;
    }

    const payload: DstIpRuleConfig = {
      ...(snapshot ?? {}),
      flow_id: parsedFlowId,
      index: parsedIndex,
      enable: draft.enable,
      override_dns: snapshot?.override_dns ?? false,
      qos: draft.qos === "none" ? null : draft.qos,
      remark: draft.remark.trim(),
      mark: {
        action: { t: draft.markAction },
        flow_id: draft.markAction === "redirect" ? parsedTargetFlowId : 0,
        allow_reuse_port: draft.allowReusePort,
      },
      source: parsedSources,
    };

    const session = sessionRef.current;
    setFieldErrors({});
    setSubmitError(null);
    const result = await save(snapshot, payload);
    if (!result) return;

    if (result.kind === "success") {
      if (sessionRef.current === session) setSnapshot(result.data);
      notify(
        t(isEdit ? "networkFlows.dstModal.savedToast" : "networkFlows.dstModal.createdToast", {
          index: payload.index,
        }),
        "success",
      );
      onSaved();
      return;
    }
    if (sessionRef.current !== session) return;

    if (result.kind === "validation") {
      const nextErrors: Partial<Record<string, string>> = {};
      for (const issue of extractValidationIssues(result.error)) {
        if (issue.includes("mark.flow_id")) nextErrors.markFlowId = t("networkFlows.errors.invalidDstFlowId");
        else if (issue.includes("cannot_change_flow")) nextErrors.flowId = t("networkFlows.errors.cannotChangeFlow");
        else if (issue.includes("flow_id")) nextErrors.flowId = t("networkFlows.errors.invalidDstFlowId");
        else if (issue === "index" || issue.includes("port_rule_index")) nextErrors.index = hasPortSource ? t("networkFlows.errors.portIndexLimit") : t("networkFlows.errors.invalidIndex");
        else if (issue.includes("port_rule_limit") || issue.includes("too_many_port_entries")) nextErrors.sources = t("networkFlows.errors.portTupleLimit");
        else if (issue.includes("port")) nextErrors.sources = t("networkFlows.errors.portRangeInvalid");
        else if (issue.startsWith("source.")) {
          const row = draft.sources[Number(issue.split(".")[1])];
          const key = row?.kind === "geo_key" ? "invalidGeoSource" : "invalidIpPrefix";
          nextErrors[row?.uid ?? "sources"] = t(`networkFlows.errors.${key}`);
        }
      }
      setFieldErrors(nextErrors);
      setSubmitError({ kind: "error", message: t("networkFlows.errors.validationFailed") });
      return;
    }

    if (result.kind === "stale") {
      setSubmitError({ kind: "stale", message: t("networkFlows.errors.stale") });
      return;
    }

    setSubmitError({
      kind: "error",
      message: t(result.kind === "conflict" ? "networkFlows.errors.conflict" : "networkFlows.errors.saveFailed"),
    });
  };

  return (
    <FlowPage
      title={t(isEdit ? "networkFlows.dstModal.editTitle" : "networkFlows.dstModal.createTitle")}
      description={t("networkFlows.dstModal.desc")}
      footer={
        <>
          <Button type="button" variant="secondary" className="mr-auto" size="sm" onClick={() => onOpenChange(false)}>
            {t("forms.cancel")}
          </Button>
          <Button type="submit" form={formId} variant="primary" size="sm" disabled={saving}>
            {t(
              saving
                ? "networkFlows.dstModal.saving"
                : isEdit
                  ? "networkFlows.dstModal.save"
                  : "networkFlows.dstModal.create",
            )}
          </Button>
        </>
      }
    >
      <form id={formId} noValidate onSubmit={handleSubmit} className="space-y-4">
        {submitError ? (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-danger/30 bg-danger-soft/60 px-3 py-2 text-xs text-danger">
            <span>{submitError.message}</span>
            {submitError.kind === "stale" ? (
              <Button
                type="button"
                variant="secondary"
                size="xs"
                disabled={reloading}
                onClick={handleReload}
              >
                <RefreshCw className="size-3" strokeWidth={1.8} aria-hidden="true" />
                <span>{t("networkFlows.errors.reload")}</span>
              </Button>
            ) : null}
          </div>
        ) : null}

        {/* Row 1: Flow ID (locked on edit!) + Priority Index + Remark */}
        <div className="grid grid-cols-1 items-start gap-3 sm:grid-cols-2">
          <FormField htmlFor={`${formId}-flow`} label={t("networkFlows.dstModal.flowId")} error={fieldErrors.flowId}>
            <SelectMenu id={`${formId}-flow`} variant="field" searchable label={t("networkFlows.dstModal.flowId")}
              value={draft.flowId} options={flowMenuOptions} disabled={saving || isEdit}
              aria-invalid={Boolean(fieldErrors.flowId)} aria-describedby={fieldErrors.flowId ? `${formId}-flow-error` : undefined}
              onChange={(nextFlowId) => {
                const lane = lanes.find((item) => item.flowId === Number(nextFlowId));
                const previous = lanes.find((item) => item.flowId === Number(draft.flowId));
                setDraft((prev) => ({
                  ...prev, flowId: nextFlowId,
                  index: prev.index === String(suggestNextDstRuleIndex(previous?.destinations ?? [], hasPortSource))
                    ? String(suggestNextDstRuleIndex(lane?.destinations ?? [], hasPortSource)) : prev.index,
                }));
              }} />
            {isEdit && <p className="text-xs text-muted">{t("networkFlows.dstModal.flowLockedHint")}</p>}
          </FormField>

          <FormField
            htmlFor={`${formId}-index`}
            label={t("networkFlows.dstModal.index")}
            guideTopic="dstIpRouteRules"
            error={indexError}
          >
            <Input autoCapitalize="none" autoCorrect="off"
              id={`${formId}-index`}
              type="number"
              min={0}
              max={maxPriority}
              value={draft.index}
              disabled={saving}
              aria-invalid={Boolean(indexError)}
              aria-describedby={indexError ? `${formId}-index-error` : undefined}
              onChange={(e) => setDraft((prev) => ({ ...prev, index: e.target.value }))}
            />
            {hasPortSource ? (
              <p className="text-[0.6875rem] text-hint">{t("networkFlows.dstModal.indexPortHint")}</p>
            ) : null}
          </FormField>
        </div>

        <FormField htmlFor={`${formId}-remark`} label={t("networkFlows.dstModal.remark")}>
          <Input autoCapitalize="none" autoCorrect="off"
            id={`${formId}-remark`}
            type="text"
            value={draft.remark}
            disabled={saving}
            placeholder={t("networkFlows.dstModal.remarkPlaceholder")}
            onChange={(e) => setDraft((prev) => ({ ...prev, remark: e.target.value }))}
          />
        </FormField>

        {/* Row 2: Mark Action + Redirect Target + QoS */}
        <div className="space-y-3 border-t border-hairline pt-3">
          <div className="space-y-1.5">
            <div className="text-xs font-medium text-ink">
              <GuideHoverCard topic="dnsRuleAction" facts={[]} triggerSlot="field-hint">
                {t("networkFlows.dstModal.markAction")}
              </GuideHoverCard>
            </div>
            <SegmentedControl
              variant="field"
              ariaLabel={t("networkFlows.dstModal.markAction")}
              options={markActionOptions}
              value={draft.markAction}
              disabled={saving}
              onChange={(markAction) => setDraft((prev) => ({ ...prev, markAction }))}
            />
          </div>

          {draft.markAction === "redirect" ? (
            <div className="flex flex-wrap items-center gap-2">
              <FormField htmlFor={`${formId}-mark-flow`} label={t("networkFlows.dstModal.targetFlowId")} error={fieldErrors.markFlowId}>
                <SelectMenu id={`${formId}-mark-flow`} variant="field" searchable label={t("networkFlows.dstModal.targetFlowId")}
                  value={draft.markFlowId} disabled={saving}
                  options={flowMenuOptions.some(({ value }) => value === draft.markFlowId)
                    ? flowMenuOptions : [...flowMenuOptions, { value: draft.markFlowId, label: `#${draft.markFlowId}` }]}
                  aria-invalid={Boolean(fieldErrors.markFlowId)} aria-describedby={fieldErrors.markFlowId ? `${formId}-mark-flow-error` : undefined}
                  onChange={(markFlowId) => setDraft((prev) => ({ ...prev, markFlowId }))} />
              </FormField>
              <Button type="button" size="sm" onClick={() => onExit(Number(draft.markFlowId))}>{t("networkFlows.ui.viewExit")}</Button>
            </div>
          ) : null}

          <div className="space-y-1.5">
            <span className="block text-xs font-medium text-ink">
              {t("networkFlows.dstModal.qos")}
            </span>
            <SegmentedControl
              variant="field"
              ariaLabel={t("networkFlows.dstModal.qos")}
              options={qosOptions}
              value={draft.qos}
              disabled={saving}
              onChange={(qos) => setDraft((prev) => ({ ...prev, qos }))}
            />
            <p className="text-xs text-muted">{t("networkFlows.dstModal.qosHint")}</p>
          </div>

          <SwitchRow label={t("networkFlows.dstModal.enable")} checked={draft.enable} disabled={saving}
            onChange={(enable) => setDraft((prev) => ({ ...prev, enable }))} />
          <SwitchRow label={t("networkFlows.dstModal.allowReusePort")} guideTopic="dnsRuleAction" checked={draft.allowReusePort} disabled={saving}
            onChange={(allowReusePort) => setDraft((prev) => ({ ...prev, allowReusePort }))} />
        </div>

        {/* Section 3: Destination Sources Builder */}
        <div className="space-y-2 border-t border-hairline pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-ink">
                <GuideHoverCard
                  topic="dstIpRouteRules"
                  facts={[
                    { label: t("networkFlows.dstModal.sourcesTitle"), value: draft.sources.length },
                  ]}
                  triggerSlot="field-hint"
                >
                  {t("networkFlows.dstModal.sourcesTitle")}
                </GuideHoverCard>
              </span>
              <span data-slot="flow-port-count" className="font-mono text-[0.6875rem] text-muted tabular-nums">
                {t("networkFlows.dstModal.portCountMeta", { used: distinctPortCount, max: FLOW_PORT_LIMIT })}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <Button type="button" variant="secondary" size="xs" disabled={saving} onClick={() => addSource("geo_key")}>
                <Plus className="size-3" strokeWidth={2} aria-hidden="true" />
                <span>{t("networkFlows.dstModal.addGeo")}</span>
              </Button>
              <Button type="button" variant="secondary" size="xs" disabled={saving} onClick={() => addSource("config")}>
                <Plus className="size-3" strokeWidth={2} aria-hidden="true" />
                <span>{t("networkFlows.dstModal.addCidr")}</span>
              </Button>
              <Button type="button" variant="secondary" size="xs" disabled={saving} onClick={() => addSource("port")}>
                <Plus className="size-3" strokeWidth={2} aria-hidden="true" />
                <span>{t("networkFlows.dstModal.addPort")}</span>
              </Button>
            </div>
          </div>

          {draft.sources.some((row) => row.kind === "geo_key" && row.legacyGeoUnsupported) ? (
            <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-warn/30 bg-warn-soft px-3 py-2 text-xs text-warn">
              <span>{t("networkFlows.dstModal.geoLegacyWarning")}</span>
              <Button type="button" size="xs" variant="secondary" data-action="clear-dst-geo-options" disabled={saving}
                onClick={() => setDraft((prev) => ({
                  ...prev,
                  sources: prev.sources.map((item) => item.legacyGeoUnsupported ? { ...item, legacyGeoUnsupported: false } : item),
                }))}>
                {t("networkFlows.dstModal.clearLegacyGeo")}
              </Button>
            </div>
          ) : null}

          {draft.sources.length === 0 ? (
            <p className="text-xs text-hint">{t("networkFlows.dstModal.sourcesEmpty")}</p>
          ) : (
            <div className="space-y-2">
              {draft.sources.length > 1 ? <p className="text-xs text-muted">{t("networkFlows.dstModal.sourcesOr")}</p> : null}
              <div className="divide-y divide-hairline">
                {draft.sources.map((row) => {
                  const id = `${formId}-${row.uid}`;
                  const invalid = Boolean(fieldErrors[row.uid]);
                  const describedBy = invalid ? `${id}-error` : undefined;
                  const update = (patch: Partial<SourceDraftRow>) => setDraft((prev) => ({
                    ...prev, sources: prev.sources.map((item) => item.uid === row.uid ? { ...item, ...patch } : item),
                  }));
                  return (
                    <div key={row.uid} className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2 py-2">
                      {row.kind === "geo_key" ? (
                        <div className="grid min-w-0 items-start gap-2 sm:grid-cols-2">
                          <GeoSourceFields id={id} kind="ip" name={row.geoName} keyValue={row.geoKey}
                            nameLabel={t("networkFlows.dstModal.geoNamePlaceholder")} keyLabel={t("networkFlows.dstModal.geoKeyPlaceholder")}
                            disabled={saving} invalid={invalid} describedBy={describedBy}
                            onName={(geoName) => update({ geoName, legacyGeoUnsupported: false })}
                            onKey={(geoKey) => update({ geoKey, legacyGeoUnsupported: false })} />
                        </div>
                      ) : row.kind === "config" ? (
                        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_4.75rem] gap-2">
                          <Input type="text" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={row.ip} placeholder={t("networkFlows.dstModal.cidrIpPlaceholder")}
                            aria-label={t("networkFlows.dstModal.cidrIpPlaceholder")} aria-invalid={invalid}
                            aria-describedby={describedBy} disabled={saving} onChange={(event) => update({ ip: event.target.value })} />
                          <Input type="number" min={0} max={128} value={row.prefix}
                            aria-label={t("networkFlows.dstModal.cidrPrefixPlaceholder")} aria-invalid={invalid}
                            aria-describedby={describedBy} disabled={saving} onChange={(event) => update({ prefix: event.target.value })} />
                        </div>
                      ) : (
                        <div className="grid min-w-0 items-start gap-2 sm:grid-cols-2">
                          <SegmentedControl variant="field" ariaLabel={t("networkFlows.dstModal.portProto")}
                            options={portProtoOptions} value={row.protocol} disabled={saving} onChange={(protocol) => update({ protocol })} />
                          <div className="grid min-w-0 grid-cols-2 gap-2">
                            <Input type="number" min={1} max={65535} value={row.startPort}
                              aria-label={t("networkFlows.dstModal.portStartPlaceholder")} aria-invalid={invalid}
                              aria-describedby={describedBy} disabled={saving} onChange={(event) => update({ startPort: event.target.value })} />
                            <Input type="number" min={1} max={65535} value={row.endPort}
                              aria-label={t("networkFlows.dstModal.portEndPlaceholder")} aria-invalid={invalid}
                              aria-describedby={describedBy} disabled={saving} onChange={(event) => update({ endPort: event.target.value })} />
                          </div>
                        </div>
                      )}
                      <div className="self-center">
                        <Button type="button" variant="ghost" size="icon-sm" aria-label={t("networkFlows.dstModal.removeRow")}
                          disabled={saving} onClick={() => setDraft((prev) => ({
                            ...prev, sources: prev.sources.filter((item) => item.uid !== row.uid),
                          }))}>
                          <Trash2 className="size-3.5 text-muted" aria-hidden="true" />
                        </Button>
                      </div>
                      {invalid && <div className="col-span-2"><FormError id={describedBy}>{fieldErrors[row.uid]}</FormError></div>}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {fieldErrors.sources ? <FormError>{fieldErrors.sources}</FormError> : null}
        </div>
      </form>
    </FlowPage>
  );
}
