import { useEffect, useId, useMemo, useState, type FormEvent } from "react";
import { Plus, RefreshCw, Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { ModalDialog } from "@/components/ui/dialog";
import { FormError, FormField, Input } from "@/components/ui/input";
import { SegmentedControl, type SegmentedOption } from "@/components/ui/segmented-control";
import { SelectMenu } from "@/components/ui/select-menu";
import { useToast } from "@/components/ui/toast";
import {
  countDistinctPortTuples,
  extractValidationIssues,
  suggestNextDstRuleIndex,
  type DstIpRuleConfig,
  type DstIpRuleSource,
  type FlowLane,
  type FlowMarkActionKind,
  type QosClassKind,
} from "./flows-workbench-model";
import { saveDstIpRuleConfig } from "./useFlowsData";

interface DstIpRuleModalProps {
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
  geoAttr: string;
  geoInverse: boolean;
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
  overrideDns: boolean;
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
      geoAttr: src.attribute_key ?? "",
      geoInverse: src.inverse,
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
      geoAttr: "",
      geoInverse: false,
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
    geoAttr: "",
    geoInverse: false,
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
): DstFormDraft {
  if (rule) {
    return {
      flowId: String(rule.flow_id),
      index: String(rule.index),
      remark: rule.remark,
      enable: rule.enable,
      overrideDns: rule.override_dns,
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
    overrideDns: false,
    qos: "none",
    markAction: "direct",
    markFlowId: String(firstRedirectTarget),
    allowReusePort: false,
    sources: [],
  };
}

export function DstIpRuleModal({
  open,
  rule,
  defaultFlowId,
  lanes,
  onOpenChange,
  onReload,
}: DstIpRuleModalProps) {
  const { t } = useTranslation();
  const { notify } = useToast();
  const formId = useId();
  const isEdit = Boolean(rule?.id);

  const [snapshot, setSnapshot] = useState<DstIpRuleConfig | null>(rule);
  const [draft, setDraft] = useState<DstFormDraft>(() =>
    buildInitialDraft(rule, defaultFlowId, lanes),
  );
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<string, string>>>({});
  const [submitError, setSubmitError] = useState<{ kind: "stale" | "error"; message: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [reloading, setReloading] = useState(false);

  useEffect(() => {
    if (!open) return;
    setSnapshot(rule);
    setDraft(buildInitialDraft(rule, defaultFlowId, lanes));
    setFieldErrors({});
    setSubmitError(null);
    setSaving(false);
  }, [open, rule, defaultFlowId, lanes]);

  const flowMenuOptions = useMemo(
    () =>
      lanes.map((lane) => ({
        value: String(lane.flowId),
        label:
          lane.flowId === 0
            ? t("networkFlows.lanes.defaultFlowName")
            : `#${lane.flowId} · ${lane.flow?.name?.trim() || lane.flow?.remark.trim() || t("networkFlows.lanes.customFlowFallback", { id: lane.flowId })}`,
      })),
    [lanes, t],
  );

  const markActionOptions = useMemo<SegmentedOption<FlowMarkActionKind>[]>(
    () => [
      { value: "direct", label: t("networkFlows.lanes.markDirect") },
      { value: "keep_going", label: t("networkFlows.lanes.markKeepGoing") },
      { value: "redirect", label: t("networkFlows.lanes.markRedirect", { id: Number(draft.markFlowId) || 0 }) },
      { value: "drop", label: t("networkFlows.lanes.markDrop") },
    ],
    [draft.markFlowId, t],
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

  const hasPortSource = draft.sources.some((s) => s.kind === "port");
  const distinctPortCount = useMemo(() => {
    const tuples: DstIpRuleSource[] = [];
    for (const row of draft.sources) {
      if (row.kind !== "port") continue;
      tuples.push({
        t: "port",
        protocol: row.protocol,
        start_port: Number(row.startPort) || 0,
        end_port: Number(row.endPort) || 0,
      });
    }
    return countDistinctPortTuples(tuples);
  }, [draft.sources]);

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
          geoAttr: "",
          geoInverse: false,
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
    setReloading(true);
    try {
      await onReload();
      onOpenChange(false);
    } finally {
      setReloading(false);
    }
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const errors: Partial<Record<string, string>> = {};

    const parsedFlowId = Number(draft.flowId.trim());
    if (!Number.isInteger(parsedFlowId) || parsedFlowId < 0 || parsedFlowId > 255) {
      errors.flowId = t("networkFlows.errors.invalidDstFlowId");
    }

    const parsedIndex = Number(draft.index.trim());
    if (!Number.isInteger(parsedIndex) || parsedIndex < 0) {
      errors.index = t("networkFlows.errors.invalidIndex");
    }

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
          errors.sources = t("networkFlows.errors.invalidGeoSource");
          continue;
        }
        parsedSources.push({
          t: "geo_key",
          name,
          key,
          attribute_key: row.geoAttr.trim() || null,
          inverse: row.geoInverse,
        });
      } else if (row.kind === "config") {
        const ip = row.ip.trim();
        const prefix = Number(row.prefix.trim());
        const maxPrefix = ip.includes(":") ? 128 : 32;
        if (!ip || !Number.isInteger(prefix) || prefix < 0 || prefix > maxPrefix) {
          errors.sources = t("networkFlows.errors.invalidIpPrefix");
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
          errors.sources = t("networkFlows.errors.portRangeInvalid");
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

    const portCount = countDistinctPortTuples(parsedSources);
    if (portCount > 32) {
      errors.sources = t("networkFlows.errors.portTupleLimit");
    }
    if (portCount > 0 && parsedIndex >= 65535) {
      errors.index = t("networkFlows.errors.portIndexLimit");
    }

    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      setSubmitError(null);
      return;
    }

    const payload: DstIpRuleConfig = {
      ...(snapshot ?? {}),
      flow_id: parsedFlowId,
      index: parsedIndex,
      enable: draft.enable,
      override_dns: draft.overrideDns,
      qos: draft.qos === "none" ? null : draft.qos,
      remark: draft.remark.trim(),
      mark: {
        action: { t: draft.markAction },
        flow_id: draft.markAction === "redirect" ? parsedTargetFlowId : 0,
        allow_reuse_port: draft.allowReusePort,
      },
      source: parsedSources,
    };

    setSaving(true);
    setFieldErrors({});
    setSubmitError(null);
    const result = await saveDstIpRuleConfig(snapshot, payload);
    setSaving(false);

    if (result.kind === "success") {
      notify(
        t(isEdit ? "networkFlows.dstModal.savedToast" : "networkFlows.dstModal.createdToast", {
          index: payload.index,
        }),
        "success",
      );
      onOpenChange(false);
      return;
    }

    if (result.kind === "validation") {
      const nextErrors: Partial<Record<string, string>> = {};
      for (const issue of extractValidationIssues(result.error)) {
        if (issue.includes("cannot_change_flow")) nextErrors.flowId = t("networkFlows.errors.cannotChangeFlow");
        else if (issue.includes("flow_id")) nextErrors.flowId = t("networkFlows.errors.invalidDstFlowId");
        else if (issue === "index") nextErrors.index = hasPortSource ? t("networkFlows.errors.portIndexLimit") : t("networkFlows.errors.invalidIndex");
        else if (issue.includes("port_limit")) nextErrors.sources = t("networkFlows.errors.portTupleLimit");
        else if (issue.includes("port")) nextErrors.sources = t("networkFlows.errors.portRangeInvalid");
        else if (issue.includes("source")) nextErrors.sources = t("networkFlows.errors.invalidIpPrefix");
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
    <ModalDialog
      open={open}
      onOpenChange={onOpenChange}
      size="wide"
      closeLabel={t("forms.cancel")}
      title={t(isEdit ? "networkFlows.dstModal.editTitle" : "networkFlows.dstModal.createTitle")}
      description={t("networkFlows.dstModal.desc")}
      footer={
        <>
          <Button type="button" variant="secondary" size="sm" onClick={() => onOpenChange(false)}>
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
      <form id={formId} onSubmit={handleSubmit} className="space-y-4">
        {submitError ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-danger/30 bg-danger-soft/60 px-3 py-2 text-xs text-danger">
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
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="grid min-w-0 gap-1.5">
            <span className="text-[13px] font-medium">{t("networkFlows.dstModal.flowId")}</span>
            <SelectMenu
              label={t("networkFlows.dstModal.flowId")}
              value={draft.flowId}
              options={flowMenuOptions}
              disabled={isEdit}
              onChange={(nextFlowId) => {
                const lane = lanes.find((item) => item.flowId === Number(nextFlowId));
                setDraft((prev) => ({
                  ...prev,
                  flowId: nextFlowId,
                  index: String(suggestNextDstRuleIndex(lane?.destinations ?? [], hasPortSource)),
                }));
              }}
            />
            {isEdit ? (
              <p className="text-[0.6875rem] text-hint">{t("networkFlows.dstModal.flowLockedHint")}</p>
            ) : null}
            {fieldErrors.flowId ? <FormError>{fieldErrors.flowId}</FormError> : null}
          </div>

          <FormField
            htmlFor={`${formId}-index`}
            label={t("networkFlows.dstModal.index")}
            error={fieldErrors.index}
          >
            <Input
              id={`${formId}-index`}
              type="number"
              min={0}
              max={hasPortSource ? 65534 : 65535}
              value={draft.index}
              aria-invalid={Boolean(fieldErrors.index)}
              onChange={(e) => setDraft((prev) => ({ ...prev, index: e.target.value }))}
            />
            {hasPortSource ? (
              <p className="text-[0.6875rem] text-hint">{t("networkFlows.dstModal.indexPortHint")}</p>
            ) : null}
          </FormField>
        </div>

        <FormField htmlFor={`${formId}-remark`} label={t("networkFlows.dstModal.remark")}>
          <Input
            id={`${formId}-remark`}
            type="text"
            value={draft.remark}
            placeholder={t("networkFlows.dstModal.remarkPlaceholder")}
            onChange={(e) => setDraft((prev) => ({ ...prev, remark: e.target.value }))}
          />
        </FormField>

        {/* Row 2: Mark Action + Redirect Target + QoS */}
        <div className="space-y-3 rounded-control border border-hairline bg-surface-subtle/40 p-3">
          <div className="space-y-1.5">
            <span className="block text-xs font-medium text-ink">
              {t("networkFlows.dstModal.markAction")}
            </span>
            <SegmentedControl
              ariaLabel={t("networkFlows.dstModal.markAction")}
              options={markActionOptions}
              value={draft.markAction}
              onChange={(markAction) => setDraft((prev) => ({ ...prev, markAction }))}
            />
          </div>

          {draft.markAction === "redirect" ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium text-muted">
                {t("networkFlows.dstModal.targetFlowId")}
              </span>
              <SelectMenu
                label={t("networkFlows.dstModal.targetFlowId")}
                value={draft.markFlowId}
                options={flowMenuOptions}
                onChange={(markFlowId) => setDraft((prev) => ({ ...prev, markFlowId }))}
              />
              {fieldErrors.markFlowId ? <FormError>{fieldErrors.markFlowId}</FormError> : null}
            </div>
          ) : null}

          <div className="space-y-1.5">
            <span className="block text-xs font-medium text-ink">
              {t("networkFlows.dstModal.qos")}
            </span>
            <SegmentedControl
              ariaLabel={t("networkFlows.dstModal.qos")}
              options={qosOptions}
              value={draft.qos}
              onChange={(qos) => setDraft((prev) => ({ ...prev, qos }))}
            />
          </div>

          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 pt-0.5 text-xs text-ink">
            <label className="inline-flex cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                checked={draft.enable}
                onChange={(e) => setDraft((prev) => ({ ...prev, enable: e.target.checked }))}
                className="size-4 accent-[var(--vista-accent)]"
              />
              <span>{t("networkFlows.dstModal.enable")}</span>
            </label>

            <label className="inline-flex cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                checked={draft.overrideDns}
                onChange={(e) => setDraft((prev) => ({ ...prev, overrideDns: e.target.checked }))}
                className="size-4 accent-[var(--vista-accent)]"
              />
              <span>{t("networkFlows.dstModal.overrideDns")}</span>
            </label>

            <label className="inline-flex cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                checked={draft.allowReusePort}
                onChange={(e) => setDraft((prev) => ({ ...prev, allowReusePort: e.target.checked }))}
                className="size-4 accent-[var(--vista-accent)]"
              />
              <span>{t("networkFlows.dstModal.allowReusePort")}</span>
            </label>
          </div>
          {draft.overrideDns ? (
            <p className="text-[0.6875rem] text-muted">{t("networkFlows.dstModal.overrideDnsHint")}</p>
          ) : null}
        </div>

        {/* Section 3: Destination Sources Builder */}
        <div className="space-y-2 rounded-control border border-hairline p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-ink">
                {t("networkFlows.dstModal.sourcesTitle")}
              </span>
              {hasPortSource ? (
                <span className="font-mono text-[0.6875rem] text-hint tabular-nums">
                  {t("networkFlows.dstModal.portCountMeta", { used: distinctPortCount })}
                </span>
              ) : null}
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <Button type="button" variant="secondary" size="xs" onClick={() => addSource("geo_key")}>
                <Plus className="size-3" strokeWidth={2} aria-hidden="true" />
                <span>{t("networkFlows.dstModal.addGeo")}</span>
              </Button>
              <Button type="button" variant="secondary" size="xs" onClick={() => addSource("config")}>
                <Plus className="size-3" strokeWidth={2} aria-hidden="true" />
                <span>{t("networkFlows.dstModal.addCidr")}</span>
              </Button>
              <Button type="button" variant="secondary" size="xs" onClick={() => addSource("port")}>
                <Plus className="size-3" strokeWidth={2} aria-hidden="true" />
                <span>{t("networkFlows.dstModal.addPort")}</span>
              </Button>
            </div>
          </div>

          {draft.sources.length === 0 ? (
            <p className="text-xs text-hint">{t("networkFlows.dstModal.sourcesEmpty")}</p>
          ) : (
            <div className="space-y-2">
              {draft.sources.map((row) => (
                <div
                  key={row.uid}
                  className="flex flex-wrap items-center gap-2 rounded-control border border-hairline bg-surface-subtle/45 p-2"
                >
                  {row.kind === "geo_key" ? (
                    <>
                      <input
                        type="text"
                        value={row.geoName}
                        placeholder={t("networkFlows.dstModal.geoNamePlaceholder")}
                        aria-label={t("networkFlows.dstModal.geoNamePlaceholder")}
                        onChange={(e) =>
                          setDraft((prev) => ({
                            ...prev,
                            sources: prev.sources.map((item) =>
                              item.uid === row.uid ? { ...item, geoName: e.target.value } : item,
                            ),
                          }))
                        }
                        className="h-8 w-28 rounded-control border border-hairline bg-surface px-2 font-mono text-base text-ink outline-none focus:border-accent md:text-xs"
                      />
                      <input
                        type="text"
                        value={row.geoKey}
                        placeholder={t("networkFlows.dstModal.geoKeyPlaceholder")}
                        aria-label={t("networkFlows.dstModal.geoKeyPlaceholder")}
                        onChange={(e) =>
                          setDraft((prev) => ({
                            ...prev,
                            sources: prev.sources.map((item) =>
                              item.uid === row.uid ? { ...item, geoKey: e.target.value } : item,
                            ),
                          }))
                        }
                        className="h-8 min-w-[6rem] flex-1 rounded-control border border-hairline bg-surface px-2 font-mono text-base text-ink outline-none focus:border-accent md:text-xs"
                      />
                      <input
                        type="text"
                        value={row.geoAttr}
                        placeholder={t("networkFlows.dstModal.geoAttrPlaceholder")}
                        aria-label={t("networkFlows.dstModal.geoAttrPlaceholder")}
                        onChange={(e) =>
                          setDraft((prev) => ({
                            ...prev,
                            sources: prev.sources.map((item) =>
                              item.uid === row.uid ? { ...item, geoAttr: e.target.value } : item,
                            ),
                          }))
                        }
                        className="h-8 w-24 rounded-control border border-hairline bg-surface px-2 font-mono text-base text-ink outline-none placeholder:font-sans placeholder:text-xs placeholder:text-hint focus:border-accent md:text-xs"
                      />
                      <label className="inline-flex cursor-pointer items-center gap-1 text-xs text-muted">
                        <input
                          type="checkbox"
                          checked={row.geoInverse}
                          onChange={(e) =>
                            setDraft((prev) => ({
                              ...prev,
                              sources: prev.sources.map((item) =>
                                item.uid === row.uid ? { ...item, geoInverse: e.target.checked } : item,
                              ),
                            }))
                          }
                          className="size-3.5 accent-[var(--vista-accent)]"
                        />
                        <span>{t("networkFlows.dstModal.inverse")}</span>
                      </label>
                    </>
                  ) : row.kind === "config" ? (
                    <>
                      <input
                        type="text"
                        value={row.ip}
                        placeholder={t("networkFlows.dstModal.cidrIpPlaceholder")}
                        aria-label={t("networkFlows.dstModal.cidrIpPlaceholder")}
                        onChange={(e) =>
                          setDraft((prev) => ({
                            ...prev,
                            sources: prev.sources.map((item) =>
                              item.uid === row.uid ? { ...item, ip: e.target.value } : item,
                            ),
                          }))
                        }
                        className="h-8 min-w-[10rem] flex-1 rounded-control border border-hairline bg-surface px-2.5 font-mono text-base text-ink outline-none focus:border-accent md:text-xs"
                      />
                      <span className="font-mono text-xs text-hint">/</span>
                      <input
                        type="number"
                        min={0}
                        max={128}
                        value={row.prefix}
                        placeholder={t("networkFlows.dstModal.cidrPrefixPlaceholder")}
                        aria-label={t("networkFlows.dstModal.cidrPrefixPlaceholder")}
                        onChange={(e) =>
                          setDraft((prev) => ({
                            ...prev,
                            sources: prev.sources.map((item) =>
                              item.uid === row.uid ? { ...item, prefix: e.target.value } : item,
                            ),
                          }))
                        }
                        className="h-8 w-16 rounded-control border border-hairline bg-surface px-2 font-mono text-base text-ink outline-none focus:border-accent md:text-xs"
                      />
                    </>
                  ) : (
                    <>
                      <SegmentedControl
                        ariaLabel={t("networkFlows.dstModal.portProto")}
                        options={portProtoOptions}
                        value={row.protocol}
                        onChange={(protocol) =>
                          setDraft((prev) => ({
                            ...prev,
                            sources: prev.sources.map((item) =>
                              item.uid === row.uid ? { ...item, protocol } : item,
                            ),
                          }))
                        }
                      />
                      <input
                        type="number"
                        min={1}
                        max={65535}
                        value={row.startPort}
                        placeholder={t("networkFlows.dstModal.portStartPlaceholder")}
                        aria-label={t("networkFlows.dstModal.portStartPlaceholder")}
                        onChange={(e) =>
                          setDraft((prev) => ({
                            ...prev,
                            sources: prev.sources.map((item) =>
                              item.uid === row.uid ? { ...item, startPort: e.target.value } : item,
                            ),
                          }))
                        }
                        className="h-8 w-20 rounded-control border border-hairline bg-surface px-2 font-mono text-base text-ink outline-none focus:border-accent md:text-xs"
                      />
                      <span className="font-mono text-xs text-hint">-</span>
                      <input
                        type="number"
                        min={1}
                        max={65535}
                        value={row.endPort}
                        placeholder={t("networkFlows.dstModal.portEndPlaceholder")}
                        aria-label={t("networkFlows.dstModal.portEndPlaceholder")}
                        onChange={(e) =>
                          setDraft((prev) => ({
                            ...prev,
                            sources: prev.sources.map((item) =>
                              item.uid === row.uid ? { ...item, endPort: e.target.value } : item,
                            ),
                          }))
                        }
                        className="h-8 w-20 rounded-control border border-hairline bg-surface px-2 font-mono text-base text-ink outline-none focus:border-accent md:text-xs"
                      />
                    </>
                  )}

                  <button
                    type="button"
                    aria-label={t("networkFlows.dstModal.removeRow")}
                    onClick={() =>
                      setDraft((prev) => ({
                        ...prev,
                        sources: prev.sources.filter((item) => item.uid !== row.uid),
                      }))
                    }
                    className="ml-auto inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-control text-muted hover:bg-danger-soft hover:text-danger"
                  >
                    <Trash2 className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {fieldErrors.sources ? <FormError>{fieldErrors.sources}</FormError> : null}
        </div>
      </form>
    </ModalDialog>
  );
}
