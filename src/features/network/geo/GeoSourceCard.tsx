import { useRef } from "react";
import {
  AlertCircle,
  Download,
  FileDown,
  Pencil,
  RefreshCw,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { FormError } from "@/components/ui/input";
import { MeterBar } from "@/components/ui/meter-bar";
import { StatusDot } from "@/components/ui/status-dot";
import { Tooltip } from "@/components/ui/tooltip";
import { cn, formatBytesInline, formatCompactBytes } from "@/lib/utils";
import {
  deriveCacheKeyState,
  deriveSourceHealthStatus,
  deriveTaskProgressView,
  describeSourceOrigin,
  type GeoSourceEntry,
} from "./geo-workbench-model";
import { formatGeoScheduleTime } from "./useGeoWorkbench";

const SOURCE_GRID = "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 px-3 sm:px-4 lg:grid-cols-[minmax(0,1.15fr)_minmax(7.75rem,0.7fr)_minmax(0,1.4fr)_5.5rem_10.5rem] xl:grid-cols-[minmax(0,1.15fr)_minmax(9rem,0.7fr)_minmax(0,1.4fr)_7rem_10.5rem]";

export function GeoLedgerColumns() {
  const { t } = useTranslation();
  return (
    <div
      aria-hidden="true"
      className={cn(
        SOURCE_GRID,
        "hidden border-b border-hairline bg-surface-subtle/60 py-1.5 text-[0.6875rem] font-medium text-muted lg:grid",
      )}
    >
      <span>{t("geo.catalog.columns.source")}</span>
      <span>{t("geo.catalog.columns.status")}</span>
      <span>{t("geo.card.cacheTitle")}</span>
      <span>{t("geo.catalog.columns.nextSync")}</span>
      <span>{t("geo.catalog.columns.actions")}</span>
    </div>
  );
}

export interface GeoCardBusyState {
  refreshing?: boolean;
  cancelling?: boolean;
  uploading?: boolean;
  downloadingDat?: boolean;
  downloadingSnapshot?: boolean;
  deleting?: boolean;
}

interface GeoSourceCardProps {
  entry: GeoSourceEntry;
  matchedKeys: readonly string[];
  dimmed: boolean;
  busy: GeoCardBusyState;
  errorMessage: string | null;
  onDismissError: () => void;
  onRefresh: (entry: GeoSourceEntry) => void;
  onCancelTask: (entry: GeoSourceEntry) => void;
  onUploadFile: (entry: GeoSourceEntry, file: File) => void;
  onDownloadFile: (entry: GeoSourceEntry, file: "dat" | "snapshot") => void;
  onEdit: (entry: GeoSourceEntry) => void;
  onDelete: (entry: GeoSourceEntry) => void;
  onInspectKey: (entry: GeoSourceEntry, key: string | null) => void;
}

export function GeoSourceCard({
  entry,
  matchedKeys,
  dimmed,
  busy,
  errorMessage,
  onDismissError,
  onRefresh,
  onCancelTask,
  onUploadFile,
  onDownloadFile,
  onEdit,
  onDelete,
  onInspectKey,
}: GeoSourceCardProps) {
  const { t, i18n } = useTranslation();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const origin = describeSourceOrigin(entry);
  const taskView = deriveTaskProgressView(entry);
  const health = deriveSourceHealthStatus(entry, Boolean(errorMessage));
  const keyState = deriveCacheKeyState(entry.keys, matchedKeys, 5);
  const isMatched = matchedKeys.length > 0;
  const matchedSet = new Set(matchedKeys);
  const narrowOverflow = keyState.kind === "ready" ? keyState.keys.length - 2 : 0;

  const scheduleText = formatGeoScheduleTime(origin.nextUpdateAt, i18n.language);

  const statusTone =
    health === "syncing"
      ? "download"
      : health === "failed"
        ? "danger"
        : health === "enabled"
          ? "healthy"
          : "hint";
  const statusHollow =
    health === "disabled" || (health === "enabled" && keyState.kind !== "ready");

  const anyBusy = Boolean(
    busy.refreshing ||
      busy.cancelling ||
      busy.uploading ||
      busy.downloadingDat ||
      busy.downloadingSnapshot ||
      busy.deleting,
  );

  const deleteTrigger = (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      data-action="delete-source"
      aria-label={t("geo.card.actions.deleteTooltip")}
      disabled={anyBusy || !entry.config.id}
    >
      <Trash2 className="size-3.5 text-danger" strokeWidth={1.7} aria-hidden="true" />
    </Button>
  );

  const sourceType = [
    t(`geo.card.origin.${origin.originType}`),
    origin.format ? t(`geo.card.format.${origin.format}`) : null,
    origin.configuredKeysCount === null ? null : origin.configuredKeysCount > 0
      ? t("geo.card.selectedKeysCount", { count: origin.configuredKeysCount })
      : t("geo.card.allKeysIncluded"),
    origin.singleKeyLabel ? t("geo.card.targetKey", { key: origin.singleKeyLabel }) : null,
  ].filter(Boolean).join(" · ");
  const sourceDetail = origin.url ?? t("geo.card.directSummary", {
    groups: origin.directGroupCount,
    entries: origin.directEntryCount,
  });

  const cancelLabel = t(busy.cancelling ? "geo.card.task.cancelling" : "geo.card.task.cancel");
  const statusLabel = t(`geo.card.status.${health}`);
  const phaseLabel = taskView ? t(`geo.card.task.${taskView.phase}`) : null;
  const done = formatCompactBytes(taskView?.bytesDone ?? null);
  const total = formatCompactBytes(taskView?.bytesTotal ?? null);
  const progressLabel = taskView?.percent != null
    ? `${taskView.percent}% · ${done.unit === total.unit ? done.value : formatBytesInline(taskView.bytesDone)} / ${total.value} ${total.unit}`
    : taskView?.bytesDone
      ? t("geo.card.task.downloadedOnly", { done: formatBytesInline(taskView.bytesDone) })
      : phaseLabel;

  return (
    <article
      data-slot="geo-source-card"
      data-kind={entry.kind}
      data-source-name={entry.config.name}
      data-matched={isMatched ? "true" : undefined}
      data-health={health}
      className={cn(
        "min-w-0 transition-colors",
        isMatched ? "bg-accent-soft/35" : "hover:bg-surface-subtle/45",
        dimmed && !isMatched && "opacity-65 focus-within:opacity-100 hover:opacity-100",
      )}
    >
      <div className={cn(SOURCE_GRID, "min-h-13 gap-y-2 py-2 lg:gap-y-0 lg:py-1.5")}>
        <div className="col-span-full min-w-0 space-y-0.5 lg:col-span-1">
          <div className="flex min-w-0 items-center gap-1.5">
            {entry.kind === "site" ? (
              <Badge variant="accent" size="sm">{t("geo.kind.site")}</Badge>
            ) : (
              <span className="shrink-0 rounded-badge border border-upload/25 bg-upload/10 px-1.5 py-0.5 text-xs leading-tight font-medium text-upload">
                {t("geo.kind.ip")}
              </span>
            )}
            <Tooltip content={entry.config.name}>
              <h2 className="min-w-0 truncate text-[0.8125rem] font-semibold text-ink">
                {entry.config.name}
              </h2>
            </Tooltip>
          </div>

          <Tooltip content={`${sourceType} · ${sourceDetail}`}>
            <p className="truncate text-[0.6875rem] text-muted">
              {t(`geo.card.origin.${origin.originType}`)}
              <span aria-hidden="true"> · </span>
              <span className={cn(origin.url && "font-mono")}>{sourceDetail}</span>
            </p>
          </Tooltip>
        </div>

        <div className="min-w-0">
          {taskView ? (
            <div
              data-slot="geo-task-progress"
              data-determinate={taskView.determinate ? "true" : "false"}
              className="min-w-0"
            >
              <div className="flex items-center justify-between gap-1">
                <div className="flex items-center gap-1.5 text-xs leading-tight font-medium text-download">
                  <StatusDot tone="download" size="sm" />
                  {statusLabel}
                </div>
                <Tooltip content={cancelLabel}>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    data-action="cancel-geo-task"
                    aria-label={cancelLabel}
                    disabled={busy.cancelling || !entry.config.id}
                    onClick={() => onCancelTask(entry)}
                  >
                    <X className="size-3.5" strokeWidth={1.8} aria-hidden="true" />
                  </Button>
                </Tooltip>
              </div>
              <Tooltip content={[phaseLabel, taskView.phaseDetail, progressLabel].filter(Boolean).join(" · ")}>
                <div className="space-y-0.5">
                  {taskView.percent !== null ? (
                    <div role="progressbar" aria-label={phaseLabel ?? statusLabel} aria-valuenow={taskView.percent} aria-valuetext={progressLabel ?? undefined}>
                      <MeterBar tone="download" size="sm" percent={taskView.percent} />
                    </div>
                  ) : null}
                  <p className="truncate font-mono text-[0.6875rem] leading-tight text-muted tabular-nums">
                    {progressLabel}
                  </p>
                </div>
              </Tooltip>
            </div>
          ) : (
            <div className={cn(
              "flex items-center gap-1.5 text-xs font-medium",
              health === "failed" ? "text-danger" : health === "enabled" ? "text-ink" : "text-muted",
            )}>
              <StatusDot tone={statusTone} size="sm" hollow={statusHollow} pulse={health === "failed"} />
              {statusLabel}
            </div>
          )}
        </div>

        <div
          data-slot="geo-cache-keys"
          data-cache-state={keyState.kind}
          className="col-span-full row-start-3 flex min-w-0 flex-wrap items-center gap-1 lg:col-span-1 lg:row-start-auto"
        >
          {keyState.kind === "unavailable" ? (
            <span className="inline-flex items-center gap-1.5 text-xs text-warn">
              <AlertCircle className="size-3.5 shrink-0" strokeWidth={1.7} aria-hidden="true" />
              {t("geo.card.cacheUnavailable")}
            </span>
          ) : keyState.kind === "empty" ? (
            <span className="text-xs text-hint">{t("geo.card.cacheEmpty")}</span>
          ) : (
            <>
              {keyState.preview.map((key, index) => {
                const keyMatched = matchedSet.has(key);
                return (
                  <Tooltip key={key} content={t("geo.card.keyPillTooltip", { key })}>
                    <button
                      type="button"
                      data-slot="geo-key-pill"
                      data-matched={keyMatched ? "true" : undefined}
                      onClick={() => onInspectKey(entry, key)}
                      className={cn(
                        "max-w-24 min-w-0 cursor-pointer truncate rounded-badge border px-1.5 py-0.5 font-mono text-[0.6875rem] leading-tight transition-colors focus-visible:outline-2 focus-visible:outline-accent",
                        index >= 2 && "lg:max-xl:hidden",
                        keyMatched
                          ? "border-accent bg-accent text-on-accent"
                          : "border-hairline bg-surface-subtle text-ink hover:border-accent/45 hover:text-accent",
                      )}
                    >
                      {key}
                    </button>
                  </Tooltip>
                );
              })}
              {keyState.overflowCount > 0 || narrowOverflow > 0 ? (
                <Tooltip content={t("geo.card.moreKeysTooltip", { name: entry.config.name, count: keyState.keys.length })}>
                  <button
                    type="button"
                    data-action="browse-source-keys"
                    aria-label={t("geo.card.moreKeysTooltip", { name: entry.config.name, count: keyState.keys.length })}
                    onClick={() => onInspectKey(entry, null)}
                    className={cn(
                      "shrink-0 cursor-pointer rounded-badge border border-hairline bg-surface px-1.5 py-0.5 font-mono text-[0.6875rem] leading-tight text-muted tabular-nums hover:border-accent/45 hover:text-accent focus-visible:outline-2 focus-visible:outline-accent",
                      keyState.overflowCount === 0 && "hidden lg:max-xl:inline-flex",
                    )}
                  >
                    <span className="lg:max-xl:hidden">{t("geo.card.moreKeys", { count: keyState.overflowCount })}</span>
                    <span className="hidden lg:max-xl:inline">{t("geo.card.moreKeys", { count: narrowOverflow })}</span>
                  </button>
                </Tooltip>
              ) : null}
              <span className="whitespace-nowrap font-mono text-[0.6875rem] text-hint tabular-nums">
                {t("geo.catalog.keyTotal", { count: keyState.keys.length })}
              </span>
            </>
          )}
          {isMatched ? (
            <span className="whitespace-nowrap text-[0.6875rem] text-accent">
              {t("geo.card.matchedBadge", { count: matchedKeys.length })}
            </span>
          ) : null}
        </div>

        <div className="col-start-2 row-start-2 min-w-0 font-mono text-[0.6875rem] text-muted tabular-nums lg:col-start-4 lg:row-start-1">
          {scheduleText && origin.nextUpdateAt ? (
            <Tooltip content={t("geo.card.nextUpdate", { time: scheduleText })}>
              <span className="block truncate">{scheduleText}</span>
            </Tooltip>
          ) : (
            <span>
              <span aria-hidden="true">--</span>
              <span className="sr-only">{t("geo.catalog.noSchedule")}</span>
            </span>
          )}
        </div>

        <div
          data-slot="geo-card-actions"
          className="col-span-full row-start-4 flex min-w-0 flex-wrap items-center lg:col-span-1 lg:col-start-5 lg:row-start-1"
        >
          <input
            ref={fileInputRef}
            type="file"
            accept=".dat,.txt"
            hidden
            aria-label={t("geo.card.actions.uploadTooltip")}
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = "";
              if (file) onUploadFile(entry, file);
            }}
          />

          <Tooltip content={t("geo.card.actions.refreshTooltip")}>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              data-action="refresh-source"
              aria-label={t("geo.card.actions.refreshTooltip")}
              disabled={anyBusy}
              onClick={() => onRefresh(entry)}
            >
              <RefreshCw
                className={cn("size-3.5", busy.refreshing && "motion-safe:animate-spin")}
                strokeWidth={1.7}
                aria-hidden="true"
              />
            </Button>
          </Tooltip>

          <Tooltip content={t("geo.card.actions.uploadTooltip")}>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              data-action="upload-source"
              aria-label={t("geo.card.actions.uploadTooltip")}
              disabled={anyBusy}
              onClick={() => fileInputRef.current?.click()}
            >
              <Upload className="size-3.5" strokeWidth={1.7} aria-hidden="true" />
            </Button>
          </Tooltip>

          <Tooltip content={t("geo.card.actions.downloadDatTooltip")}>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              data-action="download-dat"
              aria-label={t("geo.card.actions.downloadDatTooltip")}
              disabled={anyBusy || !entry.config.id}
              onClick={() => onDownloadFile(entry, "dat")}
            >
              <Download className="size-3.5" strokeWidth={1.7} aria-hidden="true" />
            </Button>
          </Tooltip>

          <Tooltip content={t("geo.card.actions.downloadSnapshotTooltip")}>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              data-action="download-snapshot"
              aria-label={t("geo.card.actions.downloadSnapshotTooltip")}
              disabled={anyBusy || !entry.config.id}
              onClick={() => onDownloadFile(entry, "snapshot")}
            >
              <FileDown className="size-3.5" strokeWidth={1.7} aria-hidden="true" />
            </Button>
          </Tooltip>
          <Tooltip content={t("geo.card.actions.editTooltip")}>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              data-action="edit-source"
              aria-label={t("geo.card.actions.editTooltip")}
              disabled={anyBusy}
              onClick={() => onEdit(entry)}
            >
              <Pencil className="size-3.5" strokeWidth={1.7} aria-hidden="true" />
            </Button>
          </Tooltip>

          <ConfirmDialog
            trigger={deleteTrigger}
            triggerTooltip={t("geo.card.actions.deleteTooltip")}
            title={t("geo.card.actions.deleteTitle", { name: entry.config.name })}
            description={t("geo.card.actions.deleteDesc")}
            confirmLabel={t("geo.card.actions.deleteConfirm")}
            onConfirm={() => onDelete(entry)}
          />
        </div>
      </div>

      {errorMessage ? (
        <div className="flex items-start justify-between gap-2 border-t border-danger/25 bg-danger-soft/45 px-3 py-1.5 sm:px-4">
          <div className="min-w-0 [overflow-wrap:anywhere]"><FormError>{errorMessage}</FormError></div>
          <button
            type="button"
            aria-label={t("forms.dismiss")}
            onClick={onDismissError}
            className="grid size-5 shrink-0 cursor-pointer place-items-center rounded-badge text-danger/80 hover:bg-danger/10 hover:text-danger"
          >
            <X className="size-3" aria-hidden="true" />
          </button>
        </div>
      ) : null}
    </article>
  );
}
