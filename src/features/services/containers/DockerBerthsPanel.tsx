import { useMemo } from "react";
import { Link } from "react-router";
import {
  ArrowUpRight,
  Network,
  Play,
  Plus,
  Search,
  Square,
  Trash2,
  X,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CopyChip } from "@/components/ui/cells/copy-chip";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { SegmentedControl, type SegmentedOption } from "@/components/ui/segmented-control";
import { StatusDot } from "@/components/ui/status-dot";
import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import {
  filterDockerContainers,
  formatCreatedTimestamp,
  isDockerContainerRunning,
  lookupDockerExit,
  type DockerContainerItem,
  type DockerExitLookup,
  type DockerStateBundle,
  type DockerStatusFilter,
} from "./containers-workbench-model";

interface DockerBerthsPanelProps {
  docker: DockerStateBundle;
  exitMap: ReadonlyMap<string, DockerExitLookup>;
  query: string;
  statusFilter: DockerStatusFilter;
  busyNames: Readonly<Record<string, boolean>>;
  onQueryChange: (next: string) => void;
  onStatusFilterChange: (next: DockerStatusFilter) => void;
  onOpenRunModal: () => void;
  onStartDockerService: () => void;
  onStartContainer: (name: string) => void;
  onStopContainer: (name: string) => void;
  onRemoveContainer: (name: string) => void;
}

type DockerStateKey = "running" | "exited" | "paused" | "created" | "restarting" | "dead" | "unknown";

function normalizeDockerState(raw: string | null): DockerStateKey {
  const lower = raw?.toLowerCase();
  if (
    lower === "running" ||
    lower === "exited" ||
    lower === "paused" ||
    lower === "created" ||
    lower === "restarting" ||
    lower === "dead"
  ) {
    return lower;
  }
  return "unknown";
}

