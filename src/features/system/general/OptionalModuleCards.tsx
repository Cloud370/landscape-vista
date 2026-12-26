import { Link } from "react-router";
import { useTranslation } from "react-i18next";
import { ArrowLeftRight, MemoryStick } from "lucide-react";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { FormField, Input } from "@/components/ui/input";
import { systemConfigSections } from "@/lib/api/system-config";
import {
  UPSTREAM_CONFIG_DEFAULTS,
  gatewayDraftFromSnapshot,
  isGatewayDraftDirty,
  isSelfMonitorDraftDirty,
  selfMonitorDraftFromSnapshot,
  validateAndBuildGatewayPatch,
  validateAndBuildSelfMonitorPatch,
} from "@/lib/domain/system-config-forms";
import {
  ConfigSectionCard,
  SwitchRow,
  defaultPlaceholder,
  formatValidationIssue,
  useConfigSection,
} from "./SectionPrimitives";

export function SelfMonitorCard({ persistentSupported }: { persistentSupported: boolean | null }) {
  const { t } = useTranslation();
  const section = useConfigSection({
    sectionKey: "selfMonitor",
    fetch: systemConfigSections.selfMonitor.fetch,
    save: systemConfigSections.selfMonitor.save,
    getConfig: (snapshot) => snapshot.config,
    fromSnapshot: selfMonitorDraftFromSnapshot,
    isDirty: isSelfMonitorDraftDirty,
    validate: validateAndBuildSelfMonitorPatch,
  });

  const draft = section.draft;
  const errors = section.fieldErrors;

  return (
    <ConfigSectionCard
      slot="config-self-monitor"
      icon={MemoryStick}
      title={
        <GuideHoverCard
          topic="processMemory"
          facts={[
            {
              label: t("general.selfMonitor.retentionDays"),
              value: draft?.retentionDays || String(UPSTREAM_CONFIG_DEFAULTS.selfMonitor.retentionDays),
            },
          ]}
        >
          {t("general.selfMonitor.title")}
        </GuideHoverCard>
      }
      description={t("general.selfMonitor.enabledHint")}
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
            id="self-monitor-enabled"
            label={t("general.selfMonitor.enabled")}
            checked={draft.enabled}
            disabled={section.locked}
            onChange={(enabled) => section.updateDraft((prev) => ({ ...prev, enabled }))}
          />

          <SwitchRow
            id="self-monitor-history"
            label={t("general.selfMonitor.historyEnabled")}
            info={persistentSupported === false ? t("general.selfMonitor.historyUnavailable") : undefined}
            checked={draft.historyEnabled}
            disabled={section.locked}
            onChange={(historyEnabled) => section.updateDraft((prev) => ({ ...prev, historyEnabled }))}
          />

          <div className="border-t border-hairline/70 pt-3.5">
            <FormField
              htmlFor="self-monitor-retention"
            label={t("general.selfMonitor.retentionDays")}
            error={formatValidationIssue(t, errors.retentionDays)}
          >
            <Input
              id="self-monitor-retention"
              inputMode="numeric"
              disabled={section.locked}
              value={draft.retentionDays}
              placeholder={defaultPlaceholder(t, UPSTREAM_CONFIG_DEFAULTS.selfMonitor.retentionDays)}
              aria-invalid={Boolean(errors.retentionDays)}
              aria-describedby={errors.retentionDays ? "self-monitor-retention-error" : undefined}
              onChange={(e) => {
                const retentionDays = e.currentTarget.value;
                section.updateDraft((prev) => ({ ...prev, retentionDays }));
              }}
            />
          </FormField>
          </div>
        </>
      ) : null}
    </ConfigSectionCard>
  );
}

export function GatewayConfigCard() {
  const { t } = useTranslation();
  const section = useConfigSection({
    sectionKey: "gateway",
    fetch: systemConfigSections.gateway.fetch,
    save: systemConfigSections.gateway.save,
    getConfig: (snapshot) => snapshot.gateway,
    fromSnapshot: gatewayDraftFromSnapshot,
    isDirty: isGatewayDraftDirty,
    validate: validateAndBuildGatewayPatch,
    savedMessageKey: "general.gateway.saved",
  });

  const draft = section.draft;
  const errors = section.fieldErrors;

  return (
    <ConfigSectionCard
      slot="config-gateway"
      icon={ArrowLeftRight}
      title={
        <GuideHoverCard
          topic="gatewayReverseProxy"
          facts={[
            { label: t("general.gateway.httpPort"), value: `:${draft?.httpPort.trim() || UPSTREAM_CONFIG_DEFAULTS.gateway.httpPort}` },
            { label: t("general.gateway.httpsPort"), value: `:${draft?.httpsPort.trim() || UPSTREAM_CONFIG_DEFAULTS.gateway.httpsPort}` },
          ]}
        >
          {t("general.gateway.title")}
        </GuideHoverCard>
      }
      description={t("general.gateway.enableHint")}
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
            id="gateway-enable"
            label={t("general.gateway.enable")}
            checked={draft.enable}
            disabled={section.locked}
            onChange={(enable) => section.updateDraft((prev) => ({ ...prev, enable }))}
          />

          <div className="grid min-w-0 items-start gap-3 border-t border-hairline/70 pt-3.5 sm:grid-cols-2">
            <FormField
              htmlFor="gateway-http-port"
              label={t("general.gateway.httpPort")}
              error={formatValidationIssue(t, errors.httpPort)}
            >
              <Input
                id="gateway-http-port"
                inputMode="numeric"
                disabled={section.locked}
                value={draft.httpPort}
                placeholder={defaultPlaceholder(t, UPSTREAM_CONFIG_DEFAULTS.gateway.httpPort)}
                aria-invalid={Boolean(errors.httpPort)}
                aria-describedby={errors.httpPort ? "gateway-http-port-error" : undefined}
                onChange={(e) => {
                  const httpPort = e.currentTarget.value;
                  section.updateDraft((prev) => ({ ...prev, httpPort }));
                }}
              />
            </FormField>

            <FormField
              htmlFor="gateway-https-port"
              label={t("general.gateway.httpsPort")}
              error={formatValidationIssue(t, errors.httpsPort)}
            >
              <Input
                id="gateway-https-port"
                inputMode="numeric"
                disabled={section.locked}
                value={draft.httpsPort}
                placeholder={defaultPlaceholder(t, UPSTREAM_CONFIG_DEFAULTS.gateway.httpsPort)}
                aria-invalid={Boolean(errors.httpsPort)}
                aria-describedby={errors.httpsPort ? "gateway-https-port-error" : undefined}
                onChange={(e) => {
                  const httpsPort = e.currentTarget.value;
                  section.updateDraft((prev) => ({ ...prev, httpsPort }));
                }}
              />
            </FormField>
          </div>
          <p className="text-xs leading-5 text-muted">
            {t("general.gateway.restartHint")}{" "}
            <Link to="/services/gateway" className="font-medium text-accent outline-accent hover:underline focus-visible:outline-2">
              {t("general.gateway.openService")}
            </Link>
          </p>
        </>
      ) : null}
    </ConfigSectionCard>
  );
}
