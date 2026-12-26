import { ledgerText } from "@/components/ui/table";
import { ledgerGridRow } from "@/components/ui/ledger-frame";
import { useRef, useState } from "react";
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
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { FormError } from "@/components/ui/input";
import { MeterBar } from "@/components/ui/meter-bar";
import { RowActionMenu } from "@/components/ui/row-action-menu";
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

export const SOURCE_GRID = "grid grid-cols-[minmax(0,1fr)_minmax(5.25rem,0.8fr)] items-center gap-x-3 @min-[650px]/geo-ledger:grid-cols-[minmax(13rem,1.4fr)_minmax(7rem,0.7fr)_minmax(8rem,1fr)_5.25rem] @min-[900px]/geo-ledger:grid-cols-[minmax(13rem,1.4fr)_minmax(7rem,0.7fr)_minmax(8rem,1fr)_7rem_5.25rem]";

export function GeoLedgerColumns() {
  const { t } = useTranslation();
  return (
    <>
      <span>{t("geo.catalog.columns.source")}</span>
      <span>{t("geo.catalog.columns.status")}</span>
      <span>
        <GuideHoverCard topic="geoKeyProbe" facts={[]}>
          {t("geo.card.cacheTitle")}
        </GuideHoverCard>
      </span>
      <span className="hidden @min-[900px]/geo-ledger:inline">
        <GuideHoverCard topic="geoLibrarySync" facts={[]}>
          {t("geo.catalog.columns.nextSync")}
        </GuideHoverCard>
      </span>
      <span data-ledger-actions="">{t("geo.catalog.columns.actions")}</span>
    </>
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
  const [confirmDelete, setConfirmDelete] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const origin = describeSourceOrigin(entry);
  const taskView = deriveTaskProgressView(entry);
  const health = deriveSourceHealthStatus(entry, Boolean(errorMessage));
  const keyState = deriveCacheKeyState(entry.keys, matchedKeys, 2);
  const isMatched = matchedKeys.length > 0;
  const matchedSet = new Set(matchedKeys);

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

  const nextSyncLabel = scheduleText ? t("geo.card.nextUpdate", { time: scheduleText }) : t("geo.catalog.noSchedule");
  const nextSync = scheduleText ? (
    <Tooltip content={nextSyncLabel}>
      <span className="block truncate font-mono text-[0.6875rem] leading-tight text-muted">{scheduleText}</span>
    </Tooltip>
  ) : <span className="text-muted">{t("geo.catalog.noSchedule")}</span>;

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
      data-ledger-row=""
      data-kind={entry.kind}
      data-source-name={entry.config.name}
      data-matched={isMatched ? "true" : undefined}
      data-health={health}
      className={cn(
        ledgerGridRow, "min-w-0 scroll-mt-[calc(var(--workspace-content-top)+0.75rem)] transition-colors",
        isMatched && "bg-accent-soft/35",
      )}
    >
      <div className={cn(SOURCE_GRID, "min-h-13 gap-y-1 py-1 @min-[650px]/geo-ledger:py-1.5")}>
        <div className="col-start-1 row-start-1 min-w-0 space-y-0.5">
          <div className="flex min-w-0 items-center gap-1.5">
            <span className={cn("shrink-0 text-xs font-medium", entry.kind === "site" ? "text-accent" : "text-muted")}>
              {t(entry.kind === "site" ? "geo.kind.site" : "geo.kind.ip")}
            </span>
            <Tooltip content={entry.config.name}>
              <h2 className={cn("min-w-0 truncate leading-tight", ledgerText.name, !entry.config.enable && "text-muted")}>
                {entry.config.name}
              </h2>
            </Tooltip>
          </div>

          <Tooltip content={`${sourceType} · ${sourceDetail} · ${nextSyncLabel}`}>
            <p className={cn("truncate leading-tight", ledgerText.detail)}>
              <span className={cn(origin.url && "font-mono")}>{sourceDetail}</span>
            </p>
          </Tooltip>
        </div>

        <div className="col-start-1 row-start-2 min-w-0 @min-[650px]/geo-ledger:col-start-2 @min-[650px]/geo-ledger:row-start-1">
          {taskView ? (
            <div
              data-slot="geo-task-progress"
              data-determinate={taskView.determinate ? "true" : "false"}
              className="min-w-0"
            >
              <div className="flex items-center justify-between gap-1">
                <div className="flex min-w-0 items-center gap-1.5 text-xs leading-tight font-medium text-download">
                  <StatusDot tone="download" size="sm" />
                  <span className="truncate">{phaseLabel ?? statusLabel}</span>
                </div>
                <Tooltip content={[phaseLabel, taskView.phaseDetail, progressLabel].filter(Boolean).join(" · ")}>
                  <div className="min-w-3 flex-1">
                    {taskView.percent !== null ? (
                      <div role="progressbar" aria-label={phaseLabel ?? statusLabel} aria-valuenow={taskView.percent} aria-valuetext={progressLabel ?? undefined}>
                        <MeterBar tone="download" size="sm" percent={taskView.percent} />
                      </div>
                    ) : null}
                    <span className="sr-only">{progressLabel}</span>
                  </div>
                </Tooltip>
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
          <div className="hidden text-[0.6875rem] leading-tight @min-[650px]/geo-ledger:block @min-[900px]/geo-ledger:hidden">
            {nextSync}
          </div>
        </div>

        <div
          data-slot="geo-cache-keys"
          data-cache-state={keyState.kind}
          className="col-start-2 row-start-2 min-w-0 @min-[650px]/geo-ledger:col-start-3 @min-[650px]/geo-ledger:row-start-1"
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
              <div className="flex min-w-0 items-center gap-1.5 text-[0.6875rem] leading-tight text-muted">
                <span className="truncate">{t("geo.catalog.keyTotal", { count: keyState.keys.length })}</span>
                {isMatched ? (
                  <span className="hidden truncate text-accent @min-[900px]/geo-ledger:inline">
                    {t("geo.card.matchedBadge", { count: matchedKeys.length })}
                  </span>
                ) : null}
                {keyState.overflowCount > 0 ? (
                  <button
                    type="button"
                    data-action="browse-source-keys"
                    aria-label={t("geo.card.moreKeysTooltip", { name: entry.config.name, count: keyState.keys.length })}
                    onClick={() => onInspectKey(entry, null)}
                    className="shrink-0 cursor-pointer rounded-sm font-mono text-xs font-medium text-accent outline-accent hover:underline focus-visible:outline-2"
                  >
                    {`+${keyState.overflowCount}`}
                  </button>
                ) : null}
              </div>
              <div className="flex min-w-0 items-center gap-1.5">
                {keyState.preview.map((key) => (
                  <Tooltip key={key} content={t("geo.card.keyPillTooltip", { key })}>
                    <button
                      type="button"
                      data-slot="geo-key-pill"
                      data-matched={matchedSet.has(key) ? "true" : undefined}
                      onClick={() => onInspectKey(entry, key)}
                      className="min-w-0 cursor-pointer truncate rounded-sm font-mono text-xs leading-tight outline-accent hover:text-accent hover:underline focus-visible:outline-2 data-[matched]:font-semibold data-[matched]:text-accent"
                    >
                      {key}
                    </button>
                  </Tooltip>
                ))}
              </div>
            </>
          )}
        </div>

        <div className="hidden min-w-0 text-xs @min-[900px]/geo-ledger:col-start-4 @min-[900px]/geo-ledger:row-start-1 @min-[900px]/geo-ledger:block">
          {nextSync}
        </div>

        <div
          data-slot="geo-card-actions"
          data-ledger-actions=""
          className="col-start-2 row-start-1 flex min-w-0 items-center justify-end @min-[650px]/geo-ledger:col-start-4 @min-[900px]/geo-ledger:col-start-5"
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

          <RowActionMenu
            label={t("geo.catalog.columns.actions")}
            disabled={anyBusy}
            items={[
              { id: "upload", label: t("geo.card.actions.uploadTooltip"), icon: Upload, onSelect: () => fileInputRef.current?.click() },
              { id: "dat", label: t("geo.card.actions.downloadDatTooltip"), icon: Download, disabled: !entry.config.id, onSelect: () => onDownloadFile(entry, "dat") },
              { id: "snapshot", label: t("geo.card.actions.downloadSnapshotTooltip"), icon: FileDown, disabled: !entry.config.id, onSelect: () => onDownloadFile(entry, "snapshot") },
              { id: "delete", label: t("geo.card.actions.deleteTooltip"), icon: Trash2, tone: "danger", disabled: !entry.config.id, onSelect: () => setConfirmDelete(true) },
            ]}
          />
          <ConfirmDialog
            open={confirmDelete}
            onOpenChange={setConfirmDelete}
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
