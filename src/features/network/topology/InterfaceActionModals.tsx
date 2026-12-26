import { useEffect, useId, useState } from "react";
import { AlertTriangle, ShieldAlert } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DialogClose, ModalDialog } from "@/components/ui/dialog";
import { FormError, FormField, Input } from "@/components/ui/input";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { SelectMenu } from "@/components/ui/select-menu";
import { SwitchRow } from "@/components/ui/switch";
import type {
  IfaceLifecycle,
  IfaceZoneType,
  InterfaceNode,
  ManageIfacePayload,
  RiskAssessment,
  VlanCreatePayload,
} from "./topology-types";

import { topologyFormError, type TopologyWriteResult } from "./useTopologyData";

export type ConfirmActionLabelKind =
  | "disable"
  | "unmanage"
  | "delete-iface"
  | "delete-bridge"
  | "delete-vlan"
  | "change-zone"
  | "change-controller"
  | "delete-lan-network"
  | "replace-lan-memberships"
  | "remove-from-lan"
  | "delete-wan-link";

export interface PendingRiskConfirmation {
  actionKind: ConfirmActionLabelKind;
  targetName: string;
  assessment: RiskAssessment;
  onConfirm: () => Promise<TopologyWriteResult>;
}

export function RiskConfirmDialog({
  pending,
  busy,
  onClose,
}: {
  pending: PendingRiskConfirmation | null;
  busy: boolean;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [criticalChecked, setCriticalChecked] = useState(false);
  const [submitError, setSubmitError] = useState<string>();
  const ackId = useId();

  useEffect(() => {
    setCriticalChecked(false);
    setSubmitError(undefined);
  }, [pending]);

  const assessment = pending?.assessment ?? null;
  const isCritical = assessment?.level === "critical";
  const badgeVariant =
    isCritical
      ? "danger"
      : assessment?.level === "high" || assessment?.level === "caution"
        ? "warn"
        : "accent";

  const actionTitle = pending
    ? t(`networkTopology.confirm.actionNames.${pending.actionKind}`, {
        target: pending.targetName,
      })
    : "";

  return (
    <ModalDialog
      open={Boolean(pending)}
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
      title={t("networkTopology.confirm.title", { action: actionTitle })}
      closeLabel={t("networkTopology.actions.close")}
      footer={
        <>
          <DialogClose asChild>
            <Button type="button" size="sm" disabled={busy}>
              {t("forms.cancel")}
            </Button>
          </DialogClose>
          <Button
            type="button"
            size="sm"
            variant="primary"
            disabled={busy || (isCritical && !criticalChecked)}
            onClick={() => {
              if (!pending) return;
              setSubmitError(undefined);
              void pending.onConfirm().then((result) => {
                if (result.kind === "success") onClose();
                else setSubmitError(topologyFormError(t, result).message);
              });
            }}
          >
            {busy ? t("networkTopology.actions.saving") : t("networkTopology.confirm.confirmAction")}
          </Button>
        </>
      }
    >
      {assessment ? (
        <div className="space-y-3 pt-1 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={badgeVariant} size="md">
              {isCritical ? (
                <ShieldAlert className="size-3.5 shrink-0" strokeWidth={2} aria-hidden="true" />
              ) : (
                <AlertTriangle className="size-3.5 shrink-0" strokeWidth={2} aria-hidden="true" />
              )}
              <span>{t(`networkTopology.impact.levels.${assessment.level}`)}</span>
            </Badge>
          </div>

          {assessment.reasons.length > 0 ? (
            <ul className="space-y-1.5 text-muted">
              {assessment.reasons.map((reason) => (
                <li key={reason} className="leading-relaxed">
                  {t(`networkTopology.impact.reasons.${reason}`)}
                </li>
              ))}
            </ul>
          ) : null}

          {assessment.impactedPath.length > 0 ? (
            <div className="rounded-control border border-hairline bg-surface-subtle/70 px-3 py-2">
              <div className="text-[11px] font-medium text-hint">
                {t("networkTopology.impact.pathLabel")}
              </div>
              <div className="mt-1 font-mono text-xs font-medium text-ink">
                {assessment.impactedPath.join(" -> ")}
              </div>
            </div>
          ) : null}

          <div className="space-y-1.5">
            <div className="text-[11px] font-medium text-hint">
              {t("networkTopology.impact.servicesLabel")}
            </div>
            {assessment.affectedServices.length > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {assessment.affectedServices.map((svc) => (
                  <Badge key={svc} variant={badgeVariant} size="sm">
                    {t(`networkTopology.impact.services.${svc}`)}
                  </Badge>
                ))}
              </div>
            ) : (
              <p className="text-hint">{t("networkTopology.impact.noServices")}</p>
            )}
          </div>

          {isCritical && (
            <SwitchRow id={ackId} label={t("networkTopology.confirm.criticalAck")}
              checked={criticalChecked} onChange={setCriticalChecked} disabled={busy} />
          )}
          {submitError && <FormError>{submitError}</FormError>}
        </div>
      ) : null}
    </ModalDialog>
  );
}

