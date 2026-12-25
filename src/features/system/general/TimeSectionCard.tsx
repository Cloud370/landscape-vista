import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Clock, RefreshCw } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { FormError, FormField, Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { sessionManager } from "@/lib/api/session";
import {
  fetchTimeSyncStatus,
  systemConfigSections,
  triggerTimeSync,
} from "@/lib/api/system-config";
import {
  isTimeDraftDirty,
  normalizeEpochMs,
  timeDraftFromSnapshot,
  timeSyncBadgeTone,
  validateAndBuildTimePatch,
  type TimeSyncStatus,
} from "@/lib/domain/system-config-forms";
import { queryKeys } from "@/lib/query-keys";
import { cn } from "@/lib/utils";
import {
  AdvancedDisclosure,
  ConfigSectionCard,
  SwitchRow,
  formatValidationIssue,
  useConfigSection,
} from "./SectionPrimitives";

function TimeSyncStatusStrip({
  status,
  isPending,
  isError,
}: {
  status?: TimeSyncStatus;
  isPending: boolean;
  isError: boolean;
}) {
  const { t, i18n } = useTranslation();

  if (isPending && !status) {
    return (
      <div className="border-b border-hairline bg-surface-subtle/50 px-4 py-3 text-xs text-muted sm:px-5">
        {t("about.loading")}
      </div>
    );
  }
  if (isError || !status) {
    return (
      <div className="border-b border-hairline bg-surface-subtle/50 px-4 py-3 text-xs text-muted sm:px-5">
        {t("general.time.statusUnavailable")}
      </div>
    );
  }

  const tone = timeSyncBadgeTone(status);
  const lastSyncMs = normalizeEpochMs(status.last_success_at);
  const lastSyncDate = lastSyncMs ? new Date(lastSyncMs) : null;
  const offsetText =
    status.last_offset_ms != null
      ? status.last_delay_ms != null
        ? t("general.time.offsetAndDelay", {
            offset: status.last_offset_ms.toFixed(1),
            delay: status.last_delay_ms.toFixed(1),
          })
        : t("general.time.offsetValue", { offset: status.last_offset_ms.toFixed(1) })
      : t("about.notReported");

  return (
    <div
      data-slot="time-sync-status"
      className="space-y-2.5 border-b border-hairline bg-surface-subtle/45 px-4 py-3.5 sm:px-5"
    >
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant={tone} dot>
          {t(`general.time.stage.${status.sync_stage}`)}
        </Badge>
        <span className="text-xs text-muted">
          {t(`general.time.action.${status.last_action}`)}
        </span>
        {status.next_attempt_in_secs != null && status.enabled ? (
          <span className="ml-auto text-xs text-hint tabular-nums">
            {t("general.time.statusNextAttempt")}:{" "}
            {t("general.time.seconds", { count: status.next_attempt_in_secs })}
          </span>
        ) : null}
      </div>

      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs lg:grid-cols-4">
        <div className="min-w-0 space-y-0.5">
          <dt className="text-muted">{t("general.time.statusSource")}</dt>
          <dd className="font-medium text-ink">
            {t(`general.time.source.${status.current_source}`)}
          </dd>
        </div>
        <div className="min-w-0 space-y-0.5">
          <dt className="text-muted">{t("general.time.statusLastSync")}</dt>
          <dd className="font-medium text-ink tabular-nums">
            {lastSyncDate ? (
              <time dateTime={lastSyncDate.toISOString()}>
                {lastSyncDate.toLocaleTimeString(i18n.language, { hour12: false })}
              </time>
            ) : (
              t("about.notReported")
            )}
          </dd>
        </div>
        <div className="min-w-0 space-y-0.5">
          <dt className="text-muted">{t("general.time.statusOffset")}</dt>
          <dd className="font-mono text-[11px] font-medium text-ink tabular-nums">
            {offsetText}
          </dd>
        </div>
        <div className="min-w-0 space-y-0.5">
          <dt className="text-muted">{t("general.time.statusServer")}</dt>
          <dd className="truncate font-mono text-[11px] font-medium text-ink">
            {status.last_server || t("about.notReported")}
          </dd>
        </div>
      </dl>

      {status.last_error ? <FormError>{status.last_error}</FormError> : null}
    </div>
  );
}

export function TimeSectionCard() {
  const { t } = useTranslation();
  const { notify } = useToast();
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [syncing, setSyncing] = useState(false);

  const statusQuery = useQuery({
    queryKey: [...queryKeys.config.all, "time-sync-status"],
    retry: false,
    refetchOnWindowFocus: false,
    queryFn: ({ signal }) => fetchTimeSyncStatus(signal),
  });

  const section = useConfigSection({
    sectionKey: "time",
    fetch: systemConfigSections.time.fetch,
    save: systemConfigSections.time.save,
    getConfig: (snapshot) => snapshot.time,
    fromSnapshot: timeDraftFromSnapshot,
    isDirty: isTimeDraftDirty,
    validate: validateAndBuildTimePatch,
  });

  async function handleSyncNow() {
    if (syncing) return;
    const generation = sessionManager.getGeneration();
    setSyncing(true);
    const result = await triggerTimeSync();
    setSyncing(false);
    if (sessionManager.getGeneration() !== generation) return;
    if (result.kind === "success") {
      notify(t("general.time.syncTriggered"), "success");
      void statusQuery.refetch();
    } else {
      notify(t("general.time.syncFailed"), "error");
    }
  }

  const syncStatus = statusQuery.data;
  const draft = section.draft;
  const errors = section.fieldErrors;

  return (
    <ConfigSectionCard
      slot="config-time"
      icon={Clock}
      title={t("general.time.title")}
      titleAddon={
        <GuideHoverCard
          topic="timeSync"
          facts={[
            {
              label: t("general.time.statusSource"),
              value: syncStatus
                ? t(`general.time.source.${syncStatus.current_source}`)
                : t("about.notReported"),
            },
            {
              label: t("general.time.statusServer"),
              value: syncStatus?.last_server ?? t("about.notReported"),
            },
          ]}
        />
      }
      headerActions={
        <Button
          type="button"
          size="xs"
          variant="secondary"
          data-action="sync-time-now"
          disabled={syncing}
          onClick={() => void handleSyncNow()}
        >
          <RefreshCw
            className={cn("size-3", syncing && "motion-safe:animate-spin")}
            strokeWidth={1.7}
          />
          {t(syncing ? "general.time.syncing" : "general.time.syncNow")}
        </Button>
      }
      topSlot={
        <TimeSyncStatusStrip
          status={syncStatus}
          isPending={statusQuery.isPending}
          isError={statusQuery.isError}
        />
      }
      isPending={section.query.isPending}
      isError={section.query.isError}
      hasData={Boolean(draft)}
      onRetryLoad={() => void section.query.refetch()}
      staleConflict={section.staleConflict}
      reloading={section.reloading}
      onReload={() => void section.reload()}
      cardError={section.cardError}
      dirty={section.dirty}
      saving={section.saving}
      onReset={section.reset}
      onSubmit={(e) => void section.submit(e)}
    >
      {draft ? (
        <>
          <SwitchRow
            id="time-enabled"
            label={t("general.time.enabled")}
            hint={t("general.time.enabledHint")}
            checked={draft.enabled}
            disabled={section.saving}
            onChange={(enabled) => section.updateDraft((prev) => ({ ...prev, enabled }))}
          />

          <div className="grid min-w-0 items-start gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
            <FormField
              htmlFor="time-servers"
              label={t("general.time.servers")}
              error={formatValidationIssue(t, errors.serversText)}
            >
              <textarea
                id="time-servers"
                rows={3}
                spellCheck={false}
                disabled={section.saving}
                value={draft.serversText}
                placeholder={t("general.time.serversPlaceholder")}
                aria-invalid={Boolean(errors.serversText)}
                aria-describedby={errors.serversText ? "time-servers-error" : "time-servers-hint"}
                onChange={(e) => {
                  const serversText = e.currentTarget.value;
                  section.updateDraft((prev) => ({ ...prev, serversText }));
                }}
                className="min-h-20 w-full min-w-0 rounded-control border border-hairline bg-surface px-3 py-2 font-mono text-xs leading-5 text-ink shadow-card outline-none transition-[border-color,box-shadow] placeholder:text-hint hover:border-muted/40 focus:border-accent focus:ring-3 focus:ring-accent/10 disabled:cursor-not-allowed disabled:opacity-60 aria-[invalid=true]:border-danger/60"
              />
              <p id="time-servers-hint" className="text-xs text-muted">
                {t("general.time.serversHint")}
              </p>
            </FormField>

            <FormField
              htmlFor="time-sync-interval"
              label={t("general.time.syncInterval")}
              error={formatValidationIssue(t, errors.syncIntervalSecs)}
            >
              <Input
                id="time-sync-interval"
                inputMode="numeric"
                disabled={section.saving}
                value={draft.syncIntervalSecs}
                aria-invalid={Boolean(errors.syncIntervalSecs)}
                aria-describedby={errors.syncIntervalSecs ? "time-sync-interval-error" : undefined}
                onChange={(e) => {
                  const syncIntervalSecs = e.currentTarget.value;
                  section.updateDraft((prev) => ({ ...prev, syncIntervalSecs }));
                }}
              />
            </FormField>
          </div>

          <AdvancedDisclosure open={advancedOpen} onToggle={() => setAdvancedOpen((v) => !v)}>
            <div className="grid min-w-0 items-start gap-3 sm:grid-cols-3">
              <FormField
                htmlFor="time-timeout"
                label={t("general.time.timeout")}
                error={formatValidationIssue(t, errors.timeoutSecs)}
              >
                <Input
                  id="time-timeout"
                  inputMode="numeric"
                  disabled={section.saving}
                  value={draft.timeoutSecs}
                  aria-invalid={Boolean(errors.timeoutSecs)}
                  aria-describedby={errors.timeoutSecs ? "time-timeout-error" : undefined}
                  onChange={(e) => {
                    const timeoutSecs = e.currentTarget.value;
                    section.updateDraft((prev) => ({ ...prev, timeoutSecs }));
                  }}
                />
              </FormField>

              <FormField
                htmlFor="time-step-threshold"
                label={t("general.time.stepThreshold")}
                error={formatValidationIssue(t, errors.stepThresholdMs)}
              >
                <Input
                  id="time-step-threshold"
                  inputMode="numeric"
                  disabled={section.saving}
                  value={draft.stepThresholdMs}
                  aria-invalid={Boolean(errors.stepThresholdMs)}
                  aria-describedby={errors.stepThresholdMs ? "time-step-threshold-error" : undefined}
                  onChange={(e) => {
                    const stepThresholdMs = e.currentTarget.value;
                    section.updateDraft((prev) => ({ ...prev, stepThresholdMs }));
                  }}
                />
              </FormField>

              <FormField
                htmlFor="time-samples"
                label={t("general.time.samplesPerServer")}
                error={formatValidationIssue(t, errors.samplesPerServer)}
              >
                <Input
                  id="time-samples"
                  inputMode="numeric"
                  disabled={section.saving}
                  value={draft.samplesPerServer}
                  aria-invalid={Boolean(errors.samplesPerServer)}
                  aria-describedby={errors.samplesPerServer ? "time-samples-error" : undefined}
                  onChange={(e) => {
                    const samplesPerServer = e.currentTarget.value;
                    section.updateDraft((prev) => ({ ...prev, samplesPerServer }));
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
