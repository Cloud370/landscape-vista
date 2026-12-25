import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Pencil, Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { ConfirmDialog, ModalDialog } from "@/components/ui/dialog";
import { IconTile } from "@/components/ui/icon-tile";
import { StatusDot } from "@/components/ui/status-dot";
import { useToast } from "@/components/ui/toast";
import {
  deleteEnrolledDeviceById,
  saveEnrolledDevice,
  validateEnrolledDeviceIp,
} from "@/lib/api/devices";
import type {
  DeviceTag,
  EnrolledDevice,
  LanNetworkConfig,
} from "@/lib/domain/devices";
import {
  buildCustomDhcpOptions,
  extractAdvancedDhcpDraft,
} from "./DeviceAdvancedDhcpSection";
import { formatDeviceLastActive } from "./DeviceCells";
import { DeviceIcon } from "./DeviceIcon";
import {
  DeviceModalFormFields,
  type DeviceFormDraft,
  type IpValidationState,
} from "./DeviceModalFormFields";
import { DeviceModalSummary } from "./DeviceModalSummary";
import type { DeviceRowView } from "./devices-model";

const IPV4_PATTERN =
  /^(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)$/;

interface DeviceModalProps {
  open: boolean;
  mode: "inspect" | "create";
  row: DeviceRowView | null;
  autoFocusName?: boolean;
  networks: readonly LanNetworkConfig[];
  tags: readonly DeviceTag[];
  nowMs: number;
  onOpenChange: (open: boolean) => void;
  onReload: () => Promise<void>;
}

function buildInitialDraft(row: DeviceRowView | null): DeviceFormDraft {
  const binding = row?.record.binding ?? null;
  return {
    name: binding?.name ?? row?.observedHostname ?? "",
    lanNetworkId: binding?.lan_network_id ?? row?.lanNetworkId ?? "",
    ipv4: binding?.ipv4 ?? "",
    icon: binding?.icon,
    tagIds: [...(binding?.tag_ids ?? [])],
    remark: binding?.remark ?? "",
    advanced: extractAdvancedDhcpDraft({
      mac: binding?.mac ?? row?.mac ?? "",
      dnsHostname: binding?.hostname ?? "",
      ipv6: binding?.ipv6 ?? "",
      fakeName: binding?.fake_name ?? "",
      showInTopology: binding?.show_in_topology ?? false,
      filterOptions: binding?.dhcp_filter_options,
      customOptions: binding?.dhcp_custom_options,
    }),
  };
}

