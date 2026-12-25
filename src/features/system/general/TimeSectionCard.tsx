import { useEffect, useRef, useState } from "react";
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
  UPSTREAM_CONFIG_DEFAULTS,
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
  defaultPlaceholder,
  formatValidationIssue,
  useConfigSection,
} from "./SectionPrimitives";

const SYNC_POLL_LIMIT = 6;
const SYNC_POLL_INITIAL_MS = 250;
const SYNC_POLL_INTERVAL_MS = 1000;

function hasDistinctActionDetail(status: TimeSyncStatus): boolean {
  if (status.sync_stage === "disabled") return false;
  if (status.sync_stage === "startup" && status.last_action === "startup") return false;
  if (status.sync_stage === "fallback" && status.last_action === "fallback_system") return false;
  return true;
}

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
        {hasDistinctActionDetail(status) ? (
          <span data-slot="time-sync-action" className="text-xs text-muted">
            {t(`general.time.action.${status.last_action}`)}
          </span>
        ) : null}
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
  const [polling, setPolling] = useState(false);
  const pollRef = useRef<{ timer: number | null; runId: number }>({ timer: null, runId: 0 });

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
          disabled={syncBusy || syncDisabled || section.locked}
          onClick={() => void handleSyncNow()}
        >
          <RefreshCw
            className={cn("size-3", syncBusy && "motion-safe:animate-spin")}
            strokeWidth={1.7}
          />
          {t(syncBusy ? "general.time.syncing" : "general.time.syncNow")}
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
            hint={t("general.time.enabledHint")}
            checked={draft.enabled}
            disabled={section.locked}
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
                disabled={section.locked}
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
