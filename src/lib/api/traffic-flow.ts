import { listEnrolledDevices } from "@landscape-router/types/api/enrolled-devices/enrolled-devices.ts";
import { getFlowRules } from "@landscape-router/types/api/flow-rules/flow-rules.ts";
import { getLanDevices } from "@landscape-router/types/api/lan-devices/lan-devices.ts";
import { getHistorySrcIpStats } from "@landscape-router/types/api/metric/metric.ts";
import { listLanNetworkChoices } from "@landscape-router/types/api/route-lan/route-lan.ts";
import { getMetricConfigFast } from "@landscape-router/types/api/system-config/system-config.ts";
import type {
  ApiFlowConfig,
  EnrolledDevice,
  IpHistoryStat,
  LanDeviceView,
  LanNetworkChoice,
  LandscapeMetricConfig,
} from "@landscape-router/types/api/schemas/index.ts";
import { ipHistoryQuery } from "../domain/insights.ts";
import {
  TRAFFIC_WINDOW_MS,
  type HistoricalTrafficWindowKey,
} from "../domain/traffic-flow.ts";
import type { TrafficDirection } from "../domain/watershed.ts";
import { capabilityReading, optionalReading } from "./client.ts";

const MAX_HISTORY_FLOW_QUERIES = 20;
const HISTORY_IP_PAGE_LIMIT = 200;

export function fetchMetricConfig(signal?: AbortSignal): Promise<LandscapeMetricConfig | null> {
  return optionalReading(getMetricConfigFast({ signal }), signal);
}

export interface TrafficFlowHistoryPayload {
  supported: boolean;
  stats: IpHistoryStat[];
  lanDevices: LanDeviceView[] | null;
  enrolledDevices: EnrolledDevice[] | null;
  networks: LanNetworkChoice[] | null;
  flows: ApiFlowConfig[] | null;
  fetchedAtMs: number;
}

export async function fetchTrafficFlowHistory(
  params: {
    window: HistoricalTrafficWindowKey;
    direction: TrafficDirection;
    fallbackFlowIds?: readonly number[];
  },
  signal?: AbortSignal,
): Promise<TrafficFlowHistoryPayload> {
  signal?.throwIfAborted();
  const now = Date.now();
  const startTime = Math.max(0, now - TRAFFIC_WINDOW_MS[params.window]);
  const sortKey = params.direction === "upload" ? "egress" : "ingress";

  let lanDevices: LanDeviceView[] | null = null;
  let enrolledDevices: EnrolledDevice[] | null = null;
  let networks: LanNetworkChoice[] | null = null;
  let flows: ApiFlowConfig[] | null = null;

  if (!__VISTA_MOCK__) {
    const options = { signal };
    [lanDevices, enrolledDevices, networks, flows] = await Promise.all([
      optionalReading(getLanDevices(options), signal),
      optionalReading(listEnrolledDevices(options), signal),
      optionalReading(listLanNetworkChoices(options), signal),
      optionalReading(getFlowRules(options), signal),
    ]);
    signal?.throwIfAborted();
  }

  // Landscape 0.29.x SQLite `query_connection_ip_history` groups only by src_ip and sets flow_id: 0
  // on unfiltered queries. Querying per configured flow_id (with flow_id = ? filter) yields exact
  // server-side per-(src_ip, flow_id) aggregation on real 0.29.2 routers without losing attribution.
  const flowIdSet = new Set<number>([0]);
  if (flows?.length) {
    for (const flow of flows) flowIdSet.add(flow.flow_id);
  } else if (params.fallbackFlowIds?.length) {
    for (const id of params.fallbackFlowIds) flowIdSet.add(id);
  }
  const flowIds = Array.from(flowIdSet)
    .sort((a, b) => a - b)
    .slice(0, MAX_HISTORY_FLOW_QUERIES);

  if (flowIds.length > 1) {
    const results = await Promise.all(
      flowIds.map(async (flowId) => {
        const query = ipHistoryQuery({
          start_time: startTime,
          end_time: now,
          flow_id: flowId,
          limit: HISTORY_IP_PAGE_LIMIT,
          sort_key: sortKey,
          sort_order: "desc",
        });
        const rows = await capabilityReading(getHistorySrcIpStats(query, { signal }), signal);
        if (rows === null) return null;
        return rows.map((row) => ({ ...row, flow_id: flowId }));
      }),
    );
    signal?.throwIfAborted();
    if (results.every((entry) => entry === null)) {
      return {
        supported: false,
        stats: [],
        lanDevices,
        enrolledDevices,
        networks,
        flows,
        fetchedAtMs: now,
      };
    }
    const stats = results.flatMap((entry) => entry ?? []);
    return {
      supported: true,
      stats,
      lanDevices,
      enrolledDevices,
      networks,
      flows,
      fetchedAtMs: now,
    };
  }

  const query = ipHistoryQuery({
    start_time: startTime,
    end_time: now,
    limit: HISTORY_IP_PAGE_LIMIT,
    sort_key: sortKey,
    sort_order: "desc",
  });
  const rows = await capabilityReading(getHistorySrcIpStats(query, { signal }), signal);
  signal?.throwIfAborted();
  if (rows === null) {
    return {
      supported: false,
      stats: [],
      lanDevices,
      enrolledDevices,
      networks,
      flows,
      fetchedAtMs: now,
    };
  }
  return {
    supported: true,
    stats: rows,
    lanDevices,
    enrolledDevices,
    networks,
    flows,
    fetchedAtMs: now,
  };
}
