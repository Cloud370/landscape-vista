import { Link } from "react-router";
import { useTranslation } from "react-i18next";
import { ArrowRight, Globe, Palette, SlidersHorizontal } from "lucide-react";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { FormField, Input } from "@/components/ui/input";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { SelectMenu } from "@/components/ui/select-menu";
import { systemConfigSections } from "@/lib/api/system-config";
import {
  UPSTREAM_CONFIG_DEFAULTS,
  isLanHostnameDraftDirty,
  isUiDraftDirty,
  lanHostnameDraftFromSnapshot,
  uiDraftFromSnapshot,
  validateAndBuildLanHostnamePatch,
  validateAndBuildUiPatch,
} from "@/lib/domain/system-config-forms";
import {
  ConfigSectionCard,
  SwitchRow,
  defaultPlaceholder,
  formatValidationIssue,
  useConfigSection,
} from "./SectionPrimitives";

export function UiDefaultsCard() {
  const { t } = useTranslation();
  const section = useConfigSection({
    sectionKey: "ui",
    fetch: systemConfigSections.ui.fetch,
    save: systemConfigSections.ui.save,
    getConfig: (snapshot) => snapshot.ui,
    fromSnapshot: uiDraftFromSnapshot,
    isDirty: isUiDraftDirty,
    validate: validateAndBuildUiPatch,
  });

  const draft = section.draft;
  const errors = section.fieldErrors;

  const baseLangOptions = [
    { value: "", label: t("general.ui.languageDefault") },
    { value: "zh-CN", label: t("general.ui.languageZh") },
    { value: "en-US", label: t("general.ui.languageEn") },
  ];
  const languageOptions =
    draft && draft.language && !baseLangOptions.some((o) => o.value === draft.language)
      ? [...baseLangOptions, { value: draft.language, label: draft.language }]
      : baseLangOptions;

  const themeValue =
    draft?.theme === "light" || draft?.theme === "dark" ? draft.theme : "auto";

  return (
    <ConfigSectionCard
      slot="config-ui"
      icon={SlidersHorizontal}
      title={
        <GuideHoverCard
          topic="systemUiDefaults"
          facts={[
            { label: t("general.ui.theme"), value: t(`general.ui.theme${themeValue === "auto" ? "Auto" : themeValue === "light" ? "Light" : "Dark"}`) },
            ...(draft?.timezone.trim() ? [{ label: t("general.ui.timezone"), value: draft.timezone.trim() }] : []),
          ]}
        >
          {t("general.ui.title")}
        </GuideHoverCard>
      }
      description={t("general.ui.description")}
      isPending={section.query.isPending}
      isError={section.query.isError}
      hasData={Boolean(draft)}
      onRetryLoad={() => void section.query.refetch()}
      staleConflict={section.staleConflict}
      refreshFailed={section.refreshFailed}
      reloading={section.reloading}
      onReload={() => void section.reload()}
      cardError={section.cardError}
      dirty={section.dirty}
      saving={section.saving}
      locked={section.locked}
      onReset={section.reset}
      onSubmit={(e) => void section.submit(e)}
    >
      {draft ? (
        <>
          <div className="grid min-w-0 items-start gap-4 @min-[42rem]/general-main:grid-cols-3">
            <FormField htmlFor="ui-language" label={t("general.ui.language")}>
              <SelectMenu
                id="ui-language"
                label={t("general.ui.language")}
                variant="field"
                value={draft.language}
                options={languageOptions}
                disabled={section.locked}
                onChange={(language) => section.updateDraft((prev) => ({ ...prev, language }))}
              />
            </FormField>

            <div className="grid min-w-0 gap-1.5">
              <span className="text-[13px] font-medium">{t("general.ui.theme")}</span>
              <SegmentedControl
                variant="field"
                value={themeValue}
                ariaLabel={t("general.ui.theme")}
                disabled={section.locked}
                options={[
                  { value: "auto", label: t("general.ui.themeAuto") },
                  { value: "light", label: t("general.ui.themeLight") },
                  { value: "dark", label: t("general.ui.themeDark") },
                ]}
                onChange={(theme) => {
                  const nextTheme = section.config?.theme === undefined && theme === "auto" ? "" : theme;
                  section.updateDraft((prev) => ({ ...prev, theme: nextTheme }));
                }}
              />
            </div>

            <FormField
              htmlFor="ui-timezone"
              label={t("general.ui.timezone")}
              error={formatValidationIssue(t, errors.timezone)}
            >
              <Input
                id="ui-timezone"
                spellCheck={false}
                disabled={section.locked}
                value={draft.timezone}
                placeholder={t("general.ui.timezonePlaceholder")}
                aria-invalid={Boolean(errors.timezone)}
                aria-describedby={errors.timezone ? "ui-timezone-error" : undefined}
                onChange={(e) => {
                  const timezone = e.currentTarget.value;
                  section.updateDraft((prev) => ({ ...prev, timezone }));
                }}
              />
            </FormField>
          </div>

          <Link
            to="/system/appearance"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-accent outline-accent hover:underline focus-visible:outline-2"
          >
            <Palette className="size-3.5 shrink-0" strokeWidth={1.6} aria-hidden="true" />
            <span>{t("general.ui.appearanceLink")}</span>
            <ArrowRight className="size-3 shrink-0" strokeWidth={1.8} aria-hidden="true" />
          </Link>
        </>
      ) : null}
    </ConfigSectionCard>
  );
}

