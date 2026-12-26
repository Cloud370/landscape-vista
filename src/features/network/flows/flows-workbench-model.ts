/**
 * Pure domain view-model for `/network/flows`:
 * policy swimlanes (directory and rule states), exit crossbar & shared CAKE egress
 * shaper blast-radius indexing, proportional weight / failover allocation,
 * redirect target graph, and honest end-to-end verdict highlighting.
 */

import type { traceFlowEntryMatch, traceFlowVerdict } from "../../../lib/api/flows.ts";
import { PORT_RULE_PRIORITY_MAX, RULE_PRIORITY_MAX } from "../../../lib/domain/policy.ts";
import type { DeviceRecord } from "../../../lib/domain/devices.ts";
export { flowColorForId as colorForFlowLane } from "../../../lib/domain/flow-colors.ts";
import { normalizeIp, normalizeMac } from "../../../lib/domain/flow-identity.ts";
import type { buildFlowsBundle } from "../../../lib/domain/flows.ts";
import type { LinkHealthState, LinkMediaKind } from "../../../lib/domain/overview.ts";

type FlowsBundle = ReturnType<typeof buildFlowsBundle>;
export type FlowLane = FlowsBundle["lanes"][number];
export type FlowRuleConfig = NonNullable<FlowLane["flow"]>;
export type FlowEntryMatchRule = FlowRuleConfig["flow_match_rules"][number];
export type FlowEntryMatchModeKind = FlowEntryMatchRule["mode"]["t"];
export type FlowWeightedTarget = FlowRuleConfig["flow_targets"][number];
export type FlowTargetKind = FlowWeightedTarget["target"]["t"];
export type FlowBalanceModeKind = NonNullable<FlowRuleConfig["balance_mode"]>["t"];
export type DstIpRuleConfig = FlowLane["destinations"][number];
type FlowDnsRule = FlowLane["dnsRules"][number];
export type DstIpRuleSource = DstIpRuleConfig["source"][number];
export type FlowMarkActionKind = DstIpRuleConfig["mark"]["action"]["t"];
export type QosClassKind = NonNullable<DstIpRuleConfig["qos"]>;
export type WanShaperConfig = NonNullable<FlowsBundle["shapers"]>[number];
export type DiffservModeKind = NonNullable<WanShaperConfig["diffserv"]>;

export type FlowMatchRequestInput = Parameters<typeof traceFlowEntryMatch>[0];
type FlowMatchResponse = Awaited<ReturnType<typeof traceFlowEntryMatch>>;
export type FlowVerdictResponse = Awaited<ReturnType<typeof traceFlowVerdict>>;
export type SingleVerdict = FlowVerdictResponse["verdicts"][number];

export interface FlowWanContext {
  id: string;
  name: string;
  ifaceName: string;
  media: LinkMediaKind;
  state: LinkHealthState;
  ipv4?: string | null;
  ipv6Prefix?: string | null;
  defaultRoute?: boolean;
  probeEnabled?: boolean;
}

export interface FlowDeviceContext {
  id: string;
  deviceId: string | null;
  name: string;
  mac: string | null;
  ipv4: string | null;
  ipv6: string | null;
  online: boolean;
  hasAssignedLan: boolean;
  icon?: NonNullable<DeviceRecord["binding"]>["icon"] | null;
}

export interface FlowsContextIndex {
  wanById: ReadonlyMap<string, FlowWanContext>;
  wanByIface: ReadonlyMap<string, FlowWanContext>;
  deviceById: ReadonlyMap<string, FlowDeviceContext>;
  deviceByMac: ReadonlyMap<string, FlowDeviceContext>;
  deviceByIp: ReadonlyMap<string, FlowDeviceContext>;
  devices: readonly FlowDeviceContext[];
  wanLinks: readonly FlowWanContext[];
}

