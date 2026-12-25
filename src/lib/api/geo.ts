import {
  addGeoIp, addManyGeoIps, cancelGeoIpTask as cancelIp, delGeoIp, getGeoIpCache, getGeoIpCacheDetail,
  getGeoIps, getGeoIpTasks, lookupGeoIpAddress, refreshGeoIpCache as refreshIps,
  refreshGeoIpConfigByName, searchGeoIpCache, updateGeoIp, updateGeoIpByUpload,
} from "@landscape-router/types/api/geo-ips/geo-ips.ts";
import {
  addGeoSite, addManyGeoSites, cancelGeoSiteTask as cancelSite, delGeoSite, getGeoSiteAttributes, getGeoSiteCache,
  getGeoSiteCacheDetail, getGeoSites, getGeoSiteTasks, lookupGeoSiteDomain, refreshGeoSiteCache as refreshSites,
  refreshGeoSiteConfigByName, searchGeoSiteCache, updateGeoSite, updateGeoSiteByUpload,
} from "@landscape-router/types/api/geo-sites/geo-sites.ts";
import type {
  GeoFileCacheKey, GeoIpSourceConfig, GeoSiteSourceConfig, SearchGeoIpCacheParams, SearchGeoSiteCacheParams,
} from "@landscape-router/types/api/schemas/index.ts";
import {
  buildGeoOverview, formatGeoIpLookup, formatGeoSiteLookup, prepareGeoIp, prepareGeoSite,
} from "../domain/geo.ts";
import type { ConfigEdit } from "../domain/policy.ts";
import { invalidationKeys } from "../query-keys.ts";
import { fetchBinaryBlob, type NormalizedApiError, optionalReading } from "./client.ts";
import { executeOptimisticWrite, importConfigs, saveConfig } from "./concurrency.ts";

const keys = invalidationKeys.geo;

export async function fetchGeoOverview(signal?: AbortSignal) {
  const options = { signal };
  const [sites, ips, siteKeys, ipKeys, siteTasks, ipTasks] = await Promise.all([
    getGeoSites(undefined, options), getGeoIps(undefined, options),
    optionalReading(getGeoSiteCache(options), signal), optionalReading(getGeoIpCache(options), signal),
    optionalReading(getGeoSiteTasks(options), signal), optionalReading(getGeoIpTasks(options), signal),
  ]);
  signal?.throwIfAborted();
  return buildGeoOverview({ sites, ips, siteKeys, ipKeys, siteTasks, ipTasks });
}

export const saveGeoSite = (...edit: ConfigEdit<GeoSiteSourceConfig>) =>
  saveConfig(prepareGeoSite(...edit), addGeoSite, updateGeoSite, keys);
export const saveGeoIp = (...edit: ConfigEdit<GeoIpSourceConfig>) =>
  saveConfig(prepareGeoIp(...edit), addGeoIp, updateGeoIp, keys);
export const importGeoSites = (rows: GeoSiteSourceConfig[]) => importConfigs(rows, prepareGeoSite, addManyGeoSites, keys);
export const importGeoIps = (rows: GeoIpSourceConfig[]) => importConfigs(rows, prepareGeoIp, addManyGeoIps, keys);

function write<T>(request: () => Promise<T>) {
  return executeOptimisticWrite(request, keys);
}

// Refresh and upload are addressed by source name. Other item routes use the UUID.
function segment(value: string) {
  if (!value.trim() || value === "." || value === "..") throw new TypeError("Invalid Geo source");
  return encodeURIComponent(value);
}

export const deleteGeoSite = (id: string) => write(() => delGeoSite(segment(id)));
export const deleteGeoIp = (id: string) => write(() => delGeoIp(segment(id)));
export const refreshGeoSiteCache = () => write(() => refreshSites());
export const refreshGeoIpCache = () => write(() => refreshIps());
export const refreshGeoSiteByName = (name: string) => write(() => refreshGeoSiteConfigByName(segment(name)));
export const refreshGeoIpByName = (name: string) => write(() => refreshGeoIpConfigByName(segment(name)));
export const cancelGeoSiteTask = (id: string) => write(() => cancelSite(segment(id)));
export const cancelGeoIpTask = (id: string) => write(() => cancelIp(segment(id)));
export const uploadGeoSiteFile = (name: string, file: Blob) => write(() => updateGeoSiteByUpload(segment(name), { file }));
export const uploadGeoIpFile = (name: string, file: Blob) => write(() => updateGeoIpByUpload(segment(name), { file }));

export async function lookupGeoDomain(domain: string, signal?: AbortSignal) {
  return formatGeoSiteLookup(await lookupGeoSiteDomain({ domain: domain.trim() }, { signal }));
}
export async function lookupGeoIp(ip: string, signal?: AbortSignal) {
  return formatGeoIpLookup(await lookupGeoIpAddress({ ip: ip.trim() }, { signal }));
}
export const searchGeoSiteKeys = (params: SearchGeoSiteCacheParams, signal?: AbortSignal) =>
  searchGeoSiteCache(params, { signal });
export const searchGeoIpKeys = (params: SearchGeoIpCacheParams, signal?: AbortSignal) =>
  searchGeoIpCache(params, { signal });
export const fetchGeoSiteDetail = (key: GeoFileCacheKey, signal?: AbortSignal) => getGeoSiteCacheDetail(key, { signal });
export const fetchGeoIpDetail = (key: GeoFileCacheKey, signal?: AbortSignal) => getGeoIpCacheDetail(key, { signal });
export const fetchGeoSiteAttributes = (key: GeoFileCacheKey, signal?: AbortSignal) => getGeoSiteAttributes(key, { signal });

type GeoFile = "dat" | "snapshot";

async function download(kind: "sites" | "ips", id: string, file: GeoFile, signal?: AbortSignal) {
  if (file !== "dat" && file !== "snapshot") throw new TypeError("Invalid Geo file type");
  const url = `/api/v1/geo/${kind}/${segment(id)}/${file}`;
  try {
    return { kind: "blob", blob: await fetchBinaryBlob(url, signal) } as const;
  } catch (cause) {
    signal?.throwIfAborted();
    const error = cause as NormalizedApiError;
    // A missing raw .dat never schedules a task. Only the snapshot GET can start one.
    if (file === "snapshot" && error.status === 404 && error.errorId === "geo.raw_dat_not_ready") {
      return { kind: "refresh-started" } as const;
    }
    if (error.status === 409 && (error.errorId === "geo.raw_dat_download_running" || error.errorId === "geo.task_already_running")) {
      return { kind: "task-running" } as const;
    }
    return { kind: "error", error } as const;
  }
}

export const downloadGeoSiteFile = (id: string, file: GeoFile, signal?: AbortSignal) => download("sites", id, file, signal);
export const downloadGeoIpFile = (id: string, file: GeoFile, signal?: AbortSignal) => download("ips", id, file, signal);
