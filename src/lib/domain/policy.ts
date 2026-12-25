import { z } from "zod";
import { mergePreservingUnknown, type Patch, withUpdateAt } from "./concurrency.ts";

export const portNumber = z.int().min(1).max(65535);
export const ipAddress = z.union([z.ipv4(), z.ipv6()]);
export const ipNetwork = z.object({ ip: ipAddress, prefix: z.uint32() })
  .refine(({ ip, prefix }) => prefix <= (ip.includes(":") ? 128 : 32), { path: ["prefix"] });
export const geoReference = z.object({ name: z.string().trim().min(1), key: z.string().trim().min(1) });
export const domainPattern = z.object({
  match_type: z.enum(["plain", "regex", "domain", "full"]), value: z.string().trim().min(1),
});
export const flowId = z.int().min(0).max(255);
export const indexedRule = {
  flow_id: flowId, index: z.uint32(), enable: z.boolean(),
  qos: z.enum(["bulk", "best_effort", "video", "voice"]).nullish(),
  mark: z.object({
    action: z.object({ t: z.enum(["direct", "redirect", "drop", "keep_going"]) }),
    flow_id: flowId, allow_reuse_port: z.boolean(),
  }),
};

export function byFlowIndex(a: { flow_id: number; index: number }, b: { flow_id: number; index: number }) {
  return a.flow_id - b.flow_id || a.index - b.index;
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