export function buildFlowsContextIndex(
  wanLinks: readonly FlowWanContext[] = [],
  devices: readonly FlowDeviceContext[] = [],
): FlowsContextIndex {
  const wanById = new Map<string, FlowWanContext>();
  const wanByIface = new Map<string, FlowWanContext>();
  for (const link of wanLinks) {
    wanById.set(link.id, link);
    if (link.ifaceName) wanByIface.set(link.ifaceName, link);
  }

  const deviceById = new Map<string, FlowDeviceContext>();
  const deviceByMac = new Map<string, FlowDeviceContext>();
  const deviceByIp = new Map<string, FlowDeviceContext>();
  for (const dev of devices) {
    if (dev.deviceId) deviceById.set(dev.deviceId.toLowerCase(), dev);
    if (dev.mac) deviceByMac.set(normalizeMac(dev.mac), dev);
    if (dev.ipv4) deviceByIp.set(normalizeIp(dev.ipv4), dev);
    if (dev.ipv6) deviceByIp.set(normalizeIp(dev.ipv6), dev);
  }

  return {
    wanById,
    wanByIface,
    deviceById,
    deviceByMac,
    deviceByIp,
    devices,
    wanLinks,
  };
}

export function defaultFlowMatchDeviceId(
  enrolledDevices: readonly (Pick<FlowDeviceContext, "hasAssignedLan"> & { deviceId: string })[],
): string {
  return enrolledDevices.find((device) => device.hasAssignedLan)?.deviceId ?? "";
}

export function flowMatchLabel(mode: FlowEntryMatchRule["mode"], context: FlowsContextIndex) {
  if (mode.t === "device") return context.deviceById.get(mode.device_id.toLowerCase())?.name ?? mode.device_id;
  if (mode.t === "mac") return context.deviceByMac.get(normalizeMac(mode.mac_addr))?.name ?? mode.mac_addr;
  return `${mode.ip}/${mode.prefix_len}`;
}

function exitKeyForTarget(target: FlowWeightedTarget["target"]): string {
  return target.t === "interface"
    ? `interface:${target.link_id}`
    : `netns:${target.container_name}`;
}

export function resolveBalanceMode(flow: FlowRuleConfig | null): FlowBalanceModeKind {
  return flow?.balance_mode?.t ?? "dst_ip";
}

export type CrossbarExitHealth = LinkHealthState;

type WanRouteEntry = NonNullable<FlowsBundle["routing"]>["ipv4_wan"][number];
type RouteObservation =
  | { state: "read_failed" | "missing" | "not_observed" }
  | { state: "observed"; health: WanRouteEntry["health"]; isDefault: boolean };

export interface CrossbarExitItem {
  exitKey: string;
  kind: FlowTargetKind;
  id: string;
  label: string;
  ifaceName: string | null;
  media: LinkMediaKind | null;
  health: CrossbarExitHealth;
  isDefaultRoute: boolean;
  ipv4Route: RouteObservation;
  ipv6Route: RouteObservation;
  shaper: WanShaperConfig | null;
  shaperConfigured: boolean;
  shaperEnabled: boolean;
  /** Custom flow IDs (flow_id > 0) actively targeting this exit (enabled lane & weight > 0). */
  customFlowIds: number[];
  /** All flow IDs (including Flow 0 when `isDefaultRoute`) sharing this exit. */
  sharedFlowIds: number[];
  sharedFlowCount: number;
  /** All custom flow IDs referencing this exit (including disabled or zero-weight). */
  referencingFlowIds: number[];
}

function mergeExitHealth(
  healthy: boolean, failed: boolean, wanState?: LinkHealthState, probeEnabled?: boolean,
): CrossbarExitHealth {
  if (wanState === "unconfigured") return wanState;
  if (wanState === "running" && probeEnabled === false) return wanState;
  if ((healthy && failed) || wanState === "degraded" || (failed && wanState === "online")) return "degraded";
  if (failed || wanState === "offline") return "offline";
  if (healthy || wanState === "online") return "online";
  return wanState ?? "unknown";
}

function shortId(id: string): string {
  return id.length > 12 ? id.slice(0, 8) : id;
}

/**
 * Builds the Exit Crossbar catalog joining WAN links (`routing.ipv4/6_wan`, overview links,
 * shapers, and flow targets) and Docker `netns` containers, with accurate shared-flow counts
 * so editing a WAN CAKE egress shaper shows its true blast radius.
 */
