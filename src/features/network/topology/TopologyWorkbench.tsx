import { useCallback, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { PageStateCard } from "@/components/ui/page-state";
import { planVlanMembershipChange } from "@/lib/domain/lan";
import { assessInterfaceActionRisk } from "@/lib/domain/iface-guard";
import {
  CreateVlanModal,
  ManageInterfaceModal,
  RiskConfirmDialog,
  type ConfirmActionLabelKind,
  type PendingRiskConfirmation,
} from "./InterfaceActionModals";
import { buildIpv6PdMatrix } from "./ipv6-prefix-model";
import { Ipv6PdMatrixView } from "./Ipv6PdMatrixView";
import { LanNetworkModal } from "./LanNetworkModal";
import { LogicalTopologyCanvas } from "./LogicalTopologyCanvas";
import { PhysicalBackplaneView } from "./PhysicalBackplaneView";
import { TopologyHeader } from "./TopologyHeader";
import { TopologyInspectorDrawer } from "./TopologyInspectorDrawer";
import type {
  CpuBalanceConfig,
  CreateLanNetworkPayload,
  CreateWanLinkPayload,
  IfaceZoneType,
  InterfaceAction,
  InterfaceNode,
  LanNetworkConfig,
  LanNetworkMemberConfig,
  ManageIfacePayload,
  VlanCreatePayload,
  WanLinkFullConfig,
} from "./topology-types";
import {
  buildImpactOverlay,
  buildLogicalFabricLayout,
  buildTopologyKpis,
  summarizeCallerPath,
  type TopologyViewMode,
} from "./topology-workbench-model";
import {
  changeInterfaceZone,
  createVlanInterface,
  deleteBridgeInterface,
  deleteOfflineInterface,
  deleteVlanInterface,
  manageInterface,
  removeLanMember,
  removeLanNetwork,
  removeWanLink,
  replaceInterfaceLanMembers,
  saveInterfaceCpuBalance,
  saveLanMember,
  saveLanNetwork,
  saveWanLink,
  setInterfaceBootStatus,
  setInterfaceController,
  setInterfaceStatus,
  unmanageInterface,
  useTopologyFeedback,
  useTopologySnapshot,
} from "./useTopologyData";
import { WanLinkModal } from "./WanLinkModal";

type ActiveModal =
  | { kind: "closed" }
  | { kind: "lan"; original: LanNetworkConfig | null }
  | { kind: "wan"; editWanId: string | null }
  | { kind: "vlan" }
  | { kind: "manage"; target: InterfaceNode };

export function TopologyWorkbench() {
  const { t } = useTranslation();
  const reportFeedback = useTopologyFeedback();
  const query = useTopologySnapshot();
  const topology = query.data ?? null;

  const unmanagedTray = useRef<HTMLDivElement>(null);
  const [mode, setMode] = useState<TopologyViewMode>("logical");
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [previewAction, setPreviewAction] = useState<InterfaceAction | null>(null);
  const [modal, setModal] = useState<ActiveModal>({ kind: "closed" });
  const [pendingConfirm, setPendingConfirm] = useState<PendingRiskConfirmation | null>(null);
  const [busy, setBusy] = useState(false);

  const callerSummary = useMemo(
    () => (topology ? summarizeCallerPath(topology) : null),
    [topology],
  );
  const kpis = useMemo(
    () => (topology ? buildTopologyKpis(topology) : null),
    [topology],
  );
  const fabricLayout = useMemo(
    () => (topology ? buildLogicalFabricLayout(topology) : null),
    [topology],
  );
  const pdReport = useMemo(
    () => (topology ? buildIpv6PdMatrix(topology) : null),
    [topology],
  );
  const impactOverlay = useMemo(
    () => (topology ? buildImpactOverlay(topology, previewAction) : null),
    [topology, previewAction],
  );

  const selectedNode = useMemo(() => {
    if (!topology || !selectedNodeId) return null;
    return topology.logical.nodes.find((n) => n.id === selectedNodeId) ?? null;
  }, [topology, selectedNodeId]);

  const vlanParentCandidates = useMemo(() => {
    if (!topology) return [];
    return topology.logical.nodes.filter(
      (n): n is InterfaceNode =>
        (n.kind === "nic" || n.kind === "bridge") && n.managed === true,
    );
  }, [topology]);

  const wanCarrierCandidates = useMemo(() => {
    if (!topology) return [];
    return topology.logical.nodes.filter(
      (n): n is InterfaceNode =>
        (n.kind === "nic" || n.kind === "vlan") && n.managed === true,
    );
  }, [topology]);

  const runMutation = useCallback(
    async <T,>(
      fn: () => Promise<{ kind: "success"; data?: T } | { kind: "stale" | "conflict" | "validation" | "error"; error?: unknown }>,
      successKey: "saved" | "created" | "deleted" | "updated" = "saved",
    ) => {
      setBusy(true);
      try {
        const result = await fn();
        return reportFeedback(result, successKey);
      } finally {
        setBusy(false);
      }
    },
    [reportFeedback],
  );

  const handleExecuteGuarded = useCallback(
    (
      action: InterfaceAction,
      labelKind: ConfirmActionLabelKind,
      targetName: string,
      execute: () => Promise<void>,
    ) => {
      if (!topology) return;
      const assessment = assessInterfaceActionRisk(topology, topology.caller, action);
      if (assessment.requiresConfirmation || labelKind === "delete-wan-link") {
        setPreviewAction(action);
        setPendingConfirm({
          actionKind: labelKind,
          targetName,
          assessment,
          onConfirm: async () => {
            await execute();
            setPreviewAction(null);
          },
        });
      } else {
        void execute();
      }
    },
    [topology],
  );

  const handleToggleUp = useCallback(
    async (ifaceName: string, up: boolean) => {
      await runMutation(() => setInterfaceStatus(ifaceName, up), "updated");
    },
    [runMutation],
  );

  const handleToggleBoot = useCallback(
    async (ifaceName: string, enabled: boolean) => {
      await runMutation(() => setInterfaceBootStatus(ifaceName, enabled), "updated");
    },
    [runMutation],
  );

  const handleChangeZone = useCallback(
    async (ifaceName: string, zone: IfaceZoneType) => {
      await runMutation(() => changeInterfaceZone({ iface_name: ifaceName, zone }), "updated");
    },
    [runMutation],
  );

  const handleSetController = useCallback(
    async (iface: InterfaceNode, masterBridge: InterfaceNode | null) => {
      if (iface.index === null) return;
      await runMutation(
        () =>
          setInterfaceController({
            link_name: iface.ifaceName,
            link_ifindex: iface.index!,
            master_name: masterBridge?.ifaceName ?? null,
            master_ifindex: masterBridge?.index ?? null,
          }),
        "updated",
      );
    },
    [runMutation],
  );

  const handleManageSubmit = useCallback(
    async (ifaceName: string, payload: ManageIfacePayload) =>
      runMutation(() => manageInterface(ifaceName, payload), "updated"),
    [runMutation],
  );

  const handleUnmanage = useCallback(
    async (ifaceName: string) => {
      await runMutation(() => unmanageInterface(ifaceName), "updated");
    },
    [runMutation],
  );

  const handleDeleteVlan = useCallback(
    async (ifaceName: string) => {
      const ok = await runMutation(() => deleteVlanInterface(ifaceName), "deleted");
      if (ok) setSelectedNodeId(null);
    },
    [runMutation],
  );

  const handleDeleteBridge = useCallback(
    async (ifaceName: string) => {
      const ok = await runMutation(() => deleteBridgeInterface(ifaceName), "deleted");
      if (ok) setSelectedNodeId(null);
    },
    [runMutation],
  );

  const handleDeleteOfflineIface = useCallback(
    async (ifaceName: string) => {
      const ok = await runMutation(() => deleteOfflineInterface(ifaceName), "deleted");
      if (ok) setSelectedNodeId(null);
    },
    [runMutation],
  );

  const handleSaveCpuBalance = useCallback(
    async (ifaceName: string, balance: CpuBalanceConfig | null) => {
      await runMutation(() => saveInterfaceCpuBalance(ifaceName, balance), "saved");
    },
    [runMutation],
  );

  const handleSaveLan = useCallback(
    async (original: LanNetworkConfig | null, payload: CreateLanNetworkPayload) =>
      runMutation(
        () => (original ? saveLanNetwork(original, payload) : saveLanNetwork(null, payload)),
        original ? "saved" : "created",
      ),
    [runMutation],
  );

  const handleDeleteLan = useCallback(
    async (lanNetworkId: string) => {
      const ok = await runMutation(() => removeLanNetwork(lanNetworkId), "deleted");
      if (ok) setSelectedNodeId(null);
    },
    [runMutation],
  );

  const handleSaveLanMember = useCallback(
    async (
      lanId: string,
      ifaceName: string,
      tagged: boolean,
      original: LanNetworkMemberConfig | null,
    ) => {
      await runMutation(() => saveLanMember(lanId, ifaceName, tagged, original), "saved");
    },
    [runMutation],
  );

  const handleRemoveLanMember = useCallback(
    async (lanId: string, ifaceName: string) => {
      await runMutation(() => removeLanMember(lanId, ifaceName), "deleted");
    },
    [runMutation],
  );

  const handleReplaceInterfaceMembers = useCallback(
    (ifaceName: string, vlanDraft: Record<string, boolean>) => {
      if (!topology) return;
      const { desired, changedLanIds } = planVlanMembershipChange(ifaceName, topology.lan, vlanDraft);
      if (!changedLanIds.length) return;
      handleExecuteGuarded(
        { kind: "replace-lan-memberships", ifaceName, lanNetworkIds: changedLanIds },
        "replace-lan-memberships",
        ifaceName,
        async () => { await runMutation(() => replaceInterfaceLanMembers(ifaceName, topology.lan.members, desired), "saved"); },
      );
    },
    [topology, handleExecuteGuarded, runMutation],
  );

  const handleSaveWan = useCallback(
    async (original: WanLinkFullConfig | null, payload: CreateWanLinkPayload) =>
      runMutation(
        () => (original ? saveWanLink(original, payload) : saveWanLink(null, payload)),
        original ? "saved" : "created",
      ),
    [runMutation],
  );

  const handleDeleteWan = useCallback(
    async (wanLinkId: string) => {
      const ok = await runMutation(() => removeWanLink(wanLinkId), "deleted");
      if (ok) setSelectedNodeId(null);
    },
    [runMutation],
  );

  const handleCreateVlan = useCallback(
    async (payload: VlanCreatePayload) =>
      runMutation(() => createVlanInterface(payload), "created"),
    [runMutation],
  );

  if (query.isLoading) {
    return <PageStateCard kind="loading" description={t("networkTopology.loading")} />;
  }

  if (query.isError || !topology || !callerSummary || !kpis || !fabricLayout || !pdReport) {
    return (
      <PageStateCard
        kind="error"
        title={t("networkTopology.errorTitle")}
        description={t("networkTopology.errorDesc")}
        retryLabel={t("common.retry")}
        onRetry={() => void query.refetch()}
      />
    );
  }

  return (
    <div data-slot="topology-workbench" className="min-w-0 pb-10">
      <TopologyHeader
        kpis={kpis}
        callerSummary={callerSummary}
        mode={mode}
        isFetching={query.isFetching}
        onModeChange={setMode}
        onShowUnmanaged={() => {
          setMode("physical");
          requestAnimationFrame(() => {
            unmanagedTray.current?.scrollIntoView({ block: "nearest" });
            unmanagedTray.current?.focus({ preventScroll: true });
          });
        }}
        onRefresh={() => void query.refetch()}
        onNewLan={() => setModal({ kind: "lan", original: null })}
        onNewWan={() => setModal({ kind: "wan", editWanId: null })}
        onCreateVlan={() => setModal({ kind: "vlan" })}
      />

      <div className="grid min-w-0 lg:has-[[data-slot=topology-docked-inspector]]:grid-cols-[minmax(0,1fr)_384px]">
        <div className="mx-auto w-full min-w-0 max-w-[110rem] px-4 py-4 sm:px-6 lg:px-7">
          {mode === "logical" ? (
            <LogicalTopologyCanvas
              layout={fabricLayout}
              callerSummary={callerSummary}
              selectedNodeId={selectedNodeId}
              impactOverlay={impactOverlay}
              onSelectNode={setSelectedNodeId}
              onNewLan={() => setModal({ kind: "lan", original: null })}
              onNewWan={() => setModal({ kind: "wan", editWanId: null })}
            />
          ) : mode === "physical" ? (
            <PhysicalBackplaneView
              physicalPorts={topology.physicalPorts}
              unmanagedCandidates={topology.unmanagedCandidates}
              unmanagedTrayRef={unmanagedTray}
              switchStatus={topology.switchStatus}
              callerSummary={callerSummary}
              selectedNodeId={selectedNodeId}
              onSelectNode={setSelectedNodeId}
              onManageInterface={(iface) => setModal({ kind: "manage", target: iface })}
            />
          ) : (
            <Ipv6PdMatrixView
              report={pdReport}
              onSelectLan={(networkId) => setSelectedNodeId(`lan:${networkId}`)}
              onSelectWan={(wanLinkId) => setSelectedNodeId(`wan:${wanLinkId}`)}
            />
          )}
        </div>

        <TopologyInspectorDrawer
          node={selectedNode}
          topology={topology}
          callerSummary={callerSummary}
          impactOverlay={impactOverlay}
          busy={busy}
          onClose={() => {
            setSelectedNodeId(null);
            setPreviewAction(null);
          }}
          onPreviewAction={setPreviewAction}
          onExecuteGuarded={handleExecuteGuarded}
          onToggleUp={handleToggleUp}
          onToggleBoot={handleToggleBoot}
          onChangeZone={handleChangeZone}
          onSetController={handleSetController}
          onManageInterface={(iface) => setModal({ kind: "manage", target: iface })}
          onUnmanageInterface={handleUnmanage}
          onDeleteVlan={handleDeleteVlan}
          onDeleteBridge={handleDeleteBridge}
          onDeleteOfflineIface={handleDeleteOfflineIface}
          onSaveCpuBalance={handleSaveCpuBalance}
          onEditLan={(config) => setModal({ kind: "lan", original: config })}
          onDeleteLan={handleDeleteLan}
          onSaveLanMember={handleSaveLanMember}
          onRemoveLanMember={handleRemoveLanMember}
          onReplaceInterfaceMembers={handleReplaceInterfaceMembers}
          onEditWan={(wanLinkId) => setModal({ kind: "wan", editWanId: wanLinkId })}
          onDeleteWan={handleDeleteWan}
        />
      </div>

      {/* Modals */}
      <LanNetworkModal
        open={modal.kind === "lan"}
        original={modal.kind === "lan" ? modal.original : null}
        busy={busy}
        onClose={() => setModal({ kind: "closed" })}
        onSubmit={handleSaveLan}
      />

      <WanLinkModal
        open={modal.kind === "wan"}
        editWanId={modal.kind === "wan" ? modal.editWanId : null}
        carrierCandidates={wanCarrierCandidates}
        busy={busy}
        onClose={() => setModal({ kind: "closed" })}
        onSubmit={handleSaveWan}
      />

      <CreateVlanModal
        open={modal.kind === "vlan"}
        parentCandidates={vlanParentCandidates}
        busy={busy}
        onClose={() => setModal({ kind: "closed" })}
        onSubmit={handleCreateVlan}
      />

      <ManageInterfaceModal
        target={modal.kind === "manage" ? modal.target : null}
        busy={busy}
        onClose={() => setModal({ kind: "closed" })}
        onSubmit={handleManageSubmit}
      />

      <RiskConfirmDialog
        pending={pendingConfirm}
        busy={busy}
        onClose={() => {
          setPendingConfirm(null);
          setPreviewAction(null);
        }}
      />
    </div>
  );
}
