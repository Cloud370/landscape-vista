import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Cpu,
  Pencil,
  Plus,
  Power,
  ShieldAlert,
  Trash2,
  Unlink,
  X,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { followControlPopover, positionControlPopover } from "@/components/ui/control-popover";
import { ResponsiveDrawer } from "@/components/ui/drawer";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { FormError } from "@/components/ui/input";
import { KeyValueRow } from "@/components/ui/key-value-row";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { SelectMenu } from "@/components/ui/select-menu";
import { StatusDot } from "@/components/ui/status-dot";
import { SwitchRow } from "@/components/ui/switch";
import { Tooltip } from "@/components/ui/tooltip";
import { useMediaQuery } from "@/lib/hooks/useMediaQuery";
import { cn, formatLatency } from "@/lib/utils";
import type { ConfirmActionLabelKind } from "./InterfaceActionModals";
import type {
  CpuBalanceConfig,
  IfaceZoneType,
  InterfaceAction,
  InterfaceNode,
  LanNetworkConfig,
  LanNetworkMemberConfig,
  LanNetworkNode,
  TopologyNode,
  TopologySnapshot,
  WanLinkNode,
} from "./topology-types";
import {
  formatCoresToCpuMask,
  parseCpuMaskToCores,
  type CallerStatusSummary,
  type ImpactOverlayState,
} from "./topology-workbench-model";
import { useInterfaceCpuBalance, useRouterCoreCount, topologyFormError, type TopologyWriteResult } from "./useTopologyData";

interface TopologyInspectorDrawerProps {
  node: TopologyNode | null;
  topology: TopologySnapshot;
  callerSummary: CallerStatusSummary;
  impactOverlay: ImpactOverlayState | null;
  busy: boolean;
  confirmationOpen: boolean;
  onClose: () => void;
  onPreviewAction: (action: InterfaceAction | null) => void;
  onExecuteGuarded: (
    action: InterfaceAction,
    labelKind: ConfirmActionLabelKind,
    targetName: string,
    execute: () => Promise<TopologyWriteResult>,
  ) => void;
  onToggleUp: (ifaceName: string, up: boolean) => Promise<TopologyWriteResult>;
  onToggleBoot: (ifaceName: string, enabled: boolean) => Promise<TopologyWriteResult>;
  onChangeZone: (ifaceName: string, zone: IfaceZoneType) => Promise<TopologyWriteResult>;
  onSetController: (
    iface: InterfaceNode,
    masterBridge: InterfaceNode | null,
  ) => Promise<TopologyWriteResult>;
  onManageInterface: (iface: InterfaceNode) => void;
  onUnmanageInterface: (ifaceName: string) => Promise<TopologyWriteResult>;
  onDeleteVlan: (ifaceName: string) => Promise<TopologyWriteResult>;
  onDeleteBridge: (ifaceName: string) => Promise<TopologyWriteResult>;
  onDeleteOfflineIface: (ifaceName: string) => Promise<TopologyWriteResult>;
  onSaveCpuBalance: (ifaceName: string, balance: CpuBalanceConfig | null) => Promise<TopologyWriteResult>;
  onEditLan: (config: LanNetworkConfig) => void;
  onDeleteLan: (lanNetworkId: string) => Promise<TopologyWriteResult>;
  onSaveLanMember: (
    lanId: string,
    ifaceName: string,
    tagged: boolean,
    original: LanNetworkMemberConfig | null,
  ) => Promise<TopologyWriteResult>;
  onRemoveLanMember: (lanId: string, ifaceName: string) => Promise<TopologyWriteResult>;
  onReplaceInterfaceMembers: (ifaceName: string, desired: Record<string, boolean>) => void;
  onEditWan: (wanLinkId: string) => void;
  onDeleteWan: (wanLinkId: string) => Promise<TopologyWriteResult>;
}

function stateDotTone(state: string): "healthy" | "warn" | "danger" | "hint" {
  if (state === "up" || state === "online" || state === "running") return "healthy";
  if (state === "degraded") return "warn";
  if (state === "offline" || state === "missing") return "danger";
  return "hint";
}

function serviceBadgeVariant(state: string): "healthy" | "warn" | "danger" | "neutral" {
  if (state === "running") return "healthy";
  if (state === "failed") return "danger";
  if (state === "stopped") return "warn";
  return "neutral";
}

