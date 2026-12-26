import { useEffect, useId, useState } from "react";
import { ChevronRight, Plus, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { SwitchRow } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { FormError, FormField, Input } from "@/components/ui/input";
import type { CustomDhcpOption } from "@/lib/domain/devices";
import { cn } from "@/lib/utils";
import { classifyPreservedDhcpOption, validateDhcpFilterCode } from "./devices-model";

export interface AdvancedDhcpDraft {
  mac: string;
  dnsHostname: string;
  ipv6: string;
  fakeName: string;
  showInTopology: boolean;
  filterOptions: number[];
  tftpServer: string;
  bootfileName: string;
  vendorExtensions: string;
  preservedCustomOptions: CustomDhcpOption[];
}

export function extractAdvancedDhcpDraft(input: {
  mac: string;
  dnsHostname?: string;
  ipv6?: string;
  fakeName?: string;
  showInTopology?: boolean;
  filterOptions?: readonly number[];
  customOptions?: readonly CustomDhcpOption[];
}): AdvancedDhcpDraft {
  let tftpServer = "";
  let bootfileName = "";
  let vendorExtensions = "";
  const preservedCustomOptions: CustomDhcpOption[] = [];

  for (const opt of input.customOptions ?? []) {
    if ("TFTPServerName" in opt) {
      tftpServer = opt.TFTPServerName;
    } else if ("BootfileName" in opt) {
      bootfileName = opt.BootfileName;
    } else if ("VendorExtensions" in opt) {
      vendorExtensions = opt.VendorExtensions;
    } else {
      preservedCustomOptions.push(opt);
    }
  }

  return {
    mac: input.mac,
    dnsHostname: input.dnsHostname ?? "",
    ipv6: input.ipv6 ?? "",
    fakeName: input.fakeName ?? "",
    showInTopology: Boolean(input.showInTopology),
    filterOptions: [...(input.filterOptions ?? [])],
    tftpServer,
    bootfileName,
    vendorExtensions,
    preservedCustomOptions,
  };
}

export function buildCustomDhcpOptions(draft: AdvancedDhcpDraft): CustomDhcpOption[] {
  const out: CustomDhcpOption[] = [...draft.preservedCustomOptions];
  const tftp = draft.tftpServer.trim();
  const bootfile = draft.bootfileName.trim();
  const vendor = draft.vendorExtensions.trim();
  if (tftp) out.push({ TFTPServerName: tftp });
  if (bootfile) out.push({ BootfileName: bootfile });
  if (vendor) out.push({ VendorExtensions: vendor });
  return out;
}

interface AdvancedDhcpErrors {
  mac?: string;
  ipv6?: string;
  dnsHostname?: string;
  tftpServer?: string;
  bootfileName?: string;
  vendorExtensions?: string;
  filterOptions?: string;
}

interface DeviceAdvancedDhcpSectionProps {
  draft: AdvancedDhcpDraft;
  onChange: (patch: Partial<AdvancedDhcpDraft>) => void;
  showMacField: boolean;
  errors: AdvancedDhcpErrors;
  disabled?: boolean;
}

export function DeviceAdvancedDhcpSection({
  draft,
  onChange,
  showMacField,
  errors,
  disabled = false,
}: DeviceAdvancedDhcpSectionProps) {
  const { t } = useTranslation();
  const id = useId();
  const [expanded, setExpanded] = useState(false);
  const [newFilterCode, setNewFilterCode] = useState("");
  const [filterCodeError, setFilterCodeError] = useState<string | null>(null);

  const customCount = buildCustomDhcpOptions(draft).length;
  const filterCount = draft.filterOptions.length;
  const summaryLabel =
    customCount > 0 && filterCount > 0
      ? t("devices.modal.advanced.summaryCounts", { custom: customCount, filter: filterCount })
      : customCount > 0
        ? t("devices.modal.advanced.summaryCustomOnly", { custom: customCount })
        : filterCount > 0
          ? t("devices.modal.advanced.summaryFilterOnly", { filter: filterCount })
          : null;

  const hasAdvancedError = Boolean(
    errors.ipv6
    || errors.dnsHostname
    || errors.tftpServer
    || errors.bootfileName
    || errors.vendorExtensions
    || errors.filterOptions
    || (showMacField && errors.mac),
  );
  const isExpanded = expanded || hasAdvancedError;
  useEffect(() => {
    if (hasAdvancedError) setExpanded(true);
  }, [hasAdvancedError]);

  const handleAddFilterCode = () => {
    const res = validateDhcpFilterCode(newFilterCode);
    if (!res.ok) {
      if (res.reason === "protocol_reserved") {
        setFilterCodeError(t("devices.modal.validation.filterCodeReserved", { code: res.code }));
      } else if (res.reason === "server_managed") {
        setFilterCodeError(t("devices.modal.validation.filterCodeServerManaged", { code: res.code }));
      } else {
        setFilterCodeError(t("devices.modal.validation.filterCode"));
      }
      return;
    }
    setFilterCodeError(null);
    if (!draft.filterOptions.includes(res.code)) {
      onChange({ filterOptions: [...draft.filterOptions, res.code].sort((a, b) => a - b) });
    }
    setNewFilterCode("");
  };

  const effectiveFilterError = filterCodeError ?? errors.filterOptions ?? null;

  return (
    <div
      data-slot="device-advanced-dhcp"
      className="border-t border-hairline"
    >
      <button
        type="button"
        aria-expanded={isExpanded}
        aria-controls={isExpanded ? id : undefined}
        data-action="toggle-advanced-dhcp"
        onClick={() => { if (!hasAdvancedError) setExpanded(!expanded); }}
        className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-control py-2.5 text-left text-sm font-medium text-ink transition-colors hover:bg-surface-subtle/70 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
      >
        <span className="flex min-w-0 items-center gap-1.5">
          <ChevronRight
            className={cn("size-3.5 shrink-0 text-hint transition-transform", isExpanded && "rotate-90")}
            strokeWidth={1.8}
            aria-hidden="true"
          />
          <span className="truncate">{t("devices.modal.advanced.title")}</span>
        </span>
        {summaryLabel && <span className="shrink-0 text-xs text-muted tabular-nums">{summaryLabel}</span>}
      </button>

      {isExpanded ? (
        <div id={id} className="space-y-3 pb-2">
          <p className="text-xs leading-5 text-muted">
            {t("devices.modal.advanced.restartNotice")}
          </p>

          <div className="grid grid-cols-1 items-start gap-3 sm:grid-cols-2">
            {showMacField ? (
              <FormField
                htmlFor="device-adv-mac"
                label={t("devices.modal.form.mac")}
                error={errors.mac}
              >
                <Input
                  id="device-adv-mac"
                  value={draft.mac}
                  onChange={(event) => onChange({ mac: event.target.value })}
                  placeholder={t("devices.modal.form.macPlaceholder")}
                  disabled={disabled}
                  aria-invalid={Boolean(errors.mac)}
                  aria-describedby={errors.mac ? "device-adv-mac-error" : undefined}
                  className="font-mono"
                />
              </FormField>
            ) : null}

            <FormField
              htmlFor="device-dns-hostname"
              label={t("devices.modal.advanced.dnsHostname")}
              error={errors.dnsHostname}
            >
              <Input
                id="device-dns-hostname"
                value={draft.dnsHostname}
                onChange={(event) => onChange({ dnsHostname: event.target.value })}
                placeholder={t("devices.modal.advanced.dnsHostnamePlaceholder")}
                disabled={disabled}
                aria-invalid={Boolean(errors.dnsHostname)}
                aria-describedby={errors.dnsHostname ? "device-dns-hostname-error" : undefined}
                className="font-mono"
              />
            </FormField>

            <FormField
              htmlFor="device-static-ipv6"
              label={t("devices.modal.advanced.staticIpv6")}
              error={errors.ipv6}
            >
              <Input
                id="device-static-ipv6"
                value={draft.ipv6}
                onChange={(event) => onChange({ ipv6: event.target.value })}
                placeholder={t("devices.modal.advanced.staticIpv6Placeholder")}
                disabled={disabled}
                aria-invalid={Boolean(errors.ipv6)}
                aria-describedby={errors.ipv6 ? "device-static-ipv6-error" : undefined}
                className="font-mono"
              />
            </FormField>

            <FormField
              htmlFor="device-fake-name"
              label={t("devices.modal.advanced.fakeName")}
            >
              <Input
                id="device-fake-name"
                value={draft.fakeName}
                onChange={(event) => onChange({ fakeName: event.target.value })}
                placeholder={t("devices.modal.advanced.fakeNamePlaceholder")}
                disabled={disabled}
              />
            </FormField>
          </div>

          <SwitchRow
            label={t("devices.modal.advanced.showInTopology")}
            checked={draft.showInTopology}
            disabled={disabled}
            onChange={(checked) => onChange({ showInTopology: checked })}
          />

          <div className="space-y-2 border-t border-hairline pt-3">
            <label htmlFor="device-dhcp-filter-code" className="block text-[13px] font-medium text-ink">
              {t("devices.modal.advanced.filterOptions")}
            </label>
            {draft.filterOptions.length > 0 ? (
              <div className="flex flex-wrap items-center gap-1.5">
                {draft.filterOptions.map((code) => (
                  <span
                    key={code}
                    className="inline-flex items-center gap-1 rounded-badge border border-hairline bg-surface px-2 py-0.5 font-mono text-xs text-ink tabular-nums"
                  >
                    <span>{t("devices.modal.advanced.filterOptionItem", { code })}</span>
                    <button
                      type="button"
                      aria-label={t("devices.modal.advanced.filterOptionRemove", { code })}
                      disabled={disabled}
                      onClick={() =>
                        onChange({
                          filterOptions: draft.filterOptions.filter((item) => item !== code),
                        })
                      }
                      className="inline-flex size-4 cursor-pointer items-center justify-center rounded-full text-hint hover:bg-surface-subtle hover:text-ink"
                    >
                      <X className="size-3" strokeWidth={2} aria-hidden="true" />
                    </button>
                  </span>
                ))}
              </div>
            ) : null}
            <div className="flex items-center gap-2">
              <Input
                id="device-dhcp-filter-code"
                inputMode="numeric"
                value={newFilterCode}
                onChange={(event) => {
                  setNewFilterCode(event.target.value);
                  if (filterCodeError) setFilterCodeError(null);
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    handleAddFilterCode();
                  }
                }}
                placeholder={t("devices.modal.advanced.filterOptionsPlaceholder")}
                aria-invalid={Boolean(effectiveFilterError)}
                aria-describedby={effectiveFilterError ? "device-dhcp-filter-code-error" : undefined}
                disabled={disabled}
                className="flex-1 font-mono"
              />
              <Button
                type="button"
                variant="secondary"
                size="lg"
                data-action="add-dhcp-filter"
                disabled={disabled}
                onClick={handleAddFilterCode}
              >
                <Plus className="size-3.5" strokeWidth={1.8} aria-hidden="true" />
                <span>{t("devices.modal.advanced.filterOptionsAdd")}</span>
              </Button>
            </div>
            {effectiveFilterError ? <FormError id="device-dhcp-filter-code-error">{effectiveFilterError}</FormError> : null}
          </div>

          <div className="space-y-3 border-t border-hairline pt-3">
            <span className="block text-xs font-medium text-ink">
              {t("devices.modal.advanced.customOptions")}
            </span>
            <div className="grid grid-cols-1 items-start gap-3 sm:grid-cols-2">
              <FormField
                htmlFor="device-dhcp-tftp"
                label={t("devices.modal.advanced.tftpServer")}
                error={errors.tftpServer}
              >
                <Input
                  id="device-dhcp-tftp"
                  value={draft.tftpServer}
                  onChange={(event) => onChange({ tftpServer: event.target.value })}
                  placeholder={t("devices.modal.advanced.tftpServerPlaceholder")}
                  disabled={disabled}
                  aria-invalid={Boolean(errors.tftpServer)}
                  aria-describedby={errors.tftpServer ? "device-dhcp-tftp-error" : undefined}
                  className="font-mono"
                />
              </FormField>

              <FormField
                htmlFor="device-dhcp-bootfile"
                label={t("devices.modal.advanced.bootfileName")}
                error={errors.bootfileName}
              >
                <Input
                  id="device-dhcp-bootfile"
                  value={draft.bootfileName}
                  onChange={(event) => onChange({ bootfileName: event.target.value })}
                  placeholder={t("devices.modal.advanced.bootfileNamePlaceholder")}
                  disabled={disabled}
                  aria-invalid={Boolean(errors.bootfileName)}
                  aria-describedby={errors.bootfileName ? "device-dhcp-bootfile-error" : undefined}
                  className="font-mono"
                />
              </FormField>

              <div className="sm:col-span-2">
                <FormField
                  htmlFor="device-dhcp-vendor"
                  label={t("devices.modal.advanced.vendorExtensions")}
                  error={errors.vendorExtensions}
                >
                  <Input
                    id="device-dhcp-vendor"
                    value={draft.vendorExtensions}
                    onChange={(event) => onChange({ vendorExtensions: event.target.value })}
                    placeholder={t("devices.modal.advanced.vendorExtensionsPlaceholder")}
                    disabled={disabled}
                    aria-invalid={Boolean(errors.vendorExtensions)}
                    aria-describedby={errors.vendorExtensions ? "device-dhcp-vendor-error" : undefined}
                    className="font-mono"
                  />
                </FormField>
              </div>
            </div>

            {draft.preservedCustomOptions.length > 0 ? (
              <div className="space-y-1.5">
                <span className="block text-[0.6875rem] text-muted">
                  {t("devices.modal.advanced.preservedOptions")}
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {draft.preservedCustomOptions.map((opt, index) => {
                    const kind = classifyPreservedDhcpOption(opt);
                    const label =
                      kind.kind === "ntp"
                        ? t("devices.modal.advanced.preservedNtp")
                        : kind.kind === "relay"
                          ? t("devices.modal.advanced.preservedRelay")
                          : kind.kind === "dnr"
                            ? t("devices.modal.advanced.preservedDnr")
                            : t("devices.modal.advanced.preservedUnknown", { key: kind.key });
                    return (
                      <span
                        key={index}
                        className="inline-flex items-center gap-1 rounded-badge border border-hairline bg-surface px-2 py-0.5 text-xs text-muted"
                      >
                        <span>{label}</span>
                        <button
                          type="button"
                          aria-label={t("devices.modal.advanced.removeOption")}
                          disabled={disabled}
                          onClick={() =>
                            onChange({
                              preservedCustomOptions: draft.preservedCustomOptions.filter(
                                (_, i) => i !== index,
                              ),
                            })
                          }
                          className="inline-flex size-4 cursor-pointer items-center justify-center rounded-full text-hint hover:bg-surface-subtle hover:text-ink"
                        >
                          <X className="size-3" strokeWidth={2} aria-hidden="true" />
                        </button>
                      </span>
                    );
                  })}
                </div>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
