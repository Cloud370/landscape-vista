import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Globe,
  Loader2,
  Plus,
  RefreshCw,
  ShieldAlert,
  X,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { SwitchRow } from "@/components/ui/switch";
import { ModalDialog } from "@/components/ui/dialog";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { FormError, FormField, Input } from "@/components/ui/input";
import { SegmentedControl, type SegmentedOption } from "@/components/ui/segmented-control";
import { SelectMenu } from "@/components/ui/select-menu";
import { StatusDot } from "@/components/ui/status-dot";
import { useToast } from "@/components/ui/toast";
import { DeviceIcon } from "@/features/devices/DeviceIcon";
import { checkNatV4PortConflict } from "@/lib/api/security";
import { buildNatV4Draft, natV4PortRange } from "@/lib/domain/security";
import { useEditorSession } from "@/lib/hooks/useEditorSession";
import { cn } from "@/lib/utils";
import type {
  PortConflictCheckResponse,
  SecurityDeviceOption,
  SecurityWanLinkOption,
  StaticMapPair,
  StaticNatMappingV4Config,
  StaticNatV4Target,
} from "./security-types";
import { collapseNatV4Pairs, extractValidationIssues, filterNatV4Spans, replaceNatV4Pair } from "./security-workbench-model";
import { saveNatV4Rule } from "./useSecurityData";

const ALL_WAN_VALUE = "__all_wan__";
const MAX_RANGE_BATCH = 256;
const MAX_PREFLIGHT_PORTS = 64;

type TargetMode = "device" | "address" | "local";

interface NatV4EditorModalProps {
  open: boolean;
  original: StaticNatMappingV4Config | null;
  wanLinks: readonly SecurityWanLinkOption[];
  devices: readonly SecurityDeviceOption[];
  onOpenChange: (open: boolean) => void;
  onReload: () => Promise<void>;
}

interface NatV4FormState {
  enable: boolean;
  remark: string;
  wanLinkId: string;
  tcp: boolean;
  udp: boolean;
  targetMode: TargetMode;
  targetDeviceId: string;
  targetIpv4: string;
  pairs: StaticMapPair[];
}

function buildFormState(
  original: StaticNatMappingV4Config | null,
  devices: readonly SecurityDeviceOption[],
): NatV4FormState {
  const base = buildNatV4Draft(original ?? undefined);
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
    targetDeviceId: target?.t === "device" ? target.device_id : (devices[0]?.deviceId ?? ""),
    targetIpv4: target?.t === "address" ? target.ipv4 : "",
    pairs: [...base.mapping_pair_ports].sort((a, b) => a.wan_port - b.wan_port),
  };
}

function parsePort(raw: string): number | null {
  const trimmed = raw.trim();
  if (!/^\d{1,5}$/.test(trimmed)) return null;
  const num = Number(trimmed);
  return Number.isInteger(num) && num >= 1 && num <= 65535 ? num : null;
}