export function DockerBerthsPanel({
  docker,
  exitMap,
  query,
  statusFilter,
  busyNames,
  onQueryChange,
  onStatusFilterChange,
  onOpenRunModal,
  onStartDockerService,
  onStartContainer,
  onStopContainer,
  onRemoveContainer,
}: DockerBerthsPanelProps) {
  const { t, i18n } = useTranslation();

  const counts = useMemo(() => {
    const list = docker.containers ?? [];
    let running = 0;
    let exits = 0;
    for (const item of list) {
      if (isDockerContainerRunning(item.state)) running += 1;
      if (lookupDockerExit(exitMap, item.name).registered === true) exits += 1;
    }
    return {
      all: list.length,
      running,
      stopped: list.length - running,
      exits,
    };
  }, [docker.containers, exitMap]);

  const filterOptions = useMemo<SegmentedOption<DockerStatusFilter>[]>(
    () => [
      { value: "all", label: `${t("containers.docker.filters.all")} (${counts.all})` },
      { value: "running", label: `${t("containers.docker.filters.running")} (${counts.running})` },
      { value: "stopped", label: `${t("containers.docker.filters.stopped")} (${counts.stopped})` },
      { value: "exits", label: `${t("containers.docker.filters.exits")} (${counts.exits})` },
    ],
    [t, counts],
  );

  const visible = useMemo(
    () => filterDockerContainers(docker.containers, exitMap, { query, statusFilter }),
    [docker.containers, exitMap, query, statusFilter],
  );

  if (docker.containers === null) {
    return (
      <div data-slot="docker-berths-offline" className="flex flex-col items-center gap-3 px-4 py-12 text-center">
        <p className="text-sm font-semibold text-ink">{t("containers.docker.serviceOfflineTitle")}</p>
        <p className="max-w-md text-xs text-muted">{t("containers.docker.serviceOfflineDesc")}</p>
        {docker.state !== "running" ? (
          <Button type="button" variant="primary" size="sm" onClick={onStartDockerService}>
            {t("containers.stage.startDocker")}
          </Button>
        ) : null}
      </div>
    );
  }

  const isFilteredEmpty = visible.length === 0 && docker.containers.length > 0;

  return (
    <div data-slot="docker-berths-panel" className="min-w-0">
      {/* Toolbar */}
      <div className="flex flex-col gap-2.5 border-b border-hairline px-4 py-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:px-5 lg:px-6">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2.5">
          <SegmentedControl
            options={filterOptions}
            value={statusFilter}
            onChange={onStatusFilterChange}
            ariaLabel={t("containers.docker.filterLabel")}
            size="xs"
          />

          <Input
            id="docker-berths-search"
            aria-label={t("containers.docker.searchPlaceholder")}
            value={query}
            placeholder={t("containers.docker.searchPlaceholder")}
            onChange={(event) => onQueryChange(event.currentTarget.value)}
            className="w-full sm:max-w-xs"
            leading={<Search className="size-3.5 shrink-0 text-hint" strokeWidth={1.7} aria-hidden="true" />}
            trailing={
              query ? (
                <button
                  type="button"
                  aria-label={t("containers.docker.clearSearch")}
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
            data-action="open-docker-run"
            onClick={onOpenRunModal}
          >
            <Plus className="size-3.5" strokeWidth={2} aria-hidden="true" />
            <span>{t("containers.docker.runContainer")}</span>
          </Button>
        </div>
      </div>

      {/* Berth Card Grid */}
      <div className="p-4 sm:p-5 lg:p-6">
        {visible.length === 0 ? (
          <div className="flex flex-col items-center gap-2.5 py-12 text-center">
            <p className="text-sm font-semibold text-ink">
              {t(isFilteredEmpty ? "containers.docker.emptyFilteredTitle" : "containers.docker.emptyTitle")}
            </p>
            <p className="max-w-md text-xs text-muted">
              {t(isFilteredEmpty ? "containers.docker.emptyFilteredDesc" : "containers.docker.emptyDesc")}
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
                {t("containers.docker.clearFilter")}
              </Button>
            ) : (
              <Button type="button" variant="primary" size="sm" onClick={onOpenRunModal}>
                <Plus className="size-3.5" strokeWidth={2} aria-hidden="true" />
                <span>{t("containers.docker.runContainer")}</span>
              </Button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 2xl:grid-cols-3">
            {visible.map((item, idx) => (
              <DockerBerthCard
                key={item.id ?? item.name ?? `docker-${idx}`}
                container={item}
                exit={lookupDockerExit(exitMap, item.name)}
                busy={Boolean(item.name && busyNames[item.name])}
                locale={i18n.language}
                onStart={onStartContainer}
                onStop={onStopContainer}
                onRemove={onRemoveContainer}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function DockerBerthCard({
  container,
  exit,
  busy,
  locale,
  onStart,
  onStop,
  onRemove,
}: {
  container: DockerContainerItem;
  exit: DockerExitLookup;
  busy: boolean;
  locale: string;
  onStart: (name: string) => void;
  onStop: (name: string) => void;
  onRemove: (name: string) => void;
}) {
  const { t } = useTranslation();
  const stateKey = normalizeDockerState(container.state);
  const running = stateKey === "running";
  const displayName = container.name ?? container.id?.slice(0, 12) ?? t("containers.docker.unnamed");
  const createdText = formatCreatedTimestamp(container.createdSeconds, locale);

  const stateTone =
    stateKey === "running"
      ? "healthy"
      : stateKey === "paused" || stateKey === "restarting"
        ? "warn"
        : stateKey === "dead"
          ? "danger"
          : "hint";

  const removeTrigger = (
    <Button
      type="button"
      variant="ghost"
      size="xs"
      data-action="remove-docker-container"
      disabled={busy || !container.name}
    >
      <Trash2 className="size-3.5 text-danger" strokeWidth={1.7} aria-hidden="true" />
      <span className="text-danger">{t("containers.docker.actions.remove")}</span>
    </Button>
  );

  return (
    <article
      data-slot="docker-berth-card"
      data-container-name={container.name ?? undefined}
      data-state={stateKey}
      data-netns-registered={
        exit.registered === true ? "true" : exit.registered === false ? "false" : "unknown"
      }
      className={cn(
        "flex min-w-0 flex-col justify-between overflow-hidden rounded-card border bg-surface transition-colors",
        exit.registered === true
          ? "border-accent/40 hover:border-accent/65"
          : "border-hairline hover:border-muted/35",
      )}
    >
      <div className="space-y-3 p-3.5 sm:p-4">
        {/* Top Row: Docker-only netns Exit Badge + Live State */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            {exit.registered === true ? (
              <>
                <Badge variant="accent" size="sm" dot>
                  {t("containers.docker.exitBadge.registered")}
                </Badge>
                <Tooltip content={t("containers.docker.exitBadge.openFlowsTooltip")}>
                  <Link
                    to="/network/flows"
                    data-slot="netns-flows-link"
                    className="inline-flex shrink-0 items-center gap-0.5 rounded-badge px-1.5 py-0.5 text-xs font-medium text-accent transition-colors hover:bg-accent-soft focus-visible:outline-2 focus-visible:outline-accent"
                  >
                    <span>{t("containers.docker.exitBadge.openFlows")}</span>
                    <ArrowUpRight className="size-3 shrink-0" strokeWidth={1.8} aria-hidden="true" />
                  </Link>
                </Tooltip>
              </>
            ) : exit.registered === false ? (
              <Badge variant="neutral" size="sm">
                {t("containers.docker.exitBadge.unregistered")}
              </Badge>
            ) : (
              <Badge variant="neutral" size="sm" quiet>
                {t("containers.docker.exitBadge.unknown")}
              </Badge>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1.5 text-xs font-medium whitespace-nowrap">
            <StatusDot
              tone={stateTone}
              size="sm"
              hollow={stateKey === "unknown" || stateKey === "exited" || stateKey === "created"}
              pulse={stateKey === "dead"}
            />
            <span
              className={cn(
                stateKey === "running"
                  ? "text-healthy"
                  : stateKey === "paused" || stateKey === "restarting"
                    ? "text-warn"
                    : stateKey === "dead"
                      ? "text-danger"
                      : "text-muted",
              )}
            >
              {t(`containers.docker.states.${stateKey}`)}
            </span>
          </div>
        </div>

        {/* Container Name + Image */}
        <div className="min-w-0 space-y-1">
          <div className="flex min-w-0 items-center gap-1.5">
            <Tooltip content={displayName}>
              <h2 className="truncate font-mono text-sm font-semibold tracking-tight text-ink">
                {displayName}
              </h2>
            </Tooltip>
            {container.name ? (
              <CopyChip
                value={container.name}
                display=""
                copyLabel={t("collection.copyValue", { value: container.name })}
                copiedLabel={t("collection.copied")}
              />
            ) : null}
          </div>

          {container.image ? (
            <Tooltip content={container.image}>
              <p className="truncate font-mono text-xs text-muted">{container.image}</p>
            </Tooltip>
          ) : (
            <p className="text-xs text-hint">{t("containers.docker.fields.unknown")}</p>
          )}
        </div>

        {/* Status line + Network mode pill */}
        <div className="space-y-1.5 rounded-control bg-surface-subtle/50 px-2.5 py-2 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex min-w-0 items-center gap-1.5 font-mono text-ink">
              <Network className="size-3 shrink-0 text-muted" strokeWidth={1.7} aria-hidden="true" />
              <span className="truncate">
                {container.networkMode ?? t("containers.docker.fields.unknown")}
              </span>
            </span>
            {createdText ? (
              <span className="shrink-0 text-[0.6875rem] text-hint tabular-nums">
                {createdText}
              </span>
            ) : null}
          </div>
          {container.status ? (
            <p className="truncate text-[0.6875rem] text-muted tabular-nums">{container.status}</p>
          ) : null}
        </div>
      </div>

      {/* Footer Actions */}
      <div className="flex flex-wrap items-center justify-between gap-1.5 border-t border-hairline bg-surface-subtle/25 px-3 py-2">
        <div className="flex flex-wrap items-center gap-1">
          {running ? (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              data-action="stop-docker-container"
              disabled={busy || !container.name}
              onClick={() => container.name && onStop(container.name)}
            >
              <Square className="size-3 text-warn" strokeWidth={2} aria-hidden="true" />
              <span>{t("containers.docker.actions.stop")}</span>
            </Button>
          ) : (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              data-action="start-docker-container"
              disabled={busy || !container.name}
              onClick={() => container.name && onStart(container.name)}
            >
              <Play className="size-3.5 text-healthy" strokeWidth={1.8} aria-hidden="true" />
              <span>{t("containers.docker.actions.start")}</span>
            </Button>
          )}
        </div>

        {container.name ? (
          <ConfirmDialog
            trigger={removeTrigger}
            title={t("containers.docker.actions.removeTitle", { name: container.name })}
            description={t("containers.docker.actions.removeDesc")}
            confirmLabel={t("containers.docker.actions.removeConfirm")}
            onConfirm={() => container.name && onRemove(container.name)}
          />
        ) : (
          removeTrigger
        )}
      </div>
    </article>
  );
}
