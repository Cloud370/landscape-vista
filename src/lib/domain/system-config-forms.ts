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
  MetricStoreBackend,
  MetricStoreConfig,
  TimeSyncStatus,
} from "@landscape-router/types/api/schemas/index.ts";
import type { Patch } from "./concurrency.ts";

export type { MetricStoreBackend, TimeSyncStatus };

type FieldValidationCode =
  | "required"
  | "invalidInteger"
  | "outOfRange"
  | "serversRequired"
  | "serverInvalid"
  | "invalidTimezone"
  | "invalidSuffix"
  | "invalidEndpoint"
  | "portsMustDiffer";

export interface FieldValidationIssue {
  code: FieldValidationCode;
  min?: number;
  max?: number;
}

export type ValidationErrors<TDraft> = Partial<Record<keyof TDraft, FieldValidationIssue>>;

export type PatchBuildResult<TPatch, TDraft> =
  | { ok: true; patch: TPatch }
  | { ok: false; errors: ValidationErrors<TDraft> };

const UNSIGNED_INT_RE = /^\d+$/;
const DNS_SUFFIX_RE =
  /^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$/;
const HTTP_ENDPOINT_RE = /^\/\S*$/;

function toIntString(value: number | undefined): string {
  return value === undefined || !Number.isFinite(value) ? "" : String(Math.trunc(value));
}

function parseOptionalInt(
  raw: string,
  { min, max, required = false }: { min: number; max?: number; required?: boolean },
): { ok: true; value: number | undefined } | { ok: false; issue: FieldValidationIssue } {
  const trimmed = raw.trim();
  if (!trimmed) {
    return required ? { ok: false, issue: { code: "required" } } : { ok: true, value: undefined };
  }
  if (!UNSIGNED_INT_RE.test(trimmed)) {
    return { ok: false, issue: { code: "invalidInteger" } };
  }
  const parsed = Number(trimmed);
  if (!Number.isSafeInteger(parsed) || parsed < min || (max !== undefined && parsed > max)) {
    return { ok: false, issue: { code: "outOfRange", min, max } };
  }
  return { ok: true, value: parsed };
}

export function normalizeEpochMs(timestamp?: number | null): number | null {
  if (timestamp == null || !Number.isFinite(timestamp) || timestamp <= 0) return null;
  // Unix seconds are ~1.7e9; milliseconds are ~1.7e12.
  return timestamp < 1e11 ? Math.trunc(timestamp * 1000) : Math.trunc(timestamp);
}

export function timeSyncBadgeTone(
  status: Pick<TimeSyncStatus, "enabled" | "sync_stage" | "system_clock_synced" | "last_action" | "last_error">,
): "healthy" | "warn" | "danger" | "accent" | "neutral" {
  if (!status.enabled || status.sync_stage === "disabled") return "neutral";
  if (status.sync_stage === "error" || status.last_action === "ntp_set_failed" || Boolean(status.last_error)) {
    return "danger";
  }
  if (status.sync_stage === "fallback" || !status.system_clock_synced) return "warn";
  if (status.sync_stage === "steady" && status.system_clock_synced) return "healthy";
  return "accent";
}

function shallowEqualStrings(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((item, index) => item === b[index]);
}

// --- 1. Time & NTP ---

interface TimeDraft {
  enabled: boolean;
  serversText: string;
  syncIntervalSecs: string;
  timeoutSecs: string;
  stepThresholdMs: string;
  samplesPerServer: string;
}

