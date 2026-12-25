import { delay, http, HttpResponse } from "msw";
import type {
  ConnectMetricConfig,
  DnsMetricConfig,
  LandscapeDnsCacheConfig,
  LandscapeDohConfig,
  LandscapeGatewayConfig,
  LandscapeLanHostnameConfig,
  LandscapeSelfMonitorConfig,
  LandscapeTimeConfig,
  LandscapeUiConfig,
  TimeSyncStatus,
} from "@landscape-router/types/api/schemas/index.ts";

interface VersionedSection<T> {
  version: number;
  hash: string;
  value: T;
}

function mockQueryParam(name: string): string | null {
  const { hash, search } = window.location;
  return new URLSearchParams(hash.split("?")[1]).get(name) ?? new URLSearchParams(search).get(name);
}

function createSection<T>(name: string, value: T): VersionedSection<T> {
  return { version: 1, hash: `vista-${name}-v1`, value };
}

const nowSecs = () => Math.floor(Date.now() / 1000);

const store = {
  time: createSection<LandscapeTimeConfig>("time", {
    enabled: true,
    servers: ["ntp.aliyun.com:123", "time.cloudflare.com:123", "pool.ntp.org:123"],
    sync_interval_secs: 3600,
    timeout_secs: 3,
    step_threshold_ms: 500,
    samples_per_server: 3,
  }),
  ui: createSection<LandscapeUiConfig>("ui", {
    language: "zh-CN",
    timezone: "Asia/Shanghai",
    theme: "auto",
  }),
  lan_hostname: createSection<LandscapeLanHostnameConfig>("lan_hostname", {
    enable: true,
    lan_suffix: "home.arpa",
  }),
  dnsCache: createSection<LandscapeDnsCacheConfig>("dns-cache", {
    capacity: 4096,
    ttl: 86_400,
    negative_ttl: 120,
  }),
  doh: createSection<LandscapeDohConfig>("doh", {
    listen_port: 6053,
    http_endpoint: "/dns-query",
  }),
  connectMetric: createSection<ConnectMetricConfig>("connect-metric", {
    enabled: true,
    store: {
      backend: "sqlite",
      max_mb: 512,
      write_flush_interval_secs: 30,
      cleanup_interval_secs: 300,
      cleanup_slice_window_secs: 300,
      cleanup_time_budget_secs: 2,
    },
    retention_1m_days: 1,
    retention_1h_days: 7,
    retention_1d_days: 30,
    summary_retention_days: 30,
    summary_max_rows: 500_000,
    second_window_minutes: 5,
    write_batch_size: 20_000,
  }),
  dnsMetric: createSection<DnsMetricConfig>("dns-metric", {
    enabled: true,
    store: {
      backend: "sqlite",
      max_mb: 1024,
      write_flush_interval_secs: 30,
      cleanup_interval_secs: 300,
      cleanup_slice_window_secs: 300,
      cleanup_time_budget_secs: 2,
    },
    retention_days: 7,
    retention_1m_days: 30,
  }),
  selfMonitor: createSection<LandscapeSelfMonitorConfig>("self-monitor", {
    enabled: true,
    history_enabled: true,
    retention_days: 30,
  }),
  gateway: createSection<LandscapeGatewayConfig>("gateway", {
    enable: true,
    http_port: 80,
    https_port: 443,
  }),
};

const minimalDefaults = {
  time: {} as LandscapeTimeConfig,
  ui: {} as LandscapeUiConfig,
  lan_hostname: {} as LandscapeLanHostnameConfig,
  dnsCache: {} as LandscapeDnsCacheConfig,
  doh: {} as LandscapeDohConfig,
  connectMetric: { store: {} } as ConnectMetricConfig,
  dnsMetric: { store: {} } as DnsMetricConfig,
  selfMonitor: {} as LandscapeSelfMonitorConfig,
  gateway: {} as LandscapeGatewayConfig,
};

let syncStatus: TimeSyncStatus = {
  enabled: true,
  running: true,
  system_clock_synced: true,
  current_source: "ntp",
  sync_stage: "steady",
  last_action: "periodic_refresh",
  last_server: "time.cloudflare.com:123",
  last_offset_ms: -2.4,
  last_delay_ms: 14.8,
  last_attempt_at: nowSecs() - 420,
  last_success_at: nowSecs() - 420,
  last_system_clock_update_at: nowSecs() - 420,
  next_attempt_in_secs: 3180,
  selected_sample_count: 3,
  last_error: null,
};

const disabledSyncStatus: TimeSyncStatus = {
  enabled: false,
  running: true,
  system_clock_synced: true,
  current_source: "system",
  sync_stage: "disabled",
  last_action: "disabled",
  last_server: null,
  last_offset_ms: null,
  last_delay_ms: null,
  last_attempt_at: null,
  last_success_at: null,
  last_system_clock_update_at: null,
  next_attempt_in_secs: null,
  selected_sample_count: null,
  last_error: null,
};