export function buildExitCrossbar(
  bundle: FlowsBundle,
  context: FlowsContextIndex = buildFlowsContextIndex(),
): CrossbarExitItem[] {
  const shaperByLink = new Map<string, WanShaperConfig>();
  for (const shaper of bundle.shapers ?? []) {
    shaperByLink.set(shaper.link_id, shaper);
  }

  const ipv4 = bundle.routing?.ipv4_wan;
  const ipv6 = bundle.routing?.ipv6_wan;
  const initialRoute = (entries: WanRouteEntry[] | undefined): RouteObservation => ({
    state: !bundle.routing ? "read_failed" : !Array.isArray(entries) ? "missing" : "not_observed",
  });

  interface MutableExit {
    exitKey: string;
    kind: FlowTargetKind;
    id: string;
    label: string;
    ifaceName: string | null;
    media: LinkMediaKind | null;
    hasHealthyRoute: boolean;
    hasFailedRoute: boolean;
    probeEnabled: boolean | undefined;
    wanState: FlowWanContext["state"] | undefined;
    isDefaultRoute: boolean;
    ipv4Route: RouteObservation;
    ipv6Route: RouteObservation;
    customFlowIds: Set<number>;
    referencingFlowIds: Set<number>;
  }

  const exits = new Map<string, MutableExit>();

  const ensureExit = (kind: FlowTargetKind, id: string): MutableExit => {
    const exitKey = `${kind}:${id}`;
    const existing = exits.get(exitKey);
    if (existing) return existing;
    const wan = kind === "interface" ? context.wanById.get(id) : undefined;
    const created: MutableExit = {
      exitKey,
      kind,
      id,
      label: wan?.name ?? (kind === "interface" ? shortId(id) : id),
      ifaceName: wan?.ifaceName ?? null,
      media: wan?.media ?? (kind === "interface" ? "ethernet" : null),
      hasHealthyRoute: false,
      hasFailedRoute: false,
      probeEnabled: wan?.probeEnabled,
      wanState: wan?.state,
      isDefaultRoute: Boolean(!bundle.routing && wan?.defaultRoute),
      ipv4Route: initialRoute(ipv4),
      ipv6Route: initialRoute(ipv6),
      customFlowIds: new Set<number>(),
      referencingFlowIds: new Set<number>(),
    };
    exits.set(exitKey, created);
    return created;
  };

  // 1. Seed WAN links from overview context
  for (const link of context.wanLinks) {
    ensureExit("interface", link.id);
  }

  for (const [family, entries] of [["ipv4Route", ipv4], ["ipv6Route", ipv6]] as const) {
    if (!Array.isArray(entries)) continue;
    for (const entry of entries) {
      const kind: FlowTargetKind = "Link" in entry.owner ? "interface" : "netns";
      const id = "Link" in entry.owner ? entry.owner.Link : entry.owner.Netns;
      const item = ensureExit(kind, id);
      if (!item.ifaceName && entry.info.iface_name) item.ifaceName = entry.info.iface_name;
      if (kind === "interface" && !context.wanById.has(id) && entry.info.iface_name) {
        item.label = entry.info.iface_name;
      }
      const isDefault = entry.info.default_route === true;
      const health = entry.health === "healthy" && item.probeEnabled === false ? null : entry.health;
      item[family] = { state: "observed", health, isDefault };
      item.isDefaultRoute ||= isDefault;
      item.hasHealthyRoute ||= health === "healthy";
      item.hasFailedRoute ||= entry.health === "unhealthy";
    }
  }

  // 3. Ensure every configured shaper's WAN link appears
  for (const shaper of bundle.shapers ?? []) {
    ensureExit("interface", shaper.link_id);
  }

  // 4. Register every exit referenced by Policy Swimlanes and compute shared flow counts
  for (const lane of bundle.lanes) {
    if (!lane.targets) continue;
    for (const entry of lane.targets) {
      const kind = entry.target.t;
      const id = entry.target.t === "interface" ? entry.target.link_id : entry.target.container_name;
      const item = ensureExit(kind, id);
      item.referencingFlowIds.add(lane.flowId);
      if (lane.state === "configured" && entry.weight > 0) {
        item.customFlowIds.add(lane.flowId);
      }
    }
  }

  const list = [...exits.values()].map((item): CrossbarExitItem => {
    const shaper = item.kind === "interface" ? shaperByLink.get(item.id) ?? null : null;
    const customFlowIds = [...item.customFlowIds].sort((a, b) => a - b);
    const referencingFlowIds = [...item.referencingFlowIds].sort((a, b) => a - b);
    const sharedSet = new Set<number>(customFlowIds);
    if (item.isDefaultRoute) sharedSet.add(0);
    const sharedFlowIds = [...sharedSet].sort((a, b) => a - b);

    return {
      exitKey: item.exitKey,
      kind: item.kind,
      id: item.id,
      label: item.label,
      ifaceName: item.ifaceName,
      media: item.media,
      health: mergeExitHealth(item.hasHealthyRoute, item.hasFailedRoute, item.wanState, item.probeEnabled),
      isDefaultRoute: item.isDefaultRoute,
      ipv4Route: item.ipv4Route,
      ipv6Route: item.ipv6Route,
      shaper,
      shaperConfigured: shaper !== null,
      shaperEnabled: Boolean(shaper?.enable),
      customFlowIds,
      sharedFlowIds,
      sharedFlowCount: sharedFlowIds.length,
      referencingFlowIds,
    };
  });

  // Sort: WAN links first (default route first, then label), then netns containers alphabetically
  return list.sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === "interface" ? -1 : 1;
    if (a.isDefaultRoute !== b.isDefaultRoute) return a.isDefaultRoute ? -1 : 1;
    return a.label.localeCompare(b.label) || a.id.localeCompare(b.id);
  });
}

