import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Clock, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { FormField, Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { sessionManager } from "@/lib/api/session";
import {
  fetchTimeSyncStatus,
  systemConfigSections,
  triggerTimeSync,
} from "@/lib/api/system-config";
import {
  UPSTREAM_CONFIG_DEFAULTS,
  isTimeDraftDirty,
  parseNtpServers,
  timeDraftFromSnapshot,
  validateAndBuildTimePatch,
} from "@/lib/domain/system-config-forms";
import { queryKeys } from "@/lib/query-keys";
import { cn } from "@/lib/utils";
import { useCachedUiConfig } from "./general-cache";
import {
  AdvancedDisclosure,
  ConfigSectionCard,
  SwitchRow,
  defaultPlaceholder,
  formatValidationIssue,
  useConfigSection,
} from "./SectionPrimitives";
import { TimeOffsetDial, formatCompactDuration } from "./TimeOffsetDial";

const SYNC_POLL_LIMIT = 6;
const SYNC_POLL_INITIAL_MS = 250;
const SYNC_POLL_INTERVAL_MS = 1000;

export function TimeSectionCard() {
  const { t } = useTranslation();
  const { notify } = useToast();
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [polling, setPolling] = useState(false);
  const pollRef = useRef<{ timer: number | null; runId: number }>({ timer: null, runId: 0 });
  const uiConfigQuery = useCachedUiConfig();

  useEffect(() => {
    const tracker = pollRef.current;
    return () => {
      tracker.runId += 1;
      if (tracker.timer !== null) {
        window.clearTimeout(tracker.timer);
        tracker.timer = null;
      }
    };
  }, []);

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
    onValidationError: (errs) => {
      if (errs.timeoutSecs || errs.stepThresholdMs || errs.samplesPerServer) {
        setAdvancedOpen(true);
      }
    },
  });

  function cancelSyncPolling() {
    pollRef.current.runId += 1;
    if (pollRef.current.timer !== null) {
      window.clearTimeout(pollRef.current.timer);
      pollRef.current.timer = null;
    }
    setPolling(false);
  }

  function startBoundedPoll(previousAttemptAt: number | null, generation: number) {
    cancelSyncPolling();
    const runId = pollRef.current.runId;
    setPolling(true);

    const schedule = (attempt: number) => {
      const delayMs = attempt === 1 ? SYNC_POLL_INITIAL_MS : SYNC_POLL_INTERVAL_MS;
      pollRef.current.timer = window.setTimeout(async () => {
        pollRef.current.timer = null;
        if (pollRef.current.runId !== runId || sessionManager.getGeneration() !== generation) {
          return;
        }
        const res = await statusQuery.refetch();
        if (pollRef.current.runId !== runId || sessionManager.getGeneration() !== generation) {
          return;
        }
        const nextAttemptAt = res.data?.last_attempt_at ?? null;
        const updated = nextAttemptAt !== null && nextAttemptAt !== previousAttemptAt;
        if (updated || attempt >= SYNC_POLL_LIMIT) {
          setPolling(false);
          return;
        }
        schedule(attempt + 1);
      }, delayMs);
    };

    schedule(1);
  }

  const syncStatus = statusQuery.data;
  const syncDisabled = syncStatus
    ? !syncStatus.enabled
    : (section.config?.enabled ?? UPSTREAM_CONFIG_DEFAULTS.time.enabled) !== true;

  async function handleSyncNow() {
    if (syncing || polling || syncDisabled || section.locked) return;
    const generation = sessionManager.getGeneration();
    const previousAttemptAt = syncStatus?.last_attempt_at ?? null;
    setSyncing(true);
    const result = await triggerTimeSync();
    setSyncing(false);
    if (sessionManager.getGeneration() !== generation) return;
    if (result.kind === "success") {
      notify(t("general.time.syncTriggered"), "success");
      startBoundedPoll(previousAttemptAt, generation);
      return;
    }
    const errorId =
      result.error && typeof result.error === "object" && "errorId" in result.error
        ? result.error.errorId
        : null;
    notify(
      t(errorId === "time.sync_disabled" ? "general.time.syncDisabled" : "general.time.syncFailed"),
      "error",
    );
  }

  const draft = section.draft;
  const errors = section.fieldErrors;
  const syncBusy = syncing || polling;
  const configuredServers = draft ? parseNtpServers(draft.serversText) : [];
  const rawIntervalSecs = draft?.syncIntervalSecs.trim();
  const parsedIntervalSecs =
    rawIntervalSecs && /^\d+$/.test(rawIntervalSecs)
      ? Number(rawIntervalSecs)
      : UPSTREAM_CONFIG_DEFAULTS.time.syncIntervalSecs;
  const intervalReadable = formatCompactDuration(t, parsedIntervalSecs);
  const stepThresholdMs =
    section.config?.step_threshold_ms ?? UPSTREAM_CONFIG_DEFAULTS.time.stepThresholdMs;

  return (
    <ConfigSectionCard
      slot="config-time"
      icon={Clock}
      title={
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
        >
          {t("general.time.title")}
        </GuideHoverCard>
      }
      description={t("general.time.enabledHint")}
      headerActions={
        <div className="flex min-w-0 max-w-36 flex-wrap items-center justify-end gap-x-2 gap-y-1 sm:max-w-full">
          <Button
            type="button"
            size="xs"
            variant="secondary"
            data-action="sync-time-now"
            aria-describedby={section.dirty ? "sync-saved-config" : undefined}
            disabled={syncBusy || syncDisabled || section.locked}
            onClick={() => void handleSyncNow()}
          >
            <RefreshCw
              className={cn("size-3", syncBusy && "motion-safe:animate-spin")}
              strokeWidth={1.7}
            />
            {t(syncBusy ? "general.time.syncing" : "general.time.syncNow")}
          </Button>
          {section.dirty ? (
            <p id="sync-saved-config" className="text-right text-xs text-muted">{t("general.time.syncUsesSaved")}</p>
          ) : null}
        </div>
      }
      topSlot={
        <TimeOffsetDial
          variant="inline"
          status={syncStatus}
          isPending={statusQuery.isPending}
          isError={statusQuery.isError}
          stepThresholdMs={stepThresholdMs}
          routerTimeZone={uiConfigQuery.data?.ui.timezone}
        />
      }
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
            id="time-enabled"
            label={t("general.time.enabled")}
            checked={draft.enabled}
            disabled={section.locked}
            onChange={(enabled) => section.updateDraft((prev) => ({ ...prev, enabled }))}
          />

          <div className="grid min-w-0 items-start gap-4 @min-[36rem]/general-main:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]">
            <FormField
              htmlFor="time-servers"
              label={t("general.time.servers")}
              error={formatValidationIssue(t, errors.serversText)}
            >
              <textarea
                id="time-servers"
                rows={3}
                spellCheck={false}
                disabled={section.locked}
                value={draft.serversText}
                placeholder={t("general.time.serversPlaceholder")}
                aria-invalid={Boolean(errors.serversText)}
                aria-describedby={errors.serversText ? "time-servers-error" : "time-servers-hint"}
                onChange={(e) => {
                  const serversText = e.currentTarget.value;
                  section.updateDraft((prev) => ({ ...prev, serversText }));
                }}
                className="min-h-24 w-full min-w-0 rounded-control border border-hairline bg-surface px-3 py-2 font-mono text-base leading-5 text-ink shadow-card outline-none transition-[border-color,box-shadow] placeholder:text-hint hover:border-muted/40 focus:border-accent focus:ring-3 focus:ring-accent/10 disabled:cursor-not-allowed disabled:opacity-60 aria-[invalid=true]:border-danger/60 md:text-sm"
              />
              <p id="time-servers-hint" className="text-xs text-muted">
                {t("general.time.serversHint")}
              </p>
            </FormField>

            <div className="grid min-w-0 gap-3">
              <FormField
                htmlFor="time-sync-interval"
                label={t("general.time.syncInterval")}
                error={formatValidationIssue(t, errors.syncIntervalSecs)}
              >
                <Input
                  id="time-sync-interval"
                  inputMode="numeric"
                  disabled={section.locked}
                  value={draft.syncIntervalSecs}
                  placeholder={defaultPlaceholder(t, UPSTREAM_CONFIG_DEFAULTS.time.syncIntervalSecs)}
                  aria-invalid={Boolean(errors.syncIntervalSecs)}
                  aria-describedby={errors.syncIntervalSecs ? "time-sync-interval-error" : undefined}
                  onChange={(e) => {
                    const syncIntervalSecs = e.currentTarget.value;
                    section.updateDraft((prev) => ({ ...prev, syncIntervalSecs }));
                  }}
                />
              </FormField>

              <div className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-hairline bg-surface-subtle/50 px-3 py-2 text-xs text-muted">
                <span className="tabular-nums">
                  {configuredServers.length > 0
                    ? t("general.time.serversCount", { count: configuredServers.length })
                    : t("general.time.serversBuiltIn")}
                </span>
                {intervalReadable ? (
                  <span className="font-mono text-[11px] text-hint tabular-nums">
                    {t("general.time.cadenceSummary", { duration: intervalReadable })}
                  </span>
                ) : null}
              </div>
            </div>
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
                  disabled={section.locked}
                  value={draft.timeoutSecs}
                  placeholder={defaultPlaceholder(t, UPSTREAM_CONFIG_DEFAULTS.time.timeoutSecs)}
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
                  disabled={section.locked}
                  value={draft.stepThresholdMs}
                  placeholder={defaultPlaceholder(t, UPSTREAM_CONFIG_DEFAULTS.time.stepThresholdMs)}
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
                  disabled={section.locked}
                  value={draft.samplesPerServer}
                  placeholder={defaultPlaceholder(t, UPSTREAM_CONFIG_DEFAULTS.time.samplesPerServer)}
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
