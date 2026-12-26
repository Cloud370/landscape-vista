import { useEffect, useId, useMemo, useState, type FormEvent } from "react";
import { AlertTriangle, Plus, RefreshCw, Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { SwitchRow } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { ModalDialog } from "@/components/ui/dialog";
import { FormError, FormField, Input } from "@/components/ui/input";
import { SegmentedControl, type SegmentedOption } from "@/components/ui/segmented-control";
import { SelectMenu } from "@/components/ui/select-menu";
import { parsePrefixLength } from "@/lib/domain/policy";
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
import { saveFlowRuleConfig } from "./useFlowsData";

interface FlowRuleModalProps {
  open: boolean;
  flow: FlowRuleConfig | null;
  initialFlowId?: number | null;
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
  const defaultDeviceId = enrolledDevices[0]?.deviceId ?? "";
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
  open,
  flow,
  initialFlowId,
  lanes,
  enrolledDevices,
  crossbarExits,
  onOpenChange,
  onReload,
}: FlowRuleModalProps) {
  const { t } = useTranslation();
  const { notify } = useToast();
  const formId = useId();
  const isEdit = Boolean(flow?.id);

  const wanExits = useMemo(
    () => crossbarExits.filter((exit) => exit.kind === "interface"),
    [crossbarExits],
  );
  const netnsExits = useMemo(
    () => crossbarExits.filter((exit) => exit.kind === "netns"),
    [crossbarExits],
  );

  const [snapshot, setSnapshot] = useState<FlowRuleConfig | null>(flow);
  const [draft, setDraft] = useState<FlowFormDraft>(() =>
    buildInitialDraft(flow, initialFlowId, lanes, enrolledDevices, wanExits),
  );
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<string, string>>>({});
  const [submitError, setSubmitError] = useState<{ kind: "stale" | "error"; message: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [reloading, setReloading] = useState(false);

  useEffect(() => {
    if (!open) return;
    setSnapshot(flow);
    setDraft(buildInitialDraft(flow, initialFlowId, lanes, enrolledDevices, wanExits));
    setFieldErrors({});
    setSubmitError(null);
    setSaving(false);
  }, [open, flow, initialFlowId, lanes, enrolledDevices, wanExits]);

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
        meta: dev.ipv4 ?? dev.mac,
      })),
    [enrolledDevices],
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
    const defaultKind: FlowEntryMatchModeKind = enrolledDevices.length > 0 ? "device" : "ip";
    setDraft((prev) => ({
      ...prev,
      matches: [
        ...prev.matches,
        {
          uid: nextUid(),
          kind: defaultKind,
          deviceId: enrolledDevices[0]?.deviceId ?? "",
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

    const parsedFlowId = snapshot?.flow_id ?? Number(draft.flowId.trim());
    if (!Number.isInteger(parsedFlowId) || parsedFlowId < 1 || parsedFlowId > 255) {
      errors.flowId = t("networkFlows.errors.invalidFlowId");
    }

    const parsedMatches: FlowEntryMatchRule[] = [];
    const seenKeys = new Set<string>();
    for (const row of draft.matches) {
      const qosRaw = row.qos.trim();
      const qos = qosRaw === "" ? null : Number(qosRaw);
      if (qos !== null && (!Number.isInteger(qos) || qos < 0)) {
        errors.matches = t("networkFlows.errors.validationFailed");
      }

      if (row.kind === "device") {
        if (!row.deviceId.trim()) {
          errors.matches = t("networkFlows.errors.invalidDevice");
          continue;
        }
        const key = `device:${row.deviceId.toLowerCase()}`;
        if (seenKeys.has(key)) errors.matches = t("networkFlows.errors.duplicateMatch");
        seenKeys.add(key);
        parsedMatches.push({ mode: { t: "device", device_id: row.deviceId.trim() }, qos });
      } else if (row.kind === "mac") {
        const mac = row.mac.trim();
        if (!mac) {
          errors.matches = t("networkFlows.errors.invalidMac");
          continue;
        }
        const key = `mac:${mac.toLowerCase()}`;
        if (seenKeys.has(key)) errors.matches = t("networkFlows.errors.duplicateMatch");
        seenKeys.add(key);
        parsedMatches.push({ mode: { t: "mac", mac_addr: mac }, qos });
      } else {
        const ip = row.ip.trim();
        const prefixLen = parsePrefixLength(ip, row.prefixLen);
        if (!ip || prefixLen === null) {
          errors.matches = t("networkFlows.errors.invalidIpPrefix");
          continue;
        }
        const key = `ip:${ip}/${prefixLen}`;
        if (seenKeys.has(key)) errors.matches = t("networkFlows.errors.duplicateMatch");
        seenKeys.add(key);
        parsedMatches.push({ mode: { t: "ip", ip, prefix_len: prefixLen }, qos });
      }
    }

    if (draft.targets.length > 16) {
      errors.targets = t("networkFlows.errors.tooManyTargets");
    }

    const parsedTargets: FlowWeightedTarget[] = [];
    for (const row of draft.targets) {
      const weight = Number(row.weight.trim());
      if (!Number.isInteger(weight) || weight < 0) {
        errors.targets = t("networkFlows.errors.allZeroWeights");
        continue;
      }
      if (row.kind === "interface") {
        if (!row.linkId.trim()) {
          errors.targets = t("networkFlows.errors.missingTarget");
          continue;
        }
        parsedTargets.push({ target: { t: "interface", link_id: row.linkId.trim() }, weight });
      } else {
        const name = row.containerName.trim();
        if (!name) {
          errors.targets = t("networkFlows.errors.missingTarget");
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

    setSaving(true);
    setFieldErrors({});
    setSubmitError(null);
    const result = await saveFlowRuleConfig(snapshot, payload);
    setSaving(false);

    if (result.kind === "success") {
      const displayName = payload.name || payload.remark || `Flow #${payload.flow_id}`;
      notify(
        t(isEdit ? "networkFlows.flowModal.savedToast" : "networkFlows.flowModal.createdToast", {
          name: displayName,
        }),
        "success",
      );
      onOpenChange(false);
      return;
    }

    if (result.kind === "validation") {
      const nextErrors: Partial<Record<string, string>> = {};
      for (const issue of extractValidationIssues(result.error)) {
        if (issue.includes("flow_id")) nextErrors.flowId = t("networkFlows.errors.invalidFlowId");
        else if (issue.includes("duplicate")) nextErrors.matches = t("networkFlows.errors.duplicateMatch");
        else if (issue.includes("mac")) nextErrors.matches = t("networkFlows.errors.invalidMac");
        else if (issue.includes("prefix_len") || issue.includes("ip")) nextErrors.matches = t("networkFlows.errors.invalidIpPrefix");
        else if (issue.includes("device_id")) nextErrors.matches = t("networkFlows.errors.invalidDevice");
        else if (issue.includes("weight")) nextErrors.targets = t("networkFlows.errors.allZeroWeights");
        else if (issue.includes("flow_targets")) nextErrors.targets = t("networkFlows.errors.missingTarget");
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
      title={
        isEdit && snapshot
          ? t("networkFlows.flowModal.editTitle", { id: snapshot.flow_id })
          : t("networkFlows.flowModal.createTitle")
      }
      description={t("networkFlows.flowModal.desc")}
      footer={
        <>
          <Button type="button" variant="secondary" size="sm" onClick={() => onOpenChange(false)}>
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

        {/* Flow identity and optional remark */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-[8.5rem_minmax(0,1fr)]">
          <FormField
            htmlFor={`${formId}-flow-id`}
            label={t("networkFlows.flowModal.flowId")}
            error={fieldErrors.flowId}
          >
            <Input
              id={`${formId}-flow-id`}
              type="number"
              min={1}
              max={255}
              value={draft.flowId}
              readOnly={isEdit}
              aria-describedby={isEdit ? `${formId}-locked-flow` : undefined}
              aria-invalid={Boolean(fieldErrors.flowId)}
              onChange={(e) => setDraft((prev) => ({ ...prev, flowId: e.target.value }))}
            />
            {isEdit ? <p id={`${formId}-locked-flow`} className="text-xs text-muted">{t("networkFlows.flowModal.flowIdLocked")}</p> : null}
          </FormField>

          <FormField htmlFor={`${formId}-name`} label={t("networkFlows.flowModal.name")}>
            <Input id={`${formId}-name`} value={draft.name}
              placeholder={t("networkFlows.flowModal.namePlaceholder")}
              onChange={(event) => setDraft((prev) => ({ ...prev, name: event.target.value }))} />
          </FormField>
          <div className="sm:col-span-2">
            <FormField htmlFor={`${formId}-remark`} label={t("networkFlows.flowModal.remark")}>
              <Input
                id={`${formId}-remark`}
                type="text"
                value={draft.remark}
                onChange={(e) => setDraft((prev) => ({ ...prev, remark: e.target.value }))}
              />
            </FormField>
          </div>
        </div>

        {/* Row 2: Balance Mode + Enable Toggle */}
        <div className="space-y-2 rounded-control border border-hairline px-3 py-2.5">
          <div className="space-y-1">
            <span className="block text-xs font-medium text-ink">
              {t("networkFlows.flowModal.balanceMode")}
            </span>
            <SegmentedControl
              variant="field"
              ariaLabel={t("networkFlows.flowModal.balanceMode")}
              options={balanceOptions}
              value={draft.balanceMode}
              onChange={(balanceMode) => setDraft((prev) => ({ ...prev, balanceMode }))}
            />
          </div>

          {draft.balanceMode === "failover" ? <p className="text-xs text-muted">{t("networkFlows.lanes.failoverHint")}</p> : null}
          <SwitchRow
            label={t("networkFlows.flowModal.enable")}
            checked={draft.enable}
            onChange={(enable) => setDraft((prev) => ({ ...prev, enable }))}
          />
        </div>

        {/* Section 3: Inbound Match Rule Builder */}
        <div className="space-y-2 rounded-control border border-hairline p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-ink">
              {t("networkFlows.flowModal.inboundTitle")}
            </span>
            <Button type="button" variant="secondary" size="xs" onClick={addMatchRow}>
              <Plus className="size-3.5" strokeWidth={2} aria-hidden="true" />
              <span>{t("networkFlows.flowModal.inboundAdd")}</span>
            </Button>
          </div>

          {draft.matches.length === 0 ? (
            <p className="text-xs text-hint">{t("networkFlows.flowModal.inboundEmpty")}</p>
          ) : (
            <div className="space-y-2">
              {draft.matches.map((row) => (
                <div
                  key={row.uid}
                  className="flex flex-wrap items-center gap-2 rounded-control border border-hairline bg-surface-subtle/45 p-2"
                >
                  <SegmentedControl
                    variant="field"
                    ariaLabel={t("networkFlows.flowModal.inboundTitle")}
                    options={matchKindOptions}
                    value={row.kind}
                    onChange={(kind) =>
                      setDraft((prev) => ({
                        ...prev,
                        matches: prev.matches.map((item) =>
                          item.uid === row.uid ? { ...item, kind } : item,
                        ),
                      }))
                    }
                  />

                  {row.kind === "device" ? (
                    deviceMenuOptions.length > 0 ? (
                      <SelectMenu
                        variant="field"
                        searchable
                        label={t("networkFlows.flowModal.pickDevice")}
                        value={row.deviceId}
                        options={deviceMenuOptions}
                        onChange={(deviceId) =>
                          setDraft((prev) => ({
                            ...prev,
                            matches: prev.matches.map((item) =>
                              item.uid === row.uid ? { ...item, deviceId } : item,
                            ),
                          }))
                        }
                      />
                    ) : (
                      <span className="text-xs text-hint">{t("networkFlows.flowModal.noDevices")}</span>
                    )
                  ) : row.kind === "mac" ? (
                    <input
                      type="text"
                      value={row.mac}
                      placeholder={t("networkFlows.flowModal.macPlaceholder")}
                      aria-label={t("networkFlows.flowModal.modeMac")}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          matches: prev.matches.map((item) =>
                            item.uid === row.uid ? { ...item, mac: e.target.value } : item,
                          ),
                        }))
                      }
                      className="h-8 min-w-[10rem] flex-1 rounded-control border border-hairline bg-surface px-2.5 font-mono text-base text-ink outline-none focus:border-accent md:text-xs"
                    />
                  ) : (
                    <div className="flex min-w-[11rem] flex-1 items-center gap-1.5">
                      <input
                        type="text"
                        value={row.ip}
                        placeholder={t("networkFlows.flowModal.ipPlaceholder")}
                        aria-label={t("networkFlows.flowModal.modeIp")}
                        onChange={(e) =>
                          setDraft((prev) => ({
                            ...prev,
                            matches: prev.matches.map((item) =>
                              item.uid === row.uid ? { ...item, ip: e.target.value } : item,
                            ),
                          }))
                        }
                        className="h-8 min-w-0 flex-1 rounded-control border border-hairline bg-surface px-2.5 font-mono text-base text-ink outline-none focus:border-accent md:text-xs"
                      />
                      <span className="font-mono text-xs text-hint">/</span>
                      <input
                        type="number"
                        min={0}
                        max={128}
                        value={row.prefixLen}
                        placeholder={t("networkFlows.flowModal.prefixPlaceholder")}
                        aria-label={t("networkFlows.flowModal.prefixPlaceholder")}
                        onChange={(e) =>
                          setDraft((prev) => ({
                            ...prev,
                            matches: prev.matches.map((item) =>
                              item.uid === row.uid ? { ...item, prefixLen: e.target.value } : item,
                            ),
                          }))
                        }
                        className="h-8 w-16 rounded-control border border-hairline bg-surface px-2 font-mono text-base text-ink outline-none focus:border-accent md:text-xs"
                      />
                    </div>
                  )}

                  <input
                    type="number"
                    min={0}
                    value={row.qos}
                    placeholder={t("networkFlows.flowModal.qosPlaceholder")}
                    aria-label={t("networkFlows.flowModal.qosPlaceholder")}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        matches: prev.matches.map((item) =>
                          item.uid === row.uid ? { ...item, qos: e.target.value } : item,
                        ),
                      }))
                    }
                    className="h-8 w-20 rounded-control border border-hairline bg-surface px-2 font-mono text-base text-ink outline-none placeholder:font-sans placeholder:text-xs placeholder:text-hint focus:border-accent md:text-xs"
                  />

                  <button
                    type="button"
                    aria-label={t("networkFlows.flowModal.removeRow")}
                    onClick={() =>
                      setDraft((prev) => ({
                        ...prev,
                        matches: prev.matches.filter((item) => item.uid !== row.uid),
                      }))
                    }
                    className="inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-control text-muted hover:bg-danger-soft hover:text-danger"
                  >
                    <Trash2 className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {fieldErrors.matches ? <FormError>{fieldErrors.matches}</FormError> : null}
        </div>

        {/* Section 4: Exit Targets & Weights Builder */}
        <div className="space-y-2 rounded-control border border-hairline p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-ink">
                {t(draft.balanceMode === "failover" ? "networkFlows.flowModal.priorityTargetsTitle" : "networkFlows.flowModal.targetsTitle")}
              </span>
              <span className="text-[0.6875rem] text-hint">
                {t("networkFlows.flowModal.targetsLimitHint")}
              </span>
            </div>
            <Button
              type="button"
              variant="secondary"
              size="xs"
              disabled={draft.targets.length >= 16}
              onClick={addTargetRow}
            >
              <Plus className="size-3.5" strokeWidth={2} aria-hidden="true" />
              <span>{t("networkFlows.flowModal.targetsAdd")}</span>
            </Button>
          </div>

          {draft.targets.length === 0 ? (
            <div className="flex items-start gap-2 text-xs text-dns-block">
              <AlertTriangle className="mt-0.5 size-3.5 shrink-0" strokeWidth={2} aria-hidden="true" />
              <span>{t("networkFlows.flowModal.targetsEmptyBlockHint")}</span>
            </div>
          ) : (
            <div className="space-y-2">
              {draft.targets.map((row) => (
                <div
                  key={row.uid}
                  className="space-y-1.5 rounded-control border border-hairline bg-surface-subtle/45 p-2"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <SegmentedControl
                      variant="field"
                      ariaLabel={t(draft.balanceMode === "failover" ? "networkFlows.flowModal.priorityTargetsTitle" : "networkFlows.flowModal.targetsTitle")}
                      options={targetKindOptions}
                      value={row.kind}
                      onChange={(kind) =>
                        setDraft((prev) => ({
                          ...prev,
                          targets: prev.targets.map((item) =>
                            item.uid === row.uid ? { ...item, kind } : item,
                          ),
                        }))
                      }
                    />

                    {row.kind === "interface" ? (
                      wanMenuOptions.length > 0 ? (
                        <SelectMenu
                          variant="field"
                          searchable
                          label={t("networkFlows.flowModal.pickWan")}
                          value={row.linkId}
                          options={wanMenuOptions}
                          onChange={(linkId) =>
                            setDraft((prev) => ({
                              ...prev,
                              targets: prev.targets.map((item) =>
                                item.uid === row.uid ? { ...item, linkId } : item,
                              ),
                            }))
                          }
                        />
                      ) : (
                        <span className="text-xs text-hint">{t("networkFlows.flowModal.noWans")}</span>
                      )
                    ) : (
                      <input
                        type="text"
                        value={row.containerName}
                        placeholder={t("networkFlows.flowModal.netnsPlaceholder")}
                        aria-label={t("networkFlows.flowModal.targetNetns")}
                        onChange={(e) =>
                          setDraft((prev) => ({
                            ...prev,
                            targets: prev.targets.map((item) =>
                              item.uid === row.uid ? { ...item, containerName: e.target.value } : item,
                            ),
                          }))
                        }
                        className="h-8 min-w-[10rem] flex-1 rounded-control border border-hairline bg-surface px-2.5 font-mono text-base text-ink outline-none focus:border-accent md:text-xs"
                      />
                    )}

                    <label className="inline-flex items-center gap-1.5 text-xs text-muted">
                      <span>{t(draft.balanceMode === "failover" ? "networkFlows.flowModal.priority" : "networkFlows.flowModal.weightLabel")}</span>
                      <input
                        type="number"
                        min={0}
                        value={row.weight}
                        onChange={(e) =>
                          setDraft((prev) => ({
                            ...prev,
                            targets: prev.targets.map((item) =>
                              item.uid === row.uid ? { ...item, weight: e.target.value } : item,
                            ),
                          }))
                        }
                        className="h-8 w-16 rounded-control border border-hairline bg-surface px-2 font-mono text-base text-ink outline-none focus:border-accent md:text-xs"
                      />
                    </label>

                    <button
                      type="button"
                      aria-label={t("networkFlows.flowModal.removeRow")}
                      onClick={() =>
                        setDraft((prev) => ({
                          ...prev,
                          targets: prev.targets.filter((item) => item.uid !== row.uid),
                        }))
                      }
                      className="ml-auto inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-control text-muted hover:bg-danger-soft hover:text-danger"
                    >
                      <Trash2 className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                    </button>
                  </div>

                  {row.kind === "netns" && netnsExits.length > 0 ? (
                    <SelectMenu variant="field" searchable
                      label={t("networkFlows.flowModal.pickNetns")} value={row.containerName}
                      options={netnsExits.map((exit) => ({ value: exit.id, label: exit.label }))}
                      onChange={(containerName) => setDraft((prev) => ({
                        ...prev,
                        targets: prev.targets.map((item) => item.uid === row.uid ? { ...item, containerName } : item),
                      }))} />
                  ) : null}
                </div>
              ))}
            </div>
          )}

          {fieldErrors.targets ? <FormError>{fieldErrors.targets}</FormError> : null}
        </div>
      </form>
    </ModalDialog>
  );
}
