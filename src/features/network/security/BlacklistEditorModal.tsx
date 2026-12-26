import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from "react";
import { Plus, RefreshCw, ShieldBan, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { SwitchRow } from "@/components/ui/switch";
import { ModalDialog } from "@/components/ui/dialog";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { FormError, FormField, Input } from "@/components/ui/input";
import { GeoSourceFields } from "@/features/network/dns/PolicyCatalogField";
import { useToast } from "@/components/ui/toast";
import { clearUnsupportedGeoIpSources, hasUnsupportedGeoIpSources } from "@/lib/domain/policy";
import { buildBlacklistDraft } from "@/lib/domain/security";
import { useEditorSession } from "@/lib/hooks/useEditorSession";
import { cn } from "@/lib/utils";
import type {
  FirewallBlacklistConfig,
  FirewallBlacklistSource,
} from "./security-types";
import { extractValidationIssues, parseCidrInput, parseGeoKeyInput } from "./security-workbench-model";
import { saveBlacklistRule } from "./useSecurityData";

interface BlacklistEditorModalProps {
  open: boolean;
  original: FirewallBlacklistConfig | null;
  onOpenChange: (open: boolean) => void;
  onReload: () => Promise<void>;
}

interface BlacklistFormState {
  enable: boolean;
  remark: string;
  source: FirewallBlacklistSource[];
}

function buildFormState(original: FirewallBlacklistConfig | null): BlacklistFormState {
  const base = buildBlacklistDraft(original ?? undefined);
  return {
    enable: original ? base.enable : true,
    remark: base.remark ?? "",
    source: [...base.source],
  };
}

export function BlacklistEditorModal({
  open,
  original,
  onOpenChange,
  onReload,
}: BlacklistEditorModalProps) {
  const { t } = useTranslation();
  const { notify } = useToast();
  const formId = useId();
  const remarkId = `${formId}-remark`;
  const cidrId = `${formId}-cidr`;
  const geoId = `${formId}-geo`;

  const isCreate = !original;
  const [snapshot, setSnapshot] = useState<FirewallBlacklistConfig | null>(original);
  const [form, setForm] = useState<BlacklistFormState>(() => buildFormState(original));
  const [cidrInput, setCidrInput] = useState("");
  const [cidrError, setCidrError] = useState<string | null>(null);
  const [geoName, setGeoName] = useState("");
  const [geoKey, setGeoKey] = useState("");
  const [geoError, setGeoError] = useState<string | null>(null);

  const [submitError, setSubmitError] = useState<{ kind: "stale" | "conflict" | "error"; message: string } | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);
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
      setForm(buildFormState(original));
      setCidrInput("");
      setCidrError(null);
      setGeoName("");
      setGeoKey("");
      setGeoError(null);
      setSubmitError(null);
      setValidationError(null);
      setSaving(false);
      setReloading(false);
    }
  }, [openKey, original]);

  const cidrEntries = useMemo(
    () => form.source.filter((item): item is Extract<FirewallBlacklistSource, { t: "config" }> => item.t === "config"),
    [form.source],
  );

  const geoEntries = useMemo(
    () => form.source.filter((item): item is Extract<FirewallBlacklistSource, { t: "geo_key" }> => item.t === "geo_key"),
    [form.source],
  );

  const hasUnsupportedGeo = hasUnsupportedGeoIpSources(form.source);
  const clearUnsupportedGeo = () => setForm((prev) => ({
    ...prev,
    source: clearUnsupportedGeoIpSources(prev.source),
  }));

  const handleAddCidr = () => {
    setCidrError(null);
    const parsed = parseCidrInput(cidrInput);
    if (!parsed) {
      setCidrError(t("networkSecurity.editor.validation.cidrInvalid"));
      return;
    }
    const exists = cidrEntries.some(
      (item) => item.ip.toLowerCase() === parsed.ip.toLowerCase() && item.prefix === parsed.prefix,
    );
    if (exists) {
      setCidrError(t("networkSecurity.editor.validation.cidrDuplicate"));
      return;
    }
    setForm((prev) => ({
      ...prev,
      source: [...prev.source, { t: "config", ip: parsed.ip, prefix: parsed.prefix }],
    }));
    setCidrInput("");
    setValidationError(null);
  };

  const handleRemoveCidr = (ip: string, prefix: number) => {
    setForm((prev) => ({
      ...prev,
      source: prev.source.filter(
        (item) => !(item.t === "config" && item.ip === ip && item.prefix === prefix),
      ),
    }));
  };

  const handleAddGeo = () => {
    setGeoError(null);
    let name = geoName.trim();
    let key = geoKey.trim();

    if (name.includes(":") && !key) {
      const parsed = parseGeoKeyInput(name);
      if (parsed) {
        name = parsed.name;
        key = parsed.key;
      }
    }

    if (!name || !key) {
      setGeoError(t("networkSecurity.editor.validation.geoInvalid"));
      return;
    }

    const exists = geoEntries.some(
      (item) =>
        item.name.toLowerCase() === name.toLowerCase() &&
        item.key.toLowerCase() === key.toLowerCase(),
    );
    if (exists) {
      setGeoError(t("networkSecurity.editor.validation.geoDuplicate"));
      return;
    }

    setForm((prev) => ({
      ...prev,
      source: [
        ...prev.source,
        {
          t: "geo_key",
          name,
          key,
          inverse: false,
          attribute_key: null,
        },
      ],
    }));
    setGeoName("");
    setGeoKey("");
    setValidationError(null);
  };

  const handleRemoveGeo = (targetIdx: number) => {
    setForm((prev) => {
      let seen = 0;
      const next = prev.source.filter((item) => {
        if (item.t !== "geo_key") return true;
        const match = seen === targetIdx;
        seen += 1;
        return !match;
      });
      return { ...prev, source: next };
    });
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
    setValidationError(null);
    if (cidrInput.trim() || geoName.trim() || geoKey.trim()) {
      if (cidrInput.trim()) setCidrError(t("networkSecurity.editor.validation.pendingSource"));
      if (geoName.trim() || geoKey.trim()) setGeoError(t("networkSecurity.editor.validation.pendingSource"));
      return;
    }

    const draft: FirewallBlacklistConfig = {
      enable: form.enable,
      remark: form.remark.trim(),
      source: form.source,
    };

    const callSession = sessionRef.current;
    setSaving(true);
    try {
      const result = await saveBlacklistRule(snapshot, draft);
      if (sessionRef.current !== callSession) return;
      if (result.kind === "success") {
        notify(t("networkSecurity.toast.saved"), "success");
        onOpenChange(false);
        return;
      }
      if (result.kind === "validation") {
        const { message, errorId } = result.error as { message?: string; errorId?: string };
        const issues = extractValidationIssues(result.error);
        if (issues.some((issue) => /source\.\d+\.(ip|prefix)/.test(issue))) {
          setCidrError(t("networkSecurity.editor.validation.cidrInvalid"));
        } else if (issues.some((issue) => /source\.\d+\.(inverse|attribute_key)/.test(issue))) {
          setValidationError(t("networkSecurity.toast.clearGeoInverse"));
        } else if (issues.some((issue) => /source\.\d+\.(name|key)/.test(issue))) {
          setGeoError(t("networkSecurity.editor.validation.geoInvalid"));
        } else setValidationError((errorId && message) || t("networkSecurity.editor.validation.generic"));
        return;
      }
      if (result.kind === "stale") {
        setSubmitError({ kind: "stale", message: t("networkSecurity.toast.stale") });
      } else if (result.kind === "conflict") {
        setSubmitError({ kind: "conflict", message: t("networkSecurity.toast.conflict") });
      } else {
        setSubmitError({ kind: "error", message: t("networkSecurity.toast.error") });
      }
    } finally {
      if (sessionRef.current === callSession) setSaving(false);
    }
  };

  const footer = (
    <div className="flex w-full flex-wrap items-center justify-between gap-2">
      <span className="inline-flex items-center gap-1.5 text-xs text-muted tabular-nums">
        <ShieldBan className="size-3.5 text-dns-block" aria-hidden="true" />
        <span>
          {t("networkSecurity.editor.sourcesSummary", {
            cidr: cidrEntries.length,
            geo: geoEntries.length,
          })}
        </span>
      </span>
      <div className="flex items-center gap-2">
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
          data-action="save-blacklist"
          disabled={saving}
        >
          {saving ? t("networkSecurity.editor.saving") : t("networkSecurity.editor.save")}
        </Button>
      </div>
    </div>
  );

  return (
    <ModalDialog
      open={open}
      onOpenChange={onOpenChange}
      size="wide"
      title={t(
        isCreate
          ? "networkSecurity.editor.createBlacklistTitle"
          : "networkSecurity.editor.editBlacklistTitle",
      )}
      description={t("networkSecurity.editor.blacklistDesc")}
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

        {validationError ? <FormError>{validationError}</FormError> : null}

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
            placeholder={t("networkSecurity.editor.remarkPlaceholderBlacklist")}
            onChange={(e) => setForm((prev) => ({ ...prev, remark: e.target.value }))}
          />
        </FormField>

        {/* CIDR Network Builder */}
        <div className="space-y-2.5 border-t border-hairline pt-3">
          <div className="grid grid-cols-1 items-start gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
            <FormField
              htmlFor={cidrId}
              label={t("networkSecurity.editor.cidrSectionLabel")}
              error={cidrError ?? undefined}
            >
              <Input
                id={cidrId}
                aria-invalid={Boolean(cidrError)}
                aria-describedby={cidrError ? `${cidrId}-error` : undefined}
                value={cidrInput}
                placeholder={t("networkSecurity.editor.cidrPlaceholder")}
                onChange={(e) => {
                  setCidrInput(e.target.value);
                  setCidrError(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    handleAddCidr();
                  }
                }}
              />
            </FormField>
            <Button
              type="button"
              variant="secondary"
              size="md"
              data-action="add-blacklist-cidr"
              className="sm:mt-6"
              onClick={handleAddCidr}
            >
              <Plus className="size-3.5" aria-hidden="true" />
              <span>{t("networkSecurity.editor.addCidr")}</span>
            </Button>
          </div>

          {cidrEntries.length > 0 ? (
            <div className="flex flex-wrap gap-1.5 pt-1">
              {cidrEntries.map((item) => {
                const label = `${item.ip}/${item.prefix}`;
                return (
                  <span
                    key={label}
                    className="inline-flex min-w-0 max-w-full items-center gap-1 rounded-badge border border-hairline bg-surface px-2 py-0.5 font-mono text-xs text-ink tabular-nums"
                  >
                    <span>{label}</span>
                    <button
                      type="button"
                      aria-label={t("networkSecurity.editor.removeSpan", { label })}
                      onClick={() => handleRemoveCidr(item.ip, item.prefix)}
                      className="grid size-4 cursor-pointer place-items-center rounded-sm text-muted hover:bg-surface-subtle hover:text-ink"
                    >
                      <X className="size-3" aria-hidden="true" />
                    </button>
                  </span>
                );
              })}
            </div>
          ) : null}
        </div>

        {/* GeoIP Reference Builder */}
        <div className="space-y-2.5 border-t border-hairline pt-3">
          <div className="text-[13px] font-medium text-ink">
            <GuideHoverCard
              topic="firewallBlacklist"
              facts={[
                { label: "CIDR", value: cidrEntries.length },
                { label: "GeoIP", value: geoEntries.length },
              ]}
              triggerSlot="field-hint"
            >
              {t("networkSecurity.editor.geoSectionLabel")}
            </GuideHoverCard>
          </div>
          <div className="grid items-start gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
            {open && (
              <GeoSourceFields id={geoId} kind="ip" name={geoName} keyValue={geoKey}
                nameLabel={t("networkSecurity.editor.geoSourcePlaceholder")}
                keyLabel={t("networkSecurity.editor.geoKeyPlaceholder")}
                onName={(value) => { setGeoName(value); setGeoError(null); }}
                onKey={(value) => { setGeoKey(value); setGeoError(null); }}
                disabled={saving} invalid={Boolean(geoError)} describedBy={geoError ? `${geoId}-error` : undefined} />
            )}
            <Button
              type="button"
              variant="secondary"
              size="md"
              data-action="add-blacklist-geo"
              className="sm:mt-6"
              onClick={handleAddGeo}
            >
              <Plus className="size-3.5" aria-hidden="true" />
              <span>{t("networkSecurity.editor.addGeo")}</span>
            </Button>
          </div>

          <SwitchRow
            label={t("networkSecurity.editor.geoInverseLabel")}
            guideTopic="firewallBlacklist"
            hint={t("networkSecurity.editor.geoInverseUnsupported")}
            checked={hasUnsupportedGeo}
            disabled={saving || !hasUnsupportedGeo}
            onChange={clearUnsupportedGeo}
          />
          {hasUnsupportedGeo && <p role="alert" className="rounded-control border border-warn/30 bg-warn-soft px-3 py-2 text-xs text-warn">
            {t("networkSecurity.editor.geoInverseRisk")}
          </p>}

          {geoError ? <FormError id={`${geoId}-error`}>{geoError}</FormError> : null}

          {geoEntries.length > 0 ? (
            <div className="flex flex-wrap gap-1.5 pt-1">
              {geoEntries.map((item, idx) => {
                const code = item.attribute_key != null
                  ? `${item.name}:${item.key}@${item.attribute_key || '""'}`
                  : `${item.name}:${item.key}`;
                return (
                  <span
                    key={`${code}-${item.inverse ? "inv" : "std"}-${idx}`}
                    className="inline-flex min-w-0 max-w-full items-center gap-1 rounded-badge border border-dns-block/25 bg-dns-block/10 px-2 py-0.5 font-mono text-xs font-medium text-dns-block"
                  >
                    {item.inverse ? (
                      <span className="text-[0.6875rem] uppercase">
                        {t("networkSecurity.conduit.inversePrefix")}
                      </span>
                    ) : null}
                    <span className="[overflow-wrap:anywhere]">{code}</span>
                    <button
                      type="button"
                      aria-label={t("networkSecurity.editor.removeSpan", { label: code })}
                      onClick={() => handleRemoveGeo(idx)}
                      className="grid size-4 cursor-pointer place-items-center rounded-sm text-dns-block/70 hover:bg-dns-block/15 hover:text-dns-block"
                    >
                      <X className="size-3" aria-hidden="true" />
                    </button>
                  </span>
                );
              })}
            </div>
          ) : null}
        </div>
      </form>
    </ModalDialog>
  );
}