interface ExitAllocationItem {
  exitKey: string;
  kind: FlowTargetKind;
  id: string;
  label: string;
  ifaceName: string | null;
  weight: number;
  excluded: boolean;
  /** Exact normalized percentage (0..100) for weighted modes; null for failover mode. */
  sharePct: number | null;
  /** 1-based sequential failover priority for failover mode (active targets only); null otherwise. */
  failoverRank: number | null;
  shaper: WanShaperConfig | null;
}

function distributeIntegers(weights: readonly number[], targetSum: number): number[] {
  const total = weights.reduce((sum, w) => sum + w, 0);
  if (total <= 0 || weights.length === 0) return weights.map(() => 0);

  const exact = weights.map((w) => (w / total) * targetSum);
  const floors = exact.map((v) => Math.floor(v));
  let remainder = targetSum - floors.reduce((sum, v) => sum + v, 0);

  const ranked = exact
    .map((v, idx) => ({ idx, frac: v - floors[idx]!, weight: weights[idx]! }))
    .sort((a, b) => b.frac - a.frac || b.weight - a.weight || a.idx - b.idx);

  for (let i = 0; i < ranked.length && remainder > 0; i++) {
    floors[ranked[i]!.idx] = floors[ranked[i]!.idx]! + 1;
    remainder--;
  }
  return floors;
}

/**
 * Computes exact normalized weight percentages (summing to 100% via largest-remainder rounding)
 * for `dst_ip` / `five_tuple` modes, or sequential 1-based priority ranks for `failover` mode.
 */
export function computeExitAllocations(
  targets: FlowLane["targets"],
  balanceMode: FlowBalanceModeKind,
  crossbarByKey: ReadonlyMap<string, CrossbarExitItem>,
): ExitAllocationItem[] {
  if (!targets || targets.length === 0) return [];

  const ranked = balanceMode === "failover"
    ? [...targets].sort((a, b) => b.weight - a.weight)
    : targets;
  const shares = balanceMode === "failover"
    ? []
    : distributeIntegers(ranked.map(({ weight }) => weight), 100);

  return ranked.map((entry, idx) => {
    const exitKey = exitKeyForTarget(entry.target);
    const kind = entry.target.t;
    const id = entry.target.t === "interface" ? entry.target.link_id : entry.target.container_name;
    const exitInfo = crossbarByKey.get(exitKey);
    const excluded = entry.weight <= 0;
    return {
      exitKey,
      kind,
      id,
      label: exitInfo?.label ?? (kind === "interface" ? shortId(id) : id),
      ifaceName: exitInfo?.ifaceName ?? null,
      weight: entry.weight,
      excluded,
      sharePct: balanceMode === "failover" ? null : excluded ? 0 : (shares[idx] ?? 0),
      failoverRank: balanceMode === "failover" && !excluded ? idx + 1 : null,
      shaper: entry.shaper ?? exitInfo?.shaper ?? null,
    };
  });
}

