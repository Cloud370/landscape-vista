import { useState } from "react";
import { Power, RefreshCw, Square } from "lucide-react";
import { useTranslation } from "react-i18next";
import { ConfirmDialog } from "@/components/ui/dialog";
import { RowActionMenu } from "@/components/ui/row-action-menu";
import { TerminalEntry } from "@/features/terminal/TerminalEntry";
import type { ShipyardStageSummary } from "./containers-workbench-model";

export function ContainerWorkbenchActions({ summary, isFetching, dockerServiceBusy, onRefresh, onStartDocker, onStopDocker }: {
  summary: ShipyardStageSummary;
  isFetching: boolean;
  dockerServiceBusy: boolean;
  onRefresh: () => void;
  onStartDocker: () => void;
  onStopDocker: () => void;
}) {
  const { t } = useTranslation();
  const [confirmStop, setConfirmStop] = useState(false);
  const running = summary.dockerState === "running";
  return (
    <>
      <TerminalEntry location="containers" />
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
