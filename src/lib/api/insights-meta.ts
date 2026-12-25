import { getFlowRules } from "@landscape-router/types/api/flow-rules/flow-rules.ts";
import { getIfaces } from "@landscape-router/types/api/interfaces/interfaces.ts";
import { getMetricConfigFast } from "@landscape-router/types/api/system-config/system-config.ts";
import type {
  ConnectGlobalStats,
  ConnectHistoryStatus,
  ConnectRealtimeStatus,
  ConnectSortKey,
  DnsOutcome,
  DnsSortKey,
  GetConnectHistoryParams,
  GetDnsHistoryParams,
  IfaceRealtimeStat,
  LandscapeMetricConfig,
  SortOrder,
} from "@landscape-router/types/api/schemas/index.ts";
import { extractFlowExits } from "../domain/flow-identity.ts";
import type { dnsLogs, dnsSummary, ipStats } from "../domain/insights.ts";
import { optionalReading } from "./client.ts";

export type {
  ConnectGlobalStats,
  ConnectHistoryStatus,
  ConnectRealtimeStatus,
  ConnectSortKey,
  DnsOutcome,
  DnsSortKey,
  GetConnectHistoryParams,
  GetDnsHistoryParams,
  IfaceRealtimeStat,
  SortOrder,
};

export type IpRankingResult = { unit: "bps" | "bytes" } & ReturnType<typeof ipStats>;
export type IpRankingItem = IpRankingResult["items"][number];
export type DnsSummaryData = ReturnType<typeof dnsSummary>;
export type DnsLogItem = ReturnType<typeof dnsLogs>["items"][number];

export interface IfaceDirectoryEntry {
  name: string;
  role: "wan" | "lan" | "other";
}

export interface FlowDirectoryEntry {
  flowId: number;
  label: string;
  exits: string[];
}

interface InsightsContextData {
  metricConfig: LandscapeMetricConfig | null;
  ifaceByIndex: Readonly<Record<number, IfaceDirectoryEntry>>;
  flowsById: Readonly<Record<number, FlowDirectoryEntry>>;
}

export async function fetchInsightsContext(signal?: AbortSignal): Promise<InsightsContextData> {
  signal?.throwIfAborted();
  const options = { signal };

  if (__VISTA_MOCK__) {
    const metricConfig = await optionalReading(getMetricConfigFast(options), signal);
    return { metricConfig, ifaceByIndex: {}, flowsById: {} };
  }

  const [metricConfig, ifaces, flows] = await Promise.all([
    optionalReading(getMetricConfigFast(options), signal),
    optionalReading(getIfaces(options), signal),
    optionalReading(getFlowRules(options), signal),
  ]);
  signal?.throwIfAborted();

  const ifaceByIndex: Record<number, IfaceDirectoryEntry> = {};
  if (ifaces) {
    for (const entry of ifaces.managed) {
      const idx = entry.status?.index;
      const name = entry.status?.iface_name ?? entry.config.name;
      if (idx == null || !name) continue;
      const zone = entry.config.zone_type;
      const role = zone === "wan" ? "wan" : zone === "lan" ? "lan" : "other";
      ifaceByIndex[idx] = { name, role };
    }
    for (const entry of ifaces.unmanaged) {
      const idx = entry.status?.index;
      const name = entry.status?.iface_name;
      if (idx == null || !name || ifaceByIndex[idx]) continue;
      ifaceByIndex[idx] = { name, role: "other" };
    }
  }

  const flowsById: Record<number, FlowDirectoryEntry> = {};
  if (flows) {
    for (const flow of flows) {
      const exits = (extractFlowExits(flow.flow_targets) ?? []).map((e) => e.id);
      flowsById[flow.flow_id] = {
        flowId: flow.flow_id,
        label: flow.remark?.trim() || `#${flow.flow_id}`,
        exits,
      };
    }
  }

  return { metricConfig, ifaceByIndex, flowsById };
}
