import { z } from "zod";
import { mergePreservingUnknown, type Patch, withUpdateAt } from "./concurrency.ts";

export const portNumber = z.int().min(1).max(65535);
const ipv4Address = z.ipv4();
export const ipAddress = z.union([ipv4Address, z.ipv6()]);
export const ipNetwork = z.object({ ip: ipAddress, prefix: z.uint32() })
  .refine(({ ip, prefix }) => prefix <= (ip.includes(":") ? 128 : 32), { path: ["prefix"] });
export function parsePrefixLength(ip: string, input: string): number | null {
  const raw = input.trim();
  const prefix = Number(raw);
  const max = ip.includes(":") ? 128 : 32;
  return /^\d+$/.test(raw) && Number.isInteger(prefix) && prefix <= max ? prefix : null;
}

export const geoReference = z.object({ name: z.string().trim().min(1), key: z.string().trim().min(1) });

export function hasUnsupportedGeoIpOption(
  source: { t: string; inverse?: boolean | null; attribute_key?: string | null },
): boolean {
  return source.t === "geo_key" && (source.inverse === true || source.attribute_key != null);
}

export function hasUnsupportedGeoIpSources(
  sources: readonly { t: string; inverse?: boolean | null; attribute_key?: string | null }[],
): boolean {
  return sources.some(hasUnsupportedGeoIpOption);
}

export function clearUnsupportedGeoIpSources<
  T extends { t: string; inverse?: boolean | null; attribute_key?: string | null },
>(sources: readonly T[]): T[] {
  return sources.map((item) =>
    hasUnsupportedGeoIpOption(item) ? { ...item, inverse: false, attribute_key: null } : item,
  );
}
export const domainPattern = z.object({
  match_type: z.enum(["plain", "regex", "domain", "full"]), value: z.string().trim().min(1),
});
export const flowId = z.int().min(0).max(255);
export const RULE_PRIORITY_MAX = 65535;
export const PORT_RULE_PRIORITY_MAX = RULE_PRIORITY_MAX - 1;
const rulePriority = z.int().min(0).max(RULE_PRIORITY_MAX);

export function parseRulePriority(input: string, max = RULE_PRIORITY_MAX): number | null {
  const raw = input.trim();
  const value = Number(raw);
  return /^\d+$/.test(raw) && value <= max && rulePriority.safeParse(value).success ? value : null;
}

export const indexedRule = {
  flow_id: flowId, index: rulePriority, enable: z.boolean(),
  qos: z.enum(["bulk", "best_effort", "video", "voice"]).nullish(),
  mark: z.object({
    action: z.object({ t: z.enum(["direct", "redirect", "drop", "keep_going"]) }),
    flow_id: flowId, allow_reuse_port: z.boolean(),
  }),
};

export function compareRuleIds(a?: string | null, b?: string | null) {
  if (!a || !b || a === b) return 0;
  return a < b ? -1 : 1;
}

export function byFlowIndex(
  a: { flow_id: number; index: number; id?: string },
  b: { flow_id: number; index: number; id?: string },
) {
  return a.flow_id - b.flow_id || a.index - b.index || compareRuleIds(a.id, b.id);
}

export type ConfigEdit<T> = [original: null, draft: T] | [original: T, patch: Patch<T>];

export type PreparedConfig<T> =
  | { kind: "create"; data: T }
  | { kind: "update"; data: T & { id: string; update_at: number } }
  | { kind: "validation"; error: { issues: string[] } };

// Validate the merged JSON, but send the original shape, including fields newer than the SDK.
export function prepareConfig<T extends { id?: string; update_at?: number }>(
  [original, patch]: ConfigEdit<T>, schema: z.ZodType, check?: (data: T, original: T | null) => string[],
): PreparedConfig<T> {
  const invalid = (issues: string[]) => ({ kind: "validation" as const, error: { issues } });
  if (!patch || typeof patch !== "object" || Array.isArray(patch)) return invalid(["config"]);
  let prepared: PreparedConfig<T>;
  if (original) {
    if (!original.id || !Number.isFinite(original.update_at)) return invalid(["version"]);
    const data = withUpdateAt<T>(original, patch as Patch<T>);
    prepared = { kind: "update", data: { ...data, id: original.id } };
  } else {
    const data = mergePreservingUnknown<T>(patch as T, {} as Patch<T>);
    delete data.id;
    delete data.update_at;
    prepared = { kind: "create", data };
  }
  const parsed = schema.safeParse(prepared.data);
  if (!parsed.success) return invalid(parsed.error.issues.map((issue) => issue.path.join(".") || "config"));
  const issues = check?.(prepared.data, original);
  return issues?.length ? invalid(issues) : prepared;
}

const HEXTET_RE = /^[0-9a-fA-F]{1,4}$/;

/**
 * Parses a standard textual IPv6 address into an exact unsigned 128-bit BigInt.
 * Rejects malformed syntax, multiple `::` compressions, zone IDs, or out-of-range groups.
 */
export function parseIpv6ToBigInt(raw: string): bigint | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.includes("%") || trimmed.includes(".") || trimmed.includes("/")) {
    return null;
  }

  const doubleColonParts = trimmed.split("::");
  if (doubleColonParts.length > 2) return null;

  let groups: string[];
  if (doubleColonParts.length === 2) {
    const leftRaw = doubleColonParts[0] ?? "";
    const rightRaw = doubleColonParts[1] ?? "";
    const left = leftRaw === "" ? [] : leftRaw.split(":");
    const right = rightRaw === "" ? [] : rightRaw.split(":");
    const missing = 8 - (left.length + right.length);
    if (missing < 1) return null;
    groups = [...left, ...Array<string>(missing).fill("0"), ...right];
  } else {
    groups = trimmed.split(":");
    if (groups.length !== 8) return null;
  }

  let value = 0n;
  for (const group of groups) {
    if (!HEXTET_RE.test(group)) return null;
    value = (value << 16n) | BigInt(Number.parseInt(group, 16));
  }
  return value;
}

export function ipMatchesPrefix(address: string, network: string, prefix: number): boolean {
  const ipv6 = network.includes(":");
  if (address.includes(":") !== ipv6) return false;
  const width = ipv6 ? 128 : 32;
  if (!Number.isInteger(prefix) || prefix < 0 || prefix > width) return false;
  const parse = ipv6 ? parseIpv6ToBigInt : (raw: string) =>
    ipv4Address.safeParse(raw).success
      ? raw.split(".").reduce((value, octet) => (value << 8n) | BigInt(octet), 0n)
      : null;
  const ip = parse(address);
  const base = parse(network);
  if (ip === null || base === null) return false;
  const shift = BigInt(width - prefix);
  return (ip >> shift) === (base >> shift);
}
