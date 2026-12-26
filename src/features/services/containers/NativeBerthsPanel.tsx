import { useMemo, useState } from "react";
import {
  Cpu,
  Network,
  Pencil,
  Play,
  Plus,
  RotateCw,
  ScrollText,
  Search,
  Square,
  Trash2,
  X,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CopyChip } from "@/components/ui/cells/copy-chip";
import { ModalDialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { SegmentedControl, type SegmentedOption } from "@/components/ui/segmented-control";
import { StatusDot } from "@/components/ui/status-dot";
import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import {
  filterNativeContainers,
  type NativeContainerItem,
  type NativeNetworkItem,
  type NativeStateBundle,
  type NativeStatusFilter,
} from "./containers-workbench-model";

interface NativeBerthsPanelProps {
  native: NativeStateBundle | null;
  query: string;
  statusFilter: NativeStatusFilter;
  busyIds: Readonly<Record<string, boolean>>;
  onQueryChange: (next: string) => void;
  onStatusFilterChange: (next: NativeStatusFilter) => void;
  onCreateContainer: () => void;
  onEditContainer: (id: string) => void;
  onInspectLogs: (target: { id: string; name: string }) => void;
  onStartContainer: (id: string, name: string) => void;
  onRestartContainer: (id: string, name: string) => void;
  onStopContainer: (id: string, name: string) => void;
  onDeleteContainer: (id: string, name: string, force: boolean) => Promise<boolean>;
}

export function NativeBerthsPanel({
  native,
  query,
  statusFilter,
  busyIds,
  onQueryChange,
  onStatusFilterChange,
  onCreateContainer,
  onEditContainer,
  onInspectLogs,
  onStartContainer,
  onRestartContainer,
  onStopContainer,
  onDeleteContainer,
}: NativeBerthsPanelProps) {
  const { t } = useTranslation();
  const [deleteTarget, setDeleteTarget] = useState<NativeContainerItem | null>(null);
  const [forceDelete, setForceDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const networkMap = useMemo(() => {
    const map = new Map<string, NativeNetworkItem>();
    for (const net of native?.networks ?? []) {
      if (net.id) map.set(net.id, net);
    }
    return map;
  }, [native?.networks]);

  const counts = useMemo(() => {
    const list = native?.containers ?? [];
    const running = list.filter((item) => item.state === "running").length;
    return {
      all: list.length,
      running,
      stopped: list.length - running,
    };
  }, [native?.containers]);

  const filterOptions = useMemo<SegmentedOption<NativeStatusFilter>[]>(
    () => [
      { value: "all", label: `${t("containers.native.filters.all")} (${counts.all})` },
      { value: "running", label: `${t("containers.native.filters.running")} (${counts.running})` },
      { value: "stopped", label: `${t("containers.native.filters.stopped")} (${counts.stopped})` },
    ],
    [t, counts],
  );

  const visible = useMemo(
    () => filterNativeContainers(native?.containers, networkMap, { query, statusFilter }),
    [native?.containers, networkMap, query, statusFilter],
  );

  if (!native) {
    return (
      <div data-slot="native-berths-unavailable" className="flex flex-col items-center gap-2.5 px-4 py-12 text-center">
        <p className="text-sm font-semibold text-ink">{t("containers.native.unavailableTitle")}</p>
        <p className="max-w-md text-xs text-muted">{t("containers.native.unavailableDesc")}</p>
      </div>
    );
  }

  const isFilteredEmpty = visible.length === 0 && native.containers.length > 0;

  async function confirmDelete() {
    if (!deleteTarget?.id || deleting) return;
    setDeleting(true);
    const ok = await onDeleteContainer(deleteTarget.id, deleteTarget.name, forceDelete);
    setDeleting(false);
    if (ok) {
      setDeleteTarget(null);
      setForceDelete(false);
    }
  }

  return (
    <div data-slot="native-berths-panel" className="min-w-0">
      {/* Toolbar */}
      <div className="flex flex-col gap-2.5 border-b border-hairline px-4 py-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:px-5 lg:px-6">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2.5">
          <SegmentedControl
            options={filterOptions}
            value={statusFilter}
            onChange={onStatusFilterChange}
            ariaLabel={t("containers.native.filterLabel")}
            size="xs"
          />

          <Input
            id="native-berths-search"
            aria-label={t("containers.native.searchPlaceholder")}
            value={query}
            placeholder={t("containers.native.searchPlaceholder")}
            onChange={(event) => onQueryChange(event.currentTarget.value)}
            className="w-full sm:max-w-xs"
            leading={<Search className="size-3.5 shrink-0 text-hint" strokeWidth={1.7} aria-hidden="true" />}
            trailing={
              query ? (
                <button
                  type="button"
                  aria-label={t("containers.native.clearSearch")}
                  onClick={() => onQueryChange("")}
                  className="grid size-6 shrink-0 cursor-pointer place-items-center rounded-badge text-hint hover:bg-surface-subtle hover:text-ink"
                >
                  <X className="size-3.5" aria-hidden="true" />
                </button>
              ) : null
            }
          />
        </div>

        <div className="flex shrink-0 items-center justify-end">
          <Button
            type="button"
            variant="primary"
            size="xs"
            data-action="create-native-container"
            onClick={onCreateContainer}
          >
            <Plus className="size-3.5" strokeWidth={2} aria-hidden="true" />
            <span>{t("containers.native.createContainer")}</span>
          </Button>
        </div>
      </div>

      {/* Berth Grid */}
      <div className="p-4 sm:p-5 lg:p-6">
        {visible.length === 0 ? (
          <div className="flex flex-col items-center gap-2.5 py-12 text-center">
            <p className="text-sm font-semibold text-ink">
              {t(isFilteredEmpty ? "containers.native.emptyFilteredTitle" : "containers.native.emptyTitle")}
            </p>
            <p className="max-w-md text-xs text-muted">
              {t(isFilteredEmpty ? "containers.native.emptyFilteredDesc" : "containers.native.emptyDesc")}
            </p>
            {isFilteredEmpty ? (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => {
                  onStatusFilterChange("all");
                  onQueryChange("");
                }}
              >
                {t("containers.native.clearFilter")}
              </Button>
            ) : (
              <Button type="button" variant="primary" size="sm" onClick={onCreateContainer}>
                <Plus className="size-3.5" strokeWidth={2} aria-hidden="true" />
                <span>{t("containers.native.createContainer")}</span>
              </Button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 2xl:grid-cols-3">
            {visible.map((item) => (
              <NativeBerthCard
                key={item.id ?? item.name}
                container={item}
                bridge={item.networkId ? networkMap.get(item.networkId) ?? null : null}
                busy={Boolean(item.id && busyIds[item.id])}
                onStart={onStartContainer}
                onRestart={onRestartContainer}
                onStop={onStopContainer}
                onLogs={onInspectLogs}
                onEdit={onEditContainer}
                onRequestDelete={(target) => {
                  setDeleteTarget(target);
                  setForceDelete(target.state === "running");
                }}
              />
            ))}
          </div>
        )}
      </div>

      {/* Controlled Compact Delete Confirmation with Force Option */}
      <ModalDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(nextOpen) => {
          if (!nextOpen && !deleting) {
            setDeleteTarget(null);
            setForceDelete(false);
          }
        }}
        size="compact"
        title={t("containers.native.deleteModal.title", { name: deleteTarget?.name ?? "" })}
        description={t("containers.native.deleteModal.description")}
        footer={
          <>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={deleting}
              onClick={() => {
                setDeleteTarget(null);
                setForceDelete(false);
              }}
            >
              {t("forms.cancel")}
            </Button>
            <Button
              type="button"
              variant="primary"
              size="sm"
              data-action="confirm-delete-native"
              disabled={deleting}
              onClick={() => void confirmDelete()}
            >
              {deleting
                ? t("containers.native.deleteModal.deleting")
                : t("containers.native.deleteModal.confirm")}
            </Button>
          </>
        }
      >
        <label className="mt-2 flex cursor-pointer items-center gap-2 rounded-control border border-hairline bg-surface-subtle/40 px-3 py-2 text-xs text-ink">
          <input
            type="checkbox"
            checked={forceDelete}
            onChange={(event) => setForceDelete(event.currentTarget.checked)}
            className="size-3.5 accent-accent"
          />
          <span>{t("containers.native.deleteModal.forceLabel")}</span>
        </label>
      </ModalDialog>
    </div>
  );
}

function NativeBerthCard({
  container,
  bridge,
  busy,
  onStart,
  onRestart,
  onStop,
  onLogs,
  onEdit,
  onRequestDelete,
}: {
  container: NativeContainerItem;
  bridge: NativeNetworkItem | null;
  busy: boolean;
  onStart: (id: string, name: string) => void;
  onRestart: (id: string, name: string) => void;
  onStop: (id: string, name: string) => void;
  onLogs: (target: { id: string; name: string }) => void;
  onEdit: (id: string) => void;
  onRequestDelete: (target: NativeContainerItem) => void;
}) {
  const { t } = useTranslation();
  const running = container.state === "running";
  const canStop = running || container.state === "paused";
  const stateTone =
    running
      ? "healthy"
      : container.state === "paused" || container.state === "creating"
        ? "warn"
        : "hint";

  return (
    <article
      data-slot="native-berth-card"
      data-container-name={container.name}
      data-state={container.state}
      className="flex min-w-0 flex-col justify-between overflow-hidden rounded-card border border-hairline bg-surface transition-colors hover:border-muted/35"
    >
      <div className="space-y-3 p-3.5 sm:p-4">
        {/* Top Row: Strictly native runtime badge (NEVER Docker netns exit badge) + Status */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            <span className="inline-flex shrink-0 items-center rounded-badge border border-upload/25 bg-upload/10 px-1.5 py-0.5 text-xs leading-tight font-medium whitespace-nowrap text-upload">
              {t("containers.native.runtimeTag")}
            </span>
            {!container.enabled ? (
              <Badge variant="neutral" size="sm">
                {t("containers.native.disabledTag")}
              </Badge>
            ) : null}
          </div>

          <div className="flex shrink-0 items-center gap-1.5 text-xs font-medium whitespace-nowrap">
            <StatusDot
              tone={stateTone}
              size="sm"
              hollow={container.state === "stopped" || container.state === "created"}
            />
            <span
              className={cn(
                running
                  ? "text-healthy"
                  : container.state === "paused" || container.state === "creating"
                    ? "text-warn"
                    : "text-muted",
              )}
            >
              {t(`containers.native.states.${container.state}`)}
            </span>
          </div>
        </div>

        {/* Name + Image */}
        <div className="min-w-0 space-y-1">
          <div className="flex min-w-0 items-center gap-1.5">
            <Tooltip content={container.name}>
              <h2 className="truncate font-mono text-sm font-semibold tracking-tight text-ink">
                {container.name}
              </h2>
            </Tooltip>
            <CopyChip
              value={container.name}
              display=""
              copyLabel={t("collection.copyValue", { value: container.name })}
              copiedLabel={t("collection.copied")}
            />
          </div>
          <Tooltip content={container.image}>
            <p className="truncate font-mono text-xs text-muted">{container.image}</p>
          </Tooltip>
        </div>

        {/* Telemetry Grid: PID, Network Mode, IPv4, MAC */}
        <div className="grid grid-cols-2 gap-x-3 gap-y-2 rounded-control bg-surface-subtle/50 px-2.5 py-2 text-xs tabular-nums">
          <div className="min-w-0">
            <span className="flex items-center gap-1 text-[0.6875rem] text-hint">
              <Cpu className="size-3 shrink-0" strokeWidth={1.7} aria-hidden="true" />
              <span>{t("containers.native.fields.pid")}</span>
            </span>
            <p className="mt-0.5 truncate font-mono font-medium text-ink">
              {container.pid !== null ? String(container.pid) : t("containers.native.fields.noneValue")}
            </p>
          </div>

          <div className="min-w-0">
            <span className="flex items-center gap-1 text-[0.6875rem] text-hint">
              <Network className="size-3 shrink-0" strokeWidth={1.7} aria-hidden="true" />
              <span>{t("containers.native.fields.network")}</span>
            </span>
            <p className="mt-0.5 truncate font-mono font-medium text-ink">
              {bridge ? `${bridge.name} (${bridge.bridge})` : t(`containers.native.networkModes.${container.networkMode}`)}
            </p>
          </div>

          <div className="min-w-0">
            <span className="block text-[0.6875rem] text-hint">
              {t("containers.native.fields.ipv4")}
            </span>
            {container.ipv4 ? (
              <CopyChip
                value={container.ipv4}
                copyLabel={t("collection.copyValue", { value: container.ipv4 })}
                copiedLabel={t("collection.copied")}
                size="sm"
              />
            ) : (
              <p className="mt-0.5 font-mono text-hint">{t("containers.native.fields.noneValue")}</p>
            )}
          </div>

          <div className="min-w-0">
            <span className="block text-[0.6875rem] text-hint">
              {t("containers.native.fields.mac")}
            </span>
            {container.mac ? (
              <CopyChip
                value={container.mac}
                copyLabel={t("collection.copyValue", { value: container.mac })}
                copiedLabel={t("collection.copied")}
                size="sm"
              />
            ) : (
              <p className="mt-0.5 font-mono text-hint">{t("containers.native.fields.noneValue")}</p>
            )}
          </div>
        </div>
      </div>

      {/* Footer Controls */}
      <div className="flex flex-wrap items-center justify-between gap-1.5 border-t border-hairline bg-surface-subtle/25 px-3 py-2">
        <div className="flex flex-wrap items-center gap-1">
          {!running ? (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              data-action="start-native-container"
              disabled={busy || !container.id}
              onClick={() => container.id && onStart(container.id, container.name)}
            >
              <Play className="size-3.5 text-healthy" strokeWidth={1.8} aria-hidden="true" />
              <span>{t("containers.native.actions.start")}</span>
            </Button>
          ) : null}

          {running ? (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              data-action="restart-native-container"
              disabled={busy || !container.id}
              onClick={() => container.id && onRestart(container.id, container.name)}
            >
              <RotateCw className="size-3.5 text-accent" strokeWidth={1.7} aria-hidden="true" />
              <span>{t("containers.native.actions.restart")}</span>
            </Button>
          ) : null}

          {canStop ? (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              data-action="stop-native-container"
              disabled={busy || !container.id}
              onClick={() => container.id && onStop(container.id, container.name)}
            >
              <Square className="size-3 text-warn" strokeWidth={2} aria-hidden="true" />
              <span>{t("containers.native.actions.stop")}</span>
            </Button>
          ) : null}
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-1">
          <Button
            type="button"
            variant="ghost"
            size="xs"
            data-action="open-native-logs"
            disabled={!container.id}
            onClick={() => container.id && onLogs({ id: container.id, name: container.name })}
          >
            <ScrollText className="size-3.5" strokeWidth={1.7} aria-hidden="true" />
            <span>{t("containers.native.actions.logs")}</span>
          </Button>

          <Button
            type="button"
            variant="ghost"
            size="xs"
            data-action="edit-native-container"
            disabled={busy || !container.id}
            onClick={() => container.id && onEdit(container.id)}
          >
            <Pencil className="size-3.5" strokeWidth={1.7} aria-hidden="true" />
            <span>{t("containers.native.actions.edit")}</span>
          </Button>

          <Button
            type="button"
            variant="ghost"
            size="xs"
            data-action="delete-native-container"
            disabled={busy || !container.id}
            onClick={() => onRequestDelete(container)}
          >
            <Trash2 className="size-3.5 text-danger" strokeWidth={1.7} aria-hidden="true" />
            <span className="text-danger">{t("containers.native.actions.delete")}</span>
          </Button>
        </div>
      </div>
    </article>
  );
}
