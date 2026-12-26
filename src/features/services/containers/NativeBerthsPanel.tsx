import { useState } from "react";
import { FileText, Pencil, Play, RotateCw, Square, Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { LedgerFrame } from "@/components/ui/ledger-frame";
import { ModalDialog } from "@/components/ui/dialog";
import { RowActionMenu } from "@/components/ui/row-action-menu";
import { SwitchRow } from "@/components/ui/switch";
import { Tooltip } from "@/components/ui/tooltip";
import { containerLedgerRow, ContainerLedger, LedgerCell, LedgerIdentity, LedgerState } from "./ContainerLedger";
import type { NativeContainerItem, NativeNetworkItem } from "./containers-workbench-model";

export function NativeBerthsPanel({ rows, available, filtered, networkMap, busyIds, onEditContainer, onInspectLogs, onStartContainer, onRestartContainer, onStopContainer, onDeleteContainer }: {
  rows: readonly NativeContainerItem[];
  available: boolean;
  filtered: boolean;
  networkMap: ReadonlyMap<string, NativeNetworkItem>;
  busyIds: Record<string, boolean>;
  onEditContainer: (id: string) => void;
  onInspectLogs: (target: { id: string; name: string }) => void;
  onStartContainer: (id: string, name: string) => void;
  onRestartContainer: (id: string, name: string) => void;
  onStopContainer: (id: string, name: string) => void;
  onDeleteContainer: (id: string, name: string, force: boolean) => Promise<boolean>;
}) {
  const { t } = useTranslation();
  const [deleteTarget, setDeleteTarget] = useState<NativeContainerItem | null>(null);
  const [forceDelete, setForceDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  async function confirmDelete() {
    if (!deleteTarget?.id || deleting) return;
    setDeleting(true);
    const deleted = await onDeleteContainer(deleteTarget.id, deleteTarget.name, forceDelete);
    setDeleting(false);
    if (deleted) setDeleteTarget(null);
  }

  if (!rows.length) {
    return <LedgerFrame label={t("containers.tabs.native")} state={{
      kind: !available ? "unavailable" : filtered ? "filteredEmpty" : "unconfigured",
      message: t(!available ? "containers.native.unavailableTitle" : filtered ? "containers.native.emptyFilteredTitle" : "containers.native.emptyTitle"),
    }} />;
  }

  return (
    <>
      <ContainerLedger kind="native" label={t("containers.tabs.native")} columns={[
        t("containers.ledger.identity"), t("containers.ledger.runningStatus"), t("containers.ledger.networkAddress"),
        <GuideHoverCard key="exit" topic="containerNetnsExits" facts={[]}>
          {t("containers.ledger.routingExit")}
        </GuideHoverCard>,
        t("containers.ledger.actions"),
      ]}>
        {rows.map((item) => {
          const { id, name, state } = item;
          const canStop = state === "running" || state === "paused";
          const busy = !id || busyIds[id];
          const bridge = item.networkId ? networkMap.get(item.networkId) : null;
          const Icon = canStop ? Square : Play;
          const actionLabel = t(canStop ? "containers.native.actions.stop" : "containers.native.actions.start");
          return (
            <div key={id ?? name} role="row" data-ledger-row="" data-slot="native-ledger-row" className={containerLedgerRow}>
              <LedgerIdentity name={name} detail={item.image} />
              <LedgerState label={t(`containers.native.states.${state}`)} running={state === "running"}
                detail={t(item.enabled ? "containers.ledger.autostartOn" : "containers.ledger.autostartOff")} />
              <LedgerCell>
                <div className="truncate">{bridge?.bridge ?? t(`containers.native.networkModes.${item.networkMode}`)}</div>
                {item.ipv4 && <div className="truncate font-mono text-xs text-muted">{item.ipv4}</div>}
              </LedgerCell>
              <LedgerCell className="truncate text-muted">{t("containers.docker.exitBadge.unregistered")}</LedgerCell>
              <LedgerCell actions className="flex items-center">
                <Tooltip content={t("containers.native.actions.logs")}>
                  <Button type="button" variant="ghost" size="icon-sm" aria-label={t("containers.native.actions.logs")} disabled={!id} onClick={() => { if (id) onInspectLogs({ id, name }); }}>
                    <FileText className="size-3.5" aria-hidden="true" />
                  </Button>
                </Tooltip>
                <RowActionMenu label={t("containers.ledger.rowActions", { name })} items={[
                  { id: canStop ? "stop" : "start", label: actionLabel, icon: Icon, disabled: busy,
                    onSelect: () => { if (id) (canStop ? onStopContainer : onStartContainer)(id, name); } },
                  { id: "restart", label: t("containers.native.actions.restart"), icon: RotateCw, disabled: busy || !canStop, onSelect: () => { if (id) onRestartContainer(id, name); } },
                  { id: "edit", label: t("containers.native.actions.edit"), icon: Pencil, disabled: busy, onSelect: () => { if (id) onEditContainer(id); } },
                  { id: "delete", label: t("containers.native.actions.delete"), icon: Trash2, tone: "danger", disabled: busy, onSelect: () => {
                    setForceDelete(state === "running");
                    setDeleteTarget(item);
                  } },
                ]} />
              </LedgerCell>
            </div>
          );
        })}
      </ContainerLedger>
      <ModalDialog open={Boolean(deleteTarget)} onOpenChange={(open) => { if (!open && !deleting) setDeleteTarget(null); }}
        size="compact" title={t("containers.native.deleteModal.title", { name: deleteTarget?.name ?? "" })}
        description={t("containers.native.deleteModal.description")}
        footer={<>
          <Button type="button" size="sm" disabled={deleting} onClick={() => setDeleteTarget(null)}>{t("forms.cancel")}</Button>
          <Button type="button" size="sm" variant="primary" disabled={deleting} onClick={() => void confirmDelete()}>
            {t(deleting ? "containers.native.deleteModal.deleting" : "containers.native.deleteModal.confirm")}
          </Button>
        </>}>
        <SwitchRow label={t("containers.native.deleteModal.forceLabel")} checked={forceDelete} disabled={deleting} onChange={setForceDelete} />
      </ModalDialog>
    </>
  );
}