export interface RedirectIncomingRef {
  kind: "dns" | "destination";
  sourceFlowId: number;
  ruleKey: string;
  ruleIndex: number;
  enabled: boolean;
}

export interface RedirectHighlightGraph {
  /** DNS or destination rule key -> redirect target flow_id */
  targetByRuleKey: ReadonlyMap<string, number>;
  /** Target flow_id -> list of incoming redirect rules from other flows */
  incomingByFlowId: ReadonlyMap<number, RedirectIncomingRef[]>;
  /** Source flow_id -> unique target flow_ids referenced by redirect rules */
  outgoingByFlowId: ReadonlyMap<number, number[]>;
  /** Redirect rule keys whose target flow_id has no formal channel configuration */
  danglingRuleKeys: ReadonlySet<string>;
}

export function dstRuleKey(rule: Pick<DstIpRuleConfig, "id" | "flow_id" | "index">): string {
  return rule.id ?? `flow-${rule.flow_id}-idx-${rule.index}`;
}

export function dnsFlowRuleKey(rule: Pick<FlowDnsRule, "id" | "flow_id" | "index">): string {
  return `dns-${rule.id ?? `flow-${rule.flow_id}-idx-${rule.index}`}`;
}

export function buildRedirectGraph(lanes: readonly FlowLane[]): RedirectHighlightGraph {
  const knownFlowIds = new Set(lanes.filter((lane) => lane.flow || lane.flowId === 0).map((lane) => lane.flowId));
  const targetByRuleKey = new Map<string, number>();
  const incomingByFlowId = new Map<number, RedirectIncomingRef[]>();
  const outgoingSets = new Map<number, Set<number>>();
  const danglingRuleKeys = new Set<string>();
  const processed = new Set<number>();

  for (const lane of lanes) {
    if (processed.has(lane.flowId)) continue;
    processed.add(lane.flowId);
    const rules = [
      ...lane.destinations.map((rule) => ({ rule, key: dstRuleKey(rule), kind: "destination" as const })),
      ...lane.dnsRules.map((rule) => ({ rule, key: dnsFlowRuleKey(rule), kind: "dns" as const })),
    ];
    for (const { rule, key, kind } of rules) {
      if (rule.mark.action.t !== "redirect") continue;
      const targetFlowId = rule.mark.flow_id;
      targetByRuleKey.set(key, targetFlowId);

      if (!knownFlowIds.has(targetFlowId)) {
        danglingRuleKeys.add(key);
      }

      if (!outgoingSets.has(lane.flowId)) {
        outgoingSets.set(lane.flowId, new Set());
      }
      outgoingSets.get(lane.flowId)!.add(targetFlowId);
      if (targetFlowId === lane.flowId) continue;

      if (!incomingByFlowId.has(targetFlowId)) {
        incomingByFlowId.set(targetFlowId, []);
      }
      incomingByFlowId.get(targetFlowId)!.push({
        kind,
        sourceFlowId: lane.flowId,
        ruleKey: key,
        ruleIndex: rule.index,
        enabled: rule.enable,
      });

    }
  }

  const outgoingByFlowId = new Map<number, number[]>();
  for (const [src, targets] of outgoingSets.entries()) {
    outgoingByFlowId.set(src, [...targets].sort((a, b) => a - b));
  }

  return {
    targetByRuleKey,
    incomingByFlowId,
    outgoingByFlowId,
    danglingRuleKeys,
  };
}

export function resolveVerdictEgress(verdict: SingleVerdict) {
  if (verdict.lan_route) return { kind: "lan", route: verdict.lan_route } as const;
  if (verdict.effective_mark.action.t === "drop" || verdict.egress?.candidates.length === 0) {
    return { kind: "drop" } as const;
  }
  if (!verdict.egress) return { kind: "unknown" } as const;
  const target = verdict.egress.selected_target;
  return target ? { kind: "selected", target } as const
    : { kind: "undetermined", candidates: verdict.egress.candidates } as const;
}

