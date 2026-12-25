import {
  getDashboardLayout, resetDashboardLayout as resetLayout, saveDashboardLayout as saveLayout,
} from "@landscape-router/types/api/dashboard/dashboard.ts";
import type { ChangePasswordRequest, DashboardLayout, DashboardProfile } from "@landscape-router/types/api/schemas/index.ts";
import {
  changePassword, exportInitConfig, getConnectMetricConfig, getDnsCacheConfig, getDnsMetricConfig, getDohConfig,
  getGatewayConfig, getLanHostnameConfig, getSelfMonitorConfig, getTimeConfig, getTimeSyncStatus, getUiConfig,
  importInitConfig, syncTimeNow, updateConnectMetricConfig, updateDnsCacheConfig, updateDnsMetricConfig, updateDohConfig,
  updateGatewayConfig, updateLanHostnameConfig, updateSelfMonitorConfig, updateTimeConfig, updateUiConfig,
} from "@landscape-router/types/api/system-config/system-config.ts";
import { type ConfigField, type Patch, withExpectedHash } from "../domain/concurrency.ts";
import { importOutcome, passwordIssues, prepareDashboardLayout } from "../domain/system-config.ts";
import { invalidationKeys } from "../query-keys.ts";
import { executeOptimisticWrite } from "./concurrency.ts";

const keys = invalidationKeys.config;

function section<K extends ConfigField, T extends { hash: string } & Record<K, object>>(
  field: K, read: (options: { signal?: AbortSignal }) => Promise<T>,
  write: (body: ReturnType<typeof withExpectedHash<K, T>>) => Promise<void>,
) {
  return {
    fetch: (signal?: AbortSignal) => read({ signal }),
    save: (original: T, patch: Patch<T[K]>) =>
      executeOptimisticWrite(() => write(withExpectedHash(original, field, patch)), keys),
  };
}

export const systemConfigSections = {
  time: section("time", getTimeConfig, updateTimeConfig),
  ui: section("ui", getUiConfig, updateUiConfig),
  lan_hostname: section("lan_hostname", getLanHostnameConfig, updateLanHostnameConfig),
  dnsCache: section("cache", getDnsCacheConfig, updateDnsCacheConfig),
  doh: section("doh", getDohConfig, updateDohConfig),
  connectMetric: section("config", getConnectMetricConfig, updateConnectMetricConfig),
  dnsMetric: section("config", getDnsMetricConfig, updateDnsMetricConfig),
  selfMonitor: section("config", getSelfMonitorConfig, updateSelfMonitorConfig),
  gateway: section("gateway", getGatewayConfig, updateGatewayConfig),
};

export const fetchTimeSyncStatus = (signal?: AbortSignal) => getTimeSyncStatus({ signal });
export const triggerTimeSync = () => executeOptimisticWrite(() => syncTimeNow(), keys);

export async function updateRouterPassword(request: ChangePasswordRequest) {
  const issues = passwordIssues(request);
  if (issues.length) return { kind: "validation", error: { issues } } as const;
  const result = await executeOptimisticWrite(() => changePassword(request), keys);
  if (result.kind === "conflict" && result.error && typeof result.error === "object"
    && "errorId" in result.error && result.error.errorId === "auth.password_managed_externally") {
    return { ...result, reason: "managed-externally" } as const;
  }
  return result;
}

export const exportRouterConfig = (signal?: AbortSignal) => exportInitConfig({ signal });

// Only an explicit false stages the file for the next router startup.
export function importRouterConfig(file: Blob, { uploadOnly }: { uploadOnly: boolean }) {
  return executeOptimisticWrite(async () => {
    const response = await importInitConfig({ file }, { upload_only: uploadOnly !== false });
    return importOutcome(response);
  }, uploadOnly === false ? keys : []);
}

export async function fetchDashboardLayout(profile: DashboardProfile, signal?: AbortSignal) {
  return (await getDashboardLayout(profile, { signal })).layout ?? null;
}
export const saveDashboardLayout = (profile: DashboardProfile, original: DashboardLayout | null, patch: Patch<DashboardLayout>) =>
  executeOptimisticWrite(() => saveLayout(profile, prepareDashboardLayout(original, patch)), keys);
export const resetDashboardLayout = (profile: DashboardProfile, original: DashboardLayout) =>
  executeOptimisticWrite(() => resetLayout(profile, { updated_at: original.updated_at }), keys);
