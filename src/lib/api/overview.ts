import { apiHttp } from "./client";
import type { OverviewSnapshot } from "@/lib/domain/overview";

interface OverviewEnvelope {
  data: OverviewSnapshot;
}

export async function fetchOverviewSnapshot(signal?: AbortSignal): Promise<OverviewSnapshot> {
  // In mock/demo mode MSW serves the aggregated snapshot directly.
  // Against a live router without the upstream snapshot endpoint, the domain adapter
  // will compose getRoutingStatus + getAllWanLinkStatus + getDnsServiceStatus + getIfaceStats.
  const body = (await apiHttp.get<OverviewEnvelope>("/api/v1/vista/overview", {
    signal,
  })) as unknown as OverviewEnvelope;
  return body.data;
}
