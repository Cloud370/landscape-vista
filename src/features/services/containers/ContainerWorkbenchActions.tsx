import { useState, type RefObject } from "react";
import { Power, RefreshCw, Square, Terminal } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { RowActionMenu } from "@/components/ui/row-action-menu";
import { Tooltip } from "@/components/ui/tooltip";
import type { ShipyardStageSummary } from "./containers-workbench-model";

export function ContainerWorkbenchActions({ summary, isFetching, dockerServiceBusy, terminalOpen, terminalToggle, onRefresh, onStartDocker, onStopDocker, onToggleTerminal }: {
  summary: ShipyardStageSummary;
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
  return (
    <>
      <Tooltip content={t("containers.stage.openTerminal")}>
        <Button ref={terminalToggle} type="button" variant={terminalOpen ? "secondary" : "ghost"} size="sm"
          data-action="toggle-router-terminal" aria-label={t("containers.stage.openTerminal")}
          aria-pressed={terminalOpen} onClick={onToggleTerminal}>
          <Terminal aria-hidden="true" className="size-3.5" />
          <span className="hidden xl:inline">{t("containers.stage.openTerminal")}</span>
        </Button>
      </Tooltip>
      <RowActionMenu label={t("containers.stage.actions")} items={[
        { id: "refresh", label: t("containers.stage.refresh"), icon: RefreshCw, disabled: isFetching, onSelect: onRefresh },
        ...(summary.dockerState === "unknown" ? [] : [{
          id: running ? "stop" : "start",
          label: t(running ? "containers.stage.stopDocker" : "containers.stage.startDocker"),
          icon: running ? Square : Power,
          disabled: dockerServiceBusy,
          onSelect: running ? () => setConfirmStop(true) : onStartDocker,
        }]),
      ]} />
      <ConfirmDialog open={confirmStop} onOpenChange={setConfirmStop}
        title={t("containers.stage.stopDockerTitle")} description={t("containers.stage.stopDockerDesc")}
        confirmLabel={t("containers.stage.stopDockerConfirm")} onConfirm={onStopDocker} />
    </>
  );
}

export function runtimeCount(running: number | null, total: number | null) {
  return running === null || total === null ? null : `${running}/${total}`;
}
