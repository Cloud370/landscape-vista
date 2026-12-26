import { useEffect, useId, useState } from "react";
import { AlertTriangle, ShieldAlert } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DialogClose, ModalDialog } from "@/components/ui/dialog";
import { FormField, Input } from "@/components/ui/input";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { SelectMenu } from "@/components/ui/select-menu";
import type {
  IfaceLifecycle,
  IfaceZoneType,
  InterfaceNode,
  ManageIfacePayload,
  RiskAssessment,
  VlanCreatePayload,
} from "./topology-types";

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
  onConfirm: () => Promise<void>;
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
  const ackId = useId();

  useEffect(() => {
    setCriticalChecked(false);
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
              void pending.onConfirm().then(onClose);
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

          {isCritical ? (
            <label
              htmlFor={ackId}
              className="flex cursor-pointer items-start gap-2.5 rounded-control border border-danger/35 bg-danger-soft/55 p-3 text-xs leading-relaxed text-ink"
            >
              <input
                id={ackId}
                type="checkbox"
                checked={criticalChecked}
                onChange={(e) => setCriticalChecked(e.target.checked)}
                className="mt-0.5 size-4 shrink-0 accent-danger"
              />
              <span className="font-medium">{t("networkTopology.confirm.criticalAck")}</span>
            </label>
          ) : null}
        </div>
      ) : null}
    </ModalDialog>
  );
}

export function CreateVlanModal({
  open,
  parentCandidates,
  busy,
  onClose,
  onSubmit,
}: {
  open: boolean;
  parentCandidates: readonly InterfaceNode[];
  busy: boolean;
  onClose: () => void;
  onSubmit: (payload: VlanCreatePayload) => Promise<boolean>;
}) {
  const { t } = useTranslation();
  const [parent, setParent] = useState("");
  const [vlanId, setVlanId] = useState("10");
  const [customName, setCustomName] = useState("");
  const [errors, setErrors] = useState<{ parent?: string; vlanId?: string }>({});

  const parentId = useId();
  const vidId = useId();
  const nameId = useId();

  useEffect(() => {
    if (!open) return;
    setParent(parentCandidates[0]?.ifaceName ?? "");
    setVlanId("10");
    setCustomName("");
    setErrors({});
  }, [open, parentCandidates]);

  const parentOptions = parentCandidates.map((node) => ({
    value: node.ifaceName,
    label: node.ifaceName,
    meta: t(`networkTopology.inspector.kinds.${node.kind}`),
  }));

  async function handleSubmit() {
    const parsedVid = Number.parseInt(vlanId.trim(), 10);
    const nextErrors: { parent?: string; vlanId?: string } = {};
    if (!parent.trim()) nextErrors.parent = t("networkTopology.validation.required");
    if (!Number.isInteger(parsedVid) || parsedVid < 1 || parsedVid > 4094) {
      nextErrors.vlanId = t("networkTopology.validation.vidRange");
    }
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    const ok = await onSubmit({
      parent_iface_name: parent.trim(),
      vlan_id: parsedVid,
      name: customName.trim() || null,
    });
    if (ok) onClose();
  }

  return (
    <ModalDialog
      open={open}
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
          <Button type="button" size="sm" variant="primary" disabled={busy} onClick={() => void handleSubmit()}>
            {busy ? t("networkTopology.actions.saving") : t("networkTopology.actions.createVlan")}
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        <FormField
          htmlFor={parentId}
          label={t("networkTopology.modals.vlanParentLabel")}
          error={errors.parent}
        >
          {parentOptions.length > 0 ? (
            <SelectMenu
              variant="field"
              label={t("networkTopology.modals.vlanParentLabel")}
              value={parent}
              options={parentOptions}
              onChange={setParent}
              disabled={busy}
            />
          ) : (
            <Input
              id={parentId}
              value={parent}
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

        <FormField htmlFor={nameId} label={t("networkTopology.modals.vlanCustomNameLabel")}>
          <Input
            id={nameId}
            value={customName}
            placeholder={t("networkTopology.modals.vlanCustomNamePlaceholder")}
            onChange={(e) => setCustomName(e.target.value)}
            disabled={busy}
          />
        </FormField>
      </div>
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
  onSubmit: (ifaceName: string, payload: ManageIfacePayload) => Promise<boolean>;
}) {
  const { t } = useTranslation();
  const [zone, setZone] = useState<IfaceZoneType>("lan");
  const [lifecycle, setLifecycle] = useState<IfaceLifecycle>("landscape");

  useEffect(() => {
    if (!target) return;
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
              void onSubmit(target.ifaceName, { zone, lifecycle }).then((ok) => {
                if (ok) onClose();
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
          <div className="grid gap-2">
            {lifecycleOptions.map((opt) => (
              <button
                key={opt.value}
                type="button"
                disabled={busy}
                onClick={() => setLifecycle(opt.value)}
                className={
                  lifecycle === opt.value
                    ? "cursor-pointer rounded-control border border-accent bg-accent-soft/60 px-3 py-2 text-left text-xs font-medium text-ink"
                    : "cursor-pointer rounded-control border border-hairline bg-surface px-3 py-2 text-left text-xs text-muted hover:border-muted/45 hover:text-ink"
                }
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>
    </ModalDialog>
  );
}
