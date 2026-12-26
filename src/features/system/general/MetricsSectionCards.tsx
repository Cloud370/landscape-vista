import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Activity, BarChart3 } from "lucide-react";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { FormField, Input } from "@/components/ui/input";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { systemConfigSections } from "@/lib/api/system-config";
import {
  UPSTREAM_CONFIG_DEFAULTS,
  connectMetricDraftFromSnapshot,
  dnsMetricDraftFromSnapshot,
  isConnectMetricDraftDirty,
  isDnsMetricDraftDirty,
  resolveMetricBackend,
  validateAndBuildConnectMetricPatch,
  validateAndBuildDnsMetricPatch,
  type MetricStoreBackend,
} from "@/lib/domain/system-config-forms";
import {
  AdvancedDisclosure,
  ConfigSectionCard,
  SwitchRow,
  defaultPlaceholder,
  formatValidationIssue,
  useConfigSection,
} from "./SectionPrimitives";

function StoreBackendRow({
  value,
  persistentSupported,
  disabled,
  onChange,
}: {
  value: MetricStoreBackend;
  persistentSupported: boolean | null;
  disabled: boolean;
  onChange: (next: MetricStoreBackend) => void;
}) {
  const { t } = useTranslation();
  const persistentUnavailable = persistentSupported === false;
  return (
    <div className="space-y-1.5">
      <div className="grid min-w-0 gap-1.5 sm:max-w-xs">
        <span className="text-[13px] font-medium">{t("general.metrics.backend")}</span>
        <SegmentedControl
          variant="field"
          value={value}
          ariaLabel={t("general.metrics.backend")}
          disabled={disabled}
          options={[
            { value: "memory", label: t("general.metrics.backendMemory") },
            {
              value: "sqlite",
              label: t("general.metrics.backendSqlite"),
              disabled: persistentUnavailable && value !== "sqlite",
            },
          ]}
          onChange={(next: MetricStoreBackend) => onChange(next)}
        />
      </div>
      {persistentUnavailable ? (
        <p className="text-xs leading-5 text-muted">
          {t("general.metrics.persistentUnavailable")}
        </p>
      ) : null}
    </div>
  );
}

