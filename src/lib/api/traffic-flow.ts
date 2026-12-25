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
import { capabilityReading, optionalReading, type NormalizedApiError } from "./client.ts";

const HISTORY_QUERY_CONCURRENCY = 4;
const HISTORY_IP_PAGE_LIMIT = 200;

export type TrafficHistoryPartialReason = "flows_unavailable" | "row_limit" | "partial_failure";

export function fetchMetricConfig(signal?: AbortSignal): Promise<LandscapeMetricConfig | null> {
  return optionalReading(getMetricConfigFast({ signal }), signal);
}

export interface TrafficFlowHistoryPayload {
  supported: boolean;
  window: HistoricalTrafficWindowKey;
  stats: IpHistoryStat[];
  lanDevices: LanDeviceView[] | null;
  enrolledDevices: EnrolledDevice[] | null;
  networks: LanNetworkChoice[] | null;
  flows: ApiFlowConfig[] | null;
  partial: boolean;
  partialReasons: TrafficHistoryPartialReason[];
  fetchedAtMs: number;
}

async function runWithConcurrency<T, R>(
  items: readonly T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIndex = 0;
  const workerCount = Math.min(Math.max(1, concurrency), items.length);

  async function runWorker() {
    while (true) {
      const idx = nextIndex++;
      if (idx >= items.length) return;
      results[idx] = await worker(items[idx]!, idx);
    }
  }

  await Promise.all(Array.from({ length: workerCount }, () => runWorker()));
  return results;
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

  // Landscape 0.29.x SQLite `query_connection_ip_history` groups only by src_ip and hardcodes
  // `flow_id: 0` on returned rows. Always pass an explicit `flow_id` filter — even when only
  // querying default flow 0 — so an unfiltered aggregate never masquerades as default flow 0.
  const flowIdSet = new Set<number>([0]);
  if (flows?.length) {
    for (const flow of flows) flowIdSet.add(flow.flow_id);
  }
  if (params.fallbackFlowIds?.length) {
    for (const id of params.fallbackFlowIds) flowIdSet.add(id);
  }
  const flowIds = Array.from(flowIdSet).sort((a, b) => a - b);

  type QueryOutcome =
    | { kind: "ok"; rows: IpHistoryStat[]; hitLimit: boolean }
    | { kind: "unsupported" }
    | { kind: "error"; error: unknown };

  const outcomes = await runWithConcurrency<number, QueryOutcome>(
    flowIds,
    HISTORY_QUERY_CONCURRENCY,
    async (flowId) => {
      signal?.throwIfAborted();
      const query = ipHistoryQuery({
        start_time: startTime,
        end_time: now,
        flow_id: flowId,
        limit: HISTORY_IP_PAGE_LIMIT,
        sort_key: sortKey,
        sort_order: "desc",
      });
      try {
        const rows = await capabilityReading(getHistorySrcIpStats(query, { signal }), signal);
        if (rows === null) return { kind: "unsupported" };
        return {
          kind: "ok",
          rows: rows.map((row) => ({ ...row, flow_id: flowId })),
          hitLimit: rows.length >= HISTORY_IP_PAGE_LIMIT,
        };
      } catch (error) {
        if (signal?.aborted || (error as NormalizedApiError | null)?.status === 401) {
          throw error;
        }
        return { kind: "error", error };
      }
    },
  );
  signal?.throwIfAborted();

  let succeededCount = 0;
  let unsupportedCount = 0;
  let hitRowLimit = false;
  let firstError: unknown = null;
  let errorCount = 0;
  const stats: IpHistoryStat[] = [];

  for (const outcome of outcomes) {
    if (outcome.kind === "ok") {
      succeededCount++;
      if (outcome.hitLimit) hitRowLimit = true;
      for (const row of outcome.rows) stats.push(row);
    } else if (outcome.kind === "unsupported") {
      unsupportedCount++;
    } else if (outcome.kind === "error") {
      errorCount++;
      if (firstError === null) firstError = outcome.error;
    }
  }

  if (succeededCount === 0) {
    if (errorCount > 0) throw firstError;
    return {
      supported: false,
      window: params.window,
      stats: [],
      lanDevices,
      enrolledDevices,
      networks,
      flows,
      partial: false,
      partialReasons: [],
      fetchedAtMs: now,
    };
  }

  const partialReasons: TrafficHistoryPartialReason[] = [];
  if (!__VISTA_MOCK__ && flows === null) partialReasons.push("flows_unavailable");
  if (hitRowLimit) partialReasons.push("row_limit");
  if (errorCount > 0 || unsupportedCount > 0) partialReasons.push("partial_failure");

  return {
    supported: true,
    window: params.window,
    stats,
    lanDevices,
    enrolledDevices,
    networks,
    flows,
    partial: partialReasons.length > 0,
    partialReasons,
    fetchedAtMs: now,
  };
}
