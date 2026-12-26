import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from "react";
import { AlertTriangle, Plus, RefreshCw, Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { SwitchRow } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { FlowPage } from "./FlowStack";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { FormError, FormField, Input } from "@/components/ui/input";
import { SegmentedControl, type SegmentedOption } from "@/components/ui/segmented-control";
import { SelectMenu } from "@/components/ui/select-menu";
import { PolicyCatalogField } from "../dns/PolicyCatalogField";
import { parsePrefixLength } from "@/lib/domain/policy";
import { useEditorSession } from "@/lib/hooks/useEditorSession";
import { useToast } from "@/components/ui/toast";
import {
  extractValidationIssues,
  resolveBalanceMode,
  suggestNextFlowId,
  type CrossbarExitItem,
  type FlowBalanceModeKind,
  type FlowDeviceContext,
  type FlowEntryMatchModeKind,
  type FlowEntryMatchRule,
  type FlowLane,
  type FlowRuleConfig,
  type FlowTargetKind,
  type FlowWeightedTarget,
} from "./flows-workbench-model";
import type { saveFlowRuleConfig } from "./useFlowsData";

interface FlowRuleModalProps {
  tools?: React.ReactNode;
  onSaved: () => void;
  isSaving: (id?: string) => boolean;
  save: (...args: Parameters<typeof saveFlowRuleConfig>) => Promise<Awaited<ReturnType<typeof saveFlowRuleConfig>> | undefined>;
  open: boolean;
  flow: FlowRuleConfig | null;
  initialFlowId?: number | null;
  directoryIncomplete: boolean;
  lanes: readonly FlowLane[];
  enrolledDevices: readonly (FlowDeviceContext & { deviceId: string })[];
  crossbarExits: readonly CrossbarExitItem[];
  onOpenChange: (open: boolean) => void;
  onReload: () => Promise<void>;
}

interface MatchRowDraft {
  uid: string;
  kind: FlowEntryMatchModeKind;
  deviceId: string;
  mac: string;
  ip: string;
  prefixLen: string;
  qos: string;
}

interface TargetRowDraft {
  uid: string;
  kind: FlowTargetKind;
  linkId: string;
  containerName: string;
  weight: string;
}

interface FlowFormDraft {
  flowId: string;
  name: string;
  remark: string;
  enable: boolean;
  balanceMode: FlowBalanceModeKind;
  matches: MatchRowDraft[];
  targets: TargetRowDraft[];
}

let rowSeq = 1;
function nextUid() {
  return `row-${rowSeq++}`;
}

function buildInitialDraft(
  flow: FlowRuleConfig | null,
  initialFlowId: number | null | undefined,
  lanes: readonly FlowLane[],
  enrolledDevices: readonly (FlowDeviceContext & { deviceId: string })[],
  wanExits: readonly CrossbarExitItem[],
): FlowFormDraft {
  const defaultDevice = enrolledDevices.find((device) => device.hasAssignedLan) ?? enrolledDevices[0];
  const defaultDeviceId = defaultDevice?.deviceId ?? "";
  const defaultWanId = wanExits[0]?.id ?? "";

  if (flow) {
    return {
      flowId: String(flow.flow_id),
      name: flow.name ?? "",
      remark: flow.remark,
      enable: flow.enable,
      balanceMode: resolveBalanceMode(flow),
      matches: flow.flow_match_rules.map((rule) => ({
        uid: nextUid(),
        kind: rule.mode.t,
        deviceId: rule.mode.t === "device" ? rule.mode.device_id : defaultDeviceId,
        mac: rule.mode.t === "mac" ? rule.mode.mac_addr : "",
        ip: rule.mode.t === "ip" ? rule.mode.ip : "",
        prefixLen: rule.mode.t === "ip" ? String(rule.mode.prefix_len) : "32",
        qos: rule.qos !== null && rule.qos !== undefined ? String(rule.qos) : "",
      })),
      targets: flow.flow_targets.map((entry) => ({
        uid: nextUid(),
        kind: entry.target.t,
        linkId: entry.target.t === "interface" ? entry.target.link_id : defaultWanId,
        containerName: entry.target.t === "netns" ? entry.target.container_name : "",
        weight: String(entry.weight ?? 1),
      })),
    };
  }

  return {
    flowId: String(initialFlowId ?? suggestNextFlowId(lanes)),
    name: "",
    remark: "",
    enable: true,
    balanceMode: "dst_ip",
    matches: [],
    targets: defaultWanId
      ? [
          {
            uid: nextUid(),
            kind: "interface",
            linkId: defaultWanId,
            containerName: "",
            weight: "1",
          },
        ]
      : [],
  };
}

export function FlowRuleModal({
  open, tools, onSaved,
  flow,
  initialFlowId,
  directoryIncomplete,
  lanes,
  enrolledDevices,
  crossbarExits,
  onOpenChange, isSaving, save,
  onReload,
}: FlowRuleModalProps) {
  const { t } = useTranslation();
  const { notify } = useToast();
  const formId = useId();

  const wanExits = useMemo(
    () => crossbarExits.filter((exit) => exit.kind === "interface"),
    [crossbarExits],
  );
  const netnsExits = useMemo(
    () => crossbarExits.filter((exit) => exit.kind === "netns"),
    [crossbarExits],
  );

  const [snapshot, setSnapshot] = useState<FlowRuleConfig | null>(flow);
  const isEdit = Boolean(snapshot?.id);
  const saving = isSaving(snapshot?.id);
  const [draft, setDraft] = useState<FlowFormDraft>(() =>
    buildInitialDraft(flow, initialFlowId, lanes, enrolledDevices, wanExits),
  );
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<string, string>>>({});
  const [submitError, setSubmitError] = useState<{ kind: "stale" | "error"; message: string } | null>(null);
  const [reloading, setReloading] = useState(false);

  const openKey = open ? flow?.id ?? "new" : null;
  const sessionRef = useEditorSession(openKey);
  const initialized = useRef<string | null>(null);

  useEffect(() => {
    if (initialized.current === openKey) return;
    initialized.current = openKey;
    if (!openKey) return;
    setSnapshot(flow);
    setDraft(buildInitialDraft(flow, initialFlowId, lanes, enrolledDevices, wanExits));
    setFieldErrors({});
    setSubmitError(null);
    setReloading(false);
  }, [openKey, flow, initialFlowId, lanes, enrolledDevices, wanExits]);

  const availableIds = useMemo(() => {
    const used = new Set(lanes.filter((lane) => lane.flow !== null || lane.flowId === 0 || lane.flowId !== initialFlowId)
      .map((lane) => lane.flowId));
    return Array.from({ length: 255 }, (_, index) => index + 1)
      .filter((id) => !used.has(id)).map((id) => ({ value: String(id), label: `#${id}` }));
  }, [lanes, initialFlowId]);

  const balanceOptions = useMemo<SegmentedOption<FlowBalanceModeKind>[]>(
    () => [
      { value: "dst_ip", label: t("networkFlows.lanes.balanceDstIp") },
      { value: "five_tuple", label: t("networkFlows.lanes.balanceFiveTuple") },
      { value: "failover", label: t("networkFlows.lanes.balanceFailover") },
    ],
    [t],
  );

  const matchKindOptions = useMemo<SegmentedOption<FlowEntryMatchModeKind>[]>(
    () => [
      { value: "device", label: t("networkFlows.flowModal.modeDevice") },
      { value: "mac", label: t("networkFlows.flowModal.modeMac") },
      { value: "ip", label: t("networkFlows.flowModal.modeIp") },
    ],
    [t],
  );

  const targetKindOptions = useMemo<SegmentedOption<FlowTargetKind>[]>(
    () => [
      { value: "interface", label: t("networkFlows.flowModal.targetWan") },
      { value: "netns", label: t("networkFlows.flowModal.targetNetns") },
    ],
    [t],
  );

  const deviceMenuOptions = useMemo(
    () =>
      enrolledDevices.map((dev) => ({
        value: dev.deviceId,
        label: dev.name,
        description: dev.hasAssignedLan ? undefined : t("networkFlows.flowModal.deviceWithoutLan"),
        meta: dev.ipv4 ?? dev.mac,
      })),
    [enrolledDevices, t],
  );

  const wanMenuOptions = useMemo(
    () =>
      wanExits.map((exit) => ({
        value: exit.id,
        label: exit.label,
        meta: exit.ifaceName ?? undefined,
      })),
    [wanExits],
  );

  const addMatchRow = () => {
    const device = enrolledDevices.find((item) => item.hasAssignedLan) ?? enrolledDevices[0];
    const defaultKind: FlowEntryMatchModeKind = device ? "device" : "ip";
    setDraft((prev) => ({
      ...prev,
      matches: [
        ...prev.matches,
        {
          uid: nextUid(),
          kind: defaultKind,
          deviceId: device?.deviceId ?? "",
          mac: "",
          ip: "",
          prefixLen: "32",
          qos: "",
        },
      ],
    }));
  };

  const addTargetRow = () => {
    if (draft.targets.length >= 16) return;
    setDraft((prev) => ({
      ...prev,
      targets: [
        ...prev.targets,
        {
          uid: nextUid(),
          kind: wanExits.length > 0 ? "interface" : "netns",
          linkId: wanExits[0]?.id ?? "",
          containerName: netnsExits[0]?.id ?? "",
          weight: "1",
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

    const parsedFlowId = snapshot?.flow_id ?? Number(draft.flowId.trim());
    if (!Number.isInteger(parsedFlowId) || parsedFlowId < 1 || parsedFlowId > 255) {
      errors.flowId = t("networkFlows.errors.invalidFlowId");
    } else if (!isEdit && !availableIds.some(({ value }) => value === draft.flowId)) {
      errors.flowId = t("networkFlows.errors.flowIdTaken");
    }

    const parsedMatches: FlowEntryMatchRule[] = [];
    const seenKeys = new Set<string>();
    for (const row of draft.matches) {
      const qosRaw = row.qos.trim();
      const qos = qosRaw === "" ? null : Number(qosRaw);
      if (qos !== null && (!Number.isInteger(qos) || qos < 0)) {
        errors[row.uid] = t("networkFlows.errors.validationFailed");
      }

      if (row.kind === "device") {
        if (!row.deviceId.trim()) {
          errors[row.uid] = t("networkFlows.errors.invalidDevice");
          continue;
        }
        const key = `device:${row.deviceId.toLowerCase()}`;
        if (seenKeys.has(key)) errors[row.uid] = t("networkFlows.errors.duplicateMatch");
        seenKeys.add(key);
        parsedMatches.push({ mode: { t: "device", device_id: row.deviceId.trim() }, qos });
      } else if (row.kind === "mac") {
        const mac = row.mac.trim();
        if (!mac) {
          errors[row.uid] = t("networkFlows.errors.invalidMac");
          continue;
        }
        const key = `mac:${mac.toLowerCase()}`;
        if (seenKeys.has(key)) errors[row.uid] = t("networkFlows.errors.duplicateMatch");
        seenKeys.add(key);
        parsedMatches.push({ mode: { t: "mac", mac_addr: mac }, qos });
      } else {
        const ip = row.ip.trim();
        const prefixLen = parsePrefixLength(ip, row.prefixLen);
        if (!ip || prefixLen === null) {
          errors[row.uid] = t("networkFlows.errors.invalidIpPrefix");
          continue;
        }
        const key = `ip:${ip}/${prefixLen}`;
        if (seenKeys.has(key)) errors[row.uid] = t("networkFlows.errors.duplicateMatch");
        seenKeys.add(key);
        parsedMatches.push({ mode: { t: "ip", ip, prefix_len: prefixLen }, qos });
      }
    }

    if (draft.targets.length > 16) {
      errors.targets = t("networkFlows.errors.tooManyTargets");
    }

    const parsedTargets: FlowWeightedTarget[] = [];
    for (const row of draft.targets) {
      const weight = row.weight.trim() === "" ? NaN : Number(row.weight.trim());
      if (!Number.isInteger(weight) || weight < 0) {
        errors[row.uid] = t("networkFlows.errors.allZeroWeights");
        continue;
      }
      if (row.kind === "interface") {
        if (!row.linkId.trim()) {
          errors[row.uid] = t("networkFlows.errors.missingTarget");
          continue;
        }
        parsedTargets.push({ target: { t: "interface", link_id: row.linkId.trim() }, weight });
      } else {
        const name = row.containerName.trim();
        if (!name) {
          errors[row.uid] = t("networkFlows.errors.missingTarget");
          continue;
        }
        parsedTargets.push({ target: { t: "netns", container_name: name }, weight });
      }
    }

    if (parsedTargets.length > 0 && parsedTargets.every((item) => (item.weight ?? 1) === 0)) {
      errors.targets = t("networkFlows.errors.allZeroWeights");
    }

    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      setSubmitError(null);
      return;
    }

    const payload: FlowRuleConfig = {
      ...(snapshot ?? {}),
      flow_id: parsedFlowId,
      enable: draft.enable,
      name: snapshot && draft.name === (snapshot.name ?? "") ? snapshot.name : draft.name.trim(),
      remark: draft.remark === snapshot?.remark ? snapshot.remark : draft.remark.trim(),
      balance_mode: { t: draft.balanceMode },
      flow_match_rules: parsedMatches,
      flow_targets: parsedTargets,
    };

    const session = sessionRef.current;
    setFieldErrors({});
    setSubmitError(null);
    const result = await save(snapshot, payload);
    if (!result) return;

    if (result.kind === "success") {
      if (sessionRef.current === session) setSnapshot(result.data);
      const displayName = payload.name || payload.remark || `#${payload.flow_id}`;
      notify(
        t(isEdit ? "networkFlows.flowModal.savedToast" : "networkFlows.flowModal.createdToast", {
          name: displayName,
        }),
        "success",
      );
      onSaved();
      return;
    }
    if (sessionRef.current !== session) return;

    const issues = extractValidationIssues(result.error);
    if (issues.includes("flow.duplicate_flow_id")) {
      setFieldErrors({ flowId: t("networkFlows.errors.flowIdTaken") });
      return;
    }

    if (result.kind === "validation" || issues.includes("flow_rule.device_not_found")) {
      const nextErrors: Partial<Record<string, string>> = {};
      for (const issue of issues) {
        const [, index] = issue.split(".");
        const match = issue.startsWith("flow_match_rules.") ? draft.matches[Number(index)] : undefined;
        const target = issue.startsWith("flow_targets.") ? draft.targets[Number(index)] : undefined;
        if (issue.includes("flow_id")) nextErrors.flowId = t("networkFlows.errors.invalidFlowId");
        else if (issue.includes("duplicate") || issue.includes("conflict_entry")) nextErrors[match?.uid ?? "matches"] = t("networkFlows.errors.duplicateMatch");
        else if (issue.includes("mac")) nextErrors[match?.uid ?? "matches"] = t("networkFlows.errors.invalidMac");
        else if (issue.includes("prefix_len") || match && issue.endsWith(".ip")) nextErrors[match?.uid ?? "matches"] = t("networkFlows.errors.invalidIpPrefix");
        else if (issue.includes("device_id") || issue.includes("device_not_found")) nextErrors[match?.uid ?? "matches"] = t("networkFlows.errors.invalidDevice");
        else if (issue.includes("weight")) nextErrors[target?.uid ?? "targets"] = t("networkFlows.errors.allZeroWeights");
        else if (issue.includes("too_many_targets")) nextErrors.targets = t("networkFlows.errors.tooManyTargets");
        else if (issue.includes("flow_targets")) nextErrors[target?.uid ?? "targets"] = t("networkFlows.errors.missingTarget");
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

  const rowGrid = "grid grid-cols-[minmax(0,1fr)_5rem] items-start gap-2 sm:grid-cols-[8.5rem_minmax(0,1fr)_5rem_2rem]";
  const weightLabel = t(draft.balanceMode === "failover" ? "networkFlows.flowModal.priority" : "networkFlows.flowModal.weightLabel");
  const columns = (target: boolean) => <div className={`${rowGrid} max-sm:hidden text-[11px] text-hint`}>
    <span>{t("networkFlows.ui.type")}</span>
    <span>{t(target ? "networkFlows.ui.exit" : "networkFlows.inspector.ruleMatch")}</span>
    <span>{target ? weightLabel : t("networkFlows.flowModal.qosPlaceholder")}</span>
  </div>;
  return (
    <FlowPage tools={tools}
      eyebrow={isEdit ? t("networkFlows.flowModal.editTitle") : undefined}
      title={isEdit && snapshot ? snapshot.name?.trim() || snapshot.remark || t("networkFlows.workbench.unnamedFlow") : t("networkFlows.flowModal.createTitle")}
      flowId={isEdit ? snapshot?.flow_id : undefined}
      footer={
        <>
          <Button type="button" variant="secondary" className="mr-auto" size="sm" onClick={() => onOpenChange(false)}>
            {t("forms.cancel")}
          </Button>
          <Button type="submit" form={formId} variant="primary" size="sm" disabled={saving}>
            {t(
              saving
                ? "networkFlows.flowModal.saving"
                : isEdit
                  ? "networkFlows.flowModal.save"
                  : "networkFlows.flowModal.create",
            )}
          </Button>
        </>
      }
    >
      <form id={formId} noValidate onSubmit={handleSubmit} className="space-y-6">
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

        <div className="space-y-3">
          <SwitchRow
            label={t("networkFlows.flowModal.enable")}
            checked={draft.enable}
            disabled={saving}
            onChange={(enable) => setDraft((prev) => ({ ...prev, enable }))}
          />
          <div className={`grid items-start gap-3 ${isEdit ? "sm:grid-cols-2" : "sm:grid-cols-[8rem_minmax(0,1fr)]"}`}>
            {!isEdit && <FormField
              htmlFor={`${formId}-flow-id`}
              label={t("networkFlows.flowModal.flowId")}
              error={fieldErrors.flowId}
            >
              <SelectMenu id={`${formId}-flow-id`} variant="field" searchable label={t("networkFlows.flowModal.flowId")}
                value={draft.flowId} options={availableIds} disabled={saving || availableIds.length === 0}
                aria-invalid={Boolean(fieldErrors.flowId)} aria-describedby={fieldErrors.flowId ? `${formId}-flow-id-error` : undefined}
                onChange={(flowId) => setDraft((prev) => ({ ...prev, flowId }))} />
            </FormField>}
            <FormField htmlFor={`${formId}-name`} label={t("networkFlows.flowModal.name")}>
              <Input autoCapitalize="none" autoCorrect="off" id={`${formId}-name`} value={draft.name} disabled={saving}
                placeholder={t("networkFlows.flowModal.namePlaceholder")}
                onChange={(event) => setDraft((prev) => ({ ...prev, name: event.target.value }))} />
            </FormField>
            <div className={isEdit ? undefined : "sm:col-span-2"}>
              <FormField htmlFor={`${formId}-remark`} label={t("networkFlows.flowModal.remark")}>
                <Input autoCapitalize="none" autoCorrect="off"
                  id={`${formId}-remark`}
                  type="text"
                  value={draft.remark}
                  disabled={saving}
                  onChange={(e) => setDraft((prev) => ({ ...prev, remark: e.target.value }))}
                />
              </FormField>
            </div>
          </div>
          {!isEdit && initialFlowId != null && draft.flowId === String(initialFlowId) && <p className="text-xs text-warn">
            {t("networkFlows.detail.adoptWarning", { id: initialFlowId })}
          </p>}
          {!isEdit && directoryIncomplete && <p className="text-xs text-warn">{t("networkFlows.detail.directoryIncomplete")}</p>}
        </div>

        {/* Inbound matches */}
        <div className="space-y-3 border-t border-hairline pt-5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-semibold text-ink">
              <GuideHoverCard
                topic="flowEntryMatch"
                facts={[{ label: t("networkFlows.flowModal.inboundTitle"), value: draft.matches.length }]}
              >
                {t("networkFlows.flowModal.inboundTitle")}
              </GuideHoverCard>
            </span>
            <Button type="button" variant="ghost" size="xs" disabled={saving} onClick={addMatchRow}>
              <Plus className="size-3.5" strokeWidth={2} aria-hidden="true" />
              <span className="text-accent">{t("networkFlows.flowModal.inboundAdd")}</span>
            </Button>
          </div>

          {draft.matches.length === 0 ? (
            <p className="text-xs text-hint">{t("networkFlows.flowModal.inboundEmpty")}</p>
          ) : (
            <div className="space-y-2">
              {columns(false)}
              {draft.matches.map((row) => {
                const id = `${formId}-${row.uid}`;
                const device = row.kind === "device" ? enrolledDevices.find((item) => item.deviceId === row.deviceId) : undefined;
                const invalid = Boolean(fieldErrors[row.uid]);
                const describedBy = invalid ? `${id}-error` : undefined;
                const update = (patch: Partial<MatchRowDraft>) => setDraft((prev) => ({
                  ...prev, matches: prev.matches.map((item) => item.uid === row.uid ? { ...item, ...patch } : item),
                }));
                return (
                  <div key={row.uid} className={rowGrid}>
                    <SelectMenu variant="field" label={t("networkFlows.flowModal.inboundTitle")}
                      options={matchKindOptions} value={row.kind} disabled={saving}
                      onChange={(kind) => update({ kind })} />
                    {row.kind === "device" ? (
                      <div className="grid min-w-0 gap-1.5"><PolicyCatalogField id={id} label={t("networkFlows.flowModal.pickDevice")} value={row.deviceId}
                        options={deviceMenuOptions} onChange={(deviceId) => update({ deviceId })}
                        disabled={saving} invalid={invalid} describedBy={describedBy} />
                        {device && !device.hasAssignedLan
                          && <p className="text-xs text-warn">{t("networkFlows.flowModal.deviceWithoutLan")}</p>}
                      </div>
                    ) : row.kind === "mac" ? (
                      <Input type="text" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={row.mac} aria-label={t("networkFlows.flowModal.modeMac")}
                        placeholder={t("networkFlows.flowModal.macPlaceholder")} aria-invalid={invalid} aria-describedby={describedBy}
                        disabled={saving} onChange={(event) => update({ mac: event.target.value })} />
                    ) : (
                      <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_4.5rem] gap-1.5">
                        <Input type="text" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={row.ip} aria-label={t("networkFlows.flowModal.modeIp")}
                          placeholder={t("networkFlows.flowModal.ipPlaceholder")} aria-invalid={invalid} aria-describedby={describedBy}
                          disabled={saving} onChange={(event) => update({ ip: event.target.value })} />
                        <Input type="number" min={0} max={128} leading="/" value={row.prefixLen}
                          aria-label={t("networkFlows.flowModal.prefixPlaceholder")} aria-invalid={invalid} aria-describedby={describedBy}
                          disabled={saving} onChange={(event) => update({ prefixLen: event.target.value })} />
                      </div>
                    )}
                    <Input type="number" min={0} value={row.qos} placeholder={t("networkFlows.flowModal.qosPlaceholder")}
                      aria-label={t("networkFlows.flowModal.qosPlaceholder")} aria-invalid={invalid} aria-describedby={describedBy}
                      disabled={saving} onChange={(event) => update({ qos: event.target.value })} />
                    <div className="justify-self-end self-center max-sm:col-start-2 max-sm:row-start-1">
                      <Button type="button" variant="ghost" size="icon-sm" aria-label={t("networkFlows.flowModal.removeRow")}
                        disabled={saving} onClick={() => setDraft((prev) => ({
                          ...prev, matches: prev.matches.filter((item) => item.uid !== row.uid),
                        }))}>
                        <Trash2 className="size-3.5 text-muted" aria-hidden="true" />
                      </Button>
                    </div>
                    {invalid && <div className="col-span-full"><FormError id={describedBy}>{fieldErrors[row.uid]}</FormError></div>}
                  </div>
                );
              })}
            </div>
          )}

          {fieldErrors.matches ? <FormError>{fieldErrors.matches}</FormError> : null}
        </div>

        {/* Exit targets and weights */}
        <div className="space-y-3 border-t border-hairline pt-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="text-sm font-semibold text-ink">
                {t(draft.balanceMode === "failover" ? "networkFlows.flowModal.priorityTargetsTitle" : "networkFlows.flowModal.targetsTitle")}
              </span>
              <span className="text-[0.6875rem] text-hint">
                {t("networkFlows.flowModal.targetsLimitHint")}
              </span>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              disabled={saving || draft.targets.length >= 16}
              onClick={addTargetRow}
            >
              <Plus className="size-3.5" strokeWidth={2} aria-hidden="true" />
              <span className="text-accent">{t("networkFlows.flowModal.targetsAdd")}</span>
            </Button>
          </div>

          <div className="space-y-1">
            <div className="text-xs font-medium text-ink">
              <GuideHoverCard
                topic="flowExitBalance"
                facts={[
                  {
                    label: t("networkFlows.flowModal.balanceMode"),
                    value: balanceOptions.find((option) => option.value === draft.balanceMode)?.label ?? draft.balanceMode,
                  },
                  { label: t("networkFlows.ui.exit"), value: draft.targets.length },
                ]}
              >
                {t("networkFlows.flowModal.balanceMode")}
              </GuideHoverCard>
            </div>
            <SegmentedControl
              variant="field"
              ariaLabel={t("networkFlows.flowModal.balanceMode")}
              options={balanceOptions}
              value={draft.balanceMode}
              disabled={saving}
              onChange={(balanceMode) => setDraft((prev) => ({ ...prev, balanceMode }))}
            />
          </div>

          {draft.balanceMode === "failover" ? <p className="text-xs text-muted">{t("networkFlows.lanes.failoverHint")}</p> : null}
          {draft.targets.length === 0 ? (
            <div className="flex items-start gap-2 text-xs text-warn">
              <AlertTriangle className="mt-0.5 size-3.5 shrink-0" strokeWidth={2} aria-hidden="true" />
              <span>{t("networkFlows.flowModal.targetsEmptyBlockHint")}</span>
            </div>
          ) : (
            <div className="space-y-2">
              {columns(true)}
              {draft.targets.map((row) => {
                const id = `${formId}-${row.uid}`;
                const invalid = Boolean(fieldErrors[row.uid]);
                const describedBy = invalid ? `${id}-error` : undefined;
                const update = (patch: Partial<TargetRowDraft>) => setDraft((prev) => ({
                  ...prev, targets: prev.targets.map((item) => item.uid === row.uid ? { ...item, ...patch } : item),
                }));
                const isWan = row.kind === "interface";
                const targetLabel = t(isWan ? "networkFlows.flowModal.pickWan" : "networkFlows.flowModal.pickNetns");
                return (
                  <div key={row.uid} className={rowGrid}>
                    <SelectMenu variant="field" label={t("networkFlows.flowModal.targetsTitle")}
                      options={targetKindOptions} value={row.kind} disabled={saving} onChange={(kind) => update({ kind })} />
                    <div className="min-w-0">
                      <PolicyCatalogField id={id} label={targetLabel} value={isWan ? row.linkId : row.containerName}
                        options={isWan ? wanMenuOptions : netnsExits.map((exit) => ({ value: exit.id, label: exit.label }))}
                        onChange={(value) => update(isWan ? { linkId: value } : { containerName: value })}
                        disabled={saving} invalid={invalid} describedBy={describedBy} />
                    </div>
                    <Input autoCapitalize="none" autoCorrect="off" id={`${id}-weight`} type="number" min={0} value={row.weight} aria-label={weightLabel}
                      disabled={saving} aria-invalid={invalid} aria-describedby={describedBy}
                      onChange={(event) => update({ weight: event.target.value })} />
                    <div className="justify-self-end self-center max-sm:col-start-2 max-sm:row-start-1">
                      <Button type="button" variant="ghost" size="icon-sm" aria-label={t("networkFlows.flowModal.removeRow")}
                        disabled={saving} onClick={() => setDraft((prev) => ({
                          ...prev, targets: prev.targets.filter((item) => item.uid !== row.uid),
                        }))}>
                        <Trash2 className="size-3.5 text-muted" aria-hidden="true" />
                      </Button>
                    </div>
                    {invalid && <div className="col-span-full"><FormError id={describedBy}>{fieldErrors[row.uid]}</FormError></div>}
                  </div>
                );
              })}
            </div>
          )}

          {fieldErrors.targets ? <FormError>{fieldErrors.targets}</FormError> : null}
        </div>
      </form>
    </FlowPage>
  );
}
