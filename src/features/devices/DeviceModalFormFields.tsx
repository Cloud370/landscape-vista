import type { RefObject } from "react";
import { CheckCircle2, CircleAlert, RefreshCw } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { FormError, FormField, Input } from "@/components/ui/input";
import type {
  DeviceTag,
  EnrolledDeviceIcon,
  LanNetworkConfig,
} from "@/lib/domain/devices";
import { lanIfaceName } from "@/lib/domain/lan";
import { cn } from "@/lib/utils";
import {
  DeviceAdvancedDhcpSection,
  type AdvancedDhcpDraft,
} from "./DeviceAdvancedDhcpSection";
import { DeviceIconPicker } from "./DeviceIcon";
import { DeviceTagsField } from "./DeviceTagsField";

export type IpValidationState = "idle" | "checking" | "valid" | "invalid" | "needs-lan";

export interface DeviceFormDraft {
  name: string;
  lanNetworkId: string;
  ipv4: string;
  icon: EnrolledDeviceIcon | undefined;
  tagIds: string[];
  remark: string;
  advanced: AdvancedDhcpDraft;
}

interface DeviceModalFormFieldsProps {
  sessionId: number;
  draft: DeviceFormDraft;
  isCreate: boolean;
  needsPrimaryMacField: boolean;
  networks: readonly LanNetworkConfig[];
  tags: readonly DeviceTag[];
  nameInputRef: RefObject<HTMLInputElement | null>;
  fieldErrors: Partial<Record<string, string>>;
  submitError: { kind: "stale" | "conflict" | "error"; message: string } | null;
  ipCheck: IpValidationState;
  disabled: boolean;
  reloading: boolean;
  onChangeDraft: (updater: (prev: DeviceFormDraft) => DeviceFormDraft) => void;
  onToggleTag: (tagId: string) => void;
  onSelectTagForSession: (tagId: string, sessionId: number) => void;
  onDeselectTagForSession: (tagId: string, sessionId: number) => void;
  onClearFieldError: (field: string) => void;
  onClearPinNotice: () => void;
  onReloadFresh: () => void;
}