export function LanHostnameCard() {
  const { t } = useTranslation();
  const section = useConfigSection({
    sectionKey: "lan_hostname",
    fetch: systemConfigSections.lan_hostname.fetch,
    save: systemConfigSections.lan_hostname.save,
    getConfig: (snapshot) => snapshot.lan_hostname,
    fromSnapshot: lanHostnameDraftFromSnapshot,
    isDirty: isLanHostnameDraftDirty,
    validate: validateAndBuildLanHostnamePatch,
  });

  const draft = section.draft;
  const errors = section.fieldErrors;
  const normalizedSampleSuffix =
    draft?.lanSuffix.trim().replace(/^\.+|\.+$/g, "") || UPSTREAM_CONFIG_DEFAULTS.lanHostname.lanSuffix;
  const exampleHost = `nas.${normalizedSampleSuffix}`;

  return (
    <ConfigSectionCard
      slot="config-lan-hostname"
      icon={Globe}
      title={
        <GuideHoverCard
          topic="lanHostnameDns"
          facts={[
            { label: t("general.lanHostname.suffix"), value: `.${normalizedSampleSuffix}` },
            { label: t("general.lanHostname.exampleLabel"), value: exampleHost },
          ]}
        >
          {t("general.lanHostname.title")}
        </GuideHoverCard>
      }
      description={t("general.lanHostname.enableHint")}
      isPending={section.query.isPending}
      isError={section.query.isError}
      hasData={Boolean(draft)}
      onRetryLoad={() => void section.query.refetch()}
      staleConflict={section.staleConflict}
      refreshFailed={section.refreshFailed}
      reloading={section.reloading}
      onReload={() => void section.reload()}
      cardError={section.cardError}
      dirty={section.dirty}
      saving={section.saving}
      locked={section.locked}
      onReset={section.reset}
      onSubmit={(e) => void section.submit(e)}
    >
      {draft ? (
        <>
          <SwitchRow
            id="lan-hostname-enable"
            label={t("general.lanHostname.enable")}
            checked={draft.enable}
            disabled={section.locked}
            onChange={(enable) => section.updateDraft((prev) => ({ ...prev, enable }))}
          />

          <FormField
            htmlFor="lan-hostname-suffix"
            label={t("general.lanHostname.suffix")}
            error={formatValidationIssue(t, errors.lanSuffix)}
          >
            <Input
              id="lan-hostname-suffix"
              spellCheck={false}
              disabled={section.locked}
              value={draft.lanSuffix}
              placeholder={defaultPlaceholder(t, UPSTREAM_CONFIG_DEFAULTS.lanHostname.lanSuffix)}
              aria-invalid={Boolean(errors.lanSuffix)}
              aria-describedby={errors.lanSuffix ? "lan-hostname-suffix-error" : "lan-hostname-example"}
              onChange={(e) => {
                const lanSuffix = e.currentTarget.value;
                section.updateDraft((prev) => ({ ...prev, lanSuffix }));
              }}
            />
            <div
              id="lan-hostname-example"
              className="mt-1 flex items-center justify-between gap-2 rounded-control border border-hairline bg-surface-subtle/55 px-2.5 py-1.5 text-xs"
            >
              <span className="text-muted">{t("general.lanHostname.exampleLabel")}</span>
              <span className="truncate font-mono font-medium text-ink">{exampleHost}</span>
            </div>
          </FormField>
        </>
      ) : null}
    </ConfigSectionCard>
  );
}
