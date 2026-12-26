import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from "react";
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
import {
  formatRelativeTime,
  resolveInitialLanNetworkId,
  validateAdvancedDhcpFields,
  type DeviceRowView,
} from "./devices-model";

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

function buildInitialDraft(
  row: DeviceRowView | null,
  binding: EnrolledDevice | null,
): DeviceFormDraft {
  return {
    name: binding?.name ?? row?.observedHostname ?? "",
    lanNetworkId: resolveInitialLanNetworkId(binding, row?.lanNetworkId ?? null),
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
  const formRef = useRef<HTMLFormElement>(null);
  const focusInvalidField = useRef(false);

  const isCreate = mode === "create" || !row;
  const needsPrimaryMacField = isCreate || !row?.mac;

  // Snapshot the original binding at open/entity-switch/explicit-reload so background polls,
  // tag deletions, and 409 conflicts never discard unsaved edits.
  const [snapshotBinding, setSnapshotBinding] = useState<EnrolledDevice | null>(() =>
    isCreate ? null : (row?.record.binding ?? null),
  );
  const [draft, setDraft] = useState<DeviceFormDraft>(() =>
    buildInitialDraft(isCreate ? null : row, isCreate ? null : (row?.record.binding ?? null)),
  );
  const [pinNoticeIp, setPinNoticeIp] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<string, string>>>({});
  const [submitError, setSubmitError] = useState<{
    kind: "stale" | "conflict" | "error";
    message: string;
  } | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [reloading, setReloading] = useState(false);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [ipCheck, setIpCheck] = useState<IpValidationState>("idle");
  const [sessionId, setSessionId] = useState(0);
  const sessionRef = useRef(0);

  const isRegistered = Boolean(snapshotBinding?.id);
  const entityKey = !open ? null : isCreate ? "create" : row.id;
  const initKey = entityKey ? `${entityKey}#${reloadNonce}` : null;
  const prevInitKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (!initKey) {
      if (prevInitKeyRef.current !== null) {
        prevInitKeyRef.current = null;
        sessionRef.current += 1;
        setSessionId(sessionRef.current);
      }
      return;
    }
    if (prevInitKeyRef.current !== initKey) {
      prevInitKeyRef.current = initKey;
      sessionRef.current += 1;
      setSessionId(sessionRef.current);
      const baseBinding = isCreate ? null : (row?.record.binding ?? null);
      setSnapshotBinding(baseBinding);
      setDraft(buildInitialDraft(isCreate ? null : row, baseBinding));
      setPinNoticeIp(null);
      setFieldErrors({});
      setSubmitError(null);
      setIpCheck("idle");
      setSaving(false);
      setDeleting(false);
      setReloading(false);
    }
  }, [initKey, isCreate, row]);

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
  }, [open, autoFocusName, initKey]);

  useEffect(() => {
    if (!focusInvalidField.current) return;
    focusInvalidField.current = false;
    formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [fieldErrors]);

  const showFieldErrors = (errors: Partial<Record<string, string>>) => {
    focusInvalidField.current = Object.keys(errors).length > 0;
    setFieldErrors(errors);
  };

  const trimmedIpv4 = draft.ipv4.trim();
  const unchangedOriginalIp =
    Boolean(snapshotBinding?.ipv4)
    && snapshotBinding?.ipv4 === trimmedIpv4
    && (snapshotBinding?.lan_network_id ?? "") === draft.lanNetworkId;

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

    const callSession = sessionRef.current;
    const controller = new AbortController();
    setIpCheck("checking");
    const timer = window.setTimeout(() => {
      void validateEnrolledDeviceIp(
        { ipv4: trimmedIpv4, lan_network_id: draft.lanNetworkId },
        controller.signal,
      )
        .then((valid) => {
          if (!controller.signal.aborted && sessionRef.current === callSession) {
            setIpCheck(valid ? "valid" : "invalid");
          }
        })
        .catch(() => {
          if (!controller.signal.aborted && sessionRef.current === callSession) {
            setIpCheck("idle");
          }
        });
    }, 280);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [open, sessionId, trimmedIpv4, draft.lanNetworkId, unchangedOriginalIp]);

  const handleToggleTag = useCallback((tagId: string) => {
    setDraft((prev) => ({
      ...prev,
      tagIds: prev.tagIds.includes(tagId)
        ? prev.tagIds.filter((id) => id !== tagId)
        : [...prev.tagIds, tagId],
    }));
  }, []);

  const handleSelectTagForSession = useCallback((tagId: string, callSession: number) => {
    if (sessionRef.current !== callSession) return;
    setDraft((prev) =>
      prev.tagIds.includes(tagId) ? prev : { ...prev, tagIds: [...prev.tagIds, tagId] },
    );
  }, []);

  const handleDeselectTagForSession = useCallback((tagId: string, callSession: number) => {
    if (sessionRef.current !== callSession) return;
    setDraft((prev) =>
      prev.tagIds.includes(tagId)
        ? { ...prev, tagIds: prev.tagIds.filter((id) => id !== tagId) }
        : prev,
    );
  }, []);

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
    const callSession = sessionRef.current;
    setReloading(true);
    try {
      await onReload();
      if (sessionRef.current !== callSession) return;
      setReloadNonce((prev) => prev + 1);
    } catch {
      if (sessionRef.current === callSession) {
        setSubmitError({ kind: "stale", message: t("devices.modal.errors.reloadFailed") });
      }
    } finally {
      if (sessionRef.current === callSession) {
        setReloading(false);
      }
    }
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving || deleting || reloading) return;
    setFieldErrors({});
    setSubmitError(null);

    const advIssues = validateAdvancedDhcpFields(draft.advanced);
    if (Object.keys(advIssues).length > 0) {
      const nextErrors: Partial<Record<string, string>> = {};
      for (const [key, detail] of Object.entries(advIssues)) {
        if (!detail) continue;
        nextErrors[key] = t(`devices.modal.validation.${detail.reason}`, {
          code: detail.code,
          defaultValue: t("devices.modal.errors.validationFailed"),
        });
      }
      showFieldErrors(nextErrors);
      return;
    }

    if (ipCheck === "invalid") {
      showFieldErrors({ ipv4: t("devices.modal.form.ipInvalid") });
      return;
    }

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

    if (snapshotBinding || cleanRemark) patch.remark = cleanRemark;
    // Empty hostname is stripped by prepareDeviceBinding so PUT never sends `hostname: ""`.
    if (cleanDnsHostname) patch.hostname = cleanDnsHostname;
    else if (snapshotBinding?.hostname) patch.hostname = "";
    if (snapshotBinding || cleanFakeName) patch.fake_name = cleanFakeName;
    if (snapshotBinding || customOptions.length > 0) patch.dhcp_custom_options = customOptions;
    if (snapshotBinding || draft.advanced.filterOptions.length > 0) {
      patch.dhcp_filter_options = draft.advanced.filterOptions;
    }

    const callSession = sessionRef.current;
    setSaving(true);
    const result = await saveEnrolledDevice(snapshotBinding, patch);
    if (sessionRef.current !== callSession) return;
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
      const errObj = result.error as { issues?: readonly string[]; errorId?: string } | undefined;
      const issues = errObj?.issues ?? [];
      const nextErrors: Partial<Record<string, string>> = {};
      for (const issue of issues) {
        if (issue !== "version") {
          nextErrors[issue] = t(`devices.modal.validation.${issue}`, {
            defaultValue: t("devices.modal.errors.validationFailed"),
          });
        }
      }
      if (errObj?.errorId === "dhcp.invalid_vendor_hex") {
        nextErrors.vendorExtensions = t("devices.modal.validation.vendorHex");
      } else if (errObj?.errorId === "dhcp.disallowed_filter_option") {
        nextErrors.filterOptions = t("devices.modal.validation.filterCode");
      } else if (errObj?.errorId === "enrolled_device.empty_hostname" || errObj?.errorId === "enrolled_device.invalid_hostname") {
        nextErrors.dnsHostname = t("devices.modal.errors.invalidHostname");
      }
      showFieldErrors(nextErrors);

      if (issues.includes("version")) {
        setSubmitError({ kind: "stale", message: t("devices.modal.validation.version") });
      } else if (Object.keys(nextErrors).length === 0) {
        setSubmitError({ kind: "error", message: t("devices.modal.errors.validationFailed") });
      }
      return;
    }

    if (result.kind === "stale") {
      setSubmitError({ kind: "stale", message: t("devices.modal.errors.stale") });
    } else if (result.kind === "conflict") {
      const error = result.error as { errorId?: string } | undefined;
      if (error?.errorId === "device.mac_exists") {
        showFieldErrors({ mac: t("devices.modal.errors.macExists") });
      } else if (error?.errorId === "device.ip_exists") {
        showFieldErrors({ ipv4: t("devices.modal.errors.ipExists") });
      } else {
        setSubmitError({ kind: "conflict", message: t("devices.modal.errors.conflict") });
      }
    } else {
      setSubmitError({ kind: "error", message: t("devices.modal.errors.saveFailed") });
    }
  };

  const handleDelete = async () => {
    if (!snapshotBinding?.id || deleting || saving || reloading) return;
    const callSession = sessionRef.current;
    const deletedName = snapshotBinding.name;
    setDeleting(true);
    setSubmitError(null);
    const result = await deleteEnrolledDeviceById(snapshotBinding.id);
    if (sessionRef.current !== callSession) return;
    setDeleting(false);
    if (result.kind === "success") {
      notify(t("devices.modal.toast.deleted", { name: deletedName }), "success");
      onOpenChange(false);
    } else {
      setSubmitError({ kind: "error", message: t("devices.modal.errors.deleteFailed") });
    }
  };

  const canPinCurrentIp = Boolean(
    !isCreate && isRegistered && !snapshotBinding?.ipv4 && row?.record.observation?.ipv4?.ip,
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

  let modalActivityLabel: string | null = null;
  if (!isCreate && row) {
    if (row.online) {
      const rel = formatRelativeTime(row.lastActive, nowMs);
      if (rel.unit === "justNow") modalActivityLabel = t("devices.lastActive.justNow");
      else if (rel.unit === "minutes") modalActivityLabel = t("devices.lastActive.minutesAgo", { count: rel.count });
      else if (rel.unit === "hours") modalActivityLabel = t("devices.lastActive.hoursAgo", { count: rel.count });
      else if (rel.unit === "days") modalActivityLabel = t("devices.lastActive.daysAgo", { count: rel.count });
    } else {
      modalActivityLabel = formatDeviceLastActive(t, row.lastActive, false, nowMs);
    }
  }

  const headerDescription = isCreate ? (
    t("devices.modal.createDesc")
  ) : (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <StatusDot tone={row.online ? "healthy" : "hint"} size="sm" />
      <span>{t(row.online ? "status.online" : "status.offline")}</span>
      {modalActivityLabel ? (
        <>
          <span aria-hidden="true">·</span>
          <span>{modalActivityLabel}</span>
        </>
      ) : null}
      <span aria-hidden="true">·</span>
      <span>{t(row.bound ? "devices.identity.registered" : "devices.identity.unregistered")}</span>
    </span>
  );

  const submitLabel = saving ? "devices.modal.actions.saving"
    : isCreate ? "devices.modal.actions.createSave"
    : isRegistered ? "devices.modal.actions.save" : "devices.modal.actions.registerSave";
  const busy = saving || deleting || reloading;
  const footer = (
    <div className="flex w-full items-center justify-between gap-2">
      <Button type="button" variant="secondary" size="sm" disabled={busy}
        onClick={() => onOpenChange(false)}>
        {t("forms.cancel")}
      </Button>
      <Button type="submit" form={formId} variant="primary" size="sm"
        data-action="save-device" disabled={busy}>
        {t(submitLabel)}
      </Button>
    </div>
  );

  return (
    <ModalDialog
      open={open}
      onOpenChange={(nextOpen) => { if (!busy) onOpenChange(nextOpen); }}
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

        <form ref={formRef} id={formId} noValidate onSubmit={(event) => void handleSubmit(event)} className="space-y-4">
          <DeviceModalFormFields
            sessionId={sessionId}
            draft={draft}
            isCreate={isCreate}
            needsPrimaryMacField={needsPrimaryMacField}
            networks={networks}
            tags={tags}
            nameInputRef={nameInputRef}
            fieldErrors={fieldErrors}
            submitError={submitError}
            ipCheck={ipCheck}
            disabled={busy}
            reloading={reloading}
            onChangeDraft={setDraft}
            onToggleTag={handleToggleTag}
            onSelectTagForSession={handleSelectTagForSession}
            onDeselectTagForSession={handleDeselectTagForSession}
            onClearFieldError={(field) =>
              setFieldErrors((prev) => ({ ...prev, [field]: undefined }))
            }
            onClearPinNotice={() => {
              if (pinNoticeIp) setPinNoticeIp(null);
            }}
            onReloadFresh={() => void handleReloadFresh()}
          />
        </form>
        {isRegistered && (
          <div className="border-t border-hairline pt-2">
            <ConfirmDialog
              trigger={
                <Button type="button" variant="ghost" size="sm" data-action="delete-device" disabled={busy}>
                  <Trash2 className="size-3.5 text-danger" aria-hidden="true" />
                  <span className="text-danger">
                    {t(deleting ? "devices.modal.actions.deleting" : "devices.modal.actions.delete")}
                  </span>
                </Button>
              }
              title={t("devices.modal.actions.deleteConfirmTitle")}
              description={t("devices.modal.actions.deleteConfirmDesc")}
              confirmLabel={t("devices.modal.actions.deleteConfirmAction")}
              onConfirm={() => void handleDelete()}
            />
          </div>
        )}
      </div>
    </ModalDialog>
  );
}
