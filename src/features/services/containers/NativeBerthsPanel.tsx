import { useState } from "react";
import { FileText, Pencil, Play, RotateCw, Square, Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { ModalDialog } from "@/components/ui/dialog";
import { RowActionMenu } from "@/components/ui/row-action-menu";
import { SwitchRow } from "@/components/ui/switch";
import { Tooltip } from "@/components/ui/tooltip";
import { ContainerLedger, LedgerCell, LedgerIdentity, LedgerMessage, LedgerState } from "./ContainerLedger";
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
  const missing = t("containers.ledger.missing");

  async function confirmDelete() {
    if (!deleteTarget?.id || deleting) return;
    setDeleting(true);
    const deleted = await onDeleteContainer(deleteTarget.id, deleteTarget.name, forceDelete);
    setDeleting(false);
    if (deleted) setDeleteTarget(null);
  }

  if (!rows.length) {
    return <LedgerMessage>{t(!available ? "containers.native.unavailableTitle" : filtered ? "containers.native.emptyFilteredTitle" : "containers.native.emptyTitle")}</LedgerMessage>;
  }

  return (
    <>
      <ContainerLedger kind="native" label={t("containers.tabs.native")} columns={[
        t("containers.ledger.name"), t("containers.ledger.runtime"), t("containers.native.fields.network"),
        t("containers.native.fields.ipv4"), t("containers.native.fields.pid"), t("containers.ledger.actions"),
      ]}>
        {rows.map((item) => {
          const { id, name, state } = item;
          const canStop = state === "running" || state === "paused";
          const busy = !id || busyIds[id];
          const bridge = item.networkId ? networkMap.get(item.networkId) : null;
          const Icon = canStop ? Square : Play;
          const actionLabel = t(canStop ? "containers.native.actions.stop" : "containers.native.actions.start");
          return (
            <div key={id ?? name} role="row" data-slot="native-ledger-row" className="container-ledger-row text-[13px] hover:bg-surface-subtle">
              <LedgerIdentity name={name} detail={item.image} />
              <LedgerState label={t(`containers.native.states.${state}`)} running={state === "running"}
                detail={t(item.enabled ? "containers.ledger.autostartOn" : "containers.ledger.autostartOff")} />
              <LedgerCell>
                <div className="truncate">{t(`containers.native.networkModes.${item.networkMode}`)}</div>
                {bridge ? <div className="truncate font-mono text-xs text-muted">{bridge.bridge}</div> : null}
              </LedgerCell>
              <LedgerCell className="font-mono text-xs text-muted">
                <div className="truncate">{item.ipv4 ?? missing}</div>
                {item.mac ? <div className="truncate">{item.mac}</div> : null}
              </LedgerCell>
              <LedgerCell className="truncate font-mono text-xs text-muted">{item.pid ?? missing}</LedgerCell>
              <LedgerCell className="flex items-center gap-1">
                <Tooltip content={actionLabel}>
                  <Button type="button" variant="ghost" size="icon-sm" aria-label={actionLabel} disabled={busy}
                    onClick={() => { if (id) (canStop ? onStopContainer : onStartContainer)(id, name); }}>
                    <Icon className="size-3.5" aria-hidden="true" />
                  </Button>
                </Tooltip>
                <Tooltip content={t("containers.native.actions.logs")}>
                  <Button type="button" variant="ghost" size="icon-sm" aria-label={t("containers.native.actions.logs")} disabled={!id} onClick={() => { if (id) onInspectLogs({ id, name }); }}>
                    <FileText className="size-3.5" aria-hidden="true" />
                  </Button>
                </Tooltip>
                <RowActionMenu label={t("containers.ledger.rowActions", { name })} items={[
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
