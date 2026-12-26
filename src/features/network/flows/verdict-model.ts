import { normalizeIp } from "../../../lib/domain/flow-identity.ts";
import { routeRules } from "./flow-directory-model.ts";
import { resolveVerdictEgress, type FlowLane, type SingleVerdict } from "./flows-workbench-model.ts";

export interface TraceReading {
  entry: number;
  verdict: SingleVerdict;
  source?: string;
}

// Called with validated IPs from the form or router. Canonicalize IPv6 spelling for retests.
export function verdictIpKey(ip: string) {
  const value = normalizeIp(ip);
  if (!value.includes(":")) return value;
  try {
    return new URL(`http://[${value}]`).hostname.slice(1, -1);
  } catch {
    return value;
  }
}

export function retainTraceAddress(readings: TraceReading[], previous: TraceReading[], selected: string) {
  const lastByIp = new Map(previous.map((reading) => [verdictIpKey(reading.verdict.dst_ip), reading]));
  const retained = readings.some(({ verdict }) => verdictIpKey(verdict.dst_ip) === selected);
  const address = retained ? selected : readings[0] ? verdictIpKey(readings[0].verdict.dst_ip) : "";
  return { address, lastByIp, addressChangedFrom: retained ? undefined : lastByIp.get(selected) };
}

export type TracePortQuery = "scan" | "exact" | "simulated";

export function verdictPorts(protocol: string, source: string, destination: string) {
  if (protocol === "any") return {};
  return {
    src_port: source ? Number(source) : undefined,
    dst_port: destination ? Number(destination) : undefined,
  };
}

export function tracePortQuery(protocol: string, ports: ReturnType<typeof verdictPorts>): TracePortQuery {
  if (protocol === "any") return "scan";
  return ports.src_port !== undefined && ports.dst_port !== undefined ? "exact" : "simulated";
}

export interface VerdictCatalogStale {
  flows?: boolean;
  dns?: boolean;
}

export function verdictCatalogState(reading: TraceReading, stale?: VerdictCatalogStale, syncing = false) {
  const { winner } = traceFacts(reading);
  const flowsStale = Boolean(stale?.flows);
  const dnsStale = Boolean(stale?.dns);
  const ruleStale = syncing || (winner === "dns" ? dnsStale : winner === "destination" ? flowsStale : flowsStale || dnsStale);
  return { ruleStale, exitStale: syncing || flowsStale, anyStale: flowsStale || dnsStale };
}

export function traceQueryHints(
  reading: TraceReading,
  lane: FlowLane | undefined,
  portQuery: TracePortQuery,
  flowsStale = false,
) {
  const { egress, ip, dns, tie, winner, cache } = traceFacts(reading);
  const local = egress.kind === "lan";
  const noEgress = local || egress.kind === "drop";
  const egressBalance = reading.verdict.egress?.balance_mode?.t ?? lane?.flow?.balance_mode?.t;
  const fiveTuple = !noEgress && egressBalance === "five_tuple";
  const minPortPriority = lane?.destinations.reduce<number | null>((min, rule) => {
    if (!rule.enable || !rule.source.some((src) => src.t === "port")) return min;
    return min === null || rule.index < min ? rule.index : min;
  }, null) ?? null;
  const bestPriority = Math.min(ip?.priority ?? 65535, dns?.priority ?? 65535);
  const portForcedL2 = !local && (flowsStale || (minPortPriority !== null && bestPriority >= minPortPriority)
    || (tie && winner === "destination"));
  const egressSimulated = fiveTuple && (reading.verdict.egress?.candidates.length ?? 2) > 1 && portQuery === "simulated";
  const l2Simulated = (fiveTuple || portForcedL2) && portQuery === "simulated";
  const cacheLabel = l2Simulated && cache === "cacheMiss" ? "cacheMissSimulated" : cache;
  return { egressSimulated, l2Simulated, cacheLabel };
}

export function traceFacts({ entry, verdict, source }: TraceReading) {
  const egress = resolveVerdictEgress(verdict);
  const local = egress.kind === "lan";
  const mark = verdict.effective_mark;
  const target = local || mark.action.t === "drop" ? undefined : verdict.egress?.target_flow_id ??
    (mark.action.t === "redirect" ? mark.flow_id : mark.action.t === "direct" ? 0 : entry);
  const ip = local ? null : verdict.ip_rule_match;
  const dns = local ? null : verdict.dns_rule_match;
  // Only the kernel knows whether the IP match used a port. At a tie,
  // a winning IP match implies a port (port > DNS > ordinary IP).
  const tie = !!ip && !!dns && ip.priority === dns.priority;
  const winner: "dns" | "destination" | null = local ? null : verdict.effective_rule_source === "ip_rule" ? "destination"
    : verdict.effective_rule_source === "dns_rule" ? "dns" : null;
  const match = winner === "dns" ? dns : winner === "destination" ? ip : null;
  const checked = source && source.includes(":") === verdict.dst_ip.includes(":");
  const cache = !checked ? "cacheUnchecked" : !verdict.cache_consistent ? "cacheDrift" : verdict.has_cache ? "cacheHit" : "cacheMiss";
  return { egress, target, winner, match, tie, ip, dns, cache };
}

export function traceCandidates(lane: FlowLane | undefined, reading: TraceReading) {
  const { winner, match } = traceFacts(reading);
  if (!match || !lane || lane.flowId !== reading.entry) return [];
  return routeRules(lane).filter(({ kind, rule }) => kind === winner && rule.enable && rule.index === match.priority
    && rule.mark.action.t === match.mark.action.t
    && (rule.mark.action.t !== "redirect" || rule.mark.flow_id === match.mark.flow_id)
    && rule.mark.allow_reuse_port === match.mark.allow_reuse_port);
}

export function compareTrace(previous: TraceReading, current: TraceReading) {
  if (verdictIpKey(previous.verdict.dst_ip) !== verdictIpKey(current.verdict.dst_ip)) return "addressChanged";
  const before = traceFacts(previous);
  const after = traceFacts(current);
  if (before.egress.kind !== "selected" || after.egress.kind !== "selected") return "compared";
  const left = before.egress.target;
  const right = after.egress.target;
  if (left.ifindex !== right.ifindex || left.iface_name !== right.iface_name) return "exitChanged";
  return before.target !== after.target ? "redirectChanged" : "compared";
}

export function priorityScale(values: number[]) {
  const raw = Math.max(1, Math.max(...values) / 3);
  const unit = 10 ** Math.floor(Math.log10(raw));
  const step = Math.ceil(raw / unit) * unit;
  return { max: step * 4, step };
}
