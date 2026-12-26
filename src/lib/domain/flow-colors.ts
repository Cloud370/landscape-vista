import { FLOW_COLOR_CSS, type FlowColorKey } from "./flow-identity.ts";

const flowColors = ["1", "2", "3", "4"] as const;

export function flowColorKey(flowId: number): FlowColorKey {
  if (!Number.isSafeInteger(flowId) || flowId <= 0) return "slate";
  return flowColors[(flowId - 1) % flowColors.length]!;
}

export function flowColorForId(flowId: number): string {
  return FLOW_COLOR_CSS[flowColorKey(flowId)];
}