export function DeviceModalFormFields({
  sessionId,
  draft,
  isCreate,
  needsPrimaryMacField,
  networks,
  tags,
  nameInputRef,
  fieldErrors,
  submitError,
  ipCheck,
  disabled,
  reloading,
  onChangeDraft,
  onToggleTag,
  onSelectTagForSession,
  onDeselectTagForSession,
  onClearFieldError,
  onClearPinNotice,
  onReloadFresh,
}: DeviceModalFormFieldsProps) {
  const { t } = useTranslation();

  return (
    <>
      {!isCreate ? (
        <h3 className="text-xs font-semibold text-muted">
          {t("devices.modal.sectionIdentity")}
        </h3>
      ) : null}

      {submitError ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-danger/30 bg-danger-soft px-3 py-2 text-xs text-danger"
        >
          <span className="flex min-w-0 flex-1 items-start gap-1.5">
            <CircleAlert className="mt-0.5 size-3.5 shrink-0" strokeWidth={1.8} aria-hidden="true" />
            <span>{submitError.message}</span>
          </span>
          {submitError.kind === "stale" ? (
            <Button
              type="button"
              variant="secondary"
              size="xs"
              disabled={reloading}
              onClick={onReloadFresh}
            >
              <RefreshCw
                className={cn("size-3", reloading && "motion-safe:animate-spin")}
                strokeWidth={1.8}
                aria-hidden="true"
              />
              <span>{t("devices.modal.errors.reload")}</span>
            </Button>
          ) : null}
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
        <FormField
          htmlFor="device-name"
          label={t("devices.modal.form.name")}
          error={fieldErrors.name}
        >
          <Input
            ref={nameInputRef}
            id="device-name"
            value={draft.name}
            onChange={(event) => {
              onChangeDraft((prev) => ({ ...prev, name: event.target.value }));
              if (fieldErrors.name) onClearFieldError("name");
            }}
            placeholder={t("devices.modal.form.namePlaceholder")}
            disabled={disabled}
            aria-invalid={Boolean(fieldErrors.name)}
            aria-describedby={fieldErrors.name ? "device-name-error" : undefined}
          />
        </FormField>

        {needsPrimaryMacField ? (
          <FormField
            htmlFor="device-mac"
            label={t("devices.modal.form.mac")}
            error={fieldErrors.mac}
          >
            <Input
              id="device-mac"
              value={draft.advanced.mac}
              onChange={(event) => {
                onChangeDraft((prev) => ({
                  ...prev,
                  advanced: { ...prev.advanced, mac: event.target.value },
                }));
                if (fieldErrors.mac) onClearFieldError("mac");
              }}
              placeholder={t("devices.modal.form.macPlaceholder")}
              disabled={disabled}
              aria-invalid={Boolean(fieldErrors.mac)}
              aria-describedby={fieldErrors.mac ? "device-mac-error" : undefined}
              className="font-mono"
            />
          </FormField>
        ) : null}

        <FormField
          htmlFor="device-lan-network"
          label={t("devices.modal.form.lanNetwork")}
          error={fieldErrors.lan_network_id}
        >
          <select
            id="device-lan-network"
            value={draft.lanNetworkId}
            disabled={disabled}
            onChange={(event) => {
              onChangeDraft((prev) => ({ ...prev, lanNetworkId: event.target.value }));
              if (fieldErrors.lan_network_id) onClearFieldError("lan_network_id");
            }}
            className="h-10 w-full min-w-0 rounded-control border border-hairline bg-surface px-3 text-base text-ink shadow-card outline-none transition-[border-color,box-shadow] hover:border-muted/40 focus:border-accent focus:ring-3 focus:ring-accent/10 disabled:opacity-60 md:text-sm"
          >
            <option value="">{t("devices.modal.form.lanUnassigned")}</option>
            {networks.map((net) => {
              const id = net.id ?? "";
              if (!id) return null;
              const iface = lanIfaceName(net);
              const display = net.name?.trim() ? `${net.name.trim()} (${iface})` : iface;
              return (
                <option key={id} value={id}>
                  {display}
                </option>
              );
            })}
          </select>
        </FormField>

        <div className="grid min-w-0 gap-1.5">
          <FormField
            htmlFor="device-static-ipv4"
            label={t("devices.modal.form.staticIpv4")}
            error={fieldErrors.ipv4}
          >
            <Input
              id="device-static-ipv4"
              value={draft.ipv4}
              onChange={(event) => {
                onChangeDraft((prev) => ({ ...prev, ipv4: event.target.value }));
                onClearPinNotice();
                if (fieldErrors.ipv4) onClearFieldError("ipv4");
              }}
              placeholder={t("devices.modal.form.staticIpv4Placeholder")}
              disabled={disabled}
              aria-invalid={Boolean(fieldErrors.ipv4 || ipCheck === "invalid")}
              aria-describedby={fieldErrors.ipv4 ? "device-static-ipv4-error" : undefined}
              className="font-mono"
            />
          </FormField>
          {!fieldErrors.ipv4 && ipCheck === "checking" ? (
            <p className="text-xs text-hint">{t("devices.modal.form.ipChecking")}</p>
          ) : !fieldErrors.ipv4 && ipCheck === "valid" ? (
            <p className="flex items-center gap-1 text-xs text-healthy">
              <CheckCircle2 className="size-3.5 shrink-0" strokeWidth={1.8} aria-hidden="true" />
              <span>{t("devices.modal.form.ipValid")}</span>
            </p>
          ) : !fieldErrors.ipv4 && ipCheck === "invalid" ? (
            <FormError>{t("devices.modal.form.ipInvalid")}</FormError>
          ) : !fieldErrors.ipv4 && ipCheck === "needs-lan" ? (
            <p className="text-xs text-muted">{t("devices.modal.form.ipNeedsLan")}</p>
          ) : null}
        </div>

        <div className="sm:col-span-2">
          <FormField htmlFor="device-remark" label={t("devices.modal.form.remark")}>
            <Input
              id="device-remark"
              value={draft.remark}
              onChange={(event) =>
                onChangeDraft((prev) => ({ ...prev, remark: event.target.value }))
              }
              placeholder={t("devices.modal.form.remarkPlaceholder")}
              disabled={disabled}
            />
          </FormField>
        </div>
      </div>

      <div className="space-y-1.5">
        <span className="block text-[13px] font-medium text-ink">
          {t("devices.modal.form.icon")}
        </span>
        <DeviceIconPicker
          value={draft.icon}
          disabled={disabled}
          onChange={(nextIcon) => onChangeDraft((prev) => ({ ...prev, icon: nextIcon }))}
        />
      </div>

      <DeviceTagsField
        sessionId={sessionId}
        tags={tags}
        selectedTagIds={draft.tagIds}
        disabled={disabled}
        onToggleTag={onToggleTag}
        onSelectTagForSession={onSelectTagForSession}
        onDeselectTagForSession={onDeselectTagForSession}
      />

      <DeviceAdvancedDhcpSection
        draft={draft.advanced}
        showMacField={!needsPrimaryMacField}
        errors={{
          mac: fieldErrors.mac,
          ipv6: fieldErrors.ipv6,
          tftpServer: fieldErrors.tftpServer,
          bootfileName: fieldErrors.bootfileName,
          vendorExtensions: fieldErrors.vendorExtensions,
          filterOptions: fieldErrors.filterOptions,
        }}
        disabled={disabled}
        onChange={(patch) => {
          onChangeDraft((prev) => ({
            ...prev,
            advanced: { ...prev.advanced, ...patch },
          }));
          if (patch.mac !== undefined && fieldErrors.mac) onClearFieldError("mac");
          if (patch.ipv6 !== undefined && fieldErrors.ipv6) onClearFieldError("ipv6");
          if (patch.tftpServer !== undefined && fieldErrors.tftpServer) onClearFieldError("tftpServer");
          if (patch.bootfileName !== undefined && fieldErrors.bootfileName) onClearFieldError("bootfileName");
          if (patch.vendorExtensions !== undefined && fieldErrors.vendorExtensions) onClearFieldError("vendorExtensions");
          if (patch.filterOptions !== undefined && fieldErrors.filterOptions) onClearFieldError("filterOptions");
        }}
      />
    </>
  );
}