export function ConnectMetricCard({ persistentSupported }: { persistentSupported: boolean | null }) {
  const { t } = useTranslation();
  const [advancedOpen, setAdvancedOpen] = useState(false);

  const section = useConfigSection({
    sectionKey: "connectMetric",
    fetch: systemConfigSections.connectMetric.fetch,
    save: systemConfigSections.connectMetric.save,
    getConfig: (snapshot) => snapshot.config,
    fromSnapshot: connectMetricDraftFromSnapshot,
    isDirty: isConnectMetricDraftDirty,
    validate: validateAndBuildConnectMetricPatch,
    onValidationError: (errs) => {
      if (
        errs.maxMb ||
        errs.secondWindowMinutes ||
        errs.summaryMaxRows ||
        errs.writeBatchSize ||
        errs.writeFlushIntervalSecs ||
        errs.cleanupIntervalSecs ||
        errs.cleanupSliceWindowSecs ||
        errs.cleanupTimeBudgetSecs
      ) {
        setAdvancedOpen(true);
      }
    },
  });

  const draft = section.draft;
  const errors = section.fieldErrors;
  const displayedBackend = resolveMetricBackend(draft?.backend, persistentSupported);
  const defaultBackend = resolveMetricBackend(null, persistentSupported);
  const defaults = UPSTREAM_CONFIG_DEFAULTS.connectMetric;

  function handleBackendChange(next: MetricStoreBackend) {
    const omittedOnServer = section.config?.store?.backend === undefined;
    const nextDraftBackend = omittedOnServer && next === defaultBackend ? null : next;
    section.updateDraft((prev) => ({ ...prev, backend: nextDraftBackend }));
  }

  return (
    <ConfigSectionCard
      slot="config-connect-metric"
      icon={Activity}
      title={
        <GuideHoverCard
          topic="metricStorage"
          facts={[
            {
              label: t("general.metrics.backend"),
              value: draft
                ? t(
                    displayedBackend === "sqlite"
                      ? "general.metrics.backendSqlite"
                      : "general.metrics.backendMemory",
                  )
                : t("about.notReported"),
            },
            {
              label: t("general.metrics.summaryRetention"),
              value: draft?.summaryRetentionDays || String(defaults.summaryRetentionDays),
            },
          ]}
        >
          {t("general.metrics.connectTitle")}
        </GuideHoverCard>
      }
      description={t("general.metrics.connectHint")}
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
            id="connect-metric-enabled"
            label={t("general.metrics.enabled")}
            checked={draft.enabled}
            disabled={section.locked}
            onChange={(enabled) => section.updateDraft((prev) => ({ ...prev, enabled }))}
          />

          <StoreBackendRow
            value={displayedBackend}
            persistentSupported={persistentSupported}
            disabled={section.locked}
            onChange={handleBackendChange}
          />

          <div className="grid min-w-0 items-start gap-3 border-t border-hairline/70 pt-3.5 sm:grid-cols-2">
            <FormField
              htmlFor="connect-retention-1m"
              label={t("general.metrics.retention1m")}
              error={formatValidationIssue(t, errors.retention1mDays)}
            >
              <Input
                id="connect-retention-1m"
                inputMode="numeric"
                disabled={section.locked}
                value={draft.retention1mDays}
                placeholder={defaultPlaceholder(t, defaults.retention1mDays)}
                aria-invalid={Boolean(errors.retention1mDays)}
                aria-describedby={errors.retention1mDays ? "connect-retention-1m-error" : undefined}
                onChange={(e) => {
                  const retention1mDays = e.currentTarget.value;
                  section.updateDraft((prev) => ({ ...prev, retention1mDays }));
                }}
              />
            </FormField>

            <FormField
              htmlFor="connect-retention-1h"
              label={t("general.metrics.retention1h")}
              error={formatValidationIssue(t, errors.retention1hDays)}
            >
              <Input
                id="connect-retention-1h"
                inputMode="numeric"
                disabled={section.locked}
                value={draft.retention1hDays}
                placeholder={defaultPlaceholder(t, defaults.retention1hDays)}
                aria-invalid={Boolean(errors.retention1hDays)}
                aria-describedby={errors.retention1hDays ? "connect-retention-1h-error" : undefined}
                onChange={(e) => {
                  const retention1hDays = e.currentTarget.value;
                  section.updateDraft((prev) => ({ ...prev, retention1hDays }));
                }}
              />
            </FormField>

            <FormField
              htmlFor="connect-retention-1d"
              label={t("general.metrics.retention1d")}
              error={formatValidationIssue(t, errors.retention1dDays)}
            >
              <Input
                id="connect-retention-1d"
                inputMode="numeric"
                disabled={section.locked}
                value={draft.retention1dDays}
                placeholder={defaultPlaceholder(t, defaults.retention1dDays)}
                aria-invalid={Boolean(errors.retention1dDays)}
                aria-describedby={errors.retention1dDays ? "connect-retention-1d-error" : undefined}
                onChange={(e) => {
                  const retention1dDays = e.currentTarget.value;
                  section.updateDraft((prev) => ({ ...prev, retention1dDays }));
                }}
              />
            </FormField>

            <FormField
              htmlFor="connect-summary-retention"
              label={t("general.metrics.summaryRetention")}
              error={formatValidationIssue(t, errors.summaryRetentionDays)}
            >
              <Input
                id="connect-summary-retention"
                inputMode="numeric"
                disabled={section.locked}
                value={draft.summaryRetentionDays}
                placeholder={defaultPlaceholder(t, defaults.summaryRetentionDays)}
                aria-invalid={Boolean(errors.summaryRetentionDays)}
                aria-describedby={errors.summaryRetentionDays ? "connect-summary-retention-error" : undefined}
                onChange={(e) => {
                  const summaryRetentionDays = e.currentTarget.value;
                  section.updateDraft((prev) => ({ ...prev, summaryRetentionDays }));
                }}
              />
            </FormField>
          </div>

          <AdvancedDisclosure open={advancedOpen} onToggle={() => setAdvancedOpen((v) => !v)}>
            <div className="grid min-w-0 items-start gap-3 sm:grid-cols-2">
              <FormField
                htmlFor="connect-max-mb"
                label={t("general.metrics.maxMb")}
                error={formatValidationIssue(t, errors.maxMb)}
              >
                <Input
                  id="connect-max-mb"
                  inputMode="numeric"
                  disabled={section.locked}
                  value={draft.maxMb}
                  placeholder={defaultPlaceholder(t, defaults.maxMb)}
                  aria-invalid={Boolean(errors.maxMb)}
                  aria-describedby={errors.maxMb ? "connect-max-mb-error" : undefined}
                  onChange={(e) => {
                    const maxMb = e.currentTarget.value;
                    section.updateDraft((prev) => ({ ...prev, maxMb }));
                  }}
                />
              </FormField>

              <FormField
                htmlFor="connect-second-window"
                label={t("general.metrics.secondWindow")}
                error={formatValidationIssue(t, errors.secondWindowMinutes)}
              >
                <Input
                  id="connect-second-window"
                  inputMode="numeric"
                  disabled={section.locked}
                  value={draft.secondWindowMinutes}
                  placeholder={defaultPlaceholder(t, defaults.secondWindowMinutes)}
                  aria-invalid={Boolean(errors.secondWindowMinutes)}
                  aria-describedby={errors.secondWindowMinutes ? "connect-second-window-error" : undefined}
                  onChange={(e) => {
                    const secondWindowMinutes = e.currentTarget.value;
                    section.updateDraft((prev) => ({ ...prev, secondWindowMinutes }));
                  }}
                />
              </FormField>

              <FormField
                htmlFor="connect-summary-max-rows"
                label={t("general.metrics.summaryMaxRows")}
                error={formatValidationIssue(t, errors.summaryMaxRows)}
              >
                <Input
                  id="connect-summary-max-rows"
                  inputMode="numeric"
                  disabled={section.locked}
                  value={draft.summaryMaxRows}
                  placeholder={defaultPlaceholder(t, defaults.summaryMaxRows)}
                  aria-invalid={Boolean(errors.summaryMaxRows)}
                  aria-describedby={errors.summaryMaxRows ? "connect-summary-max-rows-error" : undefined}
                  onChange={(e) => {
                    const summaryMaxRows = e.currentTarget.value;
                    section.updateDraft((prev) => ({ ...prev, summaryMaxRows }));
                  }}
                />
              </FormField>

              <FormField
                htmlFor="connect-write-batch"
                label={t("general.metrics.writeBatchSize")}
                error={formatValidationIssue(t, errors.writeBatchSize)}
              >
                <Input
                  id="connect-write-batch"
                  inputMode="numeric"
                  disabled={section.locked}
                  value={draft.writeBatchSize}
                  placeholder={defaultPlaceholder(t, defaults.writeBatchSize)}
                  aria-invalid={Boolean(errors.writeBatchSize)}
                  aria-describedby={errors.writeBatchSize ? "connect-write-batch-error" : undefined}
                  onChange={(e) => {
                    const writeBatchSize = e.currentTarget.value;
                    section.updateDraft((prev) => ({ ...prev, writeBatchSize }));
                  }}
                />
              </FormField>

              <FormField
                htmlFor="connect-flush-interval"
                label={t("general.metrics.writeFlushInterval")}
                error={formatValidationIssue(t, errors.writeFlushIntervalSecs)}
              >
                <Input
                  id="connect-flush-interval"
                  inputMode="numeric"
                  disabled={section.locked}
                  value={draft.writeFlushIntervalSecs}
                  placeholder={defaultPlaceholder(t, defaults.writeFlushIntervalSecs)}
                  aria-invalid={Boolean(errors.writeFlushIntervalSecs)}
                  aria-describedby={errors.writeFlushIntervalSecs ? "connect-flush-interval-error" : undefined}
                  onChange={(e) => {
                    const writeFlushIntervalSecs = e.currentTarget.value;
                    section.updateDraft((prev) => ({ ...prev, writeFlushIntervalSecs }));
                  }}
                />
              </FormField>

              <FormField
                htmlFor="connect-cleanup-interval"
                label={t("general.metrics.cleanupInterval")}
                error={formatValidationIssue(t, errors.cleanupIntervalSecs)}
              >
                <Input
                  id="connect-cleanup-interval"
                  inputMode="numeric"
                  disabled={section.locked}
                  value={draft.cleanupIntervalSecs}
                  placeholder={defaultPlaceholder(t, defaults.cleanupIntervalSecs)}
                  aria-invalid={Boolean(errors.cleanupIntervalSecs)}
                  aria-describedby={errors.cleanupIntervalSecs ? "connect-cleanup-interval-error" : undefined}
                  onChange={(e) => {
                    const cleanupIntervalSecs = e.currentTarget.value;
                    section.updateDraft((prev) => ({ ...prev, cleanupIntervalSecs }));
                  }}
                />
              </FormField>

              <FormField
                htmlFor="connect-cleanup-slice"
                label={t("general.metrics.cleanupSliceWindow")}
                error={formatValidationIssue(t, errors.cleanupSliceWindowSecs)}
              >
                <Input
                  id="connect-cleanup-slice"
                  inputMode="numeric"
                  disabled={section.locked}
                  value={draft.cleanupSliceWindowSecs}
                  placeholder={defaultPlaceholder(t, defaults.cleanupSliceWindowSecs)}
                  aria-invalid={Boolean(errors.cleanupSliceWindowSecs)}
                  aria-describedby={errors.cleanupSliceWindowSecs ? "connect-cleanup-slice-error" : undefined}
                  onChange={(e) => {
                    const cleanupSliceWindowSecs = e.currentTarget.value;
                    section.updateDraft((prev) => ({ ...prev, cleanupSliceWindowSecs }));
                  }}
                />
              </FormField>

              <FormField
                htmlFor="connect-cleanup-budget"
                label={t("general.metrics.cleanupTimeBudget")}
                error={formatValidationIssue(t, errors.cleanupTimeBudgetSecs)}
              >
                <Input
                  id="connect-cleanup-budget"
                  inputMode="numeric"
                  disabled={section.locked}
                  value={draft.cleanupTimeBudgetSecs}
                  placeholder={defaultPlaceholder(t, defaults.cleanupTimeBudgetSecs)}
                  aria-invalid={Boolean(errors.cleanupTimeBudgetSecs)}
                  aria-describedby={errors.cleanupTimeBudgetSecs ? "connect-cleanup-budget-error" : undefined}
                  onChange={(e) => {
                    const cleanupTimeBudgetSecs = e.currentTarget.value;
                    section.updateDraft((prev) => ({ ...prev, cleanupTimeBudgetSecs }));
                  }}
                />
              </FormField>
            </div>
          </AdvancedDisclosure>
        </>
      ) : null}
    </ConfigSectionCard>
  );
}

