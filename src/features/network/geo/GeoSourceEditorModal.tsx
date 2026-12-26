import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from "react";
import { Plus, RefreshCw, Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { SelectMenu } from "@/components/ui/select-menu";
import { SwitchRow } from "@/components/ui/switch";
import { ModalDialog } from "@/components/ui/dialog";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { FormError, FormField, Input } from "@/components/ui/input";
import { SegmentedControl, type SegmentedOption } from "@/components/ui/segmented-control";
import { useToast } from "@/components/ui/toast";
import { saveGeoIp, saveGeoSite } from "@/lib/api/geo";
import {
  formatCidrLines,
  parseCidrLines,
  parseCommaKeys,
  type GeoIpConfig,
  type GeoSiteConfig,
} from "./geo-workbench-model";
import { formatGeoApiError } from "./useGeoWorkbench";

type SiteOriginKind = "url" | "adguard_home" | "direct";
type IpOriginKind = "url" | "direct";
type DomainMatchKind = "domain" | "full" | "plain" | "regex";

interface SiteRuleDraft {
  uid: string;
  matchType: DomainMatchKind;
  value: string;
  attrsText: string;
}

interface SiteGroupDraft {
  uid: string;
  key: string;
  rules: SiteRuleDraft[];
}

interface IpGroupDraft {
  uid: string;
  key: string;
  cidrsText: string;
}

interface EditorDraft {
  name: string;
  enable: boolean;
  siteOrigin: SiteOriginKind;
  ipOrigin: IpOriginKind;
  url: string;
  geoKeysText: string;
  adguardKey: string;
  ipFormat: "dat" | "txt";
  txtKey: string;
  nextUpdateAt: number;
  siteGroups: SiteGroupDraft[];
  ipGroups: IpGroupDraft[];
}

let draftUidCounter = 0;
function nextUid(prefix: string): string {
  draftUidCounter += 1;
  return `${prefix}-${draftUidCounter}`;
}

function emptySiteGroup(): SiteGroupDraft {
  return {
    uid: nextUid("sg"),
    key: "",
    rules: [{ uid: nextUid("sr"), matchType: "domain", value: "", attrsText: "" }],
  };
}

function emptyIpGroup(): IpGroupDraft {
  return {
    uid: nextUid("ig"),
    key: "",
    cidrsText: "",
  };
}

function buildInitialDraft(
  kind: "site" | "ip",
  original: GeoSiteConfig | GeoIpConfig | null,
): EditorDraft {
  if (!original) {
    return {
      name: "",
      enable: true,
      siteOrigin: "url",
      ipOrigin: "url",
      url: "",
      geoKeysText: "",
      adguardKey: "",
      ipFormat: "dat",
      txtKey: "",
      nextUpdateAt: 0,
      siteGroups: [emptySiteGroup()],
      ipGroups: [emptyIpGroup()],
    };
  }

  if (kind === "site") {
    const cfg = original as GeoSiteConfig;
    const src = cfg.source;
    return {
      name: cfg.name,
      enable: cfg.enable,
      siteOrigin: src.t,
      ipOrigin: "url",
      url: src.t === "url" || src.t === "adguard_home" ? src.url : "",
      geoKeysText: src.t === "url" ? src.geo_keys.join(", ") : "",
      adguardKey: src.t === "adguard_home" ? (src.key ?? "") : "",
      ipFormat: "dat",
      txtKey: "",
      nextUpdateAt: src.t === "url" || src.t === "adguard_home" ? src.next_update_at : 0,
      siteGroups:
        src.t === "direct" && src.data.length > 0
          ? src.data.map((group) => ({
              uid: nextUid("sg"),
              key: group.key,
              rules:
                group.values.length > 0
                  ? group.values.map((rule) => ({
                      uid: nextUid("sr"),
                      matchType: rule.match_type,
                      value: rule.value,
                      attrsText: rule.attributes.join(", "),
                    }))
                  : [{ uid: nextUid("sr"), matchType: "domain", value: "", attrsText: "" }],
            }))
          : [emptySiteGroup()],
      ipGroups: [emptyIpGroup()],
    };
  }

  const cfg = original as GeoIpConfig;
  const src = cfg.source;
  return {
    name: cfg.name,
    enable: cfg.enable,
    siteOrigin: "url",
    ipOrigin: src.t,
    url: src.t === "url" ? src.url : "",
    geoKeysText: "",
    adguardKey: "",
    ipFormat: src.t === "url" && src.format === "txt" ? "txt" : "dat",
    txtKey: src.t === "url" ? (src.txt_key ?? "") : "",
    nextUpdateAt: src.t === "url" ? src.next_update_at : 0,
    siteGroups: [emptySiteGroup()],
    ipGroups:
      src.t === "direct" && src.data.length > 0
        ? src.data.map((group) => ({
            uid: nextUid("ig"),
            key: group.key,
            cidrsText: formatCidrLines(group.values),
          }))
        : [emptyIpGroup()],
  };
}

interface GeoSourceEditorModalProps {
  open: boolean;
  kind: "site" | "ip";
  original: GeoSiteConfig | GeoIpConfig | null;
  onOpenChange: (open: boolean) => void;
  onReload: () => Promise<void>;
}

export function GeoSourceEditorModal({
  open,
  kind,
  original,
  onOpenChange,
  onReload,
}: GeoSourceEditorModalProps) {
  const { t } = useTranslation();
  const { notify } = useToast();
  const formId = useId();
  const sessionRef = useRef(0);

  const [snapshot, setSnapshot] = useState<GeoSiteConfig | GeoIpConfig | null>(original);
  const [draft, setDraft] = useState<EditorDraft>(() => buildInitialDraft(kind, original));
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<string, string>>>({});
  const [submitError, setSubmitError] = useState<{
    kind: "stale" | "conflict" | "error";
    message: string;
  } | null>(null);
  const [saving, setSaving] = useState(false);
  const [reloading, setReloading] = useState(false);
  const [reloadNonce, setReloadNonce] = useState(0);

  const entityKey = !open ? null : `${kind}:${original?.id ?? "create"}#${reloadNonce}`;
  const prevEntityKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (!entityKey) {
      prevEntityKeyRef.current = null;
      sessionRef.current += 1;
      return;
    }
    if (prevEntityKeyRef.current !== entityKey) {
      prevEntityKeyRef.current = entityKey;
      sessionRef.current += 1;
      setSnapshot(original);
      setDraft(buildInitialDraft(kind, original));
      setFieldErrors({});
      setSubmitError(null);
      setSaving(false);
    }
  }, [entityKey, kind, original]);

  const isEdit = Boolean(snapshot?.id);

  const siteOriginOptions = useMemo<SegmentedOption<SiteOriginKind>[]>(
    () => [
      { value: "url", label: t("geo.card.origin.url") },
      { value: "adguard_home", label: t("geo.card.origin.adguard_home") },
      { value: "direct", label: t("geo.card.origin.direct") },
    ],
    [t],
  );

  const ipOriginOptions = useMemo<SegmentedOption<IpOriginKind>[]>(
    () => [
      { value: "url", label: t("geo.card.origin.url") },
      { value: "direct", label: t("geo.card.origin.direct") },
    ],
    [t],
  );

  const ipFormatOptions = useMemo<SegmentedOption<"dat" | "txt">[]>(
    () => [
      { value: "dat", label: t("geo.card.format.dat") },
      { value: "txt", label: t("geo.card.format.txt") },
    ],
    [t],
  );

  const handleReloadLatest = async () => {
    const callSession = sessionRef.current;
    setReloading(true);
    try {
      await onReload();
      if (sessionRef.current !== callSession) return;
      setReloadNonce((prev) => prev + 1);
    } finally {
      if (sessionRef.current === callSession) setReloading(false);
    }
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) return;

    setFieldErrors({});
    setSubmitError(null);

    const name = draft.name.trim();
    const nextErrors: Partial<Record<string, string>> = {};
    if (!name || name === "." || name === "..") {
      nextErrors.name = t("geo.editor.validation.name");
    }

    const callSession = sessionRef.current;

    if (kind === "site") {
      let source: GeoSiteConfig["source"];
      if (draft.siteOrigin === "url") {
        const url = draft.url.trim();
        if (!/^https?:\/\/\S+$/i.test(url)) {
          nextErrors.url = t("geo.editor.validation.url");
        }
        source = {
          t: "url",
          url,
          next_update_at: draft.nextUpdateAt,
          geo_keys: parseCommaKeys(draft.geoKeysText),
        };
      } else if (draft.siteOrigin === "adguard_home") {
        const url = draft.url.trim();
        if (!/^https?:\/\/\S+$/i.test(url)) {
          nextErrors.url = t("geo.editor.validation.url");
        }
        const key = draft.adguardKey.trim();
        source = {
          t: "adguard_home",
          url,
          next_update_at: draft.nextUpdateAt,
          ...(key ? { key } : isEdit ? { key: "" } : {}),
        };
      } else {
        if (draft.siteGroups.length === 0 || draft.siteGroups.some((g) => !g.key.trim())) {
          nextErrors.groups = t("geo.editor.validation.groups");
        }
        const groupsData = draft.siteGroups.map((group) => ({
          key: group.key.trim(),
          values: group.rules
            .filter((r) => r.value.trim().length > 0)
            .map((r) => ({
              match_type: r.matchType,
              value: r.value.trim(),
              attributes: parseCommaKeys(r.attrsText),
            })),
        }));
        if (groupsData.some((g) => g.values.length === 0)) {
          nextErrors.groups = t("geo.editor.validation.siteRules");
        }
        source = { t: "direct", data: groupsData };
      }

      if (Object.keys(nextErrors).length > 0) {
        setFieldErrors(nextErrors);
        return;
      }

      setSaving(true);
      const payload: GeoSiteConfig = { name, enable: draft.enable, source };
      const result = snapshot
        ? await saveGeoSite(snapshot as GeoSiteConfig, payload)
        : await saveGeoSite(null, payload);
      if (sessionRef.current !== callSession) return;
      setSaving(false);

      handleSaveResult(result, name);
      return;
    }

    // GeoIP branch
    let source: GeoIpConfig["source"];
    if (draft.ipOrigin === "url") {
      const url = draft.url.trim();
      if (!/^https?:\/\/\S+$/i.test(url)) {
        nextErrors.url = t("geo.editor.validation.url");
      }
      const txtKey = draft.txtKey.trim();
      source = {
        t: "url",
        url,
        next_update_at: draft.nextUpdateAt,
        format: draft.ipFormat,
        txt_key: draft.ipFormat === "txt" ? (txtKey || null) : null,
      };
    } else {
      if (draft.ipGroups.length === 0 || draft.ipGroups.some((g) => !g.key.trim())) {
        nextErrors.groups = t("geo.editor.validation.groups");
      }
      const groupsData: Array<{ key: string; values: Array<{ ip: string; prefix: number }> }> = [];
      for (const group of draft.ipGroups) {
        const parsed = parseCidrLines(group.cidrsText);
        if (parsed.invalidLines.length > 0 || parsed.valid.length === 0) {
          nextErrors.groups = t("geo.editor.validation.ipCidrs");
        }
        groupsData.push({ key: group.key.trim(), values: parsed.valid });
      }
      source = { t: "direct", data: groupsData };
    }

    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      return;
    }

    setSaving(true);
    const payload: GeoIpConfig = { name, enable: draft.enable, source };
    const result = snapshot
      ? await saveGeoIp(snapshot as GeoIpConfig, payload)
      : await saveGeoIp(null, payload);
    if (sessionRef.current !== callSession) return;
    setSaving(false);

    handleSaveResult(result, name);
  };

  function handleSaveResult(
    result: Awaited<ReturnType<typeof saveGeoSite>> | Awaited<ReturnType<typeof saveGeoIp>>,
    savedName: string,
  ) {
    if (result.kind === "success") {
      notify(
        t(isEdit ? "geo.toast.sourceUpdated" : "geo.toast.sourceCreated", { name: savedName }),
        "success",
      );
      onOpenChange(false);
      return;
    }
    if (result.kind === "validation") {
      const errObj =
        result.error && typeof result.error === "object"
          ? (result.error as { issues?: unknown })
          : null;
      const issues = Array.isArray(errObj?.issues)
        ? errObj.issues.filter((item): item is string => typeof item === "string")
        : [];
      const mapped: Partial<Record<string, string>> = {};
      for (const issue of issues) {
        if (issue === "name") mapped.name = t("geo.editor.validation.name");
        else if (issue.startsWith("source.url")) mapped.url = t("geo.editor.validation.url");
        else if (issue.startsWith("source.data")) {
          mapped.groups = t(
            kind === "site" ? "geo.editor.validation.siteRules" : "geo.editor.validation.ipCidrs",
          );
        }
      }
      setFieldErrors(mapped);
      if (Object.keys(mapped).length === 0) {
        setSubmitError({ kind: "error", message: formatGeoApiError(t, result.error) });
      }
      return;
    }
    if (result.kind === "stale") {
      setSubmitError({ kind: "stale", message: t("geo.errors.stale") });
      return;
    }
    if (result.kind === "conflict") {
      if ((result.error as { errorId?: string })?.errorId === "geo.duplicate_name") {
        setFieldErrors({ name: t("geo.errors.conflict") });
        return;
      }
      setSubmitError({ kind: "conflict", message: formatGeoApiError(t, result.error) });
      return;
    }
    setSubmitError({ kind: "error", message: t("geo.errors.genericFailed") });
  }

  const modalTitle =
    kind === "site"
      ? t(isEdit ? "geo.editor.editSiteTitle" : "geo.editor.createSiteTitle")
      : t(isEdit ? "geo.editor.editIpTitle" : "geo.editor.createIpTitle");

  const activeOrigin = kind === "site" ? draft.siteOrigin : draft.ipOrigin;

  return (
    <ModalDialog
      open={open}
      onOpenChange={onOpenChange}
      size="wide"
      title={modalTitle}
      description={t("geo.editor.description")}
      closeLabel={t("geo.editor.close")}
      footer={
        <>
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
            data-action="save-geo-source"
            disabled={saving}
          >
            {saving
              ? t("geo.editor.saving")
              : isEdit
                ? t("geo.editor.save")
                : t("geo.editor.create")}
          </Button>
        </>
      }
    >
      <form id={formId} noValidate onSubmit={(event) => void handleSubmit(event)} className="space-y-4">
        {submitError ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-danger/30 bg-danger-soft/60 px-3 py-2">
            <FormError>{submitError.message}</FormError>
            {submitError.kind === "stale" ? (
              <Button
                type="button"
                variant="secondary"
                size="xs"
                disabled={reloading}
                onClick={() => void handleReloadLatest()}
              >
                <RefreshCw
                  className={reloading ? "size-3.5 motion-safe:animate-spin" : "size-3.5"}
                  aria-hidden="true"
                />
                <span>{t("geo.editor.reloadLatest")}</span>
              </Button>
            ) : null}
          </div>
        ) : null}

        {/* Name + Enable */}
        <FormField htmlFor="geo-source-name" label={t("geo.editor.name")} error={fieldErrors.name}>
          <Input
            id="geo-source-name"
            value={draft.name}
            placeholder={t("geo.editor.namePlaceholder")}
            aria-invalid={fieldErrors.name ? "true" : undefined}
            aria-describedby={fieldErrors.name ? "geo-source-name-error" : undefined}
            disabled={saving}
            onChange={(event) => {
              const value = event.currentTarget.value;
              setDraft((prev) => ({ ...prev, name: value }));
              setFieldErrors((prev) => ({ ...prev, name: undefined }));
            }}
          />
        </FormField>

        <SwitchRow
          label={t("geo.editor.enable")}
          info={t("geo.editor.enableHint")}
          checked={draft.enable}
          disabled={saving}
          onChange={(enable) => setDraft((prev) => ({ ...prev, enable }))}
        />

        {/* Origin Selector */}
        <div className="space-y-1.5">
          <div className="text-[13px] font-medium text-ink">
            <GuideHoverCard topic="geoLibrarySync" facts={[]} triggerSlot="field-hint">
              {t("geo.editor.originType")}
            </GuideHoverCard>
          </div>
          {kind === "site" ? (
            <SegmentedControl
              variant="field"
              options={siteOriginOptions}
              value={draft.siteOrigin}
              onChange={(next) => {
                setDraft((prev) => ({ ...prev, siteOrigin: next }));
                setFieldErrors((prev) => ({ ...prev, url: undefined, groups: undefined }));
              }}
              ariaLabel={t("geo.editor.originType")}
              size="sm"
              disabled={saving}
            />
          ) : (
            <SegmentedControl
              variant="field"
              options={ipOriginOptions}
              value={draft.ipOrigin}
              onChange={(next) => {
                setDraft((prev) => ({ ...prev, ipOrigin: next }));
                setFieldErrors((prev) => ({ ...prev, url: undefined, groups: undefined }));
              }}
              ariaLabel={t("geo.editor.originType")}
              size="sm"
              disabled={saving}
            />
          )}
        </div>

        {/* Remote URL / AdGuard Home Fields */}
        {activeOrigin !== "direct" ? (
          <div className="space-y-4">
            <FormField htmlFor="geo-source-url" label={t("geo.editor.url")} guideTopic="geoLibrarySync" error={fieldErrors.url}>
              <Input
                id="geo-source-url"
                value={draft.url}
                placeholder={
                  kind === "site"
                    ? draft.siteOrigin === "adguard_home"
                      ? t("geo.editor.urlPlaceholderAdguard")
                      : t("geo.editor.urlPlaceholderSite")
                    : t("geo.editor.urlPlaceholderIp")
                }
                aria-invalid={fieldErrors.url ? "true" : undefined}
                aria-describedby={fieldErrors.url ? "geo-source-url-error" : undefined}
                disabled={saving}
                onChange={(event) => {
                  const value = event.currentTarget.value;
                  setDraft((prev) => ({ ...prev, url: value }));
                  setFieldErrors((prev) => ({ ...prev, url: undefined }));
                }}
              />
            </FormField>

            {kind === "site" && draft.siteOrigin === "url" ? (
              <div className="grid min-w-0 gap-1.5">
                <div>
                  <label htmlFor="geo-source-keys" className="sr-only">
                    {t("geo.editor.geoKeys")}
                  </label>
                  <GuideHoverCard topic="geoKeyProbe" facts={[]} triggerSlot="field-hint">
                    <span className="text-[13px] font-medium text-ink">{t("geo.editor.geoKeys")}</span>
                  </GuideHoverCard>
                </div>
                <textarea
                  id="geo-source-keys"
                  rows={2}
                  disabled={saving}
                  value={draft.geoKeysText}
                  placeholder={t("geo.editor.geoKeysPlaceholder")}
                  onChange={(event) => {
                    const value = event.currentTarget.value;
                    setDraft((prev) => ({ ...prev, geoKeysText: value }));
                  }}
                  className="w-full rounded-control border border-hairline bg-surface px-3 py-2 font-mono text-xs text-ink outline-none placeholder:text-hint focus:border-accent focus:ring-3 focus:ring-accent/10 disabled:opacity-60"
                />
                <p className="text-xs text-hint">{t("geo.editor.geoKeysHint")}</p>
              </div>
            ) : null}

            {kind === "site" && draft.siteOrigin === "adguard_home" ? (
              <div className="grid min-w-0 gap-1.5">
                <FormField htmlFor="geo-adguard-key" label={t("geo.editor.adguardKey")}>
                  <Input
                    id="geo-adguard-key"
                    value={draft.adguardKey}
                    placeholder={t("geo.editor.adguardKeyPlaceholder")}
                    disabled={saving}
                    onChange={(event) => {
                      const value = event.currentTarget.value;
                      setDraft((prev) => ({ ...prev, adguardKey: value }));
                    }}
                  />
                </FormField>
                <p className="text-xs text-hint">{t("geo.editor.adguardKeyHint")}</p>
              </div>
            ) : null}

            {kind === "ip" ? (
              <div className="space-y-3">
                <div className="space-y-1.5">
                  <div className="text-[13px] font-medium text-ink">
                    <GuideHoverCard topic="geoRulesets" facts={[]} triggerSlot="field-hint">
                      {t("geo.editor.ipFormat")}
                    </GuideHoverCard>
                  </div>
                  <SegmentedControl
                    variant="field"
                    options={ipFormatOptions}
                    value={draft.ipFormat}
                    onChange={(next) => setDraft((prev) => ({ ...prev, ipFormat: next }))}
                    ariaLabel={t("geo.editor.ipFormat")}
                    size="xs"
                    disabled={saving}
                  />
                </div>

                {draft.ipFormat === "txt" ? (
                  <div className="grid min-w-0 gap-1.5">
                    <FormField htmlFor="geo-txt-key" label={t("geo.editor.txtKey")}>
                      <Input
                        id="geo-txt-key"
                        value={draft.txtKey}
                        placeholder={t("geo.editor.txtKeyPlaceholder")}
                        disabled={saving}
                        onChange={(event) => {
                          const value = event.currentTarget.value;
                          setDraft((prev) => ({ ...prev, txtKey: value }));
                        }}
                      />
                    </FormField>
                    <p className="text-xs text-hint">{t("geo.editor.txtKeyHint")}</p>
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : kind === "site" ? (
          /* GeoSite Direct Inline Groups */
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[13px] font-medium text-ink">
                {t("geo.editor.directGroups")}
              </span>
              <Button
                type="button"
                variant="secondary"
                size="xs"
                disabled={saving}
                onClick={() =>
                  setDraft((prev) => ({
                    ...prev,
                    siteGroups: [...prev.siteGroups, emptySiteGroup()],
                  }))
                }
              >
                <Plus className="size-3.5" aria-hidden="true" />
                <span>{t("geo.editor.addGroup")}</span>
              </Button>
            </div>

            {fieldErrors.groups ? <FormError>{fieldErrors.groups}</FormError> : null}

            <div className="space-y-3">
              {draft.siteGroups.map((group) => (
                <div
                  key={group.uid}
                  className="space-y-2.5 border-t border-hairline pt-3"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <Input
                      id={`site-group-key-${group.uid}`}
                      aria-label={t("geo.editor.groupKey")}
                      value={group.key}
                      placeholder={t("geo.editor.groupKeyPlaceholder")}
                      disabled={saving}
                      className="flex-1"
                      onChange={(event) => {
                        const value = event.currentTarget.value;
                        setDraft((prev) => ({
                          ...prev,
                          siteGroups: prev.siteGroups.map((item) =>
                            item.uid === group.uid ? { ...item, key: value } : item,
                          ),
                        }));
                        setFieldErrors((prev) => ({ ...prev, groups: undefined }));
                      }}
                    />
                    {draft.siteGroups.length > 1 ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        aria-label={t("geo.editor.removeGroup")}
                        disabled={saving}
                        onClick={() =>
                          setDraft((prev) => ({
                            ...prev,
                            siteGroups: prev.siteGroups.filter((item) => item.uid !== group.uid),
                          }))
                        }
                      >
                        <Trash2 className="size-3.5 text-danger" aria-hidden="true" />
                        <span className="text-danger">{t("geo.editor.removeGroup")}</span>
                      </Button>
                    ) : null}
                  </div>

                  <div className="space-y-2">
                    {group.rules.map((rule) => (
                      <div
                        key={rule.uid}
                        className="space-y-2"
                      >
                        <div className="grid grid-cols-[5.5rem_minmax(0,1fr)] items-start gap-2 sm:grid-cols-[7.5rem_minmax(0,1fr)]">
                          <SelectMenu<DomainMatchKind>
                            variant="field"
                            label={t("geo.editor.ruleType")}
                            value={rule.matchType}
                            disabled={saving}
                            onChange={(matchType) => {
                              setDraft((prev) => ({
                                ...prev,
                                siteGroups: prev.siteGroups.map((item) =>
                                  item.uid === group.uid
                                    ? {
                                        ...item,
                                        rules: item.rules.map((r) =>
                                          r.uid === rule.uid ? { ...r, matchType } : r,
                                        ),
                                      }
                                    : item,
                                ),
                              }));
                            }}
                            options={[
                              { value: "domain", label: t("geo.matchTypes.domain") },
                              { value: "full", label: t("geo.matchTypes.full") },
                              { value: "plain", label: t("geo.matchTypes.plain") },
                              { value: "regex", label: t("geo.matchTypes.regex") },
                            ]}
                          />

                          <Input
                            id={`site-rule-val-${rule.uid}`}
                            aria-label={t("geo.editor.ruleValue")}
                            value={rule.value}
                            placeholder={t(rule.matchType === "regex" ? "geo.editor.ruleRegexPlaceholder" : "geo.editor.ruleValuePlaceholder")}
                            disabled={saving}
                            onChange={(event) => {
                              const value = event.currentTarget.value;
                              setDraft((prev) => ({
                                ...prev,
                                siteGroups: prev.siteGroups.map((item) =>
                                  item.uid === group.uid
                                    ? {
                                        ...item,
                                        rules: item.rules.map((r) =>
                                          r.uid === rule.uid ? { ...r, value } : r,
                                        ),
                                      }
                                    : item,
                                ),
                              }));
                              setFieldErrors((prev) => ({ ...prev, groups: undefined }));
                            }}
                          />
                        </div>
                        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
                          <Input
                            id={`site-rule-attr-${rule.uid}`}
                            aria-label={t("geo.editor.ruleAttrs")}
                            value={rule.attrsText}
                            placeholder={t("geo.editor.ruleAttrsPlaceholder")}
                            disabled={saving}
                            onChange={(event) => {
                              const attrsText = event.currentTarget.value;
                              setDraft((prev) => ({
                                ...prev,
                                siteGroups: prev.siteGroups.map((item) =>
                                  item.uid === group.uid
                                    ? {
                                        ...item,
                                        rules: item.rules.map((r) =>
                                          r.uid === rule.uid ? { ...r, attrsText } : r,
                                        ),
                                      }
                                    : item,
                                ),
                              }));
                            }}
                          />

                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            aria-label={t("geo.editor.removeRule")}
                            disabled={saving || group.rules.length <= 1}
                            onClick={() =>
                              setDraft((prev) => ({
                                ...prev,
                                siteGroups: prev.siteGroups.map((item) =>
                                  item.uid === group.uid
                                    ? {
                                        ...item,
                                        rules: item.rules.filter((r) => r.uid !== rule.uid),
                                      }
                                    : item,
                                ),
                              }))
                            }
                          >
                            <Trash2 className="size-3.5 text-muted" aria-hidden="true" />
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>

                  <div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      disabled={saving}
                      onClick={() =>
                        setDraft((prev) => ({
                          ...prev,
                          siteGroups: prev.siteGroups.map((item) =>
                            item.uid === group.uid
                              ? {
                                  ...item,
                                  rules: [
                                    ...item.rules,
                                    {
                                      uid: nextUid("sr"),
                                      matchType: "domain",
                                      value: "",
                                      attrsText: "",
                                    },
                                  ],
                                }
                              : item,
                          ),
                        }))
                      }
                    >
                      <Plus className="size-3.5" aria-hidden="true" />
                      <span>{t("geo.editor.addRule")}</span>
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : (
          /* GeoIP Direct Inline CIDR Groups */
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[13px] font-medium text-ink">
                {t("geo.editor.directGroups")}
              </span>
              <Button
                type="button"
                variant="secondary"
                size="xs"
                disabled={saving}
                onClick={() =>
                  setDraft((prev) => ({
                    ...prev,
                    ipGroups: [...prev.ipGroups, emptyIpGroup()],
                  }))
                }
              >
                <Plus className="size-3.5" aria-hidden="true" />
                <span>{t("geo.editor.addGroup")}</span>
              </Button>
            </div>

            {fieldErrors.groups ? <FormError>{fieldErrors.groups}</FormError> : null}

            <div className="space-y-3">
              {draft.ipGroups.map((group) => {
                const parsed = parseCidrLines(group.cidrsText);
                return (
                  <div
                    key={group.uid}
                    className="space-y-2 border-t border-hairline pt-3"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <Input
                        id={`ip-group-key-${group.uid}`}
                        aria-label={t("geo.editor.groupKey")}
                        value={group.key}
                        placeholder={t("geo.editor.groupKeyPlaceholder")}
                        disabled={saving}
                        className="flex-1"
                        onChange={(event) => {
                          const value = event.currentTarget.value;
                          setDraft((prev) => ({
                            ...prev,
                            ipGroups: prev.ipGroups.map((item) =>
                              item.uid === group.uid ? { ...item, key: value } : item,
                            ),
                          }));
                          setFieldErrors((prev) => ({ ...prev, groups: undefined }));
                        }}
                      />
                      {draft.ipGroups.length > 1 ? (
                        <Button
                          type="button"
                          variant="ghost"
                          size="xs"
                          aria-label={t("geo.editor.removeGroup")}
                          disabled={saving}
                          onClick={() =>
                            setDraft((prev) => ({
                              ...prev,
                              ipGroups: prev.ipGroups.filter((item) => item.uid !== group.uid),
                            }))
                          }
                        >
                          <Trash2 className="size-3.5 text-danger" aria-hidden="true" />
                          <span className="text-danger">{t("geo.editor.removeGroup")}</span>
                        </Button>
                      ) : null}
                    </div>

                    <div className="grid min-w-0 gap-1">
                      <label
                        htmlFor={`ip-group-cidrs-${group.uid}`}
                        className="text-xs font-medium text-muted"
                      >
                        {t("geo.editor.cidrList")}
                      </label>
                      <textarea
                        id={`ip-group-cidrs-${group.uid}`}
                        rows={4}
                        disabled={saving}
                        value={group.cidrsText}
                        placeholder={t("geo.editor.cidrPlaceholder")}
                        onChange={(event) => {
                          const cidrsText = event.currentTarget.value;
                          setDraft((prev) => ({
                            ...prev,
                            ipGroups: prev.ipGroups.map((item) =>
                              item.uid === group.uid ? { ...item, cidrsText } : item,
                            ),
                          }));
                          setFieldErrors((prev) => ({ ...prev, groups: undefined }));
                        }}
                        className="w-full rounded-control border border-hairline bg-surface px-3 py-2 font-mono text-xs text-ink outline-none placeholder:text-hint focus:border-accent focus:ring-3 focus:ring-accent/10 disabled:opacity-60"
                      />
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums">
                        <span className="text-hint">
                          {t("geo.editor.cidrCount", { count: parsed.valid.length })}
                        </span>
                        {parsed.invalidLines.length > 0 ? (
                          <span className="font-mono text-danger">
                            {t("geo.editor.invalidCidrs", {
                              lines: parsed.invalidLines.slice(0, 3).join(", "),
                            })}
                          </span>
                        ) : null}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </form>
    </ModalDialog>
  );
}
