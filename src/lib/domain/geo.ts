import type {
  GeoFileCacheKey, GeoIpLookupResult, GeoIpSourceConfig, GeoSiteLookupResult, GeoSiteSourceConfig,
  GeoSourceKind, GeoTaskProgress,
} from "@landscape-router/types/api/schemas/index.ts";
import { z } from "zod";
import { type ConfigEdit, domainPattern, ipNetwork, prepareConfig } from "./policy.ts";

interface GeoReadings {
  sites: GeoSiteSourceConfig[];
  ips: GeoIpSourceConfig[];
  siteKeys: GeoFileCacheKey[] | null;
  ipKeys: GeoFileCacheKey[] | null;
  siteTasks: GeoTaskProgress[] | null;
  ipTasks: GeoTaskProgress[] | null;
}

function catalog<T extends GeoSiteSourceConfig | GeoIpSourceConfig>(
  kind: GeoSourceKind, configs: T[], keys: GeoFileCacheKey[] | null, tasks: GeoTaskProgress[] | null,
) {
  const byName = new Map<string, Set<string>>();
  for (const { name, key } of keys ?? []) {
    if (!byName.has(name)) byName.set(name, new Set());
    byName.get(name)!.add(key);
  }
  const byId = new Map<string, GeoTaskProgress>();
  for (const task of tasks ?? []) {
    if (task.kind !== kind) continue;
    const previous = byId.get(task.source_id);
    if (!previous || previous.updated_at < task.updated_at) byId.set(task.source_id, task);
  }
  const sources = [...configs].sort((a, b) => a.name.localeCompare(b.name)).map((config) => {
    const task = config.id ? byId.get(config.id) ?? null : null;
    const total = task?.bytes_total;
    const done = task?.bytes_done;
    const progress = total != null && total > 0 && done != null
      ? Math.min(1, Math.max(0, done / total)) : null;
    return {
      kind, config, task, progress, keys: keys ? [...byName.get(config.name) ?? []].sort() : null,
    };
  });
  // Retain keys and tasks without a matching row while independently fetched lists converge.
  return { sources, keys, tasks: tasks ? [...byId.values()] : null };
}

export function buildGeoOverview(input: GeoReadings) {
  return {
    sites: catalog("site", input.sites, input.siteKeys, input.siteTasks),
    ips: catalog("ip", input.ips, input.ipKeys, input.ipTasks),
  };
}

export function formatGeoSiteLookup(results: GeoSiteLookupResult[]) {
  return results.map(({ key, values }) => ({
    ...key, matches: values.map(({ match_type, value, attributes }) => ({ matchType: match_type, value, attributes })),
  }));
}

export function formatGeoIpLookup(results: GeoIpLookupResult[]) {
  return results.map(({ key, values }) => ({
    ...key, matches: values.map(({ ip, prefix }) => `${ip}/${prefix}`),
  }));
}

const key = z.string().trim().min(1);
const base = { name: key.refine((name) => name !== "." && name !== ".."), enable: z.boolean() };
const remote = { url: z.url({ protocol: /^https?$/ }), next_update_at: z.number().nonnegative() };
const siteSchema = z.object({
  ...base,
  source: z.discriminatedUnion("t", [
    z.object({ t: z.literal("url"), ...remote, geo_keys: z.array(key) }),
    z.object({ t: z.literal("adguard_home"), ...remote, key: z.string().optional() }),
    z.object({ t: z.literal("direct"), data: z.array(z.object({
      key, values: z.array(domainPattern.extend({ attributes: z.array(z.string()).optional() })),
    })) }),
  ]),
});
const ipSchema = z.object({
  ...base,
  source: z.discriminatedUnion("t", [
    z.object({ t: z.literal("url"), ...remote, format: z.enum(["dat", "txt"]).optional(), txt_key: z.string().nullish() }),
    z.object({ t: z.literal("direct"), data: z.array(z.object({ key, values: z.array(ipNetwork) })) }),
  ]),
});

export const prepareGeoSite = (...edit: ConfigEdit<GeoSiteSourceConfig>) =>
  prepareConfig<GeoSiteSourceConfig>(edit, siteSchema);
export const prepareGeoIp = (...edit: ConfigEdit<GeoIpSourceConfig>) =>
  prepareConfig<GeoIpSourceConfig>(edit, ipSchema);