export function DnsMetricCard({ persistentSupported }: { persistentSupported: boolean | null }) {
  const { t } = useTranslation();
  const [advancedOpen, setAdvancedOpen] = useState(false);

  const section = useConfigSection({
    sectionKey: "dnsMetric",
    fetch: systemConfigSections.dnsMetric.fetch,
    save: systemConfigSections.dnsMetric.save,
    getConfig: (snapshot) => snapshot.config,
    fromSnapshot: dnsMetricDraftFromSnapshot,
    isDirty: isDnsMetricDraftDirty,
    validate: validateAndBuildDnsMetricPatch,
    onValidationError: (errs) => {
      if (
        errs.maxMb ||
        errs.writeFlushIntervalSecs ||
        errs.cleanupIntervalSecs ||
        errs.cleanupSliceWindowSecs ||
        errs.cleanupTimeBudgetSecs
      ) {
        setAdvancedOpen(true);
      }
    },
  });

  const draft = section.draft;
  const errors = section.fieldErrors;
  const displayedBackend = resolveMetricBackend(draft?.backend, persistentSupported);
  const defaultBackend = resolveMetricBackend(null, persistentSupported);
  const defaults = UPSTREAM_CONFIG_DEFAULTS.dnsMetric;

  function handleBackendChange(next: MetricStoreBackend) {
    const omittedOnServer = section.config?.store?.backend === undefined;
    const nextDraftBackend = omittedOnServer && next === defaultBackend ? null : next;
    section.updateDraft((prev) => ({ ...prev, backend: nextDraftBackend }));
  }

  return (
    <ConfigSectionCard
      slot="config-dns-metric"
      icon={BarChart3}
      title={
        <GuideHoverCard
          topic="metricStorage"
          facts={[
            {
              label: t("general.metrics.backend"),
              value: draft
                ? t(
                    displayedBackend === "sqlite"
                      ? "general.metrics.backendSqlite"
                      : "general.metrics.backendMemory",
                  )
                : t("about.notReported"),
            },
            {
              label: t("general.metrics.retentionDays"),
              value: draft?.retentionDays || String(defaults.retentionDays),
            },
          ]}
        >
          {t("general.metrics.dnsTitle")}
        </GuideHoverCard>
      }
      description={t("general.metrics.dnsHint")}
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
            id="dns-metric-enabled"
            label={t("general.metrics.enabled")}
            checked={draft.enabled}
            disabled={section.locked}
            onChange={(enabled) => section.updateDraft((prev) => ({ ...prev, enabled }))}
          />

          <StoreBackendRow
            value={displayedBackend}
            persistentSupported={persistentSupported}
            disabled={section.locked}
            onChange={handleBackendChange}
          />

          <div className="grid min-w-0 items-start gap-3 border-t border-hairline/70 pt-3.5 sm:grid-cols-2">
            <FormField
              htmlFor="dns-retention-days"
              label={t("general.metrics.retentionDays")}
              error={formatValidationIssue(t, errors.retentionDays)}
            >
              <Input
                id="dns-retention-days"
                inputMode="numeric"
                disabled={section.locked}
                value={draft.retentionDays}
                placeholder={defaultPlaceholder(t, defaults.retentionDays)}
                aria-invalid={Boolean(errors.retentionDays)}
                aria-describedby={errors.retentionDays ? "dns-retention-days-error" : undefined}
                onChange={(e) => {
                  const retentionDays = e.currentTarget.value;
                  section.updateDraft((prev) => ({ ...prev, retentionDays }));
                }}
              />
            </FormField>

            <FormField
              htmlFor="dns-retention-1m"
              label={t("general.metrics.retention1m")}
              error={formatValidationIssue(t, errors.retention1mDays)}
            >
              <Input
                id="dns-retention-1m"
                inputMode="numeric"
                disabled={section.locked}
                value={draft.retention1mDays}
                placeholder={defaultPlaceholder(t, defaults.retention1mDays)}
                aria-invalid={Boolean(errors.retention1mDays)}
                aria-describedby={errors.retention1mDays ? "dns-retention-1m-error" : undefined}
                onChange={(e) => {
                  const retention1mDays = e.currentTarget.value;
                  section.updateDraft((prev) => ({ ...prev, retention1mDays }));
                }}
              />
            </FormField>
          </div>

          <AdvancedDisclosure open={advancedOpen} onToggle={() => setAdvancedOpen((v) => !v)}>
            <div className="grid min-w-0 items-start gap-3 sm:grid-cols-2">
              <FormField
                htmlFor="dns-max-mb"
                label={t("general.metrics.maxMb")}
                error={formatValidationIssue(t, errors.maxMb)}
              >
                <Input
                  id="dns-max-mb"
                  inputMode="numeric"
                  disabled={section.locked}
                  value={draft.maxMb}
                  placeholder={defaultPlaceholder(t, defaults.maxMb)}
                  aria-invalid={Boolean(errors.maxMb)}
                  aria-describedby={errors.maxMb ? "dns-max-mb-error" : undefined}
                  onChange={(e) => {
                    const maxMb = e.currentTarget.value;
                    section.updateDraft((prev) => ({ ...prev, maxMb }));
                  }}
                />
              </FormField>

              <FormField
                htmlFor="dns-flush-interval"
                label={t("general.metrics.writeFlushInterval")}
                error={formatValidationIssue(t, errors.writeFlushIntervalSecs)}
              >
                <Input
                  id="dns-flush-interval"
                  inputMode="numeric"
                  disabled={section.locked}
                  value={draft.writeFlushIntervalSecs}
                  placeholder={defaultPlaceholder(t, defaults.writeFlushIntervalSecs)}
                  aria-invalid={Boolean(errors.writeFlushIntervalSecs)}
                  aria-describedby={errors.writeFlushIntervalSecs ? "dns-flush-interval-error" : undefined}
                  onChange={(e) => {
                    const writeFlushIntervalSecs = e.currentTarget.value;
                    section.updateDraft((prev) => ({ ...prev, writeFlushIntervalSecs }));
                  }}
                />
              </FormField>

              <FormField
                htmlFor="dns-cleanup-interval"
                label={t("general.metrics.cleanupInterval")}
                error={formatValidationIssue(t, errors.cleanupIntervalSecs)}
              >
                <Input
                  id="dns-cleanup-interval"
                  inputMode="numeric"
                  disabled={section.locked}
                  value={draft.cleanupIntervalSecs}
                  placeholder={defaultPlaceholder(t, defaults.cleanupIntervalSecs)}
                  aria-invalid={Boolean(errors.cleanupIntervalSecs)}
                  aria-describedby={errors.cleanupIntervalSecs ? "dns-cleanup-interval-error" : undefined}
                  onChange={(e) => {
                    const cleanupIntervalSecs = e.currentTarget.value;
                    section.updateDraft((prev) => ({ ...prev, cleanupIntervalSecs }));
                  }}
                />
              </FormField>

              <FormField
                htmlFor="dns-cleanup-slice"
                label={t("general.metrics.cleanupSliceWindow")}
                error={formatValidationIssue(t, errors.cleanupSliceWindowSecs)}
              >
                <Input
                  id="dns-cleanup-slice"
                  inputMode="numeric"
                  disabled={section.locked}
                  value={draft.cleanupSliceWindowSecs}
                  placeholder={defaultPlaceholder(t, defaults.cleanupSliceWindowSecs)}
                  aria-invalid={Boolean(errors.cleanupSliceWindowSecs)}
                  aria-describedby={errors.cleanupSliceWindowSecs ? "dns-cleanup-slice-error" : undefined}
                  onChange={(e) => {
                    const cleanupSliceWindowSecs = e.currentTarget.value;
                    section.updateDraft((prev) => ({ ...prev, cleanupSliceWindowSecs }));
                  }}
                />
              </FormField>

              <FormField
                htmlFor="dns-cleanup-budget"
                label={t("general.metrics.cleanupTimeBudget")}
                error={formatValidationIssue(t, errors.cleanupTimeBudgetSecs)}
              >
                <Input
                  id="dns-cleanup-budget"
                  inputMode="numeric"
                  disabled={section.locked}
                  value={draft.cleanupTimeBudgetSecs}
                  placeholder={defaultPlaceholder(t, defaults.cleanupTimeBudgetSecs)}
                  aria-invalid={Boolean(errors.cleanupTimeBudgetSecs)}
                  aria-describedby={errors.cleanupTimeBudgetSecs ? "dns-cleanup-budget-error" : undefined}
                  onChange={(e) => {
                    const cleanupTimeBudgetSecs = e.currentTarget.value;
                    section.updateDraft((prev) => ({ ...prev, cleanupTimeBudgetSecs }));
                  }}
                />
              </FormField>
            </div>
          </AdvancedDisclosure>
        </>
      ) : null}
    </ConfigSectionCard>
  );
}