export function CreateVlanModal({
  parentCandidates,
  busy,
  onClose,
  onSubmit,
}: {
  parentCandidates: readonly InterfaceNode[];
  busy: boolean;
  onClose: () => void;
  onSubmit: (payload: VlanCreatePayload) => Promise<TopologyWriteResult>;
}) {
  const { t } = useTranslation();
  const [parent, setParent] = useState(() => parentCandidates[0]?.ifaceName ?? "");
  const [vlanId, setVlanId] = useState("10");
  const [customName, setCustomName] = useState("");
  const [errors, setErrors] = useState<{ parent?: string; vlanId?: string; name?: string }>({});
  const [submitError, setSubmitError] = useState<string>();
  const formId = useId();

  const parentId = useId();
  const vidId = useId();
  const nameId = useId();

  const selectedParent = parent || parentCandidates[0]?.ifaceName || "";
  const parentOptions = parentCandidates.map((node) => ({
    value: node.ifaceName,
    label: node.ifaceName,
    meta: t(`networkTopology.inspector.kinds.${node.kind}`),
  }));

  async function handleSubmit() {
    if (busy) return;
    setSubmitError(undefined);
    const parsedVid = Number(vlanId);
    const nextErrors: typeof errors = {};
    if (!selectedParent.trim()) nextErrors.parent = t("networkTopology.validation.required");
    if (!Number.isInteger(parsedVid) || parsedVid < 1 || parsedVid > 4094) {
      nextErrors.vlanId = t("networkTopology.validation.vidRange");
    }
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    const result = await onSubmit({
      parent_iface_name: selectedParent.trim(),
      vlan_id: parsedVid,
      name: customName.trim() || null,
    });
    if (result.kind === "success") {
      onClose();
      return;
    }
    const failure = topologyFormError(t, result);
    switch (failure.id) {
      case "iface.invalid_vlan_parent":
      case "iface.vlan_parent_zone":
        setErrors({ parent: failure.message });
        break;
      case "iface.invalid_vlan_id":
        setErrors({ vlanId: failure.message });
        break;
      case "iface.empty_vlan_name":
      case "iface.invalid_vlan_name":
      case "iface.vlan_already_exists":
        setErrors({ name: failure.message });
        break;
      default:
        setSubmitError(failure.message);
    }
  }

  return (
    <ModalDialog
      open
      onOpenChange={(next) => {
        if (!next && !busy) onClose();
      }}
      size="wide"
      title={t("networkTopology.modals.vlanCreateTitle")}
      description={t("networkTopology.modals.vlanDesc")}
      closeLabel={t("networkTopology.actions.close")}
      footer={
        <>
          <DialogClose asChild>
            <Button type="button" size="sm" disabled={busy}>
              {t("forms.cancel")}
            </Button>
          </DialogClose>
          <Button type="submit" form={formId} size="sm" variant="primary" disabled={busy}>
            {busy ? t("networkTopology.actions.saving") : t("networkTopology.actions.createVlan")}
          </Button>
        </>
      }
    >
      <form id={formId} className="grid items-start gap-4 sm:grid-cols-2" noValidate onSubmit={(event) => {
        event.preventDefault();
        void handleSubmit();
      }}>
        {submitError && <div className="col-span-full"><FormError>{submitError}</FormError></div>}
        <FormField
          htmlFor={parentId}
          label={t("networkTopology.modals.vlanParentLabel")}
          error={errors.parent}
        >
          {parentOptions.length > 0 ? (
            <SelectMenu
              id={parentId}
              variant="field" searchable
              aria-invalid={Boolean(errors.parent)}
              aria-describedby={errors.parent ? `${parentId}-error` : undefined}
              label={t("networkTopology.modals.vlanParentLabel")}
              value={selectedParent}
              options={parentOptions}
              onChange={setParent}
              disabled={busy}
            />
          ) : (
            <Input
              id={parentId}
              value={selectedParent}
              onChange={(e) => setParent(e.target.value)}
              disabled={busy}
              aria-invalid={Boolean(errors.parent)}
              aria-describedby={errors.parent ? `${parentId}-error` : undefined}
            />
          )}
        </FormField>

        <FormField
          htmlFor={vidId}
          label={t("networkTopology.modals.vlanIdLabel")}
          error={errors.vlanId}
        >
          <Input
            id={vidId}
            type="number"
            min={1}
            max={4094}
            value={vlanId}
            onChange={(e) => setVlanId(e.target.value)}
            disabled={busy}
            aria-invalid={Boolean(errors.vlanId)}
            aria-describedby={errors.vlanId ? `${vidId}-error` : undefined}
          />
        </FormField>

        <div className="col-span-full"><FormField htmlFor={nameId} label={t("networkTopology.modals.vlanCustomNameLabel")} error={errors.name}>
          <Input
            id={nameId}
            aria-invalid={Boolean(errors.name)}
            aria-describedby={errors.name ? `${nameId}-error` : undefined}
            value={customName}
            placeholder={t("networkTopology.modals.vlanCustomNamePlaceholder")}
            onChange={(e) => setCustomName(e.target.value)}
            disabled={busy}
          />
        </FormField></div>
      </form>
    </ModalDialog>
  );
}

