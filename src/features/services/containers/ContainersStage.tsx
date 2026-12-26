import { useMemo } from "react";
import { Box, Power, RefreshCw, Square, Terminal } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { StatusDot } from "@/components/ui/status-dot";
import { Tooltip } from "@/components/ui/tooltip";
import { cn, formatNumber } from "@/lib/utils";
import type { ShipyardStageSummary } from "./containers-workbench-model";

interface ContainersStageProps {
  summary: ShipyardStageSummary;
  hasNative: boolean;
  isFetching: boolean;
  dockerServiceBusy: boolean;
  terminalOpen: boolean;
  onRefresh: () => void;
  onStartDocker: () => void;
  onStopDocker: () => void;
  onToggleTerminal: () => void;
}

export function ContainersStage({
  summary,
  hasNative,
  isFetching,
  dockerServiceBusy,
  terminalOpen,
  onRefresh,
  onStartDocker,
  onStopDocker,
  onToggleTerminal,
}: ContainersStageProps) {
  const { t } = useTranslation();

  const exitGuideFacts = useMemo(() => {
    const facts = [
      {
        label: t("containers.stage.dockerServiceLabel"),
        value: t(`containers.stage.dockerService.${summary.dockerState}`),
      },
      {
        label: t("containers.stage.dockerRunning"),
        value:
          summary.dockerRunning === null || summary.dockerTotal === null
            ? "--"
            : `${formatNumber(summary.dockerRunning)} / ${formatNumber(summary.dockerTotal)}`,
      },
      {
        label: t("containers.stage.netnsExits"),
        value:
          summary.registeredExits === null ? "--" : formatNumber(summary.registeredExits),
      },
    ];
    if (hasNative) {
      facts.push({
        label: t("containers.stage.nativeRunning"),
        value:
          summary.nativeRunning === null || summary.nativeTotal === null
            ? "--"
            : `${formatNumber(summary.nativeRunning)} / ${formatNumber(summary.nativeTotal)}`,
      });
    }
    return facts;
  }, [summary, hasNative, t]);

  const terminalGuideFacts = useMemo(
    () => [
      {
        label: t("containers.terminal.title"),
        value: t(
          terminalOpen
            ? "containers.stage.terminalActive"
            : "containers.terminal.states.idle",
        ),
      },
    ],
    [terminalOpen, t],
  );

  const dockerTone =
    summary.dockerState === "running"
      ? "healthy"
      : summary.dockerState === "stopped"
        ? "hint"
        : "warn";

  const stopDockerTrigger = (
    <Button
      type="button"
      variant="secondary"
      size="xs"
      data-action="stop-docker-service"
      disabled={dockerServiceBusy}
    >
      <Square className="size-3 text-danger" strokeWidth={2} aria-hidden="true" />
      <span>
        {dockerServiceBusy
          ? t("containers.stage.stoppingDocker")
          : t("containers.stage.stopDocker")}
      </span>
    </Button>
  );

  return (
    <div data-slot="containers-stage" className="min-w-0 border-b border-hairline">
      {/* Top Hero Row: Display KPI anchors + terminal / refresh triggers */}
      <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-3 border-b border-hairline px-4 py-3 sm:px-5 lg:px-6">
        <div className="flex min-w-0 flex-wrap items-center gap-x-5 gap-y-2.5 tabular-nums">
          <h1 className="flex items-center gap-2 text-sm font-semibold tracking-tight text-ink">
            <Box className="size-4 shrink-0 text-accent" strokeWidth={1.75} aria-hidden="true" />
            <GuideHoverCard topic="containerNetnsExit" facts={exitGuideFacts}>
              {t("containers.title")}
            </GuideHoverCard>
          </h1>

          {/* 1. Docker Running / Total */}
          <div data-slot="containers-metric-docker" className="flex items-baseline gap-1.5">
            <strong
              className={cn(
                "font-mono text-[1.75rem] leading-none font-semibold tracking-tight sm:text-[2rem]",
                summary.dockerRunning === null ? "text-hint" : "text-ink",
              )}
            >
              {summary.dockerRunning === null ? "--" : formatNumber(summary.dockerRunning)}
            </strong>
            <div className="flex flex-col text-[0.6875rem] leading-tight">
              <span className="font-medium text-muted">
                {summary.dockerTotal === null
                  ? t("containers.stage.unavailable")
                  : t("containers.stage.ofTotal", { total: summary.dockerTotal })}
              </span>
              <span className="text-hint">{t("containers.stage.dockerRunning")}</span>
            </div>
          </div>

          {/* 2. Native Containers Running / Total (strictly capability-gated) */}
          {hasNative ? (
            <>
              <span aria-hidden="true" className="hidden h-7 w-px bg-hairline sm:block" />
              <div data-slot="containers-metric-native" className="flex items-baseline gap-1.5">
                <strong
                  className={cn(
                    "font-mono text-lg leading-none font-semibold",
                    summary.nativeRunning === null ? "text-hint" : "text-upload",
                  )}
                >
                  {summary.nativeRunning === null ? "--" : formatNumber(summary.nativeRunning)}
                </strong>
                <div className="flex flex-col text-[0.6875rem] leading-tight">
                  <span className="font-medium text-muted">
                    {summary.nativeTotal === null
                      ? t("containers.stage.unavailable")
                      : t("containers.stage.ofTotal", { total: summary.nativeTotal })}
                  </span>
                  <span className="text-hint">{t("containers.stage.nativeRunning")}</span>
                </div>
              </div>
            </>
          ) : null}

          <span aria-hidden="true" className="hidden h-7 w-px bg-hairline sm:block" />

          {/* 3. Registered Docker netns Routing Exits */}
          <div data-slot="containers-metric-exits" className="flex items-baseline gap-1.5">
            <strong
              className={cn(
                "font-mono text-lg leading-none font-semibold",
                summary.registeredExits === null
                  ? "text-hint"
                  : summary.registeredExits > 0
                    ? "text-accent"
                    : "text-ink",
              )}
            >
              {summary.registeredExits === null ? "--" : formatNumber(summary.registeredExits)}
            </strong>
            <div className="flex flex-col text-[0.6875rem] leading-tight">
              <span className="font-medium text-muted">{t("containers.stage.netnsExits")}</span>
              <span className="text-hint">{t("containers.stage.exitsHint")}</span>
            </div>
          </div>

          <span aria-hidden="true" className="hidden h-7 w-px bg-hairline sm:block" />

          {/* 4. Active Image Pull Tasks */}
          <div data-slot="containers-metric-pulls" className="flex items-center gap-2">
            {summary.activePullTasks > 0 ? <StatusDot tone="download" size="md" /> : null}
            <div className="flex items-baseline gap-1.5">
              <strong
                className={cn(
                  "font-mono text-lg leading-none font-semibold",
                  summary.activePullTasks > 0 ? "text-download" : "text-ink",
                )}
              >
                {formatNumber(summary.activePullTasks)}
              </strong>
              <div className="flex flex-col text-[0.6875rem] leading-tight">
                <span className="font-medium text-muted">{t("containers.stage.pullTasks")}</span>
                <span className={summary.activePullTasks > 0 ? "text-download" : "text-hint"}>
                  {summary.activePullTasks > 0
                    ? t("containers.stage.pullTasksActive", { count: summary.activePullTasks })
                    : t("containers.stage.pullTasksIdle")}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Right Controls: Refresh + Opt-in Router Terminal Toggle */}
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <Tooltip content={t("containers.stage.refreshTooltip")}>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              data-action="refresh-containers"
              disabled={isFetching}
              onClick={onRefresh}
            >
              <RefreshCw
                className={cn("size-3.5", isFetching && "motion-safe:animate-spin")}
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span>{t("containers.stage.refresh")}</span>
            </Button>
          </Tooltip>

          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              variant={terminalOpen ? "primary" : "secondary"}
              size="xs"
              data-action="toggle-router-terminal"
              aria-pressed={terminalOpen}
              onClick={onToggleTerminal}
            >
              <Terminal className="size-3.5" strokeWidth={1.8} aria-hidden="true" />
              <span>
                {terminalOpen
                  ? t("containers.stage.terminalActive")
                  : t("containers.stage.openTerminal")}
              </span>
            </Button>
            <GuideHoverCard topic="routerWebPty" facts={terminalGuideFacts} />
          </div>
        </div>
      </div>

      {/* Honest Docker Engine Service Bar */}
      <div
        data-slot="docker-service-bar"
        data-state={summary.dockerState}
        className="flex flex-wrap items-center justify-between gap-3 bg-surface-subtle/35 px-4 py-2.5 sm:px-5 lg:px-6"
      >
        <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1 text-xs">
          <span className="inline-flex shrink-0 items-center gap-1.5 font-semibold text-ink">
            <StatusDot
              tone={dockerTone}
              size="sm"
              hollow={summary.dockerState !== "running"}
            />
            <span>{t("containers.stage.dockerServiceLabel")}</span>
          </span>
          <span
            className={cn(
              "font-medium",
              summary.dockerState === "running"
                ? "text-healthy"
                : summary.dockerState === "stopped"
                  ? "text-muted"
                  : "text-warn",
            )}
          >
            {t(`containers.stage.dockerService.${summary.dockerState}`)}
          </span>
          <span className="hidden text-hint sm:inline" aria-hidden="true">·</span>
          <span className="min-w-0 text-muted">
            {t(`containers.stage.dockerServiceDesc.${summary.dockerState}`)}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {summary.dockerState === "running" ? (
            <ConfirmDialog
              trigger={stopDockerTrigger}
              title={t("containers.stage.stopDockerTitle")}
              description={t("containers.stage.stopDockerDesc")}
              confirmLabel={t("containers.stage.stopDockerConfirm")}
              onConfirm={onStopDocker}
            />
          ) : (
            <Button
              type="button"
              variant="primary"
              size="xs"
              data-action="start-docker-service"
              disabled={dockerServiceBusy}
              onClick={onStartDocker}
            >
              <Power className="size-3.5" strokeWidth={1.8} aria-hidden="true" />
              <span>
                {dockerServiceBusy
                  ? t("containers.stage.startingDocker")
                  : t("containers.stage.startDocker")}
              </span>
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
