import { useRef } from "react";
import {
  AlertCircle,
  Download,
  FileDown,
  Globe,
  HardDrive,
  Pencil,
  RefreshCw,
  Shield,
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
import { cn, formatBytesInline } from "@/lib/utils";
import {
  deriveCacheKeyState,
  deriveSourceHealthStatus,
  deriveTaskProgressView,
  describeSourceOrigin,
  type GeoSourceEntry,
} from "./geo-workbench-model";
import { formatGeoScheduleTime } from "./useGeoWorkbench";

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
  const keyState = deriveCacheKeyState(entry.keys, matchedKeys);
  const isMatched = matchedKeys.length > 0;
  const matchedSet = new Set(matchedKeys);

  const scheduleText = formatGeoScheduleTime(origin.nextUpdateAt, i18n.language);

  const OriginIcon =
    origin.originType === "adguard_home"
      ? Shield
      : origin.originType === "direct"
        ? HardDrive
        : Globe;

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
      size="xs"
      data-action="delete-source"
      aria-label={t("geo.card.actions.deleteTooltip")}
      disabled={anyBusy || !entry.config.id}
    >
      <Trash2 className="size-3.5 text-danger" strokeWidth={1.7} aria-hidden="true" />
      <span className="sr-only sm:not-sr-only sm:text-danger">{t("geo.card.actions.delete")}</span>
    </Button>
  );

  return (
    <article
      data-slot="geo-source-card"
      data-kind={entry.kind}
      data-source-name={entry.config.name}
      data-matched={isMatched ? "true" : undefined}
      data-health={health}
      className={cn(
        "flex min-w-0 flex-col justify-between overflow-hidden rounded-card border bg-surface transition-colors",
        isMatched
          ? "border-accent bg-accent-soft/30 ring-1 ring-accent/30"
          : "border-hairline hover:border-muted/35",
        dimmed && !isMatched && "opacity-65 hover:opacity-100",
      )}
    >
      <div className="space-y-3 p-3.5 sm:p-4">
        {/* Top badges & honest status */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            {entry.kind === "site" ? (
              <Badge variant="accent" size="sm">
                {t("geo.kind.site")}
              </Badge>
            ) : (
              <span className="inline-flex shrink-0 items-center gap-1 rounded-badge border border-upload/25 bg-upload/10 px-1.5 py-0.5 text-xs leading-tight font-medium whitespace-nowrap text-upload">
                {t("geo.kind.ip")}
              </span>
            )}

            <span className="inline-flex shrink-0 items-center gap-1 rounded-badge border border-hairline bg-surface-subtle px-1.5 py-0.5 text-xs leading-tight font-medium whitespace-nowrap text-muted">
              <OriginIcon className="size-3 shrink-0" strokeWidth={1.7} aria-hidden="true" />
              <span>{t(`geo.card.origin.${origin.originType}`)}</span>
              {origin.format ? (
                <>
                  <span className="text-hint" aria-hidden="true">·</span>
                  <span className="font-mono text-[0.6875rem] text-ink">
                    {t(`geo.card.format.${origin.format}`)}
                  </span>
                </>
              ) : null}
            </span>

            {isMatched ? (
              <Badge variant="healthy" size="sm" dot>
                {t("geo.card.matchedBadge", { count: matchedKeys.length })}
              </Badge>
            ) : null}
          </div>

          <div className="flex shrink-0 items-center gap-1.5 text-xs font-medium whitespace-nowrap">
            <StatusDot
              tone={statusTone}
              size="sm"
              hollow={statusHollow}
              pulse={health === "failed"}
            />
            <span
              className={cn(
                health === "syncing"
                  ? "text-download"
                  : health === "failed"
                    ? "text-danger"
                    : health === "enabled"
                      ? "text-ink"
                      : "text-hint",
              )}
            >
              {t(`geo.card.status.${health}`)}
            </span>
          </div>
        </div>

        {/* Source Identity + Origin Detail */}
        <div className="min-w-0 space-y-1">
          <Tooltip content={entry.config.name}>
            <h2 className="truncate font-mono text-sm font-semibold tracking-tight text-ink">
              {entry.config.name}
            </h2>
          </Tooltip>

          {origin.url ? (
            <Tooltip content={origin.url}>
              <p className="truncate font-mono text-xs text-muted">{origin.url}</p>
            </Tooltip>
          ) : (
            <p className="text-xs text-muted tabular-nums">
              {t("geo.card.directSummary", {
                groups: origin.directGroupCount,
                entries: origin.directEntryCount,
              })}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[0.6875rem] text-hint tabular-nums">
            {origin.originType === "url" && entry.kind === "site" ? (
              <span>
                {origin.configuredKeysCount && origin.configuredKeysCount > 0
                  ? t("geo.card.selectedKeysCount", { count: origin.configuredKeysCount })
                  : t("geo.card.allKeysIncluded")}
              </span>
            ) : null}
            {origin.singleKeyLabel ? (
              <span className="font-mono">
                {t("geo.card.targetKey", { key: origin.singleKeyLabel })}
              </span>
            ) : null}
            {scheduleText ? (
              <span>{t("geo.card.nextUpdate", { time: scheduleText })}</span>
            ) : null}
          </div>
        </div>

        {/* Honest Live Task Progress Strip */}
        {taskView ? (
          <div
            data-slot="geo-task-progress"
            data-determinate={taskView.determinate ? "true" : "false"}
            className="space-y-1.5 rounded-control border border-download/25 bg-accent-soft/45 px-2.5 py-2"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-1.5 text-xs">
                <StatusDot tone="download" size="sm" />
                <span className="font-medium text-ink">
                  {t(`geo.card.task.${taskView.phase}`)}
                </span>
                {taskView.phaseDetail ? (
                  <span className="truncate font-mono text-[0.6875rem] text-muted">
                    {taskView.phaseDetail}
                  </span>
                ) : null}
              </div>

              <Button
                type="button"
                variant="ghost"
                size="xs"
                data-action="cancel-geo-task"
                disabled={busy.cancelling || !entry.config.id}
                onClick={() => onCancelTask(entry)}
              >
                <X className="size-3" strokeWidth={2} aria-hidden="true" />
                <span>
                  {busy.cancelling ? t("geo.card.task.cancelling") : t("geo.card.task.cancel")}
                </span>
              </Button>
            </div>

            {taskView.determinate && taskView.percent !== null && taskView.bytesTotal !== null ? (
              <div className="space-y-1 tabular-nums">
                <MeterBar tone="download" size="md" percent={taskView.percent} />
                <div className="flex items-center justify-between gap-2 font-mono text-[0.6875rem] text-muted">
                  <span>{taskView.percent}%</span>
                  <span>
                    {formatBytesInline(taskView.bytesDone)} / {formatBytesInline(taskView.bytesTotal)}
                  </span>
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-2 text-[0.6875rem] text-muted tabular-nums">
                <span>{t("geo.card.task.phaseNoTotal")}</span>
                {taskView.bytesDone !== null && taskView.bytesDone > 0 ? (
                  <span className="font-mono">
                    {t("geo.card.task.downloadedOnly", {
                      done: formatBytesInline(taskView.bytesDone),
                    })}
                  </span>
                ) : null}
              </div>
            )}
          </div>
        ) : null}

        {/* Recent source-scoped error */}
        {errorMessage ? (
          <div className="flex items-start justify-between gap-2 rounded-control border border-danger/25 bg-danger-soft/60 px-2.5 py-1.5">
            <FormError>{errorMessage}</FormError>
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

        {/* Honest Cache Key Strip */}
        <div data-slot="geo-cache-keys" data-cache-state={keyState.kind} className="space-y-1.5">
          <div className="flex items-center justify-between gap-2 text-[0.6875rem]">
            <span className="font-medium text-muted">{t("geo.card.cacheTitle")}</span>
            {keyState.kind === "ready" ? (
              <span className="font-mono text-hint tabular-nums">
                {t("geo.card.cacheCount", { count: keyState.keys.length })}
              </span>
            ) : null}
          </div>

          {keyState.kind === "unavailable" ? (
            <div className="flex items-center gap-1.5 rounded-control border border-dashed border-warn/35 bg-warn-soft/45 px-2.5 py-1.5 text-xs text-warn">
              <AlertCircle className="size-3.5 shrink-0" strokeWidth={1.7} aria-hidden="true" />
              <span>{t("geo.card.cacheUnavailable")}</span>
            </div>
          ) : keyState.kind === "empty" ? (
            <div className="rounded-control border border-dashed border-hairline bg-surface-subtle/35 px-2.5 py-1.5 text-xs text-hint">
              {t("geo.card.cacheEmpty")}
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-1.5">
              {keyState.preview.map((key) => {
                const keyMatched = matchedSet.has(key);
                return (
                  <Tooltip key={key} content={t("geo.card.keyPillTooltip", { key })}>
                    <button
                      type="button"
                      data-slot="geo-key-pill"
                      data-matched={keyMatched ? "true" : undefined}
                      onClick={() => onInspectKey(entry, key)}
                      className={cn(
                        "max-w-[10.5rem] cursor-pointer truncate rounded-badge border px-2 py-0.5 font-mono text-[0.6875rem] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-accent",
                        keyMatched
                          ? "border-accent bg-accent text-on-accent"
                          : "border-hairline bg-surface-subtle/60 text-ink hover:border-accent/45 hover:bg-accent-soft/50 hover:text-accent",
                      )}
                    >
                      {key}
                    </button>
                  </Tooltip>
                );
              })}

              {keyState.overflowCount > 0 ? (
                <Tooltip
                  content={t("geo.card.moreKeysTooltip", {
                    name: entry.config.name,
                    count: keyState.keys.length,
                  })}
                >
                  <button
                    type="button"
                    data-action="browse-source-keys"
                    onClick={() => onInspectKey(entry, null)}
                    className="cursor-pointer rounded-badge border border-hairline bg-surface px-2 py-0.5 font-mono text-[0.6875rem] font-medium text-muted tabular-nums transition-colors hover:border-accent/45 hover:text-accent focus-visible:outline-2 focus-visible:outline-accent"
                  >
                    {t("geo.card.moreKeys", { count: keyState.overflowCount })}
                  </button>
                </Tooltip>
              ) : null}
            </div>
          )}
        </div>
      </div>

      {/* Full Source Action Strip */}
      <div
        data-slot="geo-card-actions"
        className="flex flex-wrap items-center justify-between gap-1.5 border-t border-hairline bg-surface-subtle/25 px-3 py-2"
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

        <div className="flex flex-wrap items-center gap-1">
          <Tooltip content={t("geo.card.actions.refreshTooltip")}>
            <Button
              type="button"
              variant="ghost"
              size="xs"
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
              <span>{t("geo.card.actions.refresh")}</span>
            </Button>
          </Tooltip>

          <Tooltip content={t("geo.card.actions.uploadTooltip")}>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              data-action="upload-source"
              aria-label={t("geo.card.actions.uploadTooltip")}
              disabled={anyBusy}
              onClick={() => fileInputRef.current?.click()}
            >
              <Upload className="size-3.5" strokeWidth={1.7} aria-hidden="true" />
              <span>{t("geo.card.actions.upload")}</span>
            </Button>
          </Tooltip>

          <Tooltip content={t("geo.card.actions.downloadDatTooltip")}>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              data-action="download-dat"
              aria-label={t("geo.card.actions.downloadDatTooltip")}
              disabled={anyBusy || !entry.config.id}
              onClick={() => onDownloadFile(entry, "dat")}
            >
              <Download className="size-3.5" strokeWidth={1.7} aria-hidden="true" />
              <span className="font-mono">{t("geo.card.actions.downloadDat")}</span>
            </Button>
          </Tooltip>

          <Tooltip content={t("geo.card.actions.downloadSnapshotTooltip")}>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              data-action="download-snapshot"
              aria-label={t("geo.card.actions.downloadSnapshotTooltip")}
              disabled={anyBusy || !entry.config.id}
              onClick={() => onDownloadFile(entry, "snapshot")}
            >
              <FileDown className="size-3.5" strokeWidth={1.7} aria-hidden="true" />
              <span>{t("geo.card.actions.downloadSnapshot")}</span>
            </Button>
          </Tooltip>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <Tooltip content={t("geo.card.actions.editTooltip")}>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              data-action="edit-source"
              aria-label={t("geo.card.actions.editTooltip")}
              disabled={anyBusy}
              onClick={() => onEdit(entry)}
            >
              <Pencil className="size-3.5" strokeWidth={1.7} aria-hidden="true" />
              <span className="sr-only sm:not-sr-only">{t("geo.card.actions.edit")}</span>
            </Button>
          </Tooltip>

          <ConfirmDialog
            trigger={deleteTrigger}
            title={t("geo.card.actions.deleteTitle", { name: entry.config.name })}
            description={t("geo.card.actions.deleteDesc")}
            confirmLabel={t("geo.card.actions.deleteConfirm")}
            onConfirm={() => onDelete(entry)}
          />
        </div>
      </div>
    </article>
  );
}