export function DeviceModal({
  open,
  mode,
  row,
  autoFocusName = false,
  networks,
  tags,
  nowMs,
  onOpenChange,
  onReload,
}: DeviceModalProps) {
  const { t } = useTranslation();
  const { notify } = useToast();
  const formId = useId();
  const nameInputRef = useRef<HTMLInputElement>(null);

  const isCreate = mode === "create" || !row;
  const originalBinding = row?.record.binding ?? null;
  const isRegistered = Boolean(originalBinding?.id);
  const needsPrimaryMacField = isCreate || !row?.mac;

  const [draft, setDraft] = useState<DeviceFormDraft>(() => buildInitialDraft(row));
  const [pinNoticeIp, setPinNoticeIp] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<string, string>>>({});
  const [submitError, setSubmitError] = useState<{
    kind: "stale" | "conflict" | "error";
    message: string;
  } | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [reloading, setReloading] = useState(false);
  const [ipCheck, setIpCheck] = useState<IpValidationState>("idle");

  const entitySignature = isCreate
    ? "create"
    : `${row.id}:${originalBinding?.update_at ?? "unreg"}`;
  const prevSignatureRef = useRef<string | null>(null);

  useEffect(() => {
    if (!open) {
      prevSignatureRef.current = null;
      return;
    }
    if (prevSignatureRef.current !== entitySignature) {
      prevSignatureRef.current = entitySignature;
      setDraft(buildInitialDraft(isCreate ? null : row));
      setPinNoticeIp(null);
      setFieldErrors({});
      setSubmitError(null);
      setIpCheck("idle");
    }
  }, [open, entitySignature, isCreate, row]);

  useEffect(() => {
    if (!open || !autoFocusName) return;
    const timer = window.setTimeout(() => {
      const input = nameInputRef.current;
      if (input) {
        input.focus();
        input.select();
      }
    }, 60);
    return () => window.clearTimeout(timer);
  }, [open, autoFocusName, entitySignature]);

  const trimmedIpv4 = draft.ipv4.trim();
  const unchangedOriginalIp =
    Boolean(originalBinding?.ipv4)
    && originalBinding?.ipv4 === trimmedIpv4
    && (originalBinding?.lan_network_id ?? "") === draft.lanNetworkId;

  useEffect(() => {
    if (!open || !trimmedIpv4 || !IPV4_PATTERN.test(trimmedIpv4) || trimmedIpv4 === "0.0.0.0") {
      setIpCheck("idle");
      return;
    }
    if (!draft.lanNetworkId) {
      setIpCheck("needs-lan");
      return;
    }
    if (unchangedOriginalIp) {
      setIpCheck("idle");
      return;
    }

    const controller = new AbortController();
    setIpCheck("checking");
    const timer = window.setTimeout(() => {
      void validateEnrolledDeviceIp(
        { ipv4: trimmedIpv4, lan_network_id: draft.lanNetworkId },
        controller.signal,
      )
        .then((valid) => {
          if (!controller.signal.aborted) setIpCheck(valid ? "valid" : "invalid");
        })
        .catch(() => {
          if (!controller.signal.aborted) setIpCheck("idle");
        });
    }, 280);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [open, trimmedIpv4, draft.lanNetworkId, unchangedOriginalIp]);

  const focusNameInput = (prefillHostname = false) => {
    if (prefillHostname && row?.observedHostname && !draft.name.trim()) {
      setDraft((prev) => ({ ...prev, name: row.observedHostname! }));
    }
    window.requestAnimationFrame(() => {
      const input = nameInputRef.current;
      if (input) {
        input.scrollIntoView({ behavior: "smooth", block: "center" });
        input.focus();
        input.select();
      }
    });
  };

  const handlePinCurrentIp = () => {
    const activeIp = row?.record.observation?.ipv4?.ip;
    if (!activeIp) return;
    setDraft((prev) => ({
      ...prev,
      ipv4: activeIp,
      lanNetworkId: prev.lanNetworkId || row.lanNetworkId || "",
    }));
    setPinNoticeIp(activeIp);
    setFieldErrors((prev) => ({ ...prev, ipv4: undefined }));
  };

  const handleReloadFresh = async () => {
    setReloading(true);
    try {
      await onReload();
      prevSignatureRef.current = null;
      setSubmitError(null);
    } finally {
      setReloading(false);
    }
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving || deleting) return;
    setFieldErrors({});
    setSubmitError(null);

    const customOptions = buildCustomDhcpOptions(draft.advanced);
    const patch: Partial<EnrolledDevice> = {
      name: draft.name.trim(),
      mac: draft.advanced.mac.trim(),
      lan_network_id: draft.lanNetworkId || "",
      ipv4: draft.ipv4.trim(),
      ipv6: draft.advanced.ipv6.trim(),
      tag_ids: draft.tagIds,
      show_in_topology: draft.advanced.showInTopology,
      ...(draft.icon ? { icon: draft.icon } : {}),
    };

    const cleanRemark = draft.remark.trim();
    const cleanDnsHostname = draft.advanced.dnsHostname.trim();
    const cleanFakeName = draft.advanced.fakeName.trim();

    if (originalBinding || cleanRemark) patch.remark = cleanRemark;
    if (originalBinding || cleanDnsHostname) patch.hostname = cleanDnsHostname;
    if (originalBinding || cleanFakeName) patch.fake_name = cleanFakeName;
    if (originalBinding || customOptions.length > 0) patch.dhcp_custom_options = customOptions;
    if (originalBinding || draft.advanced.filterOptions.length > 0) {
      patch.dhcp_filter_options = draft.advanced.filterOptions;
    }

    setSaving(true);
    const result = await saveEnrolledDevice(originalBinding, patch);
    setSaving(false);

    if (result.kind === "success") {
      notify(
        t(
          isRegistered ? "devices.modal.toast.saved" : "devices.modal.toast.created",
          { name: draft.name.trim() },
        ),
        "success",
      );
      onOpenChange(false);
      return;
    }

    if (result.kind === "validation") {
      const issues = (result.error as { issues?: readonly string[] } | undefined)?.issues ?? [];
      const nextErrors: Partial<Record<string, string>> = {};
      for (const issue of issues) {
        nextErrors[issue] = t(`devices.modal.validation.${issue}`, {
          defaultValue: t("devices.modal.errors.saveFailed"),
        });
      }
      setFieldErrors(nextErrors);
      if (issues.includes("version")) {
        setSubmitError({ kind: "stale", message: t("devices.modal.validation.version") });
      }
      return;
    }

    if (result.kind === "stale") {
      setSubmitError({ kind: "stale", message: t("devices.modal.errors.stale") });
    } else if (result.kind === "conflict") {
      setSubmitError({ kind: "conflict", message: t("devices.modal.errors.conflict") });
    } else {
      setSubmitError({ kind: "error", message: t("devices.modal.errors.saveFailed") });
    }
  };

  const handleDelete = async () => {
    if (!originalBinding?.id || deleting) return;
    setDeleting(true);
    setSubmitError(null);
    const result = await deleteEnrolledDeviceById(originalBinding.id);
    setDeleting(false);
    if (result.kind === "success") {
      notify(t("devices.modal.toast.deleted", { name: originalBinding.name }), "success");
      onOpenChange(false);
    } else {
      setSubmitError({ kind: "error", message: t("devices.modal.errors.deleteFailed") });
    }
  };

  const canPinCurrentIp = Boolean(
    !isCreate && isRegistered && !originalBinding?.ipv4 && row?.record.observation?.ipv4?.ip,
  );

  const headerTitle = isCreate ? (
    t("devices.modal.createTitle")
  ) : (
    <span className="inline-flex min-w-0 items-center gap-2">
      <IconTile size="sm" tone={row.bound ? "subtle" : "dashed"}>
        <DeviceIcon icon={draft.icon ?? row.record.binding?.icon} className="size-3.5" />
      </IconTile>
      <span className="truncate">
        {row.identityKind === "unnamed" ? t("devices.identity.unnamed") : row.primaryName}
      </span>
      <button
        type="button"
        aria-label={t("devices.modal.quickRename")}
        onClick={() => focusNameInput(true)}
        className="inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-control text-hint transition-colors hover:bg-surface-subtle hover:text-ink focus-visible:outline-2 focus-visible:outline-accent"
      >
        <Pencil className="size-3.5" strokeWidth={1.7} aria-hidden="true" />
      </button>
    </span>
  );

  const headerDescription = isCreate ? (
    t("devices.modal.createDesc")
  ) : (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <StatusDot tone={row.online ? "healthy" : "hint"} size="sm" />
      <span>{t(row.online ? "status.online" : "status.offline")}</span>
      <span aria-hidden="true">·</span>
      <span>{formatDeviceLastActive(t, row.lastActive, row.online, nowMs)}</span>
      <span aria-hidden="true">·</span>
      <span>{t(row.bound ? "devices.identity.registered" : "devices.identity.unregistered")}</span>
    </span>
  );

  const deleteTrigger = (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      data-action="delete-device"
      disabled={saving || deleting}
    >
      <Trash2 className="size-3.5 text-danger" strokeWidth={1.7} aria-hidden="true" />
      <span className="text-danger">
        {t(deleting ? "devices.modal.actions.deleting" : "devices.modal.actions.delete")}
      </span>
    </Button>
  );

  const footer = (
    <div className="flex w-full flex-wrap items-center justify-between gap-2">
      <div>
        {isRegistered ? (
          <ConfirmDialog
            trigger={deleteTrigger}
            title={t("devices.modal.actions.deleteConfirmTitle")}
            description={t("devices.modal.actions.deleteConfirmDesc")}
            confirmLabel={t("devices.modal.actions.deleteConfirmAction")}
            onConfirm={() => void handleDelete()}
          />
        ) : null}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={saving || deleting}
          onClick={() => onOpenChange(false)}
        >
          {t("forms.cancel")}
        </Button>
        <Button
          type="submit"
          form={formId}
          variant="primary"
          size="sm"
          data-action="save-device"
          disabled={saving || deleting}
        >
          {saving
            ? t("devices.modal.actions.saving")
            : isCreate
              ? t("devices.modal.actions.createSave")
              : isRegistered
                ? t("devices.modal.actions.save")
                : t("devices.modal.actions.registerSave")}
        </Button>
      </div>
    </div>
  );

  return (
    <ModalDialog
      open={open}
      onOpenChange={onOpenChange}
      size="wide"
      title={headerTitle}
      description={headerDescription}
      closeLabel={t("devices.modal.close")}
      footer={footer}
    >
      <div className="space-y-5">
        {!isCreate && row ? (
          <DeviceModalSummary
            row={row}
            isRegistered={isRegistered}
            canPinCurrentIp={canPinCurrentIp}
            pinNoticeIp={pinNoticeIp}
            onFocusName={() => focusNameInput(true)}
            onPinCurrentIp={handlePinCurrentIp}
            onClose={() => onOpenChange(false)}
          />
        ) : null}

        <form id={formId} noValidate onSubmit={(event) => void handleSubmit(event)} className="space-y-4">
          <DeviceModalFormFields
            draft={draft}
            isCreate={isCreate}
            needsPrimaryMacField={needsPrimaryMacField}
            networks={networks}
            tags={tags}
            nameInputRef={nameInputRef}
            fieldErrors={fieldErrors}
            submitError={submitError}
            ipCheck={ipCheck}
            disabled={saving || deleting}
            reloading={reloading}
            onChangeDraft={setDraft}
            onClearFieldError={(field) =>
              setFieldErrors((prev) => ({ ...prev, [field]: undefined }))
            }
            onClearPinNotice={() => {
              if (pinNoticeIp) setPinNoticeIp(null);
            }}
            onReloadFresh={() => void handleReloadFresh()}
          />
        </form>
      </div>
    </ModalDialog>
  );
}