const injectedConflicts = new Set<string>();

function makeSectionHandlers<K extends keyof typeof store, TReadField extends string, TWriteField extends string>(
  sectionKey: K,
  urlPath: string,
  readField: TReadField,
  writeField: TWriteField,
) {
  const endpoint = `/api/v1/system/config/edit/${urlPath}`;
  return [
    http.get(endpoint, async () => {
      await delay(60);
      const entry = store[sectionKey];
      const minimal = mockQueryParam("mockMinimalConfig") === "1";
      return HttpResponse.json({
        data: {
          hash: entry.hash,
          [readField]: structuredClone(minimal ? minimalDefaults[sectionKey] : entry.value),
        },
      });
    }),
    http.post(endpoint, async ({ request }) => {
      await delay(90);
      const entry = store[sectionKey];
      const body = (await request.json()) as Record<string, unknown>;
      const expectedHash = typeof body.expected_hash === "string" ? body.expected_hash : "";
      if (mockQueryParam("mockConfigConflict") === sectionKey && !injectedConflicts.has(sectionKey)) {
        injectedConflicts.add(sectionKey);
        entry.version += 1;
        entry.hash = `vista-${sectionKey}-v${entry.version}`;
        return HttpResponse.json(
          { error_id: "config.conflict", message: "Configuration changed on router" },
          { status: 409 },
        );
      }
      if (expectedHash !== entry.hash) {
        return HttpResponse.json(
          { error_id: "config.conflict", message: "Configuration hash mismatch" },
          { status: 409 },
        );
      }
      const nextValue = body[writeField];
      if (!nextValue || typeof nextValue !== "object") {
        return HttpResponse.json(
          { error_id: "config.invalid", message: "Invalid configuration payload" },
          { status: 400 },
        );
      }
      entry.value = structuredClone(nextValue) as (typeof store)[K]["value"];
      entry.version += 1;
      entry.hash = `vista-${sectionKey}-v${entry.version}`;
      if (sectionKey === "time") {
        const nextTime = entry.value as LandscapeTimeConfig;
        const enabled = Boolean(nextTime.enabled);
        syncStatus = enabled
          ? { ...syncStatus, enabled: true, sync_stage: "steady" }
          : { ...disabledSyncStatus };
      }
      return HttpResponse.json({ data: null });
    }),
  ];
}

export const systemConfigMockHandlers = [
  ...makeSectionHandlers("time", "time", "time", "new_time"),
  ...makeSectionHandlers("ui", "ui", "ui", "new_ui"),
  ...makeSectionHandlers("lan_hostname", "lan_hostname", "lan_hostname", "new_lan_hostname"),
  ...makeSectionHandlers("dnsCache", "dns/cache", "cache", "new_cache"),
  ...makeSectionHandlers("doh", "dns/doh", "doh", "new_doh"),
  ...makeSectionHandlers("connectMetric", "metric/connect", "config", "config"),
  ...makeSectionHandlers("dnsMetric", "metric/dns", "config", "config"),
  ...makeSectionHandlers("selfMonitor", "self_monitor", "config", "config"),
  ...makeSectionHandlers("gateway", "gateway", "gateway", "new_gateway"),

  http.get("/api/v1/system/time/sync_status", async () => {
    await delay(50);
    if (mockQueryParam("mockMinimalConfig") === "1") {
      return HttpResponse.json({ data: { ...disabledSyncStatus } });
    }
    return HttpResponse.json({ data: { ...syncStatus } });
  }),

  http.post("/api/v1/system/time/sync_now", async () => {
    await delay(140);
    if (mockQueryParam("mockMinimalConfig") === "1" || !store.time.value.enabled) {
      return HttpResponse.json(
        { error_id: "time.sync_disabled", message: "Time sync service is not enabled" },
        { status: 409 },
      );
    }
    const syncedAt = Math.max(nowSecs(), (syncStatus.last_attempt_at ?? 0) + 1);
    const servers = store.time.value.servers ?? [];
    syncStatus = {
      ...syncStatus,
      enabled: true,
      running: true,
      system_clock_synced: true,
      current_source: "ntp",
      sync_stage: "steady",
      last_action: "periodic_refresh",
      last_server: servers[0] ?? "time.cloudflare.com:123",
      last_offset_ms: 0.6,
      last_delay_ms: 11.2,
      last_attempt_at: syncedAt,
      last_success_at: syncedAt,
      last_system_clock_update_at: syncedAt,
      next_attempt_in_secs: store.time.value.sync_interval_secs ?? 3600,
      selected_sample_count: store.time.value.samples_per_server ?? 3,
      last_error: null,
    };
    return HttpResponse.json({ data: null });
  }),
];
