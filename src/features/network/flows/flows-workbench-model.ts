/**
 * Pure domain view-model for `/network/flows`:
 * policy swimlanes (all 5 honest states), exit crossbar & shared CAKE egress
 * shaper blast-radius indexing, proportional weight / failover allocation,
 * redirect target graph, and honest end-to-end verdict highlighting.
 */

import type { traceFlowEntryMatch, traceFlowVerdict } from "../../../lib/api/flows.ts";
import type { DeviceRecord } from "../../../lib/domain/devices.ts";
import {
  FLOW_COLOR_CSS,
  normalizeIp,
  normalizeMac,
  type FlowColorKey,
} from "../../../lib/domain/flow-identity.ts";
import type { buildFlowsBundle } from "../../../lib/domain/flows.ts";
import type { LinkHealthState, LinkMediaKind } from "../../../lib/domain/overview.ts";

type FlowsBundle = ReturnType<typeof buildFlowsBundle>;
export type FlowLane = FlowsBundle["lanes"][number];
type FlowLaneState = FlowLane["state"];
export type FlowRuleConfig = NonNullable<FlowLane["flow"]>;
export type FlowEntryMatchRule = FlowRuleConfig["flow_match_rules"][number];
export type FlowEntryMatchModeKind = FlowEntryMatchRule["mode"]["t"];
export type FlowWeightedTarget = FlowRuleConfig["flow_targets"][number];
export type FlowTargetKind = FlowWeightedTarget["target"]["t"];
export type FlowBalanceModeKind = NonNullable<FlowRuleConfig["balance_mode"]>["t"];
export type DstIpRuleConfig = FlowLane["destinations"][number];
export type DstIpRuleSource = DstIpRuleConfig["source"][number];
export type FlowMarkActionKind = DstIpRuleConfig["mark"]["action"]["t"];
export type QosClassKind = NonNullable<DstIpRuleConfig["qos"]>;
export type WanShaperConfig = NonNullable<FlowsBundle["shapers"]>[number];
export type DiffservModeKind = NonNullable<WanShaperConfig["diffserv"]>;

export type FlowMatchRequestInput = Parameters<typeof traceFlowEntryMatch>[0];
export type FlowMatchResponse = Awaited<ReturnType<typeof traceFlowEntryMatch>>;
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
}

