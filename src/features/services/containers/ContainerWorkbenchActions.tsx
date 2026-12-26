import { useState } from "react";
import { Power, Square } from "lucide-react";
import { useTranslation } from "react-i18next";
import { ConfirmDialog } from "@/components/ui/dialog";
import { RefreshButton } from "@/components/ui/refresh-button";
import { RowActionMenu } from "@/components/ui/row-action-menu";
import { TerminalEntry } from "@/features/terminal/TerminalEntry";
import type { ShipyardStageSummary } from "./containers-workbench-model";

export function ContainerWorkbenchActions({ summary, isFetching, dockerServiceBusy, onRefresh, onStartDocker, onStopDocker }: {
  summary: ShipyardStageSummary;
  isFetching: boolean;
  dockerServiceBusy: boolean;
  onRefresh: () => Promise<unknown>;
  onStartDocker: () => void;
  onStopDocker: () => void;
}) {
  const { t } = useTranslation();
  const [confirmStop, setConfirmStop] = useState(false);
  const running = summary.dockerState === "running";
  return (
    <>
      <TerminalEntry location="containers" />
      <RefreshButton label={t("containers.stage.refresh")} disabled={isFetching} onRefresh={onRefresh} />
      <RowActionMenu toolbar label={t("containers.stage.actions")} items={[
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
