import { useCallback } from "react";
import { useQuery } from "@tanstack/react-query";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { useToast } from "@/components/ui/toast";
import { useOverviewSidebarIdentity } from "@/features/overview/useOverviewQuery";
import {
  changeInterfaceZone,
  createVlanInterface,
  deleteBridgeInterface,
  deleteOfflineInterface,
  deleteVlanInterface,
  fetchInterfaceCpuBalance,
  fetchTopologySnapshot,
  fetchWanLinkForEdit,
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
} from "@/lib/api/topology";
import { queryKeys } from "@/lib/query-keys";

export type TopologyWriteResult =
  | { kind: "success"; data?: unknown }
  | { kind: "stale" | "conflict" | "validation" | "error"; error?: unknown };

export function useTopologySnapshot() {
  return useQuery({
    queryKey: queryKeys.topology.all,
    queryFn: ({ signal }) => fetchTopologySnapshot(signal),
    staleTime: 8_000,
    retry: 1,
  });
}

export function useInterfaceCpuBalance(ifaceName: string | null, enabled: boolean) {
  return useQuery({
    queryKey: [...queryKeys.topology.all, "cpu-balance", ifaceName] as const,
    queryFn: ({ signal }) => fetchInterfaceCpuBalance(ifaceName!, signal),
    enabled: Boolean(ifaceName) && enabled,
    staleTime: 10_000,
    retry: 0,
  });
}

export function useWanLinkForEdit(wanLinkId: string | null) {
  return useQuery({
    queryKey: [...queryKeys.topology.all, "wan-edit", wanLinkId] as const,
    queryFn: ({ signal }) => fetchWanLinkForEdit(wanLinkId!, signal),
    enabled: Boolean(wanLinkId),
    staleTime: 0,
    gcTime: 0,
    retry: 0,
  });
}

export function useRouterCoreCount(): number {
  const { data } = useOverviewSidebarIdentity();
  return data && data.coreCount > 0 ? data.coreCount : 8;
}

export function topologyFormError(t: TFunction, result: Exclude<TopologyWriteResult, { kind: "success" }>) {
  const cause = result.error as { errorId?: string; message?: string; args?: Record<string, unknown> } | undefined;
  return {
    id: cause?.errorId,
    args: cause?.args,
    message: (cause?.errorId && result.kind !== "stale" ? cause?.message : null) ||
      t(`networkTopology.toast.${result.kind}`),
  };
}

export function useTopologyFeedback() {
  const { t } = useTranslation();
  const { notify } = useToast();

  return useCallback(
    (result: TopologyWriteResult, successKey: "saved" | "created" | "deleted" | "updated" = "saved") => {
      if (result.kind === "success") {
        notify(t(`networkTopology.toast.${successKey}`), "success");
        return true;
      }
      if (result.kind === "stale") {
        notify(t("networkTopology.toast.stale"), "error");
      } else if (result.kind === "conflict") {
        notify(t("networkTopology.toast.conflict"), "error");
      } else if (result.kind === "validation") {
        notify(t("networkTopology.toast.validation"), "error");
      } else {
        notify(t("networkTopology.toast.error"), "error");
      }
      return false;
    },
    [notify, t],
  );
}

export {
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
};
