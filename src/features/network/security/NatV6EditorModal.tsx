import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from "react";
import { AlertTriangle, Check, Globe, Plus, RefreshCw, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { SwitchRow } from "@/components/ui/switch";
import { Card } from "@/components/ui/card";
import { ModalDialog } from "@/components/ui/dialog";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { FormError, FormField, Input } from "@/components/ui/input";
import { SegmentedControl, type SegmentedOption } from "@/components/ui/segmented-control";
import { SelectMenu } from "@/components/ui/select-menu";
import { StatusDot } from "@/components/ui/status-dot";
import { useToast } from "@/components/ui/toast";
import { DeviceIcon } from "@/features/devices/DeviceIcon";
import { buildNatV6Draft } from "@/lib/domain/security";
import { useEditorSession } from "@/lib/hooks/useEditorSession";
import { cn } from "@/lib/utils";
import type {
  SecurityDeviceOption,
  SecurityWanLinkOption,
  StaticNatMappingV6Config,
  StaticNatV6PortConfig,
  StaticNatV6Target,
} from "./security-types";
import { extractValidationIssues, isUnspecifiedIpv6 } from "./security-workbench-model";
import { saveNatV6Rule } from "./useSecurityData";

const ALL_WAN_VALUE = "__all_wan__";

type TargetMode = "device" | "address" | "local";
type PortMode = "ports" | "all";

interface NatV6EditorModalProps {
  open: boolean;
  original: StaticNatMappingV6Config | null;
  wanLinks: readonly SecurityWanLinkOption[];
  devices: readonly SecurityDeviceOption[];
  onOpenChange: (open: boolean) => void;
  onReload: () => Promise<void>;
}

interface NatV6FormState {
  enable: boolean;
  remark: string;
  wanLinkId: string;
  tcp: boolean;
  udp: boolean;
  targetMode: TargetMode;
  targetDeviceIds: string[];
  targetIpv6: string;
  portMode: PortMode;
  ports: number[];
}

function buildFormState(
  original: StaticNatMappingV6Config | null,
  devices: readonly SecurityDeviceOption[],
): NatV6FormState {
  const base = buildNatV6Draft(original ?? undefined);
  const target = base.lan_target;
  const targetMode: TargetMode =
    target?.t === "local"
      ? "local"
      : target?.t === "address"
        ? "address"
        : target?.t === "device"
          ? "device"
          : devices.length > 0
            ? "device"
            : "address";

  return {
    enable: original ? base.enable : true,
    remark: base.remark ?? "",
    wanLinkId: base.wan_link_id ?? ALL_WAN_VALUE,
    tcp: original ? base.l4_protocols.includes(6) : true,
    udp: original ? base.l4_protocols.includes(17) : false,
    targetMode,
    targetDeviceIds: target?.t === "device" ? [...(target.device_ids ?? [])] : [],
    targetIpv6: target?.t === "address" ? target.ipv6 : "",
    portMode: base.port_config.mode,
    ports:
      base.port_config.mode === "ports"
        ? [...base.port_config.ports].sort((a, b) => a - b)
        : [],
  };
}

export function NatV6EditorModal({
  open,
  original,
  wanLinks,
  devices,
  onOpenChange,
  onReload,
}: NatV6EditorModalProps) {
  const { t } = useTranslation();
  const { notify } = useToast();
  const formId = useId();
  const remarkId = `${formId}-remark`;
  const ipv6Id = `${formId}-ipv6`;
  const portInputId = `${formId}-ports`;

  const isCreate = !original;
  const [snapshot, setSnapshot] = useState<StaticNatMappingV6Config | null>(original);
  const [form, setForm] = useState<NatV6FormState>(() => buildFormState(original, devices));
  const [deviceQuery, setDeviceQuery] = useState("");
  const [portInput, setPortInput] = useState("");
  const [portInputError, setPortInputError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<string, string>>>({});
  const [submitError, setSubmitError] = useState<{ kind: "stale" | "conflict" | "error"; message: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [reloading, setReloading] = useState(false);

  const prevOpenKeyRef = useRef<string | null>(null);
  const openKey = open ? (original?.id ? `${original.id}:${original.update_at ?? 0}` : "create") : null;
  const sessionRef = useEditorSession(openKey);

  useEffect(() => {
    if (!openKey) {
      prevOpenKeyRef.current = null;
      return;
    }
    if (prevOpenKeyRef.current !== openKey) {
      prevOpenKeyRef.current = openKey;
      setSnapshot(original);
      setForm(buildFormState(original, devices));
      setPortInput("");
      setDeviceQuery("");
      setPortInputError(null);
      setFieldErrors({});
      setSubmitError(null);
      setSaving(false);
      setReloading(false);
    }
  }, [openKey, original, devices]);

  const deviceNeedle = deviceQuery.trim().toLowerCase();
  const matchingDevices = devices.filter((device) =>
    [device.name, device.ipv4, ...device.ipv6, device.binding?.mac].some(
      (value) => value?.toLowerCase().includes(deviceNeedle),
    ),
  );

  const activeProtocols = useMemo(() => {
    const list: number[] = [];
    if (form.tcp) list.push(6);
    if (form.udp) list.push(17);
    return list;
  }, [form.tcp, form.udp]);

  const localAllBlocked =
    form.portMode === "all" &&
    (form.targetMode === "local" ||
      (form.targetMode === "address" && isUnspecifiedIpv6(form.targetIpv6)));

  const wanOptions = useMemo(() => {
    const opts = [
      {
        value: ALL_WAN_VALUE,
        label: t("networkSecurity.common.allWan"),
        description: t("networkSecurity.editor.wanLinkAllDesc"),
        icon: <Globe className="size-3.5 shrink-0 text-accent" aria-hidden="true" />,
      },
      ...wanLinks.map((link) => ({
        value: link.id,
        label: link.name,
        meta: link.ifaceName !== link.name ? link.ifaceName : undefined,
        description: link.ipv6Prefix ?? undefined,
        icon: <Globe className="size-3.5 shrink-0 text-upload" aria-hidden="true" />,
      })),
    ];
    if (
      form.wanLinkId !== ALL_WAN_VALUE &&
      !opts.some((opt) => opt.value === form.wanLinkId)
    ) {
      opts.push({
        value: form.wanLinkId,
        label: t("networkSecurity.common.unknownWan", { id: form.wanLinkId.slice(0, 8) }),
        meta: undefined,
        description: form.wanLinkId,
        icon: <Globe className="size-3.5 shrink-0 text-muted" aria-hidden="true" />,
      });
    }
    return opts;
  }, [t, wanLinks, form.wanLinkId]);

  const targetModeOptions = useMemo<SegmentedOption<TargetMode>[]>(
    () => [
      { value: "device", label: t("networkSecurity.editor.targetTypes.device") },
      { value: "address", label: t("networkSecurity.editor.targetTypes.address") },
      { value: "local", label: t("networkSecurity.editor.targetTypes.local") },
    ],
    [t],
  );

  const portModeOptions = useMemo<SegmentedOption<PortMode>[]>(
    () => [
      { value: "ports", label: t("networkSecurity.editor.v6PortMode.ports") },
      { value: "all", label: t("networkSecurity.editor.v6PortMode.all") },
    ],
    [t],
  );

  const unknownSelectedDeviceIds = useMemo(() => {
    const known = new Set(devices.map((d) => d.deviceId.toLowerCase()));
    return form.targetDeviceIds.filter((id) => !known.has(id.toLowerCase()));
  }, [devices, form.targetDeviceIds]);

  const handleToggleDevice = (deviceId: string) => {
    const lower = deviceId.toLowerCase();
    setForm((prev) => {
      const exists = prev.targetDeviceIds.some((id) => id.toLowerCase() === lower);
      return {
        ...prev,
        targetDeviceIds: exists
          ? prev.targetDeviceIds.filter((id) => id.toLowerCase() !== lower)
          : [...prev.targetDeviceIds, deviceId],
      };
    });
    setFieldErrors((prev) => ({ ...prev, target: undefined }));
  };

  const handleAddPorts = () => {
    setPortInputError(null);
    const tokens = portInput
      .split(/[\s,，]+/)
      .map((item) => item.trim())
      .filter(Boolean);
    if (tokens.length === 0) return;

    const parsed: number[] = [];
    for (const token of tokens) {
      if (!/^\d{1,5}$/.test(token)) {
        setPortInputError(t("networkSecurity.editor.validation.portInvalid"));
        return;
      }
      const num = Number(token);
      if (!Number.isInteger(num) || num < 1 || num > 65535) {
        setPortInputError(t("networkSecurity.editor.validation.portInvalid"));
        return;
      }
      parsed.push(num);
    }

    const merged = [...new Set([...form.ports, ...parsed])].sort((a, b) => a - b);
    setForm((prev) => ({ ...prev, ports: merged }));
    setPortInput("");
    setFieldErrors((prev) => ({ ...prev, ports: undefined }));
  };

  const handleRemovePort = (port: number) => {
    setForm((prev) => ({
      ...prev,
      ports: prev.ports.filter((p) => p !== port),
    }));
  };

  const handleReloadFresh = async () => {
    const callSession = sessionRef.current;
    setReloading(true);
    try {
      await onReload();
      if (sessionRef.current !== callSession) return;
      setSubmitError(null);
      onOpenChange(false);
    } finally {
      if (sessionRef.current === callSession) setReloading(false);
    }
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (saving || reloading) return;
    setSubmitError(null);
    if (form.portMode === "ports" && portInput.trim()) {
      setPortInputError(t("networkSecurity.editor.validation.pendingPorts"));
      return;
    }
    const nextErrors: Partial<Record<string, string>> = {};

    if (activeProtocols.length === 0) {
      nextErrors.protocols = t("networkSecurity.editor.validation.protocols");
    }

    let lanTarget: StaticNatV6Target | null = null;
    if (form.targetMode === "local") {
      lanTarget = { t: "local" };
    } else if (form.targetMode === "device") {
      if (form.targetDeviceIds.length > 0) {
        lanTarget = { t: "device", device_ids: form.targetDeviceIds };
      } else if (form.enable) {
        nextErrors.target = t("networkSecurity.editor.validation.targetDevices");
      }
    } else {
      const ip = form.targetIpv6.trim();
      if (ip) {
        lanTarget = { t: "address", ipv6: ip };
      } else if (form.enable) {
        nextErrors.ipv6 = t("networkSecurity.editor.validation.ipv6");
      }
    }

    if (form.enable && localAllBlocked) {
      nextErrors.ports = t("networkSecurity.editor.validation.localAllPorts");
    } else if (form.enable && form.portMode === "ports" && form.ports.length === 0) {
      nextErrors.ports = t("networkSecurity.editor.validation.v6PortsEmpty");
    }

    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      return;
    }

    const portConfig: StaticNatV6PortConfig =
      form.portMode === "all"
        ? { mode: "all" }
        : { mode: "ports", ports: form.ports };

    const draft: StaticNatMappingV6Config = {
      enable: form.enable,
      remark: form.remark.trim(),
      wan_link_id: form.wanLinkId === ALL_WAN_VALUE ? null : form.wanLinkId,
      l4_protocols: activeProtocols,
      lan_target: lanTarget,
      port_config: portConfig,
    };

    const callSession = sessionRef.current;
    setSaving(true);
    try {
      const result = await saveNatV6Rule(snapshot, draft);
      if (sessionRef.current !== callSession) return;
      if (result.kind === "success") {
        notify(t("networkSecurity.toast.saved"), "success");
        onOpenChange(false);
        return;
      }
      const routerError = result.error as { errorId?: string; message?: string } | undefined;
      const routerMessage = routerError?.errorId ? routerError.message : undefined;
      if (routerError?.errorId?.startsWith("static_nat.device_") && form.targetMode === "device") {
        setFieldErrors({ target: routerMessage || t("networkSecurity.editor.validation.target") });
        return;
      }
      if (result.kind === "validation" || result.kind === "conflict") {
        const mapped: Partial<Record<string, string>> = {};
        const issues = extractValidationIssues(result.error);
        for (const issue of issues) {
          if (issue === "static_nat.invalid_protocol") {
            mapped.protocols = routerMessage || t("networkSecurity.editor.validation.protocols");
            continue;
          }
          if (issue === "static_nat.missing_lan_target" || issue.endsWith("_device_target")) {
            mapped.target = routerMessage || t("networkSecurity.editor.validation.target");
            continue;
          }
          if (["static_nat.zero_port", "static_nat.duplicate_port", "static_nat.empty_port_mappings",
            "static_nat.port_conflict", "static_nat.port_in_dynamic_range", "static_nat.static_port_conflict"].includes(issue)) {
            mapped.ports = routerMessage || t("networkSecurity.editor.validation.portInvalid");
            continue;
          }
          if (issue === "local_all_ports" || issue === "static_nat.local_target_all_ports_unsupported") mapped.ports = t("networkSecurity.editor.validation.localAllPorts");
          else if (issue.startsWith("port_config")) mapped.ports = t("networkSecurity.editor.validation.v6PortsEmpty");
          else if (issue.startsWith("lan_target.ipv6")) mapped.ipv6 = t("networkSecurity.editor.validation.ipv6");
          else if (issue.startsWith("lan_target.device_ids")) mapped.target = t("networkSecurity.editor.validation.targetDevices");
          else if (issue.startsWith("lan_target")) mapped.target = t("networkSecurity.editor.validation.target");
          else if (issue.startsWith("l4_protocols")) mapped.protocols = t("networkSecurity.editor.validation.protocols");
          else mapped.generic = routerMessage || t(result.kind === "conflict" ? "networkSecurity.toast.conflict" : "networkSecurity.editor.validation.generic");
        }
        if (Object.keys(mapped).length === 0) {
          mapped.generic = routerMessage || t(result.kind === "conflict" ? "networkSecurity.toast.conflict" : "networkSecurity.editor.validation.generic");
        }
        setFieldErrors(mapped);
        return;
      }
      if (result.kind === "stale") {
        setSubmitError({ kind: "stale", message: t("networkSecurity.toast.stale") });
      } else {
        setSubmitError({ kind: "error", message: t("networkSecurity.toast.error") });
      }
    } finally {
      if (sessionRef.current === callSession) setSaving(false);
    }
  };

  const footer = (
    <div className="flex w-full flex-wrap items-center justify-end gap-2">
      <Button
        type="button"
        variant="secondary"
        size="sm"
        disabled={saving}
        onClick={() => onOpenChange(false)}
      >
        {t("forms.cancel")}
      </Button>
      <Button
        type="submit"
        form={formId}
        variant="primary"
        size="sm"
        data-action="save-nat6"
        disabled={saving || (form.enable && localAllBlocked)}
      >
        {saving ? t("networkSecurity.editor.saving") : t("networkSecurity.editor.save")}
      </Button>
    </div>
  );

  return (
    <ModalDialog
      open={open}
      onOpenChange={onOpenChange}
      size="wide"
      title={t(isCreate ? "networkSecurity.editor.createNat6Title" : "networkSecurity.editor.editNat6Title")}
      description={t("networkSecurity.editor.nat6Desc")}
      closeLabel={t("networkSecurity.common.close")}
      footer={footer}
    >
      <form id={formId} noValidate onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
        {submitError ? (
          <div
            data-slot="form-notice"
            role="alert"
            className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-danger/30 bg-danger-soft px-3 py-2 text-xs text-danger"
          >
            <span>{submitError.message}</span>
            {submitError.kind === "stale" ? (
              <Button
                type="button"
                variant="secondary"
                size="xs"
                disabled={reloading}
                onClick={() => void handleReloadFresh()}
              >
                <RefreshCw className={cn("size-3", reloading && "motion-safe:animate-spin")} aria-hidden="true" />
                <span>{t("networkSecurity.editor.reload")}</span>
              </Button>
            ) : null}
          </div>
        ) : null}

        {fieldErrors.generic ? <FormError>{fieldErrors.generic}</FormError> : null}
        {form.targetMode === "local" && fieldErrors.target ? <FormError>{fieldErrors.target}</FormError> : null}

        {/* Enable Switch */}
        <SwitchRow
          label={t("networkSecurity.editor.enableLabel")}
          info={t("networkSecurity.editor.enableHint")}
          checked={form.enable}
          onChange={(checked) => setForm((prev) => ({ ...prev, enable: checked }))}
          disabled={saving}
        />

        {/* Remark */}
        <FormField htmlFor={remarkId} label={t("networkSecurity.editor.remarkLabel")}>
          <Input
            id={remarkId}
            value={form.remark}
            placeholder={t("networkSecurity.editor.remarkPlaceholderNat6")}
            onChange={(e) => setForm((prev) => ({ ...prev, remark: e.target.value }))}
          />
        </FormField>

        {/* WAN Link & Protocols */}
        <div className="grid grid-cols-1 items-start gap-4 sm:grid-cols-2">
          <div className="grid min-w-0 content-start gap-1.5">
            <span className="text-[13px] font-medium text-ink">
              {t("networkSecurity.editor.wanLinkLabel")}
            </span>
            <SelectMenu
              variant="field" searchable
              label={t("networkSecurity.editor.wanLinkLabel")}
              value={form.wanLinkId}
              options={wanOptions}
              onChange={(next) => setForm((prev) => ({ ...prev, wanLinkId: next }))}
            />
          </div>

          <div className="grid min-w-0 content-start gap-1.5">
            <span className="text-[13px] font-medium text-ink">
              {t("networkSecurity.editor.protocolLabel")}
            </span>
            <div className="grid grid-cols-2 gap-x-3">
              {(["tcp", "udp"] as const).map((protocol) => (
                <SwitchRow
                  key={protocol}
                  label={t(`networkSecurity.common.${protocol}`)}
                  checked={form[protocol]}
                  onChange={(checked) => {
                    setForm((prev) => ({ ...prev, [protocol]: checked }));
                    setFieldErrors((prev) => ({ ...prev, protocols: undefined }));
                  }}
                />
              ))}
            </div>
            {fieldErrors.protocols ? <FormError>{fieldErrors.protocols}</FormError> : null}
          </div>
        </div>

        {/* Target Selector (Multi-Device Picker / IPv6 / Router Local) */}
        <div className="space-y-2.5 border-t border-hairline pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[13px] font-medium text-ink">
              {t("networkSecurity.editor.targetTypeLabel")}
            </span>
            <SegmentedControl
              variant="field"
              ariaLabel={t("networkSecurity.editor.targetTypeLabel")}
              options={targetModeOptions}
              value={form.targetMode}
              onChange={(next) => {
                setForm((prev) => ({ ...prev, targetMode: next }));
                setFieldErrors((prev) => ({ ...prev, target: undefined, ipv6: undefined, ports: undefined }));
              }}
            />
          </div>

          {form.targetMode === "device" ? (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-medium text-muted">
                  {t("networkSecurity.editor.selectDevicesMultiLabel")}
                </span>
                <span className="font-mono text-hint tabular-nums">
                  {t("networkSecurity.editor.selectedDevicesCount", {
                    count: form.targetDeviceIds.length,
                  })}
                </span>
              </div>

              {devices.length > 0 ? (
                <Input
                  type="search"
                  value={deviceQuery}
                  onChange={(event) => setDeviceQuery(event.target.value)}
                  onKeyDown={(event) => { if (event.key === "Enter") event.preventDefault(); }}
                  aria-label={t("networkSecurity.editor.searchDevices")}
                  placeholder={t("networkSecurity.editor.searchDevices")}
                />
              ) : null}
              {matchingDevices.length > 0 ? (
                <div className="grid max-h-44 grid-cols-1 gap-1.5 overflow-y-auto sm:grid-cols-2">
                  {matchingDevices.map((dev) => {
                    const checked = form.targetDeviceIds.some(
                      (id) => id.toLowerCase() === dev.deviceId.toLowerCase(),
                    );
                    const subAddr =
                      dev.ipv6.find((ip) => !ip.toLowerCase().startsWith("fe80:")) ??
                      dev.ipv4 ??
                      null;
                    return (
                      <button
                        key={dev.deviceId}
                        type="button"
                        aria-pressed={checked}
                        onClick={() => handleToggleDevice(dev.deviceId)}
                        className={cn(
                          "flex min-w-0 cursor-pointer items-center gap-2 rounded-control border px-2.5 py-2 text-left text-xs transition-colors focus-visible:outline-2 focus-visible:outline-accent",
                          checked
                            ? "border-accent bg-accent-soft/65 text-ink"
                            : "border-hairline bg-surface text-ink hover:border-muted/45",
                        )}
                      >
                        <span
                          aria-hidden="true"
                          className={cn(
                            "grid size-4 shrink-0 place-items-center rounded-badge border",
                            checked
                              ? "border-accent bg-accent text-on-accent"
                              : "border-hairline bg-surface-subtle",
                          )}
                        >
                          {checked ? <Check className="size-3" strokeWidth={2.4} /> : null}
                        </span>
                        <DeviceIcon
                          icon={dev.binding?.icon ?? undefined}
                          className={cn("size-3.5 shrink-0", !dev.online && "opacity-60")}
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-medium">{dev.name}</span>
                          {subAddr ? (
                            <span className="block truncate font-mono text-[0.6875rem] text-hint">
                              {subAddr}
                            </span>
                          ) : null}
                        </span>
                        <StatusDot tone={dev.online ? "healthy" : "hint"} size="sm" />
                      </button>
                    );
                  })}
                </div>
              ) : (
                <p className="text-xs text-muted">{t(devices.length ? "forms.noMatchingOptions" : "networkSecurity.editor.noDevicesHint")}</p>
              )}

              {unknownSelectedDeviceIds.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {unknownSelectedDeviceIds.map((id) => (
                    <span
                      key={id}
                      className="inline-flex items-center gap-1 rounded-badge border border-hairline bg-surface px-2 py-0.5 font-mono text-xs text-muted"
                    >
                      <span>{t("networkSecurity.common.unknownDevice", { id: id.slice(0, 8) })}</span>
                      <button
                        type="button"
                        onClick={() => handleToggleDevice(id)}
                        aria-label={t("networkSecurity.editor.removeSpan", { label: id.slice(0, 8) })}
                        className="cursor-pointer hover:text-ink"
                      >
                        <X className="size-3" aria-hidden="true" />
                      </button>
                    </span>
                  ))}
                </div>
              ) : null}

              {fieldErrors.target ? <FormError>{fieldErrors.target}</FormError> : null}
            </div>
          ) : form.targetMode === "address" ? (
            <FormField
              htmlFor={ipv6Id}
              label={t("networkSecurity.editor.ipv6AddressLabel")}
              error={fieldErrors.ipv6 ?? fieldErrors.target}
            >
              <Input
                id={ipv6Id}
                value={form.targetIpv6}
                placeholder={t("networkSecurity.editor.ipv6AddressPlaceholder")}
                aria-invalid={Boolean(fieldErrors.ipv6 || fieldErrors.target)}
                onChange={(e) => {
                  setForm((prev) => ({ ...prev, targetIpv6: e.target.value }));
                  setFieldErrors((prev) => ({ ...prev, ipv6: undefined, target: undefined, ports: undefined }));
                }}
              />
            </FormField>
          ) : (
            <p className="text-xs text-muted">{t("networkSecurity.editor.localTargetHintV6")}</p>
          )}
        </div>

        {/* Port Scope Mode (Specific Ports vs All Ports with Safety Warning) */}
        <div className="space-y-3 border-t border-hairline pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-[13px] font-medium text-ink">
              <GuideHoverCard topic="ipv6InboundAllow" facts={[]} triggerSlot="field-hint">
                {t("networkSecurity.editor.v6PortModeLabel")}
              </GuideHoverCard>
            </div>
            <SegmentedControl
              variant="field"
              ariaLabel={t("networkSecurity.editor.v6PortModeLabel")}
              options={portModeOptions}
              value={form.portMode}
              onChange={(next) => {
                setForm((prev) => ({ ...prev, portMode: next }));
                setFieldErrors((prev) => ({ ...prev, ports: undefined }));
              }}
            />
          </div>

          {form.portMode === "all" ? (
            <div className="space-y-2">
              <Card tone="warn" padding="sm">
                <div className="flex items-start gap-2.5 text-xs">
                  <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warn" strokeWidth={2} aria-hidden="true" />
                  <div className="min-w-0 space-y-0.5">
                    <p className="font-semibold text-ink">
                      <GuideHoverCard topic="ipv6AllPorts" facts={[]} triggerSlot="field-hint">
                        {t("networkSecurity.editor.v6AllWarningTitle")}
                      </GuideHoverCard>
                    </p>
                    <p className="leading-relaxed text-muted">
                      {t("networkSecurity.editor.v6AllWarningBody")}
                    </p>
                  </div>
                </div>
              </Card>
              {localAllBlocked ? (
                <FormError>{t("networkSecurity.editor.v6LocalAllBlocked")}</FormError>
              ) : null}
            </div>
          ) : (
            <div className="space-y-2.5">
              <div className="grid grid-cols-1 items-start gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
                <FormField
                  htmlFor={portInputId}
                  label={t("networkSecurity.editor.v6PortsInputLabel")}
                  error={portInputError ?? undefined}
                >
                  <Input
                    id={portInputId}
                    aria-invalid={Boolean(portInputError)}
                    aria-describedby={portInputError ? `${portInputId}-error` : undefined}
                    value={portInput}
                    placeholder={t("networkSecurity.editor.v6PortsInputPlaceholder")}
                    onChange={(e) => {
                      setPortInput(e.target.value);
                      setPortInputError(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        handleAddPorts();
                      }
                    }}
                  />
                </FormField>
                <Button
                  type="button"
                  variant="secondary"
                  size="md"
                  data-action="add-v6-ports"
                  className="sm:mt-6"
                  onClick={handleAddPorts}
                >
                  <Plus className="size-3.5" aria-hidden="true" />
                  <span>{t("networkSecurity.editor.v6AddPorts")}</span>
                </Button>
              </div>

              {form.ports.length > 0 ? (
                <div className="space-y-1.5 border-t border-hairline/70 pt-2">
                  <div className="flex items-center justify-between gap-2 text-xs text-muted">
                    <span className="tabular-nums">
                      {t("networkSecurity.editor.v6ConfiguredPorts", { count: form.ports.length })}
                    </span>
                    <button
                      type="button"
                      onClick={() => setForm((prev) => ({ ...prev, ports: [] }))}
                      className="cursor-pointer text-xs text-muted hover:text-danger"
                    >
                      {t("networkSecurity.editor.clearAllPairs")}
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {form.ports.map((port) => (
                      <span
                        key={port}
                        className="inline-flex items-center gap-1 rounded-badge border border-hairline bg-surface px-2 py-0.5 font-mono text-xs text-ink tabular-nums"
                      >
                        <span>{port}</span>
                        <button
                          type="button"
                          aria-label={t("networkSecurity.editor.removeSpan", { label: String(port) })}
                          onClick={() => handleRemovePort(port)}
                          className="grid size-4 cursor-pointer place-items-center rounded-sm text-muted hover:bg-surface-subtle hover:text-ink"
                        >
                          <X className="size-3" aria-hidden="true" />
                        </button>
                      </span>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          )}

          {fieldErrors.ports && !localAllBlocked ? <FormError>{fieldErrors.ports}</FormError> : null}
        </div>
      </form>
    </ModalDialog>
  );
}