interface VerdictHighlightResult {
  entryFlowId: number;
  entryFlowIds: ReadonlySet<number>;
  finalFlowIds: ReadonlySet<number>;
  /** All lanes to visually emphasize (entry lane + any redirected target lane). */
  highlightedFlowIds: ReadonlySet<number>;
  /** Matched destination rule priority indices per flow (honest: priority only, NEVER a rule UUID). */
  matchedPrioritiesByFlowId: ReadonlyMap<number, ReadonlySet<number>>;
  matchedDnsPrioritiesByFlowId: ReadonlyMap<number, ReadonlySet<number>>;
  /** Exit interface names selected by the verdict trace, if any. */
  selectedExitIfaces: ReadonlySet<string>;
}

/**
 * Resolves honest swimlane highlighting from `traceFlowVerdict` (plus optional `traceFlowEntryMatch`).
 * Never fabricates a rule UUID because Landscape's `traceVerdict` returns priority and mark only.
 */
export function resolveVerdictHighlight(
  entryFlowId: number,
  verdictResponse: FlowVerdictResponse | null,
  flowMatch?: FlowMatchResponse | null,
): VerdictHighlightResult {
  const finalFlowIds = new Set<number>();
  const entryFlowIds = new Set<number>();
  const highlightedFlowIds = new Set<number>();
  const matchedPrioritiesByFlowId = new Map<number, Set<number>>();
  const matchedDnsPrioritiesByFlowId = new Map<number, Set<number>>();
  const selectedExitIfaces = new Set<string>();

  for (const verdict of verdictResponse?.verdicts ?? []) {
    const inputFlowId = flowMatch
      ? (verdict.dst_ip.includes(":") ? flowMatch.effective_flow_id_v6 : flowMatch.effective_flow_id_v4)
      : entryFlowId;
    entryFlowIds.add(inputFlowId);
    highlightedFlowIds.add(inputFlowId);
    if (verdict.lan_route) continue;
    const targetFlowId =
      verdict.egress?.target_flow_id ??
      (verdict.effective_mark.action.t === "redirect"
        ? verdict.effective_mark.flow_id
        : verdict.effective_mark.action.t === "direct"
          ? 0
          : inputFlowId);

    finalFlowIds.add(targetFlowId);
    highlightedFlowIds.add(targetFlowId);

    const isIpRule = verdict.effective_rule_source === "ip_rule";
    const rule = isIpRule ? verdict.ip_rule_match
      : verdict.effective_rule_source === "dns_rule" ? verdict.dns_rule_match : null;
    if (rule) {
      const byFlow = isIpRule ? matchedPrioritiesByFlowId : matchedDnsPrioritiesByFlowId;
      const priorities = byFlow.get(inputFlowId) ?? new Set<number>();
      priorities.add(rule.priority);
      byFlow.set(inputFlowId, priorities);
    }

    const iface = verdict.egress?.selected_target?.iface_name?.trim();
    if (iface) selectedExitIfaces.add(iface);
  }

  return {
    entryFlowId,
    entryFlowIds,
    finalFlowIds,
    highlightedFlowIds,
    matchedPrioritiesByFlowId,
    matchedDnsPrioritiesByFlowId,
    selectedExitIfaces,
  };
}

interface FlowsWorkbenchSummary {
  totalCustomFlows: number;
  routedFlows: number;
  blockedFlows: number;
  disabledFlows: number;
  totalDstRules: number;
  enabledDstRules: number;
  configuredShapers: number;
  activeShapers: number;
  configuredExitsTotal: number;
  wanExitsCount: number;
  netnsExitsCount: number;
}

export function summarizeFlowsWorkbench(
  bundle: FlowsBundle,
  crossbar: readonly CrossbarExitItem[],
): FlowsWorkbenchSummary {
  let totalCustomFlows = 0;
  let routedFlows = 0;
  let blockedFlows = 0;
  let disabledFlows = 0;
  let totalDstRules = 0;
  let enabledDstRules = 0;

  for (const lane of bundle.lanes) {
    totalDstRules += lane.destinations.length;
    for (const rule of lane.destinations) {
      if (rule.enable) enabledDstRules++;
    }
    if (lane.flow) totalCustomFlows++;
    if (lane.state === "configured") routedFlows++;
    else if (lane.state === "blocked") blockedFlows++;
    else if (lane.state === "disabled") disabledFlows++;
  }

  const shapers = bundle.shapers ?? [];
  const configuredShapers = shapers.length;
  const activeShapers = shapers.filter((s) => Boolean(s.enable)).length;

  let wanExitsCount = 0;
  let netnsExitsCount = 0;
  for (const exit of crossbar) {
    if (exit.kind === "interface") wanExitsCount++;
    else netnsExitsCount++;
  }

  return {
    totalCustomFlows,
    routedFlows,
    blockedFlows,
    disabledFlows,
    totalDstRules,
    enabledDstRules,
    configuredShapers,
    activeShapers,
    configuredExitsTotal: crossbar.length,
    wanExitsCount,
    netnsExitsCount,
  };
}

