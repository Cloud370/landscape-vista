import type { ApiWeightedFlowTarget, EnrolledDevice, LanDeviceView } from "@landscape-router/types/api/schemas/index.ts";
import type { RouteExitTarget } from "./overview.ts";

export type FlowColorKey = "0" | "1" | "2" | "3" | "4" | "slate";

export const FLOW_COLOR_CSS: Record<FlowColorKey, string> = {
  "0": "var(--vista-flow-0)",
  "1": "var(--vista-flow-1)",
  "2": "var(--vista-flow-2)",
  "3": "var(--vista-flow-3)",
  "4": "var(--vista-flow-4)",
  slate: "var(--vista-flow-slate)",
};

export function normalizeMac(mac: string): string {
  return mac.trim().toLowerCase().replaceAll("-", ":");
}

export function normalizeIp(ip: string): string {
  return ip.trim().toLowerCase();
}

export function isIpv4Address(name: string): boolean {
  return /^(?:\d{1,3}\.){3}\d{1,3}$/.test(name.trim());
}

export function isBareIpAddress(value: string): boolean {
  const trimmed = value.trim();
  if (isIpv4Address(trimmed)) return true;
  if (trimmed.includes(":") && /^[0-9a-fA-F:]+(?:%[a-zA-Z0-9._-]+)?$/.test(trimmed)) return true;
  return false;
}

/**
 * Extracts active flow exits from Landscape `flow_targets`, excluding zero-weight targets
 * (per Landscape `WeightedFlowTarget`: weight === 0 disables/excludes the target; omitted defaults to 1).
 */
export function extractFlowExits(targets?: readonly ApiWeightedFlowTarget[] | null): RouteExitTarget[] | undefined {
  if (!targets?.length) return undefined;
  const active: RouteExitTarget[] = [];
  for (const entry of targets) {
    if (entry.weight === 0) continue;
    const { target } = entry;
    active.push(
      target.t === "interface"
        ? { kind: "interface", id: target.link_id }
        : { kind: "netns", id: target.container_name },
    );
  }
  return active.length > 0 ? active : undefined;
}

/**
 * Strictly determines whether a route represents Landscape's implicit default flow (#0).
 * When a numeric `flowId` is present, ONLY `flowId === 0` is default — a non-zero flow named
 * "Direct" or "Default" is a user-defined flow and MUST NOT be coerced into default.
 * Name-based fallback applies only to legacy/capture items lacking `flowId`.
 */
export function isDefaultFlow(route: {
  flowId?: number;
  isDefault?: boolean;
  isUnattributed?: boolean;
  routeLabel?: string | null;
}): boolean {
  if (route.isUnattributed) return false;
  if (route.flowId !== undefined) return route.flowId === 0;
  if (route.isDefault !== undefined) return route.isDefault;
  const label = route.routeLabel?.trim() ?? "";
  return label === "Default" || label === "Direct";
}

export function resolveLanDeviceIdentity(
  device: Pick<LanDeviceView, "entry_id" | "display_name" | "hostname" | "ipv4" | "ipv6_addrs" | "mac">,
  enrolled?: Pick<EnrolledDevice, "fake_name"> | null,
) {
  const ip = device.ipv4?.ip ?? null;
  const ipv6 = device.ipv6_addrs[0]?.ip ?? null;
  const preferred = device.display_name?.trim()
    || enrolled?.fake_name?.trim()
    || device.hostname?.trim()
    || "";
  const fallback = ip || ipv6 || device.mac || device.entry_id;
  const name = preferred || fallback;
  const isUnnamed = !preferred || isBareIpAddress(preferred);
  return { name, isUnnamed, ip, ipv6 };
}
