import { Cable, Globe, Plus, Tags } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { RefreshButton } from "@/components/ui/refresh-button";
import { RowActionMenu } from "@/components/ui/row-action-menu";
import { SelectMenu } from "@/components/ui/select-menu";
import { Tooltip } from "@/components/ui/tooltip";
import { WorkbenchBar, WorkbenchViewTabs } from "@/components/ui/workbench-bar";
import { useMediaQuery } from "@/lib/hooks/useMediaQuery";
import type { TopologyNode } from "./topology-types";
import type { TopologyViewMode } from "./topology-workbench-model";

interface TopologyHeaderProps {
  nodes: readonly TopologyNode[];
  selectedNodeId: string | null;
  mode: TopologyViewMode;
  onSelectNode: (id: string) => void;
  onShowUnmanaged: () => void;
  onModeChange: (mode: TopologyViewMode) => void;
  onRefresh: () => Promise<unknown>;
  onNewLan: () => void;
  onNewWan: () => void;
  onCreateVlan: () => void;
}

export function TopologyHeader({
  nodes, selectedNodeId, mode,
  onSelectNode, onModeChange, onShowUnmanaged, onRefresh, onNewLan, onNewWan, onCreateVlan,
}: TopologyHeaderProps) {
  const { t } = useTranslation();
  const desktop = useMediaQuery("(min-width: 768px)");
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
      actions={
        <>
          <RefreshButton label={t("networkTopology.actions.refresh")} action="refresh-topology" onRefresh={onRefresh} />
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
          <RowActionMenu toolbar label={t("networkTopology.actions.more")} items={[
            { id: "vlan", icon: Tags, label: t("networkTopology.actions.createVlan"), onSelect: onCreateVlan },
            { id: "unmanaged", icon: Cable, label: t("networkTopology.kpi.unmanagedCandidates"), onSelect: onShowUnmanaged },
          ]} />
        </>
      }
    />
  );
}