export function laneMatchesExitFilter(
  lane: FlowLane,
  selectedExitKey: string | null,
  crossbarByKey: ReadonlyMap<string, CrossbarExitItem>,
): boolean {
  if (!selectedExitKey) return true;
  if (lane.state === "default") {
    const exit = crossbarByKey.get(selectedExitKey);
    return Boolean(exit?.isDefaultRoute);
  }
  return Boolean(lane.targets?.some((t) => exitKeyForTarget(t.target) === selectedExitKey));
}

export function resolveFlowExitScope(raw: string | null, exits: readonly CrossbarExitItem[]): string | null {
  const name = raw?.trim();
  if (!name) return null;
  const exact = exits.find((exit) => exit.exitKey === name);
  if (exact) return exact.exitKey;
  return (exits.find((exit) => exit.id === name)
    ?? exits.find((exit) => exit.ifaceName === name)
    ?? exits.find((exit) => exit.label === name))?.exitKey ?? name;
}

export function formatKbpsRate(kbps: number | null | undefined): string {
  if (kbps === null || kbps === undefined || !Number.isFinite(kbps) || kbps <= 0) return "--";
  if (kbps >= 1_000_000) {
    const gbps = kbps / 1_000_000;
    return `${Number.isInteger(gbps) ? gbps : gbps.toFixed(2).replace(/\.?0+$/, "")} Gbps`;
  }
  if (kbps >= 1_000) {
    const mbps = kbps / 1_000;
    return `${Number.isInteger(mbps) ? mbps : mbps.toFixed(1).replace(/\.0$/, "")} Mbps`;
  }
  return `${Math.round(kbps)} Kbps`;
}

export function parseDstIpList(raw: string): string[] {
  return raw
    .split(/[\s,;]+/)
    .map((part) => part.trim())
    .filter(Boolean);
}

export function suggestNextFlowId(lanes: readonly FlowLane[]): number {
  const used = new Set(lanes.map((lane) => lane.flowId));
  const customIds = lanes.filter((lane) => lane.flowId > 0).map((lane) => lane.flowId);
  if (customIds.length === 0) return 100;
  const max = Math.max(...customIds);
  for (let candidate = max + 2; candidate <= 255; candidate++) {
    if (!used.has(candidate)) return candidate;
  }
  for (let candidate = 1; candidate <= 255; candidate++) {
    if (!used.has(candidate)) return candidate;
  }
  return 1;
}

export function suggestNextDstRuleIndex(
  destinations: readonly Pick<DstIpRuleConfig, "index">[],
  hasPortSource = false,
): number {
  const maxAllowed = hasPortSource ? PORT_RULE_PRIORITY_MAX : RULE_PRIORITY_MAX;
  if (destinations.length === 0) return 10;
  const maxIndex = Math.max(...destinations.map((rule) => rule.index));
  const next = maxIndex + 10;
  if (next <= maxAllowed) return next;
  const used = new Set(destinations.map((rule) => rule.index));
  for (let candidate = 10; candidate <= maxAllowed; candidate += 10) {
    if (!used.has(candidate)) return candidate;
  }
  for (let candidate = 1; candidate <= maxAllowed; candidate++) {
    if (!used.has(candidate)) return candidate;
  }
  return 1;
}

export function extractValidationIssues(error: unknown): string[] {
  if (!error || typeof error !== "object") return [];
  const { issues, errorId } = error as { issues?: unknown; errorId?: unknown };
  if (Array.isArray(issues)) return issues.filter((item): item is string => typeof item === "string");
  return typeof errorId === "string" ? [errorId] : [];
}