export function parseNtpServers(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

export function timeDraftFromSnapshot(config: LandscapeTimeConfig): TimeDraft {
  return {
    enabled: Boolean(config.enabled),
    serversText: (config.servers ?? []).join("\n"),
    syncIntervalSecs: toIntString(config.sync_interval_secs),
    timeoutSecs: toIntString(config.timeout_secs),
    stepThresholdMs: toIntString(config.step_threshold_ms),
    samplesPerServer: toIntString(config.samples_per_server),
  };
}

export function isTimeDraftDirty(snapshot: LandscapeTimeConfig, draft: TimeDraft): boolean {
  const initial = timeDraftFromSnapshot(snapshot);
  return (
    draft.enabled !== initial.enabled ||
    !shallowEqualStrings(parseNtpServers(draft.serversText), snapshot.servers ?? []) ||
    draft.syncIntervalSecs.trim() !== initial.syncIntervalSecs ||
    draft.timeoutSecs.trim() !== initial.timeoutSecs ||
    draft.stepThresholdMs.trim() !== initial.stepThresholdMs ||
    draft.samplesPerServer.trim() !== initial.samplesPerServer
  );
}

export function validateAndBuildTimePatch(
  snapshot: LandscapeTimeConfig,
  draft: TimeDraft,
): PatchBuildResult<Patch<LandscapeTimeConfig>, TimeDraft> {
  const errors: ValidationErrors<TimeDraft> = {};
  const servers = parseNtpServers(draft.serversText);
  if (draft.enabled && servers.length === 0) {
    errors.serversText = { code: "serversRequired" };
  } else if (servers.some((entry) => /\s/.test(entry))) {
    errors.serversText = { code: "serverInvalid" };
  }

  const syncInterval = parseOptionalInt(draft.syncIntervalSecs, {
    min: 1,
    max: 604_800,
    required: snapshot.sync_interval_secs !== undefined,
  });
  if (!syncInterval.ok) errors.syncIntervalSecs = syncInterval.issue;

  const timeout = parseOptionalInt(draft.timeoutSecs, {
    min: 1,
    max: 300,
    required: snapshot.timeout_secs !== undefined,
  });
  if (!timeout.ok) errors.timeoutSecs = timeout.issue;

  const stepThreshold = parseOptionalInt(draft.stepThresholdMs, {
    min: 0,
    max: 3_600_000,
    required: snapshot.step_threshold_ms !== undefined,
  });
  if (!stepThreshold.ok) errors.stepThresholdMs = stepThreshold.issue;

  const samples = parseOptionalInt(draft.samplesPerServer, {
    min: 1,
    max: 32,
    required: snapshot.samples_per_server !== undefined,
  });
  if (!samples.ok) errors.samplesPerServer = samples.issue;

  if (Object.keys(errors).length > 0) return { ok: false, errors };

  const patch: Patch<LandscapeTimeConfig> = {
    enabled: draft.enabled,
    servers,
  };
  if (syncInterval.ok && syncInterval.value !== undefined) patch.sync_interval_secs = syncInterval.value;
  if (timeout.ok && timeout.value !== undefined) patch.timeout_secs = timeout.value;
  if (stepThreshold.ok && stepThreshold.value !== undefined) patch.step_threshold_ms = stepThreshold.value;
  if (samples.ok && samples.value !== undefined) patch.samples_per_server = samples.value;
  return { ok: true, patch };
}

// --- 2. UI Defaults ---

interface UiDraft {
  language: string;
  timezone: string;
  theme: string;
}

export function uiDraftFromSnapshot(config: LandscapeUiConfig): UiDraft {
  return {
    language: config.language ?? "",
    timezone: config.timezone ?? "",
    theme: config.theme ?? "",
  };
}

export function isUiDraftDirty(snapshot: LandscapeUiConfig, draft: UiDraft): boolean {
  const initial = uiDraftFromSnapshot(snapshot);
  return (
    draft.language.trim() !== initial.language.trim() ||
    draft.timezone.trim() !== initial.timezone.trim() ||
    draft.theme.trim() !== initial.theme.trim()
  );
}

export function validateAndBuildUiPatch(
  snapshot: LandscapeUiConfig,
  draft: UiDraft,
): PatchBuildResult<Patch<LandscapeUiConfig>, UiDraft> {
  const errors: ValidationErrors<UiDraft> = {};
  const timezone = draft.timezone.trim();
  if (timezone && /\s/.test(timezone)) {
    errors.timezone = { code: "invalidTimezone" };
  }
  if (Object.keys(errors).length > 0) return { ok: false, errors };

  const patch: Patch<LandscapeUiConfig> = {};
  const language = draft.language.trim();
  const theme = draft.theme.trim();
  if (language || snapshot.language !== undefined) patch.language = language;
  if (timezone || snapshot.timezone !== undefined) patch.timezone = timezone;
  if (theme || snapshot.theme !== undefined) patch.theme = theme;
  return { ok: true, patch };
}

// --- 3. LAN Hostname ---

interface LanHostnameDraft {
  enable: boolean;
  lanSuffix: string;
}

export function lanHostnameDraftFromSnapshot(config: LandscapeLanHostnameConfig): LanHostnameDraft {
  return {
    enable: Boolean(config.enable),
    lanSuffix: config.lan_suffix ?? "",
  };
}

export function isLanHostnameDraftDirty(
  snapshot: LandscapeLanHostnameConfig,
  draft: LanHostnameDraft,
): boolean {
  const initial = lanHostnameDraftFromSnapshot(snapshot);
  return draft.enable !== initial.enable || draft.lanSuffix.trim() !== initial.lanSuffix.trim();
}

export function validateAndBuildLanHostnamePatch(
  snapshot: LandscapeLanHostnameConfig,
  draft: LanHostnameDraft,
): PatchBuildResult<Patch<LandscapeLanHostnameConfig>, LanHostnameDraft> {
  const errors: ValidationErrors<LanHostnameDraft> = {};
  const suffix = draft.lanSuffix.trim();
  if (draft.enable && !suffix) {
    errors.lanSuffix = { code: "required" };
  } else if (suffix && !DNS_SUFFIX_RE.test(suffix)) {
    errors.lanSuffix = { code: "invalidSuffix" };
  }
  if (Object.keys(errors).length > 0) return { ok: false, errors };

  const patch: Patch<LandscapeLanHostnameConfig> = { enable: draft.enable };
  if (suffix || snapshot.lan_suffix !== undefined) patch.lan_suffix = suffix;
  return { ok: true, patch };
}

// --- 4. DNS Cache ---

interface DnsCacheDraft {
  capacity: string;
  ttl: string;
  negativeTtl: string;
}

export function dnsCacheDraftFromSnapshot(config: LandscapeDnsCacheConfig): DnsCacheDraft {
  return {
    capacity: toIntString(config.capacity),
    ttl: toIntString(config.ttl),
    negativeTtl: toIntString(config.negative_ttl),
  };
}

export function isDnsCacheDraftDirty(snapshot: LandscapeDnsCacheConfig, draft: DnsCacheDraft): boolean {
  const initial = dnsCacheDraftFromSnapshot(snapshot);
  return (
    draft.capacity.trim() !== initial.capacity ||
    draft.ttl.trim() !== initial.ttl ||
    draft.negativeTtl.trim() !== initial.negativeTtl
  );
}

export function validateAndBuildDnsCachePatch(
  snapshot: LandscapeDnsCacheConfig,
  draft: DnsCacheDraft,
): PatchBuildResult<Patch<LandscapeDnsCacheConfig>, DnsCacheDraft> {
  const errors: ValidationErrors<DnsCacheDraft> = {};
  const capacity = parseOptionalInt(draft.capacity, {
    min: 0,
    max: 10_000_000,
    required: snapshot.capacity !== undefined,
  });
  if (!capacity.ok) errors.capacity = capacity.issue;

  const ttl = parseOptionalInt(draft.ttl, {
    min: 0,
    max: 604_800,
    required: snapshot.ttl !== undefined,
  });
  if (!ttl.ok) errors.ttl = ttl.issue;

  const negativeTtl = parseOptionalInt(draft.negativeTtl, {
    min: 0,
    max: 86_400,
    required: snapshot.negative_ttl !== undefined,
  });
  if (!negativeTtl.ok) errors.negativeTtl = negativeTtl.issue;

  if (Object.keys(errors).length > 0) return { ok: false, errors };

  const patch: Patch<LandscapeDnsCacheConfig> = {};
  if (capacity.ok && capacity.value !== undefined) patch.capacity = capacity.value;
  if (ttl.ok && ttl.value !== undefined) patch.ttl = ttl.value;
  if (negativeTtl.ok && negativeTtl.value !== undefined) patch.negative_ttl = negativeTtl.value;
  return { ok: true, patch };
}

// --- 5. DoH Server ---

interface DohDraft {
  listenPort: string;
  httpEndpoint: string;
}

export function dohDraftFromSnapshot(config: LandscapeDohConfig): DohDraft {
  return {
    listenPort: toIntString(config.listen_port),
    httpEndpoint: config.http_endpoint ?? "",
  };
}

export function isDohDraftDirty(snapshot: LandscapeDohConfig, draft: DohDraft): boolean {
  const initial = dohDraftFromSnapshot(snapshot);
  return (
    draft.listenPort.trim() !== initial.listenPort ||
    draft.httpEndpoint.trim() !== initial.httpEndpoint.trim()
  );
}

export function validateAndBuildDohPatch(
  snapshot: LandscapeDohConfig,
  draft: DohDraft,
): PatchBuildResult<Patch<LandscapeDohConfig>, DohDraft> {
  const errors: ValidationErrors<DohDraft> = {};
  const port = parseOptionalInt(draft.listenPort, {
    min: 0,
    max: 65535,
    required: snapshot.listen_port !== undefined,
  });
  if (!port.ok) errors.listenPort = port.issue;

  const endpoint = draft.httpEndpoint.trim();
  if (!endpoint && snapshot.http_endpoint !== undefined) {
    errors.httpEndpoint = { code: "required" };
  } else if (endpoint && !HTTP_ENDPOINT_RE.test(endpoint)) {
    errors.httpEndpoint = { code: "invalidEndpoint" };
  }

  if (Object.keys(errors).length > 0) return { ok: false, errors };

  const patch: Patch<LandscapeDohConfig> = {};
  if (port.ok && port.value !== undefined) patch.listen_port = port.value;
  if (endpoint || snapshot.http_endpoint !== undefined) patch.http_endpoint = endpoint;
  return { ok: true, patch };
}

// --- 6. Connection Metrics ---

interface ConnectMetricDraft {
  enabled: boolean;
  backend: MetricStoreBackend;
  retention1mDays: string;
  retention1hDays: string;
  retention1dDays: string;
  summaryRetentionDays: string;
  summaryMaxRows: string;
  secondWindowMinutes: string;
  writeBatchSize: string;
  maxMb: string;
  writeFlushIntervalSecs: string;
  cleanupIntervalSecs: string;
  cleanupSliceWindowSecs: string;
  cleanupTimeBudgetSecs: string;
}

export function connectMetricDraftFromSnapshot(config: ConnectMetricConfig): ConnectMetricDraft {
  const store = config.store ?? {};
  return {
    enabled: config.enabled !== false,
    backend: store.backend === "sqlite" ? "sqlite" : "memory",
    retention1mDays: toIntString(config.retention_1m_days),
    retention1hDays: toIntString(config.retention_1h_days),
    retention1dDays: toIntString(config.retention_1d_days),
    summaryRetentionDays: toIntString(config.summary_retention_days),
    summaryMaxRows: toIntString(config.summary_max_rows),
    secondWindowMinutes: toIntString(config.second_window_minutes),
    writeBatchSize: toIntString(config.write_batch_size),
    maxMb: toIntString(store.max_mb),
    writeFlushIntervalSecs: toIntString(store.write_flush_interval_secs),
    cleanupIntervalSecs: toIntString(store.cleanup_interval_secs),
    cleanupSliceWindowSecs: toIntString(store.cleanup_slice_window_secs),
    cleanupTimeBudgetSecs: toIntString(store.cleanup_time_budget_secs),
  };
}

export function isConnectMetricDraftDirty(
  snapshot: ConnectMetricConfig,
  draft: ConnectMetricDraft,
): boolean {
  const initial = connectMetricDraftFromSnapshot(snapshot);
  return (
    draft.enabled !== initial.enabled ||
    draft.backend !== initial.backend ||
    draft.retention1mDays.trim() !== initial.retention1mDays ||
    draft.retention1hDays.trim() !== initial.retention1hDays ||
    draft.retention1dDays.trim() !== initial.retention1dDays ||
    draft.summaryRetentionDays.trim() !== initial.summaryRetentionDays ||
    draft.summaryMaxRows.trim() !== initial.summaryMaxRows ||
    draft.secondWindowMinutes.trim() !== initial.secondWindowMinutes ||
    draft.writeBatchSize.trim() !== initial.writeBatchSize ||
    draft.maxMb.trim() !== initial.maxMb ||
    draft.writeFlushIntervalSecs.trim() !== initial.writeFlushIntervalSecs ||
    draft.cleanupIntervalSecs.trim() !== initial.cleanupIntervalSecs ||
    draft.cleanupSliceWindowSecs.trim() !== initial.cleanupSliceWindowSecs ||
    draft.cleanupTimeBudgetSecs.trim() !== initial.cleanupTimeBudgetSecs
  );
}

export function validateAndBuildConnectMetricPatch(
  snapshot: ConnectMetricConfig,
  draft: ConnectMetricDraft,
): PatchBuildResult<Patch<ConnectMetricConfig>, ConnectMetricDraft> {
  const errors: ValidationErrors<ConnectMetricDraft> = {};
  const store = snapshot.store ?? {};

  const r1m = parseOptionalInt(draft.retention1mDays, { min: 0, max: 3650, required: snapshot.retention_1m_days !== undefined });
  if (!r1m.ok) errors.retention1mDays = r1m.issue;
  const r1h = parseOptionalInt(draft.retention1hDays, { min: 0, max: 3650, required: snapshot.retention_1h_days !== undefined });
  if (!r1h.ok) errors.retention1hDays = r1h.issue;
  const r1d = parseOptionalInt(draft.retention1dDays, { min: 0, max: 3650, required: snapshot.retention_1d_days !== undefined });
  if (!r1d.ok) errors.retention1dDays = r1d.issue;
  const rSummary = parseOptionalInt(draft.summaryRetentionDays, { min: 0, max: 3650, required: snapshot.summary_retention_days !== undefined });
  if (!rSummary.ok) errors.summaryRetentionDays = rSummary.issue;
  const summaryMaxRows = parseOptionalInt(draft.summaryMaxRows, { min: 0, max: 100_000_000, required: snapshot.summary_max_rows !== undefined });
  if (!summaryMaxRows.ok) errors.summaryMaxRows = summaryMaxRows.issue;
  const secondWindow = parseOptionalInt(draft.secondWindowMinutes, { min: 0, max: 1440, required: snapshot.second_window_minutes !== undefined });
  if (!secondWindow.ok) errors.secondWindowMinutes = secondWindow.issue;
  const batchSize = parseOptionalInt(draft.writeBatchSize, { min: 1, max: 1_000_000, required: snapshot.write_batch_size !== undefined });
  if (!batchSize.ok) errors.writeBatchSize = batchSize.issue;

  const maxMb = parseOptionalInt(draft.maxMb, { min: 0, max: 1_048_576, required: store.max_mb !== undefined });
  if (!maxMb.ok) errors.maxMb = maxMb.issue;
  const flushSecs = parseOptionalInt(draft.writeFlushIntervalSecs, { min: 1, max: 86_400, required: store.write_flush_interval_secs !== undefined });
  if (!flushSecs.ok) errors.writeFlushIntervalSecs = flushSecs.issue;
  const cleanupSecs = parseOptionalInt(draft.cleanupIntervalSecs, { min: 1, max: 604_800, required: store.cleanup_interval_secs !== undefined });
  if (!cleanupSecs.ok) errors.cleanupIntervalSecs = cleanupSecs.issue;
  const sliceSecs = parseOptionalInt(draft.cleanupSliceWindowSecs, { min: 1, max: 604_800, required: store.cleanup_slice_window_secs !== undefined });
  if (!sliceSecs.ok) errors.cleanupSliceWindowSecs = sliceSecs.issue;
  const budgetSecs = parseOptionalInt(draft.cleanupTimeBudgetSecs, { min: 1, max: 3600, required: store.cleanup_time_budget_secs !== undefined });
  if (!budgetSecs.ok) errors.cleanupTimeBudgetSecs = budgetSecs.issue;

  if (Object.keys(errors).length > 0) return { ok: false, errors };

  const storePatch: Patch<MetricStoreConfig> = { backend: draft.backend };
  if (maxMb.ok && maxMb.value !== undefined) storePatch.max_mb = maxMb.value;
  if (flushSecs.ok && flushSecs.value !== undefined) storePatch.write_flush_interval_secs = flushSecs.value;
  if (cleanupSecs.ok && cleanupSecs.value !== undefined) storePatch.cleanup_interval_secs = cleanupSecs.value;
  if (sliceSecs.ok && sliceSecs.value !== undefined) storePatch.cleanup_slice_window_secs = sliceSecs.value;
  if (budgetSecs.ok && budgetSecs.value !== undefined) storePatch.cleanup_time_budget_secs = budgetSecs.value;

  const patch: Patch<ConnectMetricConfig> = {
    enabled: draft.enabled,
    store: storePatch,
  };
  if (r1m.ok && r1m.value !== undefined) patch.retention_1m_days = r1m.value;
  if (r1h.ok && r1h.value !== undefined) patch.retention_1h_days = r1h.value;
  if (r1d.ok && r1d.value !== undefined) patch.retention_1d_days = r1d.value;
  if (rSummary.ok && rSummary.value !== undefined) patch.summary_retention_days = rSummary.value;
  if (summaryMaxRows.ok && summaryMaxRows.value !== undefined) patch.summary_max_rows = summaryMaxRows.value;
  if (secondWindow.ok && secondWindow.value !== undefined) patch.second_window_minutes = secondWindow.value;
  if (batchSize.ok && batchSize.value !== undefined) patch.write_batch_size = batchSize.value;

  return { ok: true, patch };
}

// --- 7. DNS Metrics ---

interface DnsMetricDraft {
  enabled: boolean;
  backend: MetricStoreBackend;
  retentionDays: string;
  retention1mDays: string;
  maxMb: string;
  writeFlushIntervalSecs: string;
  cleanupIntervalSecs: string;
  cleanupSliceWindowSecs: string;
  cleanupTimeBudgetSecs: string;
}

export function dnsMetricDraftFromSnapshot(config: DnsMetricConfig): DnsMetricDraft {
  const store = config.store ?? {};
  return {
    enabled: config.enabled !== false,
    backend: store.backend === "sqlite" ? "sqlite" : "memory",
    retentionDays: toIntString(config.retention_days),
    retention1mDays: toIntString(config.retention_1m_days),
    maxMb: toIntString(store.max_mb),
    writeFlushIntervalSecs: toIntString(store.write_flush_interval_secs),
    cleanupIntervalSecs: toIntString(store.cleanup_interval_secs),
    cleanupSliceWindowSecs: toIntString(store.cleanup_slice_window_secs),
    cleanupTimeBudgetSecs: toIntString(store.cleanup_time_budget_secs),
  };
}

export function isDnsMetricDraftDirty(snapshot: DnsMetricConfig, draft: DnsMetricDraft): boolean {
  const initial = dnsMetricDraftFromSnapshot(snapshot);
  return (
    draft.enabled !== initial.enabled ||
    draft.backend !== initial.backend ||
    draft.retentionDays.trim() !== initial.retentionDays ||
    draft.retention1mDays.trim() !== initial.retention1mDays ||
    draft.maxMb.trim() !== initial.maxMb ||
    draft.writeFlushIntervalSecs.trim() !== initial.writeFlushIntervalSecs ||
    draft.cleanupIntervalSecs.trim() !== initial.cleanupIntervalSecs ||
    draft.cleanupSliceWindowSecs.trim() !== initial.cleanupSliceWindowSecs ||
    draft.cleanupTimeBudgetSecs.trim() !== initial.cleanupTimeBudgetSecs
  );
}

export function validateAndBuildDnsMetricPatch(
  snapshot: DnsMetricConfig,
  draft: DnsMetricDraft,
): PatchBuildResult<Patch<DnsMetricConfig>, DnsMetricDraft> {
  const errors: ValidationErrors<DnsMetricDraft> = {};
  const store = snapshot.store ?? {};

  const retentionDays = parseOptionalInt(draft.retentionDays, { min: 0, max: 3650, required: snapshot.retention_days !== undefined });
  if (!retentionDays.ok) errors.retentionDays = retentionDays.issue;
  const retention1m = parseOptionalInt(draft.retention1mDays, { min: 0, max: 3650, required: snapshot.retention_1m_days !== undefined });
  if (!retention1m.ok) errors.retention1mDays = retention1m.issue;

  const maxMb = parseOptionalInt(draft.maxMb, { min: 0, max: 1_048_576, required: store.max_mb !== undefined });
  if (!maxMb.ok) errors.maxMb = maxMb.issue;
  const flushSecs = parseOptionalInt(draft.writeFlushIntervalSecs, { min: 1, max: 86_400, required: store.write_flush_interval_secs !== undefined });
  if (!flushSecs.ok) errors.writeFlushIntervalSecs = flushSecs.issue;
  const cleanupSecs = parseOptionalInt(draft.cleanupIntervalSecs, { min: 1, max: 604_800, required: store.cleanup_interval_secs !== undefined });
  if (!cleanupSecs.ok) errors.cleanupIntervalSecs = cleanupSecs.issue;
  const sliceSecs = parseOptionalInt(draft.cleanupSliceWindowSecs, { min: 1, max: 604_800, required: store.cleanup_slice_window_secs !== undefined });
  if (!sliceSecs.ok) errors.cleanupSliceWindowSecs = sliceSecs.issue;
  const budgetSecs = parseOptionalInt(draft.cleanupTimeBudgetSecs, { min: 1, max: 3600, required: store.cleanup_time_budget_secs !== undefined });
  if (!budgetSecs.ok) errors.cleanupTimeBudgetSecs = budgetSecs.issue;

  if (Object.keys(errors).length > 0) return { ok: false, errors };

  const storePatch: Patch<MetricStoreConfig> = { backend: draft.backend };
  if (maxMb.ok && maxMb.value !== undefined) storePatch.max_mb = maxMb.value;
  if (flushSecs.ok && flushSecs.value !== undefined) storePatch.write_flush_interval_secs = flushSecs.value;
  if (cleanupSecs.ok && cleanupSecs.value !== undefined) storePatch.cleanup_interval_secs = cleanupSecs.value;
  if (sliceSecs.ok && sliceSecs.value !== undefined) storePatch.cleanup_slice_window_secs = sliceSecs.value;
  if (budgetSecs.ok && budgetSecs.value !== undefined) storePatch.cleanup_time_budget_secs = budgetSecs.value;

  const patch: Patch<DnsMetricConfig> = {
    enabled: draft.enabled,
    store: storePatch,
  };
  if (retentionDays.ok && retentionDays.value !== undefined) patch.retention_days = retentionDays.value;
  if (retention1m.ok && retention1m.value !== undefined) patch.retention_1m_days = retention1m.value;

  return { ok: true, patch };
}

// --- 8. Self Monitor (Memory Diagnostics) ---

interface SelfMonitorDraft {
  enabled: boolean;
  historyEnabled: boolean;
  retentionDays: string;
}

export function selfMonitorDraftFromSnapshot(config: LandscapeSelfMonitorConfig): SelfMonitorDraft {
  return {
    enabled: config.enabled !== false,
    historyEnabled: config.history_enabled !== false,
    retentionDays: toIntString(config.retention_days),
  };
}

export function isSelfMonitorDraftDirty(
  snapshot: LandscapeSelfMonitorConfig,
  draft: SelfMonitorDraft,
): boolean {
  const initial = selfMonitorDraftFromSnapshot(snapshot);
  return (
    draft.enabled !== initial.enabled ||
    draft.historyEnabled !== initial.historyEnabled ||
    draft.retentionDays.trim() !== initial.retentionDays
  );
}

export function validateAndBuildSelfMonitorPatch(
  snapshot: LandscapeSelfMonitorConfig,
  draft: SelfMonitorDraft,
): PatchBuildResult<Patch<LandscapeSelfMonitorConfig>, SelfMonitorDraft> {
  const errors: ValidationErrors<SelfMonitorDraft> = {};
  const retentionDays = parseOptionalInt(draft.retentionDays, {
    min: 0,
    max: 3650,
    required: snapshot.retention_days !== undefined,
  });
  if (!retentionDays.ok) errors.retentionDays = retentionDays.issue;
  if (Object.keys(errors).length > 0) return { ok: false, errors };

  const patch: Patch<LandscapeSelfMonitorConfig> = {
    enabled: draft.enabled,
    history_enabled: draft.historyEnabled,
  };
  if (retentionDays.ok && retentionDays.value !== undefined) patch.retention_days = retentionDays.value;
  return { ok: true, patch };
}

// --- 9. Web Gateway ---

interface GatewayDraft {
  enable: boolean;
  httpPort: string;
  httpsPort: string;
}

export function gatewayDraftFromSnapshot(config: LandscapeGatewayConfig): GatewayDraft {
  return {
    enable: Boolean(config.enable),
    httpPort: toIntString(config.http_port),
    httpsPort: toIntString(config.https_port),
  };
}

export function isGatewayDraftDirty(snapshot: LandscapeGatewayConfig, draft: GatewayDraft): boolean {
  const initial = gatewayDraftFromSnapshot(snapshot);
  return (
    draft.enable !== initial.enable ||
    draft.httpPort.trim() !== initial.httpPort ||
    draft.httpsPort.trim() !== initial.httpsPort
  );
}

export function validateAndBuildGatewayPatch(
  snapshot: LandscapeGatewayConfig,
  draft: GatewayDraft,
): PatchBuildResult<Patch<LandscapeGatewayConfig>, GatewayDraft> {
  const errors: ValidationErrors<GatewayDraft> = {};
  const httpPort = parseOptionalInt(draft.httpPort, {
    min: 0,
    max: 65535,
    required: snapshot.http_port !== undefined,
  });
  if (!httpPort.ok) errors.httpPort = httpPort.issue;

  const httpsPort = parseOptionalInt(draft.httpsPort, {
    min: 0,
    max: 65535,
    required: snapshot.https_port !== undefined,
  });
  if (!httpsPort.ok) errors.httpsPort = httpsPort.issue;

  if (
    httpPort.ok &&
    httpsPort.ok &&
    httpPort.value !== undefined &&
    httpsPort.value !== undefined &&
    httpPort.value > 0 &&
    httpPort.value === httpsPort.value
  ) {
    errors.httpsPort = { code: "portsMustDiffer" };
  }

  if (Object.keys(errors).length > 0) return { ok: false, errors };

  const patch: Patch<LandscapeGatewayConfig> = { enable: draft.enable };
  if (httpPort.ok && httpPort.value !== undefined) patch.http_port = httpPort.value;
  if (httpsPort.ok && httpsPort.value !== undefined) patch.https_port = httpsPort.value;
  return { ok: true, patch };
}