export interface FlowDeviceContext {
  id: string;
  deviceId: string | null;
  name: string;
  mac: string | null;
  ipv4: string | null;
  ipv6: string | null;
  online: boolean;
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

function exitKeyForTarget(target: FlowWeightedTarget["target"]): string {
  return target.t === "interface"
    ? `interface:${target.link_id}`
    : `netns:${target.container_name}`;
}

export function colorForFlowLane(flowId: number, state: FlowLaneState, customOrderIndex: number): string {
  if (flowId === 0 || state === "default") return FLOW_COLOR_CSS["0"];
  if (state === "disabled" || state === "unknown" || state === "blocked") {
    return FLOW_COLOR_CSS.slate;
  }
  const palette: readonly FlowColorKey[] = ["1", "2", "3", "4"];
  const key = palette[Math.abs(customOrderIndex) % palette.length] ?? "1";
  return FLOW_COLOR_CSS[key];
}

export function resolveBalanceMode(flow: FlowRuleConfig | null): FlowBalanceModeKind {
  return flow?.balance_mode?.t ?? "dst_ip";
}

export type CrossbarExitHealth = "online" | "degraded" | "offline" | "unknown";

export interface CrossbarExitItem {
  exitKey: string;
  kind: FlowTargetKind;
  id: string;
  label: string;
  ifaceName: string | null;
  media: LinkMediaKind | null;
  health: CrossbarExitHealth;
  isDefaultRoute: boolean;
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
  routingHealth: "healthy" | "unhealthy" | "unknown" | null | undefined,
  wanState: FlowWanContext["state"] | undefined,
): CrossbarExitHealth {
  if (routingHealth === "unhealthy") return "offline";
  if (wanState === "offline" || wanState === "unconfigured") return "offline";
  if (wanState === "degraded") return "degraded";
  if (routingHealth === "healthy" || wanState === "online" || wanState === "running") return "online";
  return "unknown";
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

  interface MutableExit {
    exitKey: string;
    kind: FlowTargetKind;
    id: string;
    label: string;
    ifaceName: string | null;
    media: LinkMediaKind | null;
    routingHealth: "healthy" | "unhealthy" | "unknown" | null;
    wanState: FlowWanContext["state"] | undefined;
    isDefaultRoute: boolean;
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
      routingHealth: null,
      wanState: wan?.state,
      isDefaultRoute: Boolean(wan?.defaultRoute),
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

  // 2. Merge live routing status (both IPv4 and IPv6 WAN + Docker netns exits)
  const routeEntries = [
    ...(bundle.routing?.ipv4_wan ?? []),
    ...(bundle.routing?.ipv6_wan ?? []),
  ];
  for (const entry of routeEntries) {
    const kind: FlowTargetKind = "Link" in entry.owner ? "interface" : "netns";
    const id = "Link" in entry.owner ? entry.owner.Link : entry.owner.Netns;
    const item = ensureExit(kind, id);
    if (!item.ifaceName && entry.info.iface_name) {
      item.ifaceName = entry.info.iface_name;
    }
    if (kind === "interface" && !context.wanById.has(id) && entry.info.iface_name) {
      item.label = entry.info.iface_name;
    }
    if (entry.info.default_route) {
      item.isDefaultRoute = true;
    }
    if (entry.health === "unhealthy") {
      item.routingHealth = "unhealthy";
    } else if (entry.health === "healthy" && item.routingHealth !== "unhealthy") {
      item.routingHealth = "healthy";
    } else if (entry.health === "unknown" && item.routingHealth === null) {
      item.routingHealth = "unknown";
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
      if (lane.state === "routed" && entry.weight > 0) {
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
      health: item.kind === "netns"
        ? (item.routingHealth === "unhealthy" ? "offline" : item.ifaceName ? "online" : "unknown")
        : mergeExitHealth(item.routingHealth, item.wanState),
      isDefaultRoute: item.isDefaultRoute,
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
  /** Proportional dot count out of `totalDots` (10) for weighted modes; 0 otherwise. */
  dotCount: number;
  shaper: WanShaperConfig | null;
}

const ALLOCATION_DOT_SLOTS = 10;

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

  const activeIndices: number[] = [];
  const activeWeights: number[] = [];
  for (let i = 0; i < targets.length; i++) {
    const w = targets[i]!.weight;
    if (w > 0) {
      activeIndices.push(i);
      activeWeights.push(w);
    }
  }

  const shares = balanceMode === "failover" ? [] : distributeIntegers(activeWeights, 100);
  const dots = balanceMode === "failover" ? [] : distributeIntegers(activeWeights, ALLOCATION_DOT_SLOTS);
  const shareByIdx = new Map<number, number>();
  const dotByIdx = new Map<number, number>();
  const rankByIdx = new Map<number, number>();

  for (let i = 0; i < activeIndices.length; i++) {
    const targetIdx = activeIndices[i]!;
    if (balanceMode === "failover") {
      rankByIdx.set(targetIdx, i + 1);
    } else {
      shareByIdx.set(targetIdx, shares[i] ?? 0);
      dotByIdx.set(targetIdx, Math.max(activeWeights[i]! > 0 ? 1 : 0, dots[i] ?? 0));
    }
  }

  // Keep total dots capped at ALLOCATION_DOT_SLOTS if min-1 clamping pushed sum above 10
  if (balanceMode !== "failover" && activeIndices.length > 0 && activeIndices.length <= ALLOCATION_DOT_SLOTS) {
    let dotSum = [...dotByIdx.values()].reduce((sum, v) => sum + v, 0);
    while (dotSum > ALLOCATION_DOT_SLOTS) {
      let maxIdx = activeIndices[0]!;
      let maxVal = dotByIdx.get(maxIdx) ?? 0;
      for (const idx of activeIndices) {
        const val = dotByIdx.get(idx) ?? 0;
        if (val > maxVal) {
          maxVal = val;
          maxIdx = idx;
        }
      }
      if (maxVal <= 1) break;
      dotByIdx.set(maxIdx, maxVal - 1);
      dotSum--;
    }
  }

  return targets.map((entry, idx) => {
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
      sharePct: balanceMode === "failover" ? null : excluded ? 0 : (shareByIdx.get(idx) ?? 0),
      failoverRank: balanceMode === "failover" ? (excluded ? null : (rankByIdx.get(idx) ?? null)) : null,
      dotCount: balanceMode === "failover" || excluded ? 0 : (dotByIdx.get(idx) ?? 0),
      shaper: entry.shaper ?? exitInfo?.shaper ?? null,
    };
  });
}

export interface RedirectIncomingRef {
  sourceFlowId: number;
  ruleKey: string;
  ruleIndex: number;
  enabled: boolean;
}

export interface RedirectHighlightGraph {
  /** Destination rule key -> redirect target flow_id */
  targetByRuleKey: ReadonlyMap<string, number>;
  /** Target flow_id -> list of incoming redirect rules from other flows */
  incomingByFlowId: ReadonlyMap<number, RedirectIncomingRef[]>;
  /** Source flow_id -> unique target flow_ids referenced by redirect rules */
  outgoingByFlowId: ReadonlyMap<number, number[]>;
  /** Redirect rule keys whose target flow_id does not exist in known lanes */
  danglingRuleKeys: ReadonlySet<string>;
}

export function dstRuleKey(rule: Pick<DstIpRuleConfig, "id" | "flow_id" | "index">): string {
  return rule.id ?? `flow-${rule.flow_id}-idx-${rule.index}`;
}

export function buildRedirectGraph(lanes: readonly FlowLane[]): RedirectHighlightGraph {
  const knownFlowIds = new Set(lanes.map((lane) => lane.flowId));
  const targetByRuleKey = new Map<string, number>();
  const incomingByFlowId = new Map<number, RedirectIncomingRef[]>();
  const outgoingSets = new Map<number, Set<number>>();
  const danglingRuleKeys = new Set<string>();

  for (const lane of lanes) {
    for (const rule of lane.destinations) {
      if (rule.mark.action.t !== "redirect") continue;
      const key = dstRuleKey(rule);
      const targetFlowId = rule.mark.flow_id;
      targetByRuleKey.set(key, targetFlowId);

      if (!knownFlowIds.has(targetFlowId)) {
        danglingRuleKeys.add(key);
      }

      if (!incomingByFlowId.has(targetFlowId)) {
        incomingByFlowId.set(targetFlowId, []);
      }
      incomingByFlowId.get(targetFlowId)!.push({
        sourceFlowId: lane.flowId,
        ruleKey: key,
        ruleIndex: rule.index,
        enabled: rule.enable,
      });

      if (!outgoingSets.has(lane.flowId)) {
        outgoingSets.set(lane.flowId, new Set());
      }
      outgoingSets.get(lane.flowId)!.add(targetFlowId);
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

interface VerdictHighlightResult {
  entryFlowId: number;
  finalFlowIds: ReadonlySet<number>;
  /** All lanes to visually emphasize (entry lane + any redirected target lane). */
  highlightedFlowIds: ReadonlySet<number>;
  /** Matched destination rule priority indices per flow (honest: priority only, NEVER a rule UUID). */
  matchedPrioritiesByFlowId: ReadonlyMap<number, ReadonlySet<number>>;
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
): VerdictHighlightResult {
  const finalFlowIds = new Set<number>();
  const highlightedFlowIds = new Set<number>([entryFlowId]);
  const matchedPrioritiesByFlowId = new Map<number, Set<number>>();
  const selectedExitIfaces = new Set<string>();

  for (const verdict of verdictResponse?.verdicts ?? []) {
    const targetFlowId =
      verdict.egress?.target_flow_id ??
      (verdict.effective_mark.action.t === "redirect"
        ? verdict.effective_mark.flow_id
        : verdict.effective_mark.action.t === "direct"
          ? 0
          : entryFlowId);

    finalFlowIds.add(targetFlowId);
    highlightedFlowIds.add(targetFlowId);

    if (verdict.effective_rule_source === "ip_rule" && verdict.ip_rule_match) {
      if (!matchedPrioritiesByFlowId.has(entryFlowId)) {
        matchedPrioritiesByFlowId.set(entryFlowId, new Set());
      }
      matchedPrioritiesByFlowId.get(entryFlowId)!.add(verdict.ip_rule_match.priority);
    }

    const iface = verdict.egress?.selected_target?.iface_name?.trim();
    if (iface) selectedExitIfaces.add(iface);
  }

  return {
    entryFlowId,
    finalFlowIds,
    highlightedFlowIds,
    matchedPrioritiesByFlowId,
    selectedExitIfaces,
  };
}

export interface FlowsWorkbenchSummary {
  totalCustomFlows: number;
  routedFlows: number;
  blockedFlows: number;
  disabledFlows: number;
  orphanLanes: number;
  totalDstRules: number;
  enabledDstRules: number;
  configuredShapers: number;
  activeShapers: number;
  availableExitsTotal: number;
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
  let orphanLanes = 0;
  let totalDstRules = 0;
  let enabledDstRules = 0;

  for (const lane of bundle.lanes) {
    totalDstRules += lane.destinations.length;
    for (const rule of lane.destinations) {
      if (rule.enable) enabledDstRules++;
    }
    if (lane.flow) totalCustomFlows++;
    if (lane.state === "routed") routedFlows++;
    else if (lane.state === "blocked") blockedFlows++;
    else if (lane.state === "disabled") disabledFlows++;
    else if (lane.state === "unknown") orphanLanes++;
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
    orphanLanes,
    totalDstRules,
    enabledDstRules,
    configuredShapers,
    activeShapers,
    availableExitsTotal: crossbar.length,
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
  const maxAllowed = hasPortSource ? 65534 : 65535;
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

export function countDistinctPortTuples(sources: readonly DstIpRuleSource[]): number {
  const tuples = new Set<string>();
  for (const src of sources) {
    if (src.t !== "port") continue;
    tuples.add(`${src.protocol ?? "any"}/${src.start_port}/${src.end_port}`);
  }
  return tuples.size;
}

export function extractValidationIssues(error: unknown): string[] {
  if (!error || typeof error !== "object") return [];
  const raw = (error as { issues?: unknown }).issues;
  return Array.isArray(raw) ? raw.filter((item): item is string => typeof item === "string") : [];
}