function CpuAffinitySection({
  ifaceName,
  managed,
  busy,
  onSave,
}: {
  ifaceName: string;
  managed: boolean;
  busy: boolean;
  onSave: (ifaceName: string, balance: CpuBalanceConfig | null) => Promise<TopologyWriteResult>;
}) {
  const { t } = useTranslation();
  const detectedCores = useRouterCoreCount();
  const cpuQuery = useInterfaceCpuBalance(ifaceName, managed);

  const [rpsCores, setRpsCores] = useState<Set<number>>(() => new Set());
  const [xpsCores, setXpsCores] = useState<Set<number>>(() => new Set());
  const [dirty, setDirty] = useState(false);
  const [saveError, setSaveError] = useState<string>();

  useEffect(() => {
    setDirty(false);
    setSaveError(undefined);
    if (!cpuQuery.data) {
      setRpsCores(new Set());
      setXpsCores(new Set());
      return;
    }
    setRpsCores(parseCpuMaskToCores(cpuQuery.data.rps));
    setXpsCores(parseCpuMaskToCores(cpuQuery.data.xps));
  }, [ifaceName, cpuQuery.data]);

  if (!managed) return null;

  let highestBit = detectedCores - 1;
  for (const c of rpsCores) if (c > highestBit) highestBit = c;
  for (const c of xpsCores) if (c > highestBit) highestBit = c;
  const totalCores = Math.max(2, Math.min(64, highestBit + 1));
  const coreIndices = Array.from({ length: totalCores }, (_, i) => i);
  const gridCols = totalCores <= 8 ? totalCores : totalCores <= 16 ? 8 : 16;

  const rpsMask = formatCoresToCpuMask(rpsCores);
  const xpsMask = formatCoresToCpuMask(xpsCores);

  const toggleCore = (kind: "rps" | "xps", idx: number) => {
    setDirty(true);
    const updater = (prev: Set<number>) => {
      const next = new Set(prev);
      if (next.has(idx)) next.delete(idx);
      else next.add(idx);
      return next;
    };
    if (kind === "rps") setRpsCores(updater);
    else setXpsCores(updater);
  };

  const applyPreset = (kind: "rps" | "xps", mode: "all" | "none" | "even" | "odd") => {
    setDirty(true);
    const next = new Set<number>();
    if (mode === "all") coreIndices.forEach((i) => next.add(i));
    else if (mode === "even") coreIndices.filter((i) => i % 2 === 0).forEach((i) => next.add(i));
    else if (mode === "odd") coreIndices.filter((i) => i % 2 === 1).forEach((i) => next.add(i));
    if (kind === "rps") setRpsCores(next);
    else setXpsCores(next);
  };

  async function save(balance: CpuBalanceConfig | null) {
    setSaveError(undefined);
    const result = await onSave(ifaceName, balance);
    if (result.kind === "success") setDirty(false);
    else setSaveError(topologyFormError(t, result).message);
  }

  return (
    <div className="space-y-3 border-t border-hairline pt-3.5">
      <div className="flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-1.5 text-xs font-semibold text-ink">
          <Cpu className="size-3.5 text-cpu" strokeWidth={1.75} aria-hidden="true" />
          <GuideHoverCard
            topic="nicQueueOffload"
            facts={[
              { label: t("networkTopology.inspector.cpuRpsLabel"), value: rpsMask },
              { label: t("networkTopology.inspector.cpuXpsLabel"), value: xpsMask },
            ]}
          >
            {t("networkTopology.inspector.cpuTitle")}
          </GuideHoverCard>
        </h3>
        {!cpuQuery.data && !cpuQuery.isLoading ? (
          <Badge variant="neutral" size="sm">
            {t("networkTopology.actions.resetDefault")}
          </Badge>
        ) : null}
      </div>

      {cpuQuery.isLoading ? (
        <p className="text-xs text-muted">{t("networkTopology.inspector.cpuLoading")}</p>
      ) : (
        <div className="space-y-3">
          {!cpuQuery.data && !dirty ? (
            <p className="text-[11px] text-hint">{t("networkTopology.inspector.cpuDefaultHint")}</p>
          ) : null}

          {(["rps", "xps"] as const).map((kind) => {
            const activeSet = kind === "rps" ? rpsCores : xpsCores;
            const maskHex = kind === "rps" ? rpsMask : xpsMask;
            const activeBg = kind === "rps" ? "bg-cpu text-on-accent" : "bg-upload text-on-accent";

            return (
              <div
                key={kind}
                className="space-y-2 rounded-control border border-hairline bg-surface-subtle/45 p-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px]">
                  <span className="font-medium text-ink">
                    {t(
                      kind === "rps"
                        ? "networkTopology.inspector.cpuRpsLabel"
                        : "networkTopology.inspector.cpuXpsLabel",
                    )}
                  </span>
                  <span className="font-mono text-muted tabular-nums">
                    {t("networkTopology.inspector.cpuMaskReadout", { mask: maskHex })}
                  </span>
                </div>

                {/* CoreLoad-inspired crisp square CPU core matrix */}
                <div
                  className="grid gap-1.5 tabular-nums"
                  style={{ gridTemplateColumns: `repeat(${gridCols}, minmax(0, 1fr))` }}
                >
                  {coreIndices.map((idx) => {
                    const active = activeSet.has(idx);
                    return (
                      <Tooltip
                        key={idx}
                        content={t("networkTopology.inspector.cpuCoreLabel", { index: idx })}
                      >
                        <button
                          type="button"
                          aria-pressed={active}
                          aria-label={t("networkTopology.inspector.cpuCoreLabel", { index: idx })}
                          disabled={busy}
                          onClick={() => toggleCore(kind, idx)}
                          className={cn(
                            "flex aspect-square cursor-pointer items-center justify-center rounded-[3px] font-mono text-[10px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
                            active
                              ? activeBg
                              : "bg-hairline/80 text-hint hover:bg-hairline hover:text-ink",
                          )}
                        >
                          {idx}
                        </button>
                      </Tooltip>
                    );
                  })}
                </div>

                <div className="flex flex-wrap items-center gap-1 pt-0.5">
                  {(["all", "none", "even", "odd"] as const).map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      disabled={busy}
                      onClick={() => applyPreset(kind, preset)}
                      className="cursor-pointer rounded-badge bg-surface px-1.5 py-0.5 text-[10px] font-medium text-muted transition-colors hover:text-ink"
                    >
                      {t(
                        preset === "all"
                          ? "networkTopology.actions.selectAll"
                          : preset === "none"
                            ? "networkTopology.actions.selectNone"
                            : preset === "even"
                              ? "networkTopology.actions.selectEven"
                              : "networkTopology.actions.selectOdd",
                      )}
                    </button>
                  ))}
                </div>
              </div>
            );
          })}

          {saveError && <FormError>{saveError}</FormError>}
          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              size="xs"
              disabled={busy || (!cpuQuery.data && !dirty)}
              onClick={() => void save(null)}
            >
              {t("networkTopology.actions.resetDefault")}
            </Button>
            <Button
              type="button"
              variant="primary"
              size="xs"
              disabled={busy || !dirty}
              onClick={() => void save({ rps: rpsMask, xps: xpsMask })}
            >
              {t("networkTopology.actions.save")}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

function SwitchMembershipSection({
  iface,
  topology,
  busy,
  onReplace,
}: {
  iface: InterfaceNode;
  topology: TopologySnapshot;
  busy: boolean;
  onReplace: (ifaceName: string, desired: Record<string, boolean>) => void;
}) {
  const { t } = useTranslation();
  const vlanLans = useMemo(
    () => topology.lan.networks.filter((net) => net.mode.t === "vlan_filtering" && net.id),
    [topology.lan.networks],
  );

  const initialMap = useMemo(() => {
    const map: Record<string, "off" | "untagged" | "tagged"> = {};
    for (const net of vlanLans) {
      const m = topology.lan.members.find(
        (row) => row.iface_name === iface.ifaceName && row.lan_network_id === net.id,
      );
      map[net.id!] = m ? (m.tagged ? "tagged" : "untagged") : "off";
    }
    return map;
  }, [iface.ifaceName, topology.lan.members, vlanLans]);

  const [draft, setDraft] = useState(initialMap);
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    setDraft(initialMap);
    setDirty(false);
  }, [initialMap]);

  if (iface.kind !== "nic" || iface.managed !== true || vlanLans.length === 0) return null;

  return (
    <div className="space-y-2.5 border-t border-hairline pt-3.5">
      <h3 className="flex items-center gap-1.5 text-xs font-semibold text-ink">
        <GuideHoverCard topic="bridgeAndVlan" facts={[]}>
          {t("networkTopology.inspector.switchMembersTitle")}
        </GuideHoverCard>
      </h3>

      <div className="space-y-2">
        {vlanLans.map((net) => {
          const id = net.id!;
          const label = net.name?.trim() || `VID ${net.mode.t === "vlan_filtering" ? net.mode.vid : ""}`;
          return (
            <div
              key={id}
              className="grid min-w-0 gap-1.5 border-b border-hairline py-2"
            >
              <span className="min-w-0 truncate text-xs font-medium text-ink">{label}</span>
              <SegmentedControl
                ariaLabel={label}
                variant="field"
                disabled={busy}
                value={draft[id] ?? "off"}
                onChange={(val) => {
                  setDirty(true);
                  setDraft((prev) => ({ ...prev, [id]: val }));
                }}
                options={[
                  { value: "off", label: t("networkTopology.inspector.memberOff") },
                  { value: "untagged", label: t("networkTopology.inspector.memberUntagged") },
                  { value: "tagged", label: t("networkTopology.inspector.memberTagged") },
                ]}
              />
            </div>
          );
        })}
      </div>

      {dirty ? (
        <div className="flex justify-end">
          <Button
            type="button"
            variant="primary"
            size="xs"
            disabled={busy}
            onClick={() => {
              const desired: Record<string, boolean> = {};
              for (const [lanId, mode] of Object.entries(draft)) {
                if (mode === "tagged") desired[lanId] = true;
                else if (mode === "untagged") desired[lanId] = false;
              }
              onReplace(iface.ifaceName, desired);
            }}
          >
            {t("networkTopology.actions.applyMembers")}
          </Button>
        </div>
      ) : null}
    </div>
  );
}

