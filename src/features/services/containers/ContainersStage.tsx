import { useState, type RefObject } from "react";
import { Power, RefreshCw, Square, Terminal } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { MetricValue } from "@/components/ui/metric-value";
import { RowActionMenu } from "@/components/ui/row-action-menu";
import { Tooltip } from "@/components/ui/tooltip";
import type { ShipyardStageSummary } from "./containers-workbench-model";

export function ContainersStage({ summary, hasNative, isFetching, dockerServiceBusy, terminalOpen, terminalToggle, onRefresh, onStartDocker, onStopDocker, onToggleTerminal }: {
  summary: ShipyardStageSummary;
  hasNative: boolean;
  isFetching: boolean;
  dockerServiceBusy: boolean;
  terminalOpen: boolean;
  terminalToggle: RefObject<HTMLButtonElement | null>;
  onRefresh: () => void;
  onStartDocker: () => void;
  onStopDocker: () => void;
  onToggleTerminal: () => void;
}) {
  const { t } = useTranslation();
  const [confirmStop, setConfirmStop] = useState(false);
  const running = summary.dockerState === "running";
  const missing = t("containers.ledger.missing");

  const metrics = [
    {
      key: "docker",
      label: t("containers.tabs.docker"),
      value: runtimeCount(summary.dockerRunning, summary.dockerTotal) ?? missing,
    },
    ...(hasNative ? [{
      key: "native",
      label: t("containers.tabs.native"),
      value: runtimeCount(summary.nativeRunning, summary.nativeTotal) ?? missing,
    }] : []),
    { key: "exits", label: t("containers.stage.netnsExits"), value: summary.registeredExits?.toString() ?? missing },
    { key: "pulls", label: t("containers.stage.pullTasks"), value: String(summary.activePullTasks) },
  ];

  return (
    <div data-slot="containers-stage" className="flex min-h-[52px] flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b border-hairline px-3 py-1 sm:flex-nowrap sm:px-4 sm:py-0">
      <dl className="flex min-w-0 flex-wrap items-start gap-x-3 gap-y-1 sm:gap-x-5 lg:gap-x-8">
        {metrics.map(({ key, label, value }) => (
          <div key={key} className="grid min-w-0 content-start">
            <dt className="flex h-4 items-center gap-0.5 whitespace-nowrap text-xs text-muted">
              {label}
              {key === "exits" ? <GuideHoverCard topic="containerNetnsExits" facts={[]} triggerSlot="field-hint" /> : null}
            </dt>
            <dd><MetricValue value={value} size="2xl" weight="semibold" /></dd>
          </div>
        ))}
      </dl>
      <div className="ml-auto flex shrink-0 items-center gap-1">
        <Tooltip content={t("containers.stage.refreshTooltip")}>
          <Button type="button" variant="ghost" size="xs" aria-label={t("containers.stage.refresh")} disabled={isFetching} onClick={onRefresh}>
            <RefreshCw aria-hidden="true" className="size-3.5" />
            <span className="hidden sm:inline">{t("containers.stage.refresh")}</span>
          </Button>
        </Tooltip>
        <Button ref={terminalToggle} type="button" variant={terminalOpen ? "secondary" : "ghost"} size="xs"
          data-action="toggle-router-terminal" aria-pressed={terminalOpen} onClick={onToggleTerminal}>
          <Terminal aria-hidden="true" className="size-3.5" />
          {t("containers.stage.openTerminal")}
        </Button>
        <RowActionMenu label={t("containers.stage.dockerServiceLabel")} disabled={dockerServiceBusy} items={[{
          id: running ? "stop" : "start",
          label: t(running ? "containers.stage.stopDocker" : "containers.stage.startDocker"),
          icon: running ? Square : Power,
          onSelect: running ? () => setConfirmStop(true) : onStartDocker,
        }]} />
      </div>
      <ConfirmDialog open={confirmStop} onOpenChange={setConfirmStop}
        title={t("containers.stage.stopDockerTitle")} description={t("containers.stage.stopDockerDesc")}
        confirmLabel={t("containers.stage.stopDockerConfirm")} onConfirm={onStopDocker} />
    </div>
  );
}

export function runtimeCount(running: number | null, total: number | null) {
  return running === null || total === null ? null : `${running}/${total}`;
}