export function ManageInterfaceModal({
  target,
  busy,
  onClose,
  onSubmit,
}: {
  target: InterfaceNode | null;
  busy: boolean;
  onClose: () => void;
  onSubmit: (ifaceName: string, payload: ManageIfacePayload) => Promise<TopologyWriteResult>;
}) {
  const { t } = useTranslation();
  const [submitError, setSubmitError] = useState<string>();
  const [zone, setZone] = useState<IfaceZoneType>("lan");
  const [lifecycle, setLifecycle] = useState<IfaceLifecycle>("landscape");

  useEffect(() => {
    if (!target) return;
    setSubmitError(undefined);
    setZone("lan");
    setLifecycle("landscape");
  }, [target]);

  const zoneOptions: { value: IfaceZoneType; label: string }[] = [
    { value: "lan", label: t("networkTopology.inspector.zones.lan") },
    { value: "wan", label: t("networkTopology.inspector.zones.wan") },
    { value: "undefined", label: t("networkTopology.inspector.zones.undefined") },
  ];

  const lifecycleOptions: { value: IfaceLifecycle; label: string }[] = [
    { value: "landscape", label: t("networkTopology.modals.lifecycleLandscape") },
    { value: "external", label: t("networkTopology.modals.lifecycleExternal") },
  ];

  return (
    <ModalDialog
      open={Boolean(target)}
      onOpenChange={(next) => {
        if (!next && !busy) onClose();
      }}
      title={t("networkTopology.modals.manageTitle", { name: target?.name ?? "" })}
      description={t("networkTopology.modals.manageDesc")}
      closeLabel={t("networkTopology.actions.close")}
      footer={
        <>
          <DialogClose asChild>
            <Button type="button" size="sm" disabled={busy}>
              {t("forms.cancel")}
            </Button>
          </DialogClose>
          <Button
            type="button"
            size="sm"
            variant="primary"
            disabled={busy || !target}
            onClick={() => {
              if (!target) return;
              setSubmitError(undefined);
              void onSubmit(target.ifaceName, { zone, lifecycle }).then((result) => {
                if (result.kind === "success") onClose();
                else setSubmitError(topologyFormError(t, result).message);
              });
            }}
          >
            {busy ? t("networkTopology.actions.saving") : t("networkTopology.actions.manage")}
          </Button>
        </>
      }
    >
      <div className="space-y-4 pt-2">
        <div className="space-y-1.5">
          <div className="text-xs font-medium text-ink">
            {t("networkTopology.modals.manageZoneLabel")}
          </div>
          <SegmentedControl
            variant="field"
            ariaLabel={t("networkTopology.modals.manageZoneLabel")}
            options={zoneOptions}
            value={zone}
            onChange={setZone}
            size="sm"
            disabled={busy}
          />
        </div>

        <div className="space-y-1.5">
          <div className="text-xs font-medium text-ink">
            {t("networkTopology.modals.manageLifecycleLabel")}
          </div>
          <SegmentedControl variant="field" ariaLabel={t("networkTopology.modals.manageLifecycleLabel")}
            options={lifecycleOptions} value={lifecycle} onChange={setLifecycle} disabled={busy} />
        </div>
        {submitError && <FormError>{submitError}</FormError>}
      </div>
    </ModalDialog>
  );
}