function DrawerImpactHint({ overlay }: { overlay: ImpactOverlayState | null }) {
  const { t } = useTranslation();
  if (!overlay) return null;
  const { assessment } = overlay;
  const variant =
    assessment.level === "critical"
      ? "danger"
      : assessment.level === "high" || assessment.level === "caution"
        ? "warn"
        : "accent";

  return (
    <div
      className={cn(
        "space-y-1.5 px-3 py-2 text-[11px]",
        assessment.level === "critical"
          ? "bg-danger-soft/50"
          : assessment.level === "high" || assessment.level === "caution"
            ? "bg-warn-soft/50"
            : "bg-accent-soft/45",
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <Badge variant={variant} size="sm">
          {t(`networkTopology.impact.levels.${assessment.level}`)}
        </Badge>
        <span className="truncate text-hint">{t("networkTopology.impact.bannerTitle")}</span>
      </div>
      {assessment.impactedPath.length > 0 ? (
        <div className="truncate font-mono text-ink">
          {assessment.impactedPath.join(" -> ")}
        </div>
      ) : null}
      {assessment.affectedServices.length > 0 ? (
        <div className="flex flex-wrap gap-1">
          {assessment.affectedServices.map((svc) => (
            <Badge key={svc} variant={variant} size="sm">
              {t(`networkTopology.impact.services.${svc}`)}
            </Badge>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function TopologyInspectorDrawer(props: TopologyInspectorDrawerProps) {
  const {
    node,
    topology,
    callerSummary,
    impactOverlay,
    busy,
    onClose,
    onPreviewAction,
    onExecuteGuarded,
  } = props;
  const { t } = useTranslation();
  const docked = useMediaQuery("(min-width: 64rem)");
  const inspectorTitleId = useId();
  const previewId = useId();
  const previewPanel = useRef<HTMLDivElement>(null);
  const [previewAnchor, setPreviewAnchor] = useState<HTMLElement | null>(null);
  const [newMemberIface, setNewMemberIface] = useState("");
  const [newMemberTagged, setNewMemberTagged] = useState(false);
  const [memberError, setMemberError] = useState<string>();

  const bridges = useMemo(
    () =>
      topology.logical.nodes.filter(
        (n): n is InterfaceNode => n.kind === "bridge" && n.managed === true,
      ),
    [topology.logical.nodes],
  );

  const managedNics = useMemo(
    () =>
      topology.logical.nodes.filter(
        (n): n is InterfaceNode => n.kind === "nic" && n.managed === true,
      ),
    [topology.logical.nodes],
  );

  useEffect(() => {
    setNewMemberIface("");
    setNewMemberTagged(false);
    setMemberError(undefined);
    setPreviewAnchor(null);
    onPreviewAction(null);
  }, [node?.id, onPreviewAction]);

  const showPreview = impactOverlay !== null && !props.confirmationOpen;
  useLayoutEffect(() => {
    const panel = previewPanel.current;
    if (!panel || !previewAnchor?.isConnected || !showPreview) return;
    panel.showPopover();
    positionControlPopover(panel, previewAnchor, "start");
    const stopFollowing = followControlPopover(panel, previewAnchor, "start");
    return () => {
      stopFollowing();
      panel.hidePopover();
      delete panel.dataset.positioned;
      delete panel.dataset.side;
    };
  }, [previewAnchor, showPreview, docked]);

  const open = Boolean(node && node.kind !== "router-core");
  const callerLevel = node ? callerSummary.nodeLevels.get(node.id) ?? null : null;

  const title = node?.name ?? "";
  const subtitle = !node
    ? undefined
    : node.kind === "lan-network"
      ? t("networkTopology.inspector.lanSubtitle", { iface: node.ifaceName ?? "" })
      : node.kind === "wan-link"
        ? t("networkTopology.inspector.wanSubtitle", { session: node.link.session.kind })
        : node.kind === "nic" || node.kind === "bridge" || node.kind === "vlan"
          ? t("networkTopology.inspector.ifaceSubtitle", {
              kind: t(`networkTopology.inspector.kinds.${node.kind}`),
            })
          : undefined;

  function showImpact(anchor: HTMLElement, action: InterfaceAction) {
    setPreviewAnchor(anchor);
    onPreviewAction(action);
  }

  function hideImpact() {
    setPreviewAnchor(null);
    onPreviewAction(null);
  }

  const previewBind = (action: InterfaceAction) => ({
    "data-impact-action": action.kind,
    "aria-describedby": previewId,
    onPointerEnter: (event: React.PointerEvent<HTMLElement>) => {
      if (event.pointerType !== "touch") showImpact(event.currentTarget, action);
    },
    onPointerLeave: (event: React.PointerEvent<HTMLElement>) => {
      if (!event.currentTarget.querySelector(":focus-visible") && !event.currentTarget.matches(":focus-visible")) hideImpact();
    },
    onFocus: (event: React.FocusEvent<HTMLElement>) => showImpact(event.currentTarget, action),
    onBlur: (event: React.FocusEvent<HTMLElement>) => {
      if (!event.currentTarget.contains(event.relatedTarget)) hideImpact();
    },
  });

  const renderInterfaceBody = (iface: InterfaceNode) => {
    const isUp = iface.state === "up";
    const isManaged = iface.managed === true;
    const isMissing = iface.state === "missing";
    const currentZone: IfaceZoneType = iface.zone ?? "undefined";
    const controllerOptions = [
      { value: "__none__", label: t("networkTopology.inspector.controllerNone") },
      ...bridges
        .filter((b) => b.ifaceName !== iface.ifaceName)
        .map((b) => ({ value: b.ifaceName, label: b.ifaceName })),
    ];

    return (
      <div className="space-y-4">
        <dl className="divide-y divide-hairline/75 text-xs">
          <KeyValueRow label={t("networkTopology.inspector.fields.state")} variant="status">
            <StatusDot size="sm" tone={stateDotTone(iface.state)} pulse={isMissing} />
            <span>
              {t(
                iface.state === "up"
                  ? "networkTopology.backplane.carrierUp"
                  : iface.state === "missing"
                    ? "networkTopology.backplane.carrierMissing"
                    : iface.state === "down"
                      ? "networkTopology.backplane.carrierDown"
                      : "networkTopology.backplane.carrierUnknown",
              )}
            </span>
          </KeyValueRow>
          <KeyValueRow label={t("networkTopology.inspector.fields.zone")}>
            {t(`networkTopology.inspector.zones.${currentZone}`)}
          </KeyValueRow>
          <KeyValueRow label={t("networkTopology.inspector.fields.mac")} mono>
            {iface.mac ?? t("networkTopology.inspector.none")}
          </KeyValueRow>
          <KeyValueRow label={t("networkTopology.inspector.fields.ifindex")} mono>
            {iface.index ?? t("networkTopology.inspector.none")}
          </KeyValueRow>
          {iface.kind === "nic" ? (
            <KeyValueRow label={t("networkTopology.inspector.fields.speedDuplex")}>
              {t("networkTopology.inspector.unreported")}
            </KeyValueRow>
          ) : null}
          {iface.controller ? (
            <KeyValueRow label={t("networkTopology.inspector.fields.controller")} mono>
              {iface.controller}
            </KeyValueRow>
          ) : null}
          {iface.kind === "vlan" ? (
            <KeyValueRow label={t("networkTopology.inspector.fields.parentVlan")} mono>
              {iface.parent ? `${iface.parent} · ${iface.vlanId ?? "--"}` : t("networkTopology.inspector.none")}
            </KeyValueRow>
          ) : null}
        </dl>

        {/* Live Controls & Zone */}
        {isManaged ? (
          <div className="space-y-3 border-t border-hairline pt-3.5">
            <h3 className="text-xs font-semibold text-ink">
              {t("networkTopology.inspector.controlsTitle")}
            </h3>

            <div className="flex flex-wrap items-center gap-2">
              {isUp ? (
                <Button
                  type="button"
                  variant="secondary"
                  size="xs"
                  disabled={busy || isMissing}
                  {...previewBind({ kind: "disable", ifaceName: iface.ifaceName })}
                  onClick={() =>
                    onExecuteGuarded(
                      { kind: "disable", ifaceName: iface.ifaceName },
                      "disable",
                      iface.ifaceName,
                      () => props.onToggleUp(iface.ifaceName, false),
                    )
                  }
                >
                  <Power className="size-3.5" strokeWidth={1.8} aria-hidden="true" />
                  <span>{t("networkTopology.actions.disable")}</span>
                </Button>
              ) : (
                <Button
                  type="button"
                  variant="primary"
                  size="xs"
                  disabled={busy || isMissing}
                  onClick={() => void props.onToggleUp(iface.ifaceName, true)}
                >
                  <Power className="size-3.5" strokeWidth={1.8} aria-hidden="true" />
                  <span>{t("networkTopology.actions.enable")}</span>
                </Button>
              )}

            </div>
            <SwitchRow
              label={t("networkTopology.inspector.bootLabel")}
              checked={iface.boot ?? false}
              disabled={busy}
              onChange={(enabled) => void props.onToggleBoot(iface.ifaceName, enabled)}
            />

            {/* Zone Switcher (guarded with live ImpactOverlay) */}
            <div
              className="space-y-1.5"
              {...previewBind({ kind: "change-zone", ifaceName: iface.ifaceName })}
            >
              <div className="text-[11px] font-medium text-muted">
                {t("networkTopology.inspector.fields.zone")}
              </div>
              <SegmentedControl
                ariaLabel={t("networkTopology.inspector.fields.zone")}
                variant="field"
                disabled={busy}
                value={currentZone}
                onChange={(nextZone) => {
                  if (nextZone === currentZone) return;
                  onExecuteGuarded(
                    { kind: "change-zone", ifaceName: iface.ifaceName },
                    "change-zone",
                    iface.ifaceName,
                    () => props.onChangeZone(iface.ifaceName, nextZone),
                  );
                }}
                options={[
                  { value: "lan", label: t("networkTopology.inspector.zones.lan") },
                  { value: "wan", label: t("networkTopology.inspector.zones.wan") },
                  { value: "undefined", label: t("networkTopology.inspector.zones.undefined") },
                ]}
              />
            </div>

            {/* Bridge Controller Attach / Detach */}
            {iface.kind === "nic" && (bridges.length > 0 || iface.controller) ? (
              <div
                className="flex flex-wrap items-center justify-between gap-2"
                {...previewBind({ kind: "change-controller", ifaceName: iface.ifaceName })}
              >
                <span className="text-[11px] font-medium text-muted">
                  {t("networkTopology.inspector.controllerLabel")}
                </span>
                <SelectMenu
                  label={t("networkTopology.inspector.controllerLabel")}
                  variant="field" searchable
                  value={iface.controller ?? "__none__"}
                  options={controllerOptions}
                  disabled={busy || iface.index === null}
                  onChange={(val) => {
                    const targetBridge =
                      val === "__none__"
                        ? null
                        : bridges.find((b) => b.ifaceName === val) ?? null;
                    onExecuteGuarded(
                      { kind: "change-controller", ifaceName: iface.ifaceName },
                      "change-controller",
                      iface.ifaceName,
                      () => props.onSetController(iface, targetBridge),
                    );
                  }}
                />
              </div>
            ) : null}
          </div>
        ) : (
          <div className="border-t border-hairline pt-3.5">
            <Button
              type="button"
              variant="primary"
              size="sm"
              disabled={busy}
              onClick={() => props.onManageInterface(iface)}
            >
              <Plus className="size-3.5" strokeWidth={2} aria-hidden="true" />
              <span>{t("networkTopology.actions.manage")}</span>
            </Button>
          </div>
        )}

        {/* Switch LAN Memberships for managed NICs */}
        <SwitchMembershipSection
          iface={iface}
          topology={topology}
          busy={busy}
          onReplace={props.onReplaceInterfaceMembers}
        />

        {/* Disruptive Actions with live ImpactOverlay preview */}
        {isManaged ? (
          <div className="space-y-2.5 border-t border-hairline pt-3.5">
            <h3 className="flex items-center gap-1.5 text-xs font-semibold text-ink">
              <ShieldAlert className="size-3.5 text-warn" strokeWidth={1.8} aria-hidden="true" />
              <span>{t("networkTopology.inspector.dangerZoneTitle")}</span>
            </h3>

            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="secondary"
                size="xs"
                disabled={busy}
                {...previewBind({ kind: "unmanage", ifaceName: iface.ifaceName })}
                onClick={() =>
                  onExecuteGuarded(
                    { kind: "unmanage", ifaceName: iface.ifaceName },
                    "unmanage",
                    iface.ifaceName,
                    () => props.onUnmanageInterface(iface.ifaceName),
                  )
                }
              >
                <Unlink className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                <span>{t("networkTopology.actions.unmanage")}</span>
              </Button>

              {iface.kind === "vlan" ? (
                <Button
                  type="button"
                  variant="secondary"
                  size="xs"
                  disabled={busy}
                  {...previewBind({ kind: "delete-vlan", ifaceName: iface.ifaceName })}
                  onClick={() =>
                    onExecuteGuarded(
                      { kind: "delete-vlan", ifaceName: iface.ifaceName },
                      "delete-vlan",
                      iface.ifaceName,
                      () => props.onDeleteVlan(iface.ifaceName),
                    )
                  }
                >
                  <Trash2 className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                  <span>{t("networkTopology.inspector.deleteVlan")}</span>
                </Button>
              ) : null}

              {iface.kind === "bridge" ? (
                <Button
                  type="button"
                  variant="secondary"
                  size="xs"
                  disabled={busy}
                  {...previewBind({ kind: "delete-bridge", ifaceName: iface.ifaceName })}
                  onClick={() =>
                    onExecuteGuarded(
                      { kind: "delete-bridge", ifaceName: iface.ifaceName },
                      "delete-bridge",
                      iface.ifaceName,
                      () => props.onDeleteBridge(iface.ifaceName),
                    )
                  }
                >
                  <Trash2 className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                  <span>{t("networkTopology.inspector.deleteBridge")}</span>
                </Button>
              ) : null}

              {isMissing ? (
                <Button
                  type="button"
                  variant="secondary"
                  size="xs"
                  disabled={busy}
                  {...previewBind({ kind: "delete-iface", ifaceName: iface.ifaceName })}
                  onClick={() =>
                    onExecuteGuarded(
                      { kind: "delete-iface", ifaceName: iface.ifaceName },
                      "delete-iface",
                      iface.ifaceName,
                      () => props.onDeleteOfflineIface(iface.ifaceName),
                    )
                  }
                >
                  <Trash2 className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                  <span>{t("networkTopology.inspector.deleteOffline")}</span>
                </Button>
              ) : null}
            </div>
          </div>
        ) : null}

        {/* CPU details arrive asynchronously. Keep them below the action controls. */}
        <CpuAffinitySection
          ifaceName={iface.ifaceName}
          managed={isManaged}
          busy={busy}
          onSave={props.onSaveCpuBalance}
        />
      </div>
    );
  };

  const renderLanBody = (lanNode: LanNetworkNode) => {
    const config = topology.lan.networks.find((n) => n.id === lanNode.networkId) ?? null;
    const members = topology.lan.members.filter((m) => m.lan_network_id === lanNode.networkId);
    const attachedNames = new Set(members.map((m) => m.iface_name));
    const availablePorts = managedNics.filter((nic) => !attachedNames.has(nic.ifaceName));
    const selectedAddPort = availablePorts.some((port) => port.ifaceName === newMemberIface)
      ? newMemberIface
      : availablePorts[0]?.ifaceName ?? "";

    return (
      <div className="space-y-4">
        <dl className="divide-y divide-hairline/75 text-xs">
          <KeyValueRow label={t("networkTopology.inspector.fields.state")} variant="status">
            <StatusDot size="sm" tone={stateDotTone(lanNode.state)} />
            <span>
              {t(
                lanNode.state === "up"
                  ? "networkTopology.backplane.carrierUp"
                  : lanNode.state === "down"
                    ? "networkTopology.backplane.carrierDown"
                    : "networkTopology.backplane.carrierUnknown",
              )}
            </span>
          </KeyValueRow>
          <KeyValueRow label={t("networkTopology.inspector.fields.lanMode")}>
            {lanNode.mode.t === "vlan_filtering"
              ? t("networkTopology.canvas.sviBadge", { vid: lanNode.mode.vid })
              : lanNode.mode.create_bridge
                ? t("networkTopology.canvas.bridgeMode")
                : t("networkTopology.canvas.interfaceMode")}
          </KeyValueRow>
          <KeyValueRow label={t("networkTopology.inspector.fields.ipv4")} mono>
            {lanNode.ipv4.length > 0 ? lanNode.ipv4.join(", ") : t("networkTopology.inspector.none")}
          </KeyValueRow>
          <KeyValueRow label={t("networkTopology.inspector.fields.ipv6")} mono>
            {lanNode.ipv6Prefixes.length > 0
              ? lanNode.ipv6Prefixes.join(", ")
              : t("networkTopology.inspector.none")}
          </KeyValueRow>
          <KeyValueRow
            label={
              <span className="inline-flex items-center gap-1">
                <span>{t("networkTopology.inspector.fields.dhcpv4")}</span>
                <GuideHoverCard
                  topic="lanDhcpIpv6Service"
                  facts={[
                    { label: t("networkTopology.inspector.fields.dhcpv4"), value: t(`status.${lanNode.services.dhcpv4 === "unknown" ? "unknownService" : lanNode.services.dhcpv4}`) },
                    { label: t("networkTopology.inspector.fields.lanIpv6"), value: t(`status.${lanNode.services.lanIpv6 === "unknown" ? "unknownService" : lanNode.services.lanIpv6}`) },
                  ]}
                />
              </span>
            }
            variant="status"
          >
            <Badge variant={serviceBadgeVariant(lanNode.services.dhcpv4)} size="sm">
              {t(`status.${lanNode.services.dhcpv4 === "unknown" ? "unknownService" : lanNode.services.dhcpv4}`)}
            </Badge>
          </KeyValueRow>
          <KeyValueRow label={t("networkTopology.inspector.fields.lanIpv6")} variant="status">
            <Badge variant={serviceBadgeVariant(lanNode.services.lanIpv6)} size="sm">
              {t(`status.${lanNode.services.lanIpv6 === "unknown" ? "unknownService" : lanNode.services.lanIpv6}`)}
            </Badge>
          </KeyValueRow>
        </dl>

        {/* Member Ports Section */}
        <div className="space-y-2.5 border-t border-hairline pt-3.5">
          <h3 className="flex items-center gap-1.5 text-xs font-semibold text-ink">
            <GuideHoverCard topic="bridgeAndVlan" facts={[]}>
              {t("networkTopology.inspector.lanMembersTitle")}
            </GuideHoverCard>
          </h3>

          {members.length === 0 ? (
            <p className="text-xs text-hint">{t("networkTopology.inspector.lanMembersEmpty")}</p>
          ) : (
            <div className="space-y-2">
              {members.map((member) => {
                const removeAction: InterfaceAction = {
                  kind: "remove-from-lan",
                  ifaceName: member.iface_name,
                  lanNetworkId: lanNode.networkId,
                };
                return (
                  <div
                    key={member.iface_name}
                    className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline py-1.5"
                  >
                    <span className="font-mono text-xs font-medium text-ink">
                      {member.iface_name}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <SwitchRow label={t("networkTopology.inspector.memberTagged")}
                        disabled={busy} checked={Boolean(member.tagged)}
                        onChange={(tagged) => onExecuteGuarded(
                          { kind: "replace-lan-memberships", ifaceName: member.iface_name, lanNetworkIds: [lanNode.networkId] },
                          "replace-lan-memberships",
                          member.iface_name,
                          () => props.onSaveLanMember(lanNode.networkId, member.iface_name, tagged, member),
                        )} />
                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        disabled={busy}
                        aria-label={t("networkTopology.inspector.removeMember", { iface: member.iface_name })}
                        {...previewBind(removeAction)}
                        onClick={() =>
                          onExecuteGuarded(
                            removeAction,
                            "remove-from-lan",
                            member.iface_name,
                            () => props.onRemoveLanMember(lanNode.networkId, member.iface_name),
                          )
                        }
                      >
                        <Trash2 className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {availablePorts.length > 0 ? (
            <div className="grid min-w-0 gap-2 pt-1">
              <SelectMenu
                label={t("networkTopology.inspector.addMemberPlaceholder")}
                variant="field" searchable
                value={selectedAddPort}
                options={availablePorts.map((p) => ({ value: p.ifaceName, label: p.ifaceName }))}
                onChange={setNewMemberIface}
                disabled={busy}
              />
              <SwitchRow label={t("networkTopology.inspector.memberTagged")} disabled={busy}
                checked={newMemberTagged} onChange={setNewMemberTagged} />
              <Button
                type="button"
                variant="secondary"
                size="xs"
                disabled={busy || !selectedAddPort}
                onClick={() => {
                  setMemberError(undefined);
                  void props.onSaveLanMember(lanNode.networkId, selectedAddPort, newMemberTagged, null)
                    .then((result) => {
                      if (result.kind !== "success") setMemberError(topologyFormError(t, result).message);
                    });
                }}
              >
                <Plus className="size-3.5" strokeWidth={2} aria-hidden="true" />
                <span>{t("networkTopology.actions.addMember")}</span>
              </Button>
              {memberError && <FormError>{memberError}</FormError>}
            </div>
          ) : null}
        </div>

        {/* Edit & Delete LAN */}
        <div className="space-y-2.5 border-t border-hairline pt-3.5">
          <div className="flex flex-wrap gap-2">
            {config ? (
              <Button
                type="button"
                variant="primary"
                size="xs"
                disabled={busy}
                onClick={() => props.onEditLan(config)}
              >
                <Pencil className="size-3.5" strokeWidth={1.8} aria-hidden="true" />
                <span>{t("networkTopology.actions.edit")}</span>
              </Button>
            ) : null}
            <Button
              type="button"
              variant="secondary"
              size="xs"
              disabled={busy}
              {...previewBind({ kind: "delete-lan-network", lanNetworkId: lanNode.networkId })}
              onClick={() =>
                onExecuteGuarded(
                  { kind: "delete-lan-network", lanNetworkId: lanNode.networkId },
                  "delete-lan-network",
                  lanNode.name,
                  () => props.onDeleteLan(lanNode.networkId),
                )
              }
            >
              <Trash2 className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
              <span>{t("networkTopology.inspector.deleteLan")}</span>
            </Button>
          </div>
        </div>
      </div>
    );
  };

  const renderWanBody = (wanNode: WanLinkNode) => {
    const { link, vlan, pd } = wanNode;
    const deletePreviewAction: InterfaceAction = {
      kind: "disable",
      ifaceName: link.ifaceName,
    };

    const nativeVlanText =
      vlan?.t === "single"
        ? t("networkTopology.canvas.vlanSingle", { vid: vlan.vid })
        : vlan?.t === "qinq"
          ? t("networkTopology.canvas.vlanQinq", { svid: vlan.s_vid, cvid: vlan.c_vid })
          : t("networkTopology.inspector.none");

    const serviceEntries: { key: keyof typeof link.services; state: string }[] = [
      { key: "session", state: link.services.session },
      { key: "v4", state: link.services.v4 },
      { key: "pd", state: link.services.pd },
      { key: "nat", state: link.services.nat },
      { key: "mss", state: link.services.mss },
      { key: "firewall", state: link.services.firewall },
      { key: "healthCheck", state: link.services.healthCheck },
    ];

    return (
      <div className="space-y-4">
        <dl className="divide-y divide-hairline/75 text-xs">
          <KeyValueRow label={t("networkTopology.inspector.fields.state")} variant="status">
            <StatusDot size="sm" tone={stateDotTone(wanNode.state)} />
            <span>{t(`status.${wanNode.state}`)}</span>
          </KeyValueRow>
          <KeyValueRow label={t("networkTopology.inspector.fields.physicalIface")} mono>
            {link.session.physicalIface}
          </KeyValueRow>
          <KeyValueRow label={t("networkTopology.inspector.fields.logicalIface")} mono>
            {link.ifaceName}
          </KeyValueRow>
          <KeyValueRow label={t("networkTopology.inspector.fields.nativeVlan")} mono>
            {nativeVlanText}
          </KeyValueRow>
          <KeyValueRow label={t("networkTopology.inspector.fields.ipv4")} mono>
            {link.ipv4 ?? t("networkTopology.inspector.none")}
          </KeyValueRow>
          <KeyValueRow label={t("networkTopology.inspector.fields.ipv6")} mono>
            {link.ipv6Prefix ?? t("networkTopology.inspector.none")}
          </KeyValueRow>
          {link.probeEnabled ? (
            <KeyValueRow label={t("networkTopology.inspector.fields.latency")} mono>
              {link.latencyMs !== null ? formatLatency(link.latencyMs) : t("networkTopology.inspector.none")}
            </KeyValueRow>
          ) : null}
        </dl>

        {pd?.meets_expected_pd_len === false ? (
          <div className="flex items-center gap-2 rounded-control border border-warn/40 bg-warn-soft/55 px-3 py-2 text-xs text-warn">
            <AlertTriangle className="size-4 shrink-0" strokeWidth={1.9} aria-hidden="true" />
            <span>
              {t("networkTopology.pdMatrix.mismatchBadge", {
                expected: pd.expected_pd_len,
                actual: pd.actual_prefix.prefix_len,
              })}
            </span>
          </div>
        ) : null}

        <div className="space-y-2 border-t border-hairline pt-3">
          <h3 className="flex items-center gap-1.5 text-xs font-semibold text-ink">
            <GuideHoverCard
              topic="wanHealthDefaultRoute"
              facts={[
                { label: t("networkTopology.inspector.fields.physicalIface"), value: link.session.physicalIface },
                { label: t("networkTopology.inspector.fields.logicalIface"), value: link.ifaceName },
                { label: t("networkTopology.inspector.wanServices.healthCheck"), value: t(`status.${link.services.healthCheck}`) },
              ]}
            >
              {t("networkTopology.inspector.fields.services")}
            </GuideHoverCard>
          </h3>
          <ul className="grid grid-cols-2 gap-x-2 gap-y-1.5 text-xs text-muted">
            {serviceEntries.map(({ key, state }) => {
              const tone = serviceBadgeVariant(state);
              return <li key={key} className="flex items-center gap-1.5">
                <StatusDot size="sm" tone={tone === "neutral" ? "hint" : tone} />
                <span>{t(`networkTopology.inspector.wanServices.${key}`)}</span>
                <span className="sr-only">{t(`networkTopology.inspector.serviceStates.${state}`, {
                  defaultValue: t("status.unknown"),
                })}</span>
              </li>;
            })}
          </ul>
        </div>

        <p className="rounded-control bg-surface-subtle/60 px-3 py-2 text-[11px] leading-relaxed text-muted">
          {t("networkTopology.inspector.wanCredsNotice")}
        </p>

        <Button type="button" variant="primary" size="xs" disabled={busy} onClick={() => props.onEditWan(link.id)}>
          <Pencil className="size-3.5" aria-hidden="true" />
          {t("networkTopology.actions.edit")}
        </Button>
        <section className="space-y-2 border-t border-hairline pt-3">
          <button type="button" disabled={busy} {...previewBind(deletePreviewAction)}
            onClick={() => onExecuteGuarded(deletePreviewAction, "delete-wan-link", wanNode.name,
              () => props.onDeleteWan(link.id))}
            className="inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-control px-2 text-xs font-medium text-danger outline-danger hover:bg-danger-soft focus-visible:outline-2 disabled:opacity-50">
            <Trash2 className="size-3.5" aria-hidden="true" />
            {t("networkTopology.inspector.deleteWan")}
          </button>
        </section>
      </div>
    );
  };

  if (!open) return null;
  const content = node?.kind === "nic" || node?.kind === "bridge" || node?.kind === "vlan"
    ? renderInterfaceBody(node)
    : node?.kind === "lan-network" ? renderLanBody(node)
    : node?.kind === "wan-link" ? renderWanBody(node) : null;

  const management = (
    <p data-slot="topology-inspector-management" data-caller-status={callerLevel ?? callerSummary.status}
      className={cn("border-b border-hairline px-4 py-2 text-xs", callerLevel === "critical" ? "text-accent" : callerLevel === "high" ? "text-warn" : "text-muted")}>
      {t(callerLevel === "critical" ? "networkTopology.caller.criticalBadge"
        : callerLevel === "high" ? "networkTopology.caller.highBadge"
          : callerSummary.status === "unknown" ? "networkTopology.caller.unknownBadge" : "networkTopology.caller.outsidePath")}
    </p>
  );

  const preview = (
    <div id={previewId} ref={previewPanel} popover="manual" role="tooltip" data-slot="topology-impact-preview"
      className="glass-surface pointer-events-none invisible fixed inset-auto m-0 w-[min(19rem,calc(100vw-1.5rem))] overflow-auto rounded-control border border-hairline shadow-float data-[positioned]:visible">
      <DrawerImpactHint overlay={impactOverlay} />
    </div>
  );

  if (docked) {
    return (
      <aside data-slot="topology-docked-inspector" aria-labelledby={inspectorTitleId}
        className="sticky top-[calc(var(--workspace-content-top)+1rem)] flex max-h-[calc(var(--workspace-height)-2rem)] min-w-0 flex-col self-start border-l border-hairline bg-surface"
        onKeyDown={(event) => {
          if (event.key === "Escape" && !event.defaultPrevented) onClose();
        }}>
        <header className="flex shrink-0 items-start gap-3 border-b border-hairline px-4 py-3">
          <div className="min-w-0 flex-1">
            <h2 id={inspectorTitleId} className="text-sm font-semibold text-ink [overflow-wrap:anywhere]">{title}</h2>
            {subtitle ? <p className="text-xs text-muted">{subtitle}</p> : null}
          </div>
          <Button type="button" variant="ghost" size="icon-sm" aria-label={t("networkTopology.actions.close")} onClick={onClose}>
            <X className="size-3.5" aria-hidden="true" />
          </Button>
        </header>
        {management}
        <div className="min-h-0 overflow-y-auto overscroll-contain px-4 py-3">{content}</div>
        {preview}
      </aside>
    );
  }

  return (
    <ResponsiveDrawer variant="sheet" open onOpenChange={(next) => { if (!next) onClose(); }}
      title={title} subtitle={subtitle} closeLabel={t("networkTopology.actions.close")}>
      {management}
      {content}
      {preview}
    </ResponsiveDrawer>
  );
}
