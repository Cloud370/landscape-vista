import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from "react";
import { AlertTriangle, Info, RefreshCw, Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { SwitchRow } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { FlowPage } from "./FlowStack";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { FormField, Input } from "@/components/ui/input";
import { SegmentedControl, type SegmentedOption } from "@/components/ui/segmented-control";
import { useEditorSession } from "@/lib/hooks/useEditorSession";
import { useToast } from "@/components/ui/toast";
import { formatNumber } from "@/lib/utils";
import {
  extractValidationIssues,
  type CrossbarExitItem,
  type DiffservModeKind,
  type WanShaperConfig,
} from "./flows-workbench-model";
import { deleteWanShaper, saveWanShaperConfig } from "./useFlowsData";

interface CakeShaperModalProps {
  references: ReadonlyMap<number, string>;
  open: boolean;
  exit: CrossbarExitItem | null;
  onOpenChange: (open: boolean) => void;
  onReload: () => Promise<void>;
}

interface ShaperDraft {
  enable: boolean;
  egressMbps: string;
  diffserv: DiffservModeKind;
  overhead: string;
  mpu: string;
  ackFilter: boolean;
  wash: boolean;
}

const MBPS_PRESETS = [30, 50, 100, 200, 500, 1000] as const;

function buildInitialDraft(shaper: WanShaperConfig | null): ShaperDraft {
  if (shaper) {
    const mbps = shaper.egress_kbps ? Number((shaper.egress_kbps / 1000).toFixed(3)) : 0;
    return {
      enable: Boolean(shaper.enable),
      egressMbps: mbps > 0 ? String(mbps) : "50",
      diffserv: shaper.diffserv ?? "diffserv4",
      overhead: shaper.overhead !== null && shaper.overhead !== undefined ? String(shaper.overhead) : "",
      mpu: shaper.mpu !== null && shaper.mpu !== undefined ? String(shaper.mpu) : "",
      ackFilter: Boolean(shaper.ack_filter),
      wash: Boolean(shaper.wash),
    };
  }
  return {
    enable: true,
    egressMbps: "50",
    diffserv: "diffserv4",
    overhead: "",
    mpu: "",
    ackFilter: true,
    wash: false,
  };
}

export function CakeShaperModal({
  open,
  references,
  exit,
  onOpenChange,
  onReload,
}: CakeShaperModalProps) {
  const { t } = useTranslation();
  const { notify } = useToast();
  const formId = useId();
  const shaper = exit?.shaper ?? null;
  const openKey = open ? exit?.id ?? null : null;
  const sessionRef = useEditorSession(openKey);
  const initialized = useRef<string | null>(null);

  const [snapshot, setSnapshot] = useState<WanShaperConfig | null>(shaper);
  const isEdit = Boolean(snapshot?.id);
  const [draft, setDraft] = useState<ShaperDraft>(() => buildInitialDraft(shaper));
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<string, string>>>({});
  const [submitError, setSubmitError] = useState<{ kind: "stale" | "error"; message: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [reloading, setReloading] = useState(false);

  useEffect(() => {
    if (initialized.current === openKey) return;
    initialized.current = openKey;
    if (!openKey || !exit) return;
    setSnapshot(exit.shaper);
    setDraft(buildInitialDraft(exit.shaper));
    setFieldErrors({});
    setSubmitError(null);
    setSaving(false);
    setDeleting(false);
    setReloading(false);
  }, [openKey, exit]);

  const diffservOptions = useMemo<SegmentedOption<DiffservModeKind>[]>(
    () => [
      { value: "diffserv4", label: t("networkFlows.shaperModal.diffserv4") },
      { value: "best_effort", label: t("networkFlows.shaperModal.diffservBestEffort") },
    ],
    [t],
  );

  const computedKbps = useMemo(() => {
    const val = Number(draft.egressMbps.trim());
    if (!Number.isFinite(val) || val < 0) return null;
    return Math.round(val * 1000);
  }, [draft.egressMbps]);

  if (!exit) return null;

  const sharedFlowsText = exit.sharedFlowIds.map((id) => references.get(id) ?? `#${id}`).join(", ");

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

  const handleDelete = async () => {
    if (!snapshot?.id || deleting || saving) return;
    const session = sessionRef.current;
    setDeleting(true);
    const result = await deleteWanShaper(snapshot.id);
    if (sessionRef.current !== session) return;
    setDeleting(false);
    if (result.kind === "success") {
      notify(t("networkFlows.shaperModal.deletedToast", { name: exit.label }), "success");
      onOpenChange(false);
      return;
    }
    setSubmitError({
      kind: result.kind === "stale" ? "stale" : "error",
      message: t(result.kind === "stale" ? "networkFlows.errors.stale" : "networkFlows.errors.saveFailed"),
    });
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (saving || deleting || reloading) return;
    const errors: Partial<Record<string, string>> = {};

    const mbpsNum = Number(draft.egressMbps.trim());
    const egressKbps = Number.isFinite(mbpsNum) && mbpsNum >= 0 ? Math.round(mbpsNum * 1000) : -1;
    if (draft.enable && (egressKbps <= 0 || egressKbps > 10_000_000)) {
      errors.egressMbps = t("networkFlows.errors.invalidEgressRate");
    } else if (!draft.enable && (egressKbps < 0 || egressKbps > 10_000_000)) {
      errors.egressMbps = t("networkFlows.errors.invalidEgressRate");
    }

    let overhead: number | null = null;
    if (draft.overhead.trim() !== "") {
      const parsed = Number(draft.overhead.trim());
      if (!Number.isInteger(parsed) || parsed < -64 || parsed > 256) {
        errors.overhead = t("networkFlows.errors.invalidOverhead");
      } else {
        overhead = parsed;
      }
    }

    let mpu: number | null = null;
    if (draft.mpu.trim() !== "") {
      const parsed = Number(draft.mpu.trim());
      if (!Number.isInteger(parsed) || parsed < 0 || parsed > 256) {
        errors.mpu = t("networkFlows.errors.invalidMpu");
      } else {
        mpu = parsed;
      }
    }

    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      setSubmitError(null);
      return;
    }

    const payload: WanShaperConfig = {
      ...(snapshot ?? {}),
      link_id: exit.id,
      enable: draft.enable,
      egress_kbps: egressKbps,
      diffserv: draft.diffserv,
      overhead,
      mpu,
      ack_filter: draft.ackFilter,
      wash: draft.wash,
    };

    const session = sessionRef.current;
    setSaving(true);
    setFieldErrors({});
    setSubmitError(null);
    const result = await saveWanShaperConfig(snapshot, payload);
    if (sessionRef.current !== session) return;
    setSaving(false);

    if (result.kind === "success") {
      notify(
        t(isEdit ? "networkFlows.shaperModal.savedToast" : "networkFlows.shaperModal.createdToast", {
          name: exit.label,
        }),
        "success",
      );
      onOpenChange(false);
      return;
    }

    if (result.kind === "validation") {
      const nextErrors: Partial<Record<string, string>> = {};
      for (const issue of extractValidationIssues(result.error)) {
        if (issue.includes("egress_kbps")) nextErrors.egressMbps = t("networkFlows.errors.invalidEgressRate");
        else if (issue.includes("overhead")) nextErrors.overhead = t("networkFlows.errors.invalidOverhead");
        else if (issue.includes("mpu")) nextErrors.mpu = t("networkFlows.errors.invalidMpu");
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
    <FlowPage
      title={t("networkFlows.shaperModal.title", { name: exit.label })}
      description={t("networkFlows.shaperModal.desc")}
      footer={
        <>
          <Button type="button" variant="secondary" className="mr-auto" size="sm" onClick={() => onOpenChange(false)}>
            {t("forms.cancel")}
          </Button>
          {isEdit ? (
            <ConfirmDialog
              trigger={
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={deleting || saving}
                >
                  <Trash2 className="size-3.5" strokeWidth={1.8} aria-hidden="true" />
                  <span>{t("networkFlows.shaperModal.delete")}</span>
                </Button>
              }
              title={t("networkFlows.shaperModal.deleteTitle")}
              description={t("networkFlows.shaperModal.deleteDesc", { name: exit.label })}
              confirmLabel={t("networkFlows.shaperModal.deleteConfirm")}
              onConfirm={handleDelete}
            />
          ) : null}
          <Button type="submit" form={formId} variant="primary" size="sm" disabled={saving || deleting}>
            {t(
              saving
                ? "networkFlows.shaperModal.saving"
                : isEdit
                  ? "networkFlows.shaperModal.save"
                  : "networkFlows.shaperModal.create",
            )}
          </Button>
        </>
      }
    >
      <form id={formId} noValidate onSubmit={handleSubmit} className="space-y-4">
        {/* Honest Egress-Only + Shared Blast Radius Banners */}
        <div className="space-y-2">
          <div className="flex items-start gap-2 rounded-control border border-hairline bg-surface-subtle/60 px-3 py-2 text-xs text-muted">
            <Info className="mt-0.5 size-3.5 shrink-0 text-accent" strokeWidth={1.85} aria-hidden="true" />
            <span>{t("networkFlows.shaperModal.egressOnlyBanner")}</span>
          </div>

          <div
            className={
              exit.sharedFlowCount > 0
                ? "flex items-start gap-2 rounded-control border border-warn/30 bg-warn-soft/50 px-3 py-2 text-xs text-ink"
                : "flex items-start gap-2 rounded-control border border-hairline bg-surface-subtle/40 px-3 py-2 text-xs text-muted"
            }
          >
            <AlertTriangle
              className="mt-0.5 size-3.5 shrink-0 text-warn"
              strokeWidth={1.85}
              aria-hidden="true"
            />
            <span>
              {exit.sharedFlowCount > 0
                ? t("networkFlows.shaperModal.blastRadiusBanner", {
                    count: exit.sharedFlowCount,
                    flows: sharedFlowsText,
                  })
                : t("networkFlows.shaperModal.blastRadiusNone")}
            </span>
          </div>
        </div>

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

        {/* Enable toggle */}
        <SwitchRow
          label={t("networkFlows.shaperModal.enable")}
          checked={draft.enable}
          onChange={(enable) => setDraft((prev) => ({ ...prev, enable }))}
        />

        {/* Egress Bandwidth in Mbps + Live kbps Preview + Quick Presets */}
        <FormField
          htmlFor={`${formId}-egress`}
          label={t("networkFlows.shaperModal.bandwidthMbps")}
          guideTopic="cakeEgressShaper"
          error={fieldErrors.egressMbps}
        >
          <Input autoCapitalize="none" autoCorrect="off"
            id={`${formId}-egress`}
            type="number"
            min={0}
            max={10000}
            step="any"
            value={draft.egressMbps}
            placeholder={t("networkFlows.shaperModal.bandwidthPlaceholder")}
            aria-invalid={Boolean(fieldErrors.egressMbps)}
                aria-describedby={fieldErrors.egressMbps ? `${formId}-egress-error` : undefined}
            onChange={(e) => setDraft((prev) => ({ ...prev, egressMbps: e.target.value }))}
          />
          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
            <span className="font-mono text-[0.6875rem] text-muted tabular-nums">
              {t("networkFlows.shaperModal.bandwidthKbpsPreview", {
                kbps: formatNumber(computedKbps),
              })}
            </span>
            <div className="flex flex-wrap items-center gap-1">
              {MBPS_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setDraft((prev) => ({ ...prev, egressMbps: String(preset) }))}
                  className="cursor-pointer rounded-badge border border-hairline bg-surface-subtle px-1.5 py-0.5 font-mono text-[0.6875rem] text-muted hover:border-accent/40 hover:text-accent"
                >
                  {`${preset}M`}
                </button>
              ))}
            </div>
          </div>
        </FormField>

        {/* Diffserv Mode */}
        <div className="space-y-1.5">
          <div className="text-[13px] font-medium text-ink">
            <GuideHoverCard
              topic="cakeEgressShaper"
              facts={[
                { label: t("networkFlows.shaperModal.bandwidthMbps"), value: computedKbps !== null ? `${formatNumber(computedKbps)} kbps` : "--" },
                { label: t("networkFlows.shaperModal.diffserv"), value: diffservOptions.find((o) => o.value === draft.diffserv)?.label ?? draft.diffserv },
                ...(exit.sharedFlowCount > 0 ? [{ label: t("networkFlows.lanes.sectionTitle"), value: exit.sharedFlowCount }] : []),
              ]}
              triggerSlot="field-hint"
            >
              {t("networkFlows.shaperModal.diffserv")}
            </GuideHoverCard>
          </div>
          <SegmentedControl
            variant="field"
            ariaLabel={t("networkFlows.shaperModal.diffserv")}
            options={diffservOptions}
            value={draft.diffserv}
            onChange={(diffserv) => setDraft((prev) => ({ ...prev, diffserv }))}
          />
          <p className="text-[0.6875rem] text-muted">{t("networkFlows.shaperModal.diffservHint")}</p>
        </div>

        {/* Encapsulation compensation & flags */}
        <div className="space-y-3 border-t border-hairline pt-3">
          <span className="block text-xs font-semibold text-ink">
            {t("networkFlows.shaperModal.advancedTitle")}
          </span>

          <div className="grid grid-cols-1 items-start gap-3 sm:grid-cols-2">
            <FormField
              htmlFor={`${formId}-overhead`}
              label={t("networkFlows.shaperModal.overhead")}
              guideTopic="cakeEgressShaper"
              error={fieldErrors.overhead}
            >
              <Input autoCapitalize="none" autoCorrect="off"
                id={`${formId}-overhead`}
                type="number"
                min={-64}
                max={256}
                value={draft.overhead}
                placeholder={t("networkFlows.shaperModal.overheadPlaceholder")}
                aria-invalid={Boolean(fieldErrors.overhead)}
                aria-describedby={fieldErrors.overhead ? `${formId}-overhead-error` : undefined}
                onChange={(e) => setDraft((prev) => ({ ...prev, overhead: e.target.value }))}
              />
            </FormField>

            <FormField
              htmlFor={`${formId}-mpu`}
              label={t("networkFlows.shaperModal.mpu")}
              error={fieldErrors.mpu}
            >
              <Input autoCapitalize="none" autoCorrect="off"
                id={`${formId}-mpu`}
                type="number"
                min={0}
                max={256}
                value={draft.mpu}
                placeholder={t("networkFlows.shaperModal.mpuPlaceholder")}
                aria-invalid={Boolean(fieldErrors.mpu)}
                aria-describedby={fieldErrors.mpu ? `${formId}-mpu-error` : undefined}
                onChange={(e) => setDraft((prev) => ({ ...prev, mpu: e.target.value }))}
              />
            </FormField>
          </div>

          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-ink">
            <SwitchRow
              label={t("networkFlows.shaperModal.ackFilter")}
              checked={draft.ackFilter}
              onChange={(ackFilter) => setDraft((prev) => ({ ...prev, ackFilter }))}
            />

            <SwitchRow
              label={t("networkFlows.shaperModal.wash")}
              checked={draft.wash}
              onChange={(wash) => setDraft((prev) => ({ ...prev, wash }))}
            />
          </div>
        </div>
      </form>
    </FlowPage>
  );
}