export function NatV4EditorModal({
  open,
  original,
  wanLinks,
  devices,
  onOpenChange,
  onReload,
}: NatV4EditorModalProps) {
  const { t } = useTranslation();
  const { notify } = useToast();
  const formId = useId();
  const remarkId = `${formId}-remark`;
  const ipv4Id = `${formId}-ipv4`;
  const wanPortId = `${formId}-wan-port`;
  const lanPortId = `${formId}-lan-port`;
  const rangeStartId = `${formId}-range-start`;
  const rangeEndId = `${formId}-range-end`;
  const rangeLanId = `${formId}-range-lan`;

  const isCreate = !original;
  const [snapshot, setSnapshot] = useState<StaticNatMappingV4Config | null>(original);
  const [form, setForm] = useState<NatV4FormState>(() => buildFormState(original, devices));
  const [editingWanPort, setEditingWanPort] = useState<number | null>(null);
  const [singleWanPort, setSingleWanPort] = useState("");
  const [singleLanPort, setSingleLanPort] = useState("");
  const [pairFilter, setPairFilter] = useState("");
  const [pairInputError, setPairInputError] = useState<string | null>(null);

  const [rangeOpen, setRangeOpen] = useState(false);
  const [rangeWanStart, setRangeWanStart] = useState("");
  const [rangeWanEnd, setRangeWanEnd] = useState("");
  const [rangeLanStart, setRangeLanStart] = useState("");
  const [rangeError, setRangeError] = useState<string | null>(null);

  const [fieldErrors, setFieldErrors] = useState<Partial<Record<string, string>>>({});
  const [submitError, setSubmitError] = useState<{ kind: "stale" | "conflict" | "error"; message: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [reloading, setReloading] = useState(false);

  const [preflightState, setPreflightState] = useState<{
    status: "idle" | "checking" | "clear" | "conflict" | "incomplete";
    conflicts: PortConflictCheckResponse[];
    uncheckedCount: number;
    failedCount: number;
  }>({ status: "idle", conflicts: [], uncheckedCount: 0, failedCount: 0 });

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
      setEditingWanPort(null);
      setSingleWanPort("");
      setSingleLanPort("");
      setPairFilter("");
      setPairInputError(null);
      setRangeOpen(false);
      setRangeWanStart("");
      setRangeWanEnd("");
      setRangeLanStart("");
      setRangeError(null);
      setFieldErrors({});
      setSubmitError(null);
      setSaving(false);
      setReloading(false);
      setPreflightState({ status: "idle", conflicts: [], uncheckedCount: 0, failedCount: 0 });
    }
  }, [openKey, original, devices]);

  const activeProtocols = useMemo(() => {
    const list: number[] = [];
    if (form.tcp) list.push(6);
    if (form.udp) list.push(17);
    return list;
  }, [form.tcp, form.udp]);

  const collapsedSpans = useMemo(() => collapseNatV4Pairs(form.pairs), [form.pairs]);

  const filteredSpans = useMemo(() => filterNatV4Spans(collapsedSpans, pairFilter), [collapsedSpans, pairFilter]);

  // Collect every distinct WAN port (typed draft + all configured pairs) up to the cap; track truncation honestly.
  const preflightSelection = useMemo(() => {
    const set = new Set<number>();
    const typedSingle = parsePort(singleWanPort);
    if (typedSingle) set.add(typedSingle);
    const typedStart = parsePort(rangeWanStart);
    const typedEnd = parsePort(rangeWanEnd);
    if (typedStart) set.add(typedStart);
    if (typedEnd) set.add(typedEnd);
    for (const pair of form.pairs) {
      set.add(pair.wan_port);
    }
    const all = [...set];
    return {
      ports: all.slice(0, MAX_PREFLIGHT_PORTS),
      uncheckedCount: Math.max(0, all.length - MAX_PREFLIGHT_PORTS),
    };
  }, [singleWanPort, rangeWanStart, rangeWanEnd, form.pairs]);

  useEffect(() => {
    if (!open || activeProtocols.length === 0 || preflightSelection.ports.length === 0) {
      setPreflightState({ status: "idle", conflicts: [], uncheckedCount: 0, failedCount: 0 });
      return;
    }

    const controller = new AbortController();
    setPreflightState((prev) => ({
      status: "checking",
      conflicts: prev.conflicts,
      uncheckedCount: preflightSelection.uncheckedCount,
      failedCount: 0,
    }));

    const timer = window.setTimeout(() => {
      void Promise.all(
        preflightSelection.ports.map((port) =>
          checkNatV4PortConflict(port, activeProtocols, controller.signal).catch(() => null),
        ),
      ).then((results) => {
        if (controller.signal.aborted) return;
        const conflicts = results.filter(
          (res): res is PortConflictCheckResponse => Boolean(res && res.conflict),
        );
        const failedCount = results.filter((res) => res === null).length;
        const { uncheckedCount } = preflightSelection;
        if (conflicts.length > 0) {
          setPreflightState({ status: "conflict", conflicts, uncheckedCount, failedCount });
        } else if (uncheckedCount > 0 || failedCount > 0) {
          setPreflightState({ status: "incomplete", conflicts: [], uncheckedCount, failedCount });
        } else {
          setPreflightState({ status: "clear", conflicts: [], uncheckedCount: 0, failedCount: 0 });
        }
      });
    }, 280);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [open, activeProtocols, preflightSelection]);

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
        description: link.ipv4 ?? undefined,
        icon: <Globe className="size-3.5 shrink-0 text-download" aria-hidden="true" />,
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

  const deviceOptions = useMemo(() => {
    const opts = devices.map((dev) => ({
      value: dev.deviceId,
      label: dev.name,
      meta: dev.ipv4 ?? undefined,
      searchText: [dev.name, dev.ipv4 ?? "", dev.ipv6 ?? "", dev.binding?.mac ?? ""].join(" "),
      icon: (
        <DeviceIcon
          icon={dev.binding?.icon ?? undefined}
          className={cn("size-3.5 shrink-0", !dev.online && "opacity-60")}
        />
      ),
    }));
    if (
      form.targetDeviceId &&
      !opts.some((opt) => opt.value === form.targetDeviceId)
    ) {
      opts.push({
        value: form.targetDeviceId,
        label: t("networkSecurity.common.unknownDevice", { id: form.targetDeviceId.slice(0, 8) }),
        meta: undefined,
        searchText: form.targetDeviceId,
        icon: <StatusDot tone="hint" size="sm" />,
      });
    }
    return opts;
  }, [t, devices, form.targetDeviceId]);

  const targetModeOptions = useMemo<SegmentedOption<TargetMode>[]>(
    () => [
      { value: "device", label: t("networkSecurity.editor.targetTypes.device") },
      { value: "address", label: t("networkSecurity.editor.targetTypes.address") },
      { value: "local", label: t("networkSecurity.editor.targetTypes.local") },
    ],
    [t],
  );

  const rangePreview = useMemo(() => {
    const start = parsePort(rangeWanStart);
    const end = parsePort(rangeWanEnd);
    if (!start || !end || start > end) return null;
    const count = end - start + 1;
    if (count > MAX_RANGE_BATCH) return { error: "too_large" as const, count };
    const lanStart = rangeLanStart.trim() === "" ? start : parsePort(rangeLanStart);
    if (!lanStart || lanStart + end - start > 65535) return null;
    const wanRange = start === end ? `${start}` : `${start}-${end}`;
    const lanEnd = lanStart + end - start;
    const lanRange = lanStart === lanEnd ? `${lanStart}` : `${lanStart}-${lanEnd}`;
    return {
      error: null,
      count,
      start,
      end,
      lanStart,
      preview: wanRange === lanRange ? wanRange : `${wanRange} -> ${lanRange}`,
    };
  }, [rangeWanStart, rangeWanEnd, rangeLanStart]);

  const clearSinglePair = () => {
    setEditingWanPort(null);
    setSingleWanPort("");
    setSingleLanPort("");
    setPairInputError(null);
  };

  const handleAddSinglePair = () => {
    const wan = parsePort(singleWanPort);
    const lan = singleLanPort.trim() === "" ? wan : parsePort(singleLanPort);
    if (!wan || !lan) {
      setPairInputError(t("networkSecurity.editor.validation.portInvalid"));
      return;
    }
    const pairs = replaceNatV4Pair(form.pairs, editingWanPort, { wan_port: wan, lan_port: lan });
    if (!pairs) {
      setPairInputError(t("networkSecurity.editor.validation.duplicateWanPort", { port: wan }));
      return;
    }
    setForm((prev) => ({ ...prev, pairs }));
    clearSinglePair();
    setFieldErrors((prev) => ({ ...prev, pairs: undefined }));
  };

  const handleAddPortRange = () => {
    setRangeError(null);
    const start = parsePort(rangeWanStart);
    const end = parsePort(rangeWanEnd);
    const lanStart = rangeLanStart.trim() === "" ? start : parsePort(rangeLanStart);
    if (!start || !end || !lanStart || start > end) {
      setRangeError(t("networkSecurity.editor.validation.rangeInvalid"));
      return;
    }
    if (end - start + 1 > MAX_RANGE_BATCH) {
      setRangeError(t("networkSecurity.editor.validation.rangeTooLarge"));
      return;
    }
    let generated: StaticMapPair[];
    try {
      generated = natV4PortRange(start, end, lanStart);
    } catch {
      setRangeError(t("networkSecurity.editor.validation.rangeInvalid"));
      return;
    }
    const existingWan = new Set(form.pairs.map((p) => p.wan_port));
    const dup = generated.find((p) => existingWan.has(p.wan_port));
    if (dup) {
      setRangeError(t("networkSecurity.editor.validation.duplicateWanPort", { port: dup.wan_port }));
      return;
    }
    setForm((prev) => ({
      ...prev,
      pairs: [...prev.pairs, ...generated].sort((a, b) => a.wan_port - b.wan_port),
    }));
    setRangeWanStart("");
    setRangeWanEnd("");
    setRangeLanStart("");
    setFieldErrors((prev) => ({ ...prev, pairs: undefined }));
  };

  const handleRemoveSpan = (wanStart: number, wanEnd: number) => {
    if (editingWanPort !== null && editingWanPort >= wanStart && editingWanPort <= wanEnd) clearSinglePair();
    setForm((prev) => ({
      ...prev,
      pairs: prev.pairs.filter((p) => p.wan_port < wanStart || p.wan_port > wanEnd),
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
    if (editingWanPort !== null || [singleWanPort, singleLanPort].some((value) => value.trim())) {
      setPairInputError(t("networkSecurity.editor.validation.pendingPair"));
      document.getElementById(wanPortId)?.focus();
      return;
    }
    if ([rangeWanStart, rangeWanEnd, rangeLanStart].some((value) => value.trim())) {
      setRangeOpen(true);
      setRangeError(t("networkSecurity.editor.validation.pendingRange"));
      return;
    }
    const nextErrors: Partial<Record<string, string>> = {};

    if (activeProtocols.length === 0) {
      nextErrors.protocols = t("networkSecurity.editor.validation.protocols");
    }

    let lanTarget: StaticNatV4Target | null = null;
    if (form.targetMode === "local") {
      lanTarget = { t: "local" };
    } else if (form.targetMode === "device") {
      if (form.targetDeviceId) {
        lanTarget = { t: "device", device_id: form.targetDeviceId };
      } else if (form.enable) {
        nextErrors.target = t("networkSecurity.editor.validation.target");
      }
    } else {
      const ip = form.targetIpv4.trim();
      if (ip) {
        lanTarget = { t: "address", ipv4: ip };
      } else if (form.enable) {
        nextErrors.ipv4 = t("networkSecurity.editor.validation.ipv4");
      }
    }

    if (form.enable && form.pairs.length === 0) {
      nextErrors.pairs = t("networkSecurity.editor.validation.pairsEmpty");
    }

    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      return;
    }

    const draft: StaticNatMappingV4Config = {
      enable: form.enable,
      remark: form.remark.trim(),
      wan_link_id: form.wanLinkId === ALL_WAN_VALUE ? null : form.wanLinkId,
      l4_protocols: activeProtocols,
      lan_target: lanTarget,
      mapping_pair_ports: form.pairs,
    };

    const callSession = sessionRef.current;
    setSaving(true);
    try {
      const result = await saveNatV4Rule(snapshot, draft);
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
            mapped.pairs = routerMessage || t("networkSecurity.editor.validation.portInvalid");
            continue;
          }
          if (issue.startsWith("lan_target.ipv4")) mapped.ipv4 = t("networkSecurity.editor.validation.ipv4");
          else if (issue.startsWith("lan_target")) mapped.target = t("networkSecurity.editor.validation.target");
          else if (issue.startsWith("mapping_pair_ports")) mapped.pairs = t("networkSecurity.editor.validation.pairsEmpty");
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
        data-action="save-nat4"
        disabled={saving}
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
      title={t(isCreate ? "networkSecurity.editor.createNat4Title" : "networkSecurity.editor.editNat4Title")}
      description={t("networkSecurity.editor.nat4Desc")}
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
            placeholder={t("networkSecurity.editor.remarkPlaceholderNat4")}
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

        {/* Target Selector */}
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
                setFieldErrors((prev) => ({ ...prev, target: undefined, ipv4: undefined }));
              }}
            />
          </div>

          {form.targetMode === "device" ? (
            <div className="space-y-1.5">
              <span className="block text-xs font-medium text-muted">
                {t("networkSecurity.editor.selectDeviceLabel")}
              </span>
              {deviceOptions.length > 0 ? (
                <SelectMenu
                  variant="field"
                  searchable
                  label={t("networkSecurity.editor.selectDeviceLabel")}
                  value={form.targetDeviceId}
                  options={deviceOptions}
                  triggerLabel={
                    deviceOptions.find((d) => d.value === form.targetDeviceId)?.label ??
                    t("networkSecurity.editor.selectDevicePlaceholder")
                  }
                  onChange={(next) => {
                    setForm((prev) => ({ ...prev, targetDeviceId: next }));
                    setFieldErrors((prev) => ({ ...prev, target: undefined }));
                  }}
                />
              ) : (
                <p className="text-xs text-muted">{t("networkSecurity.editor.noDevicesHint")}</p>
              )}
              {fieldErrors.target ? <FormError>{fieldErrors.target}</FormError> : null}
            </div>
          ) : form.targetMode === "address" ? (
            <FormField
              htmlFor={ipv4Id}
              label={t("networkSecurity.editor.ipv4AddressLabel")}
              error={fieldErrors.ipv4 ?? fieldErrors.target}
            >
              <Input
                id={ipv4Id}
                value={form.targetIpv4}
                placeholder={t("networkSecurity.editor.ipv4AddressPlaceholder")}
                aria-invalid={Boolean(fieldErrors.ipv4 || fieldErrors.target)}
                onChange={(e) => {
                  setForm((prev) => ({ ...prev, targetIpv4: e.target.value }));
                  setFieldErrors((prev) => ({ ...prev, ipv4: undefined, target: undefined }));
                }}
              />
            </FormField>
          ) : (
            <p className="text-xs text-muted">{t("networkSecurity.editor.localTargetHintV4")}</p>
          )}
        </div>

        {/* Port Pairs & Port Range Builder */}
        <div className="space-y-3 border-t border-hairline pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-1 text-[13px] font-medium text-ink">
              <span>{t("networkSecurity.editor.portsSectionLabel")}</span>
              <GuideHoverCard
                topic="staticNatExposure"
                facts={[
                  { label: t("networkSecurity.editor.portsSectionLabel"), value: form.pairs.length },
                  ...(preflightState.status === "conflict"
                    ? [{ label: t("networkSecurity.editor.preflight.badge"), value: preflightState.conflicts.length }]
                    : []),
                ]}
                triggerSlot="field-hint"
              />
            </span>
            <button
              type="button"
              data-action="toggle-range-builder"
              onClick={() => setRangeOpen((prev) => !prev)}
              className="inline-flex cursor-pointer items-center gap-1 rounded-badge px-1.5 py-0.5 text-xs font-medium text-accent transition-colors hover:bg-accent-soft focus-visible:outline-2 focus-visible:outline-accent"
            >
              {rangeOpen ? <ChevronUp className="size-3.5" aria-hidden="true" /> : <ChevronDown className="size-3.5" aria-hidden="true" />}
              <span>{t("networkSecurity.editor.rangeBuilderTitle")}</span>
            </button>
          </div>

          {/* Single Port Pair Input */}
          <div className="grid grid-cols-1 items-start gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
            <FormField htmlFor={wanPortId} label={t("networkSecurity.editor.wanPortLabel")}>
              <Input
                id={wanPortId}
                inputMode="numeric"
                value={singleWanPort}
                aria-invalid={Boolean(pairInputError)}
                aria-describedby={pairInputError ? `${wanPortId}-error` : undefined}
                placeholder="443"
                onChange={(e) => {
                  setSingleWanPort(e.target.value);
                  setPairInputError(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    handleAddSinglePair();
                  }
                }}
              />
            </FormField>
            <FormField htmlFor={lanPortId} label={t("networkSecurity.editor.lanPortLabel")}>
              <Input
                id={lanPortId}
                inputMode="numeric"
                value={singleLanPort}
                placeholder={t("networkSecurity.editor.lanPortPlaceholder")}
                onChange={(e) => {
                  setSingleLanPort(e.target.value);
                  setPairInputError(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    handleAddSinglePair();
                  }
                }}
              />
            </FormField>
            <div className="flex flex-wrap gap-2 sm:mt-6">
              {editingWanPort !== null ? (
                <Button type="button" variant="ghost" size="md" onClick={clearSinglePair}>
                  {t("forms.cancel")}
                </Button>
              ) : null}
              <Button
                type="button"
                variant="secondary"
                size="md"
                data-action="add-v4-pair"
                onClick={handleAddSinglePair}
              >
                {editingWanPort === null ? <Plus className="size-3.5" aria-hidden="true" /> : null}
                <span>{t(editingWanPort === null ? "networkSecurity.editor.addPair" : "networkSecurity.editor.updatePair")}</span>
              </Button>
            </div>
          </div>
          {pairInputError ? <FormError id={`${wanPortId}-error`}>{pairInputError}</FormError> : null}

          {/* Port Range Builder powered by natV4PortRange */}
          {rangeOpen ? (
            <div className="space-y-2.5 border-t border-hairline pt-2.5">
              <div className="grid grid-cols-1 items-start gap-2 sm:grid-cols-3">
                <FormField htmlFor={rangeStartId} label={t("networkSecurity.editor.rangeWanStart")}>
                  <Input
                    id={rangeStartId}
                    inputMode="numeric"
                    value={rangeWanStart}
                    placeholder="25565"
                    onChange={(e) => {
                      setRangeWanStart(e.target.value);
                      setRangeError(null);
                    }}
                  />
                </FormField>
                <FormField htmlFor={rangeEndId} label={t("networkSecurity.editor.rangeWanEnd")}>
                  <Input
                    id={rangeEndId}
                    inputMode="numeric"
                    value={rangeWanEnd}
                    placeholder="25575"
                    onChange={(e) => {
                      setRangeWanEnd(e.target.value);
                      setRangeError(null);
                    }}
                  />
                </FormField>
                <FormField htmlFor={rangeLanId} label={t("networkSecurity.editor.rangeLanStart")}>
                  <Input
                    id={rangeLanId}
                    inputMode="numeric"
                    value={rangeLanStart}
                    placeholder={t("networkSecurity.editor.lanPortPlaceholder")}
                    onChange={(e) => {
                      setRangeLanStart(e.target.value);
                      setRangeError(null);
                    }}
                  />
                </FormField>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono text-xs text-muted">
                  {rangePreview && !rangePreview.error
                    ? t("networkSecurity.editor.rangePreview", {
                        count: rangePreview.count,
                        preview: rangePreview.preview,
                      })
                    : rangePreview?.error === "too_large"
                      ? t("networkSecurity.editor.validation.rangeTooLarge")
                      : null}
                </span>
                <Button
                  type="button"
                  variant="secondary"
                  size="xs"
                  data-action="add-v4-range"
                  onClick={handleAddPortRange}
                >
                  <Plus className="size-3.5" aria-hidden="true" />
                  <span>{t("networkSecurity.editor.rangeAdd")}</span>
                </Button>
              </div>
              {rangeError ? <FormError>{rangeError}</FormError> : null}
            </div>
          ) : null}

          {/* Configured Port Spans */}
          {form.pairs.length > 0 || pairFilter.trim() ? (
            <div className="space-y-2 border-t border-hairline/70 pt-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
                <span className="tabular-nums">
                  {t("networkSecurity.editor.configuredPairsCount", { count: form.pairs.length })}
                </span>
                <div className="flex items-center gap-2">
                  {collapsedSpans.length > 6 || pairFilter.trim() ? (
                    <Input
                      type="search"
                      value={pairFilter}
                      onChange={(e) => setPairFilter(e.target.value)}
                      onKeyDown={(e) => { if (e.key === "Enter") e.preventDefault(); }}
                      placeholder={t("networkSecurity.editor.filterPortsPlaceholder")}
                      aria-label={t("networkSecurity.editor.filterPortsPlaceholder")}
                      className="w-32 max-w-full"
                    />
                  ) : null}
                  <button
                    type="button"
                    onClick={() => {
                      setForm((prev) => ({ ...prev, pairs: [] }));
                      setPairFilter("");
                      clearSinglePair();
                    }}
                    className="cursor-pointer text-xs text-muted hover:text-danger"
                  >
                    {t("networkSecurity.editor.clearAllPairs")}
                  </button>
                </div>
              </div>
              {pairFilter.trim() ? (
                <p role="status" className="text-xs text-muted">
                  {t("networkSecurity.editor.matchingSpans", { count: filteredSpans.length })}
                </p>
              ) : null}
              <div className="flex flex-wrap gap-1.5">
                {filteredSpans.map((span) => (
                  <span
                    key={`${span.wanStart}-${span.wanEnd}-${span.lanStart}`}
                    className={cn(
                      "inline-flex items-center gap-1 rounded-badge border px-2 py-0.5 font-mono text-xs tabular-nums",
                      span.translated
                        ? "border-accent/30 bg-accent-soft/60 text-accent"
                        : "border-hairline bg-surface text-ink",
                    )}
                  >
                    {span.count === 1 ? (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingWanPort(span.wanStart);
                          setSingleWanPort(String(span.wanStart));
                          setSingleLanPort(String(span.lanStart));
                          setPairInputError(null);
                          document.getElementById(wanPortId)?.focus({ preventScroll: true });
                        }}
                        aria-pressed={editingWanPort === span.wanStart}
                        className="cursor-pointer hover:underline focus-visible:outline-2 focus-visible:outline-accent"
                      >
                        {span.pairLabel}
                      </button>
                    ) : (
                      <span>{span.pairLabel}</span>
                    )}
                    <button
                      type="button"
                      aria-label={t("networkSecurity.editor.removeSpan", { label: span.pairLabel })}
                      onClick={() => handleRemoveSpan(span.wanStart, span.wanEnd)}
                      className="grid size-4 cursor-pointer place-items-center rounded-sm text-muted hover:bg-surface-subtle hover:text-ink"
                    >
                      <X className="size-3" aria-hidden="true" />
                    </button>
                  </span>
                ))}
              </div>
            </div>
          ) : null}

          {fieldErrors.pairs ? <FormError>{fieldErrors.pairs}</FormError> : null}

          {/* Live Advisory Dynamic NAT Conflict Preflight */}
          <div
            data-slot="nat4-conflict-preflight"
            className={cn(
              "rounded-control border px-3 py-2 text-xs",
              preflightState.status === "conflict"
                ? "border-warn/40 bg-warn-soft text-warn"
                : "border-hairline bg-surface text-muted",
            )}
          >
            <div className="flex items-center gap-1.5 font-medium">
              {preflightState.status === "checking" ? (
                <Loader2 className="size-3.5 shrink-0 motion-safe:animate-spin text-accent" aria-hidden="true" />
              ) : preflightState.status === "conflict" ? (
                <AlertTriangle className="size-3.5 shrink-0 text-warn" aria-hidden="true" />
              ) : preflightState.status === "clear" ? (
                <CheckCircle2 className="size-3.5 shrink-0 text-healthy" aria-hidden="true" />
              ) : (
                <ShieldAlert className="size-3.5 shrink-0 text-hint" aria-hidden="true" />
              )}
              <span>{t("networkSecurity.editor.preflight.badge")}</span>
            </div>

            {preflightState.status === "checking" ? (
              <p className="mt-1 text-muted">{t("networkSecurity.editor.preflight.checking")}</p>
            ) : preflightState.status === "conflict" ? (
              <div className="mt-1.5 space-y-1">
                {preflightState.conflicts.map((conflict, idx) => (
                  <div key={`${conflict.port ?? idx}-${conflict.protocol ?? 0}`} className="space-y-0.5">
                    <p className="font-medium text-ink">
                      {t("networkSecurity.editor.preflight.conflictTitle", {
                        port: conflict.port ?? 0,
                        protocol:
                          conflict.protocol === 6
                            ? t("networkSecurity.common.tcp")
                            : conflict.protocol === 17
                              ? t("networkSecurity.common.udp")
                              : String(conflict.protocol ?? ""),
                      })}
                    </p>
                    <p className="text-muted">
                      {t("networkSecurity.editor.preflight.conflictDetail", {
                        iface: conflict.iface_name ?? t("networkSecurity.common.allWan"),
                        start: conflict.start ?? 0,
                        end: conflict.end ?? 0,
                      })}
                    </p>
                  </div>
                ))}
                {preflightState.uncheckedCount > 0 || preflightState.failedCount > 0 ? (
                  <p className="text-warn">
                    {t("networkSecurity.editor.preflight.incomplete", {
                      count: preflightState.uncheckedCount + preflightState.failedCount,
                    })}
                  </p>
                ) : null}
              </div>
            ) : preflightState.status === "incomplete" ? (
              <p className="mt-1 text-warn">
                {t("networkSecurity.editor.preflight.incomplete", {
                  count: preflightState.uncheckedCount + preflightState.failedCount,
                })}
              </p>
            ) : preflightState.status === "clear" ? (
              <p className="mt-1 text-muted">{t("networkSecurity.editor.preflight.clear")}</p>
            ) : (
              <p className="mt-1 text-hint">{t("networkSecurity.editor.preflight.advisoryNote")}</p>
            )}
          </div>
        </div>
      </form>
    </ModalDialog>
  );
}
