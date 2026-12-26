import { Cable, Globe, Plus, RefreshCw, Tags } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { RowActionMenu } from "@/components/ui/row-action-menu";
import { SelectMenu } from "@/components/ui/select-menu";
import { Tooltip } from "@/components/ui/tooltip";
import { WorkbenchBar, WorkbenchViewTabs } from "@/components/ui/workbench-bar";
import { useMediaQuery } from "@/lib/hooks/useMediaQuery";
import type { TopologyNode } from "./topology-types";
import type { CallerStatusSummary, TopologyHeaderKpis, TopologyViewMode } from "./topology-workbench-model";

interface TopologyHeaderProps {
  kpis: TopologyHeaderKpis;
  callerSummary: CallerStatusSummary;
  nodes: readonly TopologyNode[];
  selectedNodeId: string | null;
  mode: TopologyViewMode;
  isFetching: boolean;
  onSelectNode: (id: string) => void;
  onShowUnmanaged: () => void;
  onModeChange: (mode: TopologyViewMode) => void;
  onRefresh: () => void;
  onNewLan: () => void;
  onNewWan: () => void;
  onCreateVlan: () => void;
}

export function TopologyHeader({
  kpis, callerSummary, nodes, selectedNodeId, mode, isFetching,
  onSelectNode, onModeChange, onShowUnmanaged, onRefresh, onNewLan, onNewWan, onCreateVlan,
}: TopologyHeaderProps) {
  const { t } = useTranslation();
  const desktop = useMediaQuery("(min-width: 768px)");
  const callerTip = t(`networkTopology.caller.${callerSummary.status}Tip`, {
    iface: callerSummary.callerIface ?? "",
    ip: callerSummary.callerIp ?? "",
  });

  return (
    <WorkbenchBar
      views={
        <WorkbenchViewTabs label={t("networkTopology.modes.ariaLabel")} value={mode} onChange={onModeChange}
          items={[
            { value: "logical", label: t(desktop ? "networkTopology.modes.logical" : "networkTopology.modes.logicalShort") },
            { value: "physical", label: t(desktop ? "networkTopology.modes.physical" : "networkTopology.modes.physicalShort") },
            { value: "ipv6-pd", label: t("networkTopology.modes.ipv6PdShort") },
          ]} />
      }
      scope={
        <SelectMenu variant="scope" searchable label={t("networkTopology.actions.findNode")} value={selectedNodeId ?? ""}
          onChange={onSelectNode} options={nodes.filter((node) => node.kind !== "router-core").map((node) => ({
            value: node.id,
            label: node.name,
            searchText: node.ifaceName ?? undefined,
          }))} />
      }
      meta={
        <div className="hidden items-center gap-1.5 lg:flex">
          <Tooltip content={callerTip}>
            <span tabIndex={0} data-slot="caller-identity" data-caller-status={callerSummary.status}
              className="cursor-help rounded-sm outline-accent focus-visible:outline-2">
              {t(`networkTopology.caller.${callerSummary.status}Badge`)}
            </span>
          </Tooltip>
          <GuideHoverCard topic="topologyGuard" facts={[
            { label: t("networkTopology.kpi.managedInterfaces"), value: `${kpis.managedUp}/${kpis.managedTotal}` },
            { label: t("networkTopology.kpi.wanLinks"), value: `${kpis.wanOnline}/${kpis.wanTotal}` },
            { label: t("networkTopology.kpi.lanNetworks"), value: kpis.lanCount },
          ]} />
        </div>
      }
      actions={
        <>
          <Tooltip content={t("networkTopology.actions.refresh")}>
            <Button type="button" variant="ghost" size="icon-sm" disabled={isFetching}
              aria-label={t("networkTopology.actions.refresh")} onClick={onRefresh}>
              <RefreshCw className="size-3.5" aria-hidden="true" />
            </Button>
          </Tooltip>
          <Tooltip content={t("networkTopology.actions.newWan")}>
            <Button type="button" variant="secondary" size={desktop ? "sm" : "icon"}
              aria-label={t("networkTopology.actions.newWan")} onClick={onNewWan}>
              <Globe className="size-3.5" aria-hidden="true" />
              <span className="hidden lg:inline">{t("networkTopology.actions.newWan")}</span>
            </Button>
          </Tooltip>
          <Tooltip content={t("networkTopology.actions.newLan")}>
            <Button type="button" variant="primary" size={desktop ? "sm" : "icon"}
              aria-label={t("networkTopology.actions.newLan")} onClick={onNewLan}>
              <Plus className="size-3.5" aria-hidden="true" />
              <span className="hidden lg:inline">{t("networkTopology.actions.newLan")}</span>
            </Button>
          </Tooltip>
          <RowActionMenu label={t("networkTopology.actions.more")} items={[
            { id: "vlan", icon: Tags, label: t("networkTopology.actions.createVlan"), onSelect: onCreateVlan },
            { id: "unmanaged", icon: Cable, label: t("networkTopology.kpi.unmanagedCandidates"), onSelect: onShowUnmanaged },
          ]} />
        </>
      }
    />
  );
}
