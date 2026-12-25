import assert from "node:assert/strict";
import { test } from "node:test";
import { withExpectedHash } from "../src/lib/domain/concurrency.ts";
import {
  connectMetricDraftFromSnapshot,
  dnsCacheDraftFromSnapshot,
  dnsMetricDraftFromSnapshot,
  dohDraftFromSnapshot,
  gatewayDraftFromSnapshot,
  isConnectMetricDraftDirty,
  isDnsCacheDraftDirty,
  isDnsMetricDraftDirty,
  isDohDraftDirty,
  isGatewayDraftDirty,
  isLanHostnameDraftDirty,
  isSelfMonitorDraftDirty,
  isTimeDraftDirty,
  isUiDraftDirty,
  lanHostnameDraftFromSnapshot,
  normalizeEpochMs,
  parseNtpServers,
  selfMonitorDraftFromSnapshot,
  timeDraftFromSnapshot,
  timeSyncBadgeTone,
  uiDraftFromSnapshot,
  validateAndBuildConnectMetricPatch,
  validateAndBuildDnsCachePatch,
  validateAndBuildDnsMetricPatch,
  validateAndBuildDohPatch,
  validateAndBuildGatewayPatch,
  validateAndBuildLanHostnamePatch,
  validateAndBuildSelfMonitorPatch,
  validateAndBuildTimePatch,
  validateAndBuildUiPatch,
} from "../src/lib/domain/system-config-forms.ts";

test("normalizeEpochMs handles seconds, milliseconds and absent values cleanly", () => {
  assert.equal(normalizeEpochMs(null), null);
  assert.equal(normalizeEpochMs(undefined), null);
  assert.equal(normalizeEpochMs(0), null);
  assert.equal(normalizeEpochMs(-5), null);
  assert.equal(normalizeEpochMs(Number.NaN), null);
  assert.equal(normalizeEpochMs(1_735_000_000), 1_735_000_000_000);
  assert.equal(normalizeEpochMs(1_735_000_000_123), 1_735_000_000_123);
});

test("timeSyncBadgeTone reflects disabled, error, fallback, syncing and healthy clock states", () => {
  assert.equal(
    timeSyncBadgeTone({ enabled: false, sync_stage: "steady", system_clock_synced: true, last_action: "disabled", last_error: null }),
    "neutral",
  );
  assert.equal(
    timeSyncBadgeTone({ enabled: true, sync_stage: "error", system_clock_synced: false, last_action: "ntp_set_failed", last_error: "timeout" }),
    "danger",
  );
  assert.equal(
    timeSyncBadgeTone({ enabled: true, sync_stage: "steady", system_clock_synced: true, last_action: "periodic_refresh", last_error: "partial failure" }),
    "danger",
  );
  assert.equal(
    timeSyncBadgeTone({ enabled: true, sync_stage: "fallback", system_clock_synced: true, last_action: "fallback_system", last_error: null }),
    "warn",
  );
  assert.equal(
    timeSyncBadgeTone({ enabled: true, sync_stage: "initial", system_clock_synced: false, last_action: "startup", last_error: null }),
    "warn",
  );
  assert.equal(
    timeSyncBadgeTone({ enabled: true, sync_stage: "initial", system_clock_synced: true, last_action: "initial_step", last_error: null }),
    "accent",
  );
  assert.equal(
    timeSyncBadgeTone({ enabled: true, sync_stage: "steady", system_clock_synced: true, last_action: "periodic_refresh", last_error: null }),
    "healthy",
  );
});

test("time form validates NTP servers and integer bounds while preserving unknown fields on write", () => {
  const original = {
    hash: "hash-time-1",
    time: {
      enabled: true,
      servers: ["ntp.aliyun.com", "time.cloudflare.com"],
      sync_interval_secs: 3600,
      timeout_secs: 5,
      step_threshold_ms: 1000,
      samples_per_server: 3,
      future_ntp_mode: "strict",
    },
  };
  const draft = timeDraftFromSnapshot(original.time);
  assert.equal(isTimeDraftDirty(original.time, draft), false);
  assert.deepEqual(parseNtpServers("  ntp.aliyun.com \r\n\n time.cloudflare.com  "), [
    "ntp.aliyun.com",
    "time.cloudflare.com",
  ]);
  // Whitespace-only edits do not mark the card dirty.
  assert.equal(
    isTimeDraftDirty(original.time, { ...draft, serversText: " ntp.aliyun.com \n\n time.cloudflare.com " }),
    false,
  );

  // Enabled with empty servers fails validation.
  const emptyServers = validateAndBuildTimePatch(original.time, { ...draft, serversText: "   \n  " });
  assert.equal(emptyServers.ok, false);
  if (!emptyServers.ok) assert.equal(emptyServers.errors.serversText?.code, "serversRequired");

  // Server containing whitespace fails validation.
  const badServer = validateAndBuildTimePatch(original.time, { ...draft, serversText: "bad host.example" });
  assert.equal(badServer.ok, false);
  if (!badServer.ok) assert.equal(badServer.errors.serversText?.code, "serverInvalid");

  // Non-integer or out-of-range fields fail cleanly.
  const badInts = validateAndBuildTimePatch(original.time, {
    ...draft,
    syncIntervalSecs: "0",
    timeoutSecs: "3.5",
    stepThresholdMs: "-1",
    samplesPerServer: "99",
  });
  assert.equal(badInts.ok, false);
  if (!badInts.ok) {
    assert.equal(badInts.errors.syncIntervalSecs?.code, "outOfRange");
    assert.equal(badInts.errors.timeoutSecs?.code, "invalidInteger");
    assert.equal(badInts.errors.stepThresholdMs?.code, "invalidInteger");
    assert.equal(badInts.errors.samplesPerServer?.code, "outOfRange");
  }

  // Valid edit merges with expected_hash and retains unknown backend keys.
  const edited = { ...draft, serversText: "pool.ntp.org", syncIntervalSecs: "1800" };
  assert.equal(isTimeDraftDirty(original.time, edited), true);
  const built = validateAndBuildTimePatch(original.time, edited);
  assert.equal(built.ok, true);
  if (built.ok) {
    const body = withExpectedHash(original, "time", built.patch);
    assert.equal(body.expected_hash, "hash-time-1");
    assert.deepEqual(body.new_time.servers, ["pool.ntp.org"]);
    assert.equal(body.new_time.sync_interval_secs, 1800);
    assert.equal(body.new_time.future_ntp_mode, "strict");
  }
});

test("UI defaults and LAN hostname forms validate cleanly and preserve untouched theme_style", () => {
  const uiOriginal = {
    hash: "hash-ui-2",
    ui: {
      language: "zh-CN",
      timezone: "Asia/Shanghai",
      theme: "auto",
      theme_style: { preset: "default", radius: "8px" },
    },
  };
  const uiDraft = uiDraftFromSnapshot(uiOriginal.ui);
  assert.equal(isUiDraftDirty(uiOriginal.ui, uiDraft), false);
  const badTz = validateAndBuildUiPatch(uiOriginal.ui, { ...uiDraft, timezone: "Asia / Shanghai" });
  assert.equal(badTz.ok, false);
  if (!badTz.ok) assert.equal(badTz.errors.timezone?.code, "invalidTimezone");

  const validUi = validateAndBuildUiPatch(uiOriginal.ui, { ...uiDraft, language: "en-US", timezone: "UTC" });
  assert.equal(validUi.ok, true);
  if (validUi.ok) {
    const body = withExpectedHash(uiOriginal, "ui", validUi.patch);
    assert.equal(body.expected_hash, "hash-ui-2");
    assert.equal(body.new_ui.language, "en-US");
    assert.equal(body.new_ui.timezone, "UTC");
    assert.deepEqual(body.new_ui.theme_style, { preset: "default", radius: "8px" });
  }

  const lanOriginal = { enable: true, lan_suffix: "home.arpa" };
  const lanDraft = lanHostnameDraftFromSnapshot(lanOriginal);
  assert.equal(isLanHostnameDraftDirty(lanOriginal, lanDraft), false);
  assert.equal(validateAndBuildLanHostnamePatch(lanOriginal, { enable: true, lanSuffix: "" }).ok, false);
  assert.equal(validateAndBuildLanHostnamePatch(lanOriginal, { enable: true, lanSuffix: ".bad" }).ok, false);
  assert.equal(validateAndBuildLanHostnamePatch(lanOriginal, { enable: false, lanSuffix: "" }).ok, true);
  const validLan = validateAndBuildLanHostnamePatch(lanOriginal, { enable: true, lanSuffix: "lab.lan" });
  assert.equal(validLan.ok, true);
  if (validLan.ok) assert.deepEqual(validLan.patch, { enable: true, lan_suffix: "lab.lan" });
});

test("DNS cache and DoH forms validate ports, endpoints and optional unset fields", () => {
  const cacheOrig = { capacity: 4096, ttl: 600, negative_ttl: 60 };
  const cacheDraft = dnsCacheDraftFromSnapshot(cacheOrig);
  assert.equal(isDnsCacheDraftDirty(cacheOrig, cacheDraft), false);
  assert.equal(validateAndBuildDnsCachePatch(cacheOrig, { ...cacheDraft, ttl: "-10" }).ok, false);
  const validCache = validateAndBuildDnsCachePatch(cacheOrig, { ...cacheDraft, ttl: "900" });
  assert.equal(validCache.ok, true);
  if (validCache.ok) assert.deepEqual(validCache.patch, { capacity: 4096, ttl: 900, negative_ttl: 60 });

  const dohOrig = { listen_port: 8443, http_endpoint: "/dns-query" };
  const dohDraft = dohDraftFromSnapshot(dohOrig);
  assert.equal(isDohDraftDirty(dohOrig, dohDraft), false);

  const badDoh = validateAndBuildDohPatch(dohOrig, { listenPort: "70000", httpEndpoint: "dns-query" });
  assert.equal(badDoh.ok, false);
  if (!badDoh.ok) {
    assert.equal(badDoh.errors.listenPort?.code, "outOfRange");
    assert.equal(badDoh.errors.httpEndpoint?.code, "invalidEndpoint");
  }

  // Port 0 is allowed to disable DoH listener.
  const disabledDoh = validateAndBuildDohPatch(dohOrig, { listenPort: "0", httpEndpoint: "/resolve" });
  assert.equal(disabledDoh.ok, true);
  if (disabledDoh.ok) assert.deepEqual(disabledDoh.patch, { listen_port: 0, http_endpoint: "/resolve" });
});

test("connection and DNS metric forms preserve unknown nested store fields and validate retention", () => {
  const connectSnap = {
    hash: "hash-conn-1",
    config: {
      enabled: true,
      store: { backend: "sqlite", max_mb: 256, custom_pragma: "wal" },
      retention_1m_days: 1,
      retention_1h_days: 7,
      retention_1d_days: 30,
      summary_retention_days: 7,
    },
  };
  const connectDraft = connectMetricDraftFromSnapshot(connectSnap.config);
  assert.equal(isConnectMetricDraftDirty(connectSnap.config, connectDraft), false);
  const editedConnect = { ...connectDraft, retention1dDays: "60", backend: "memory" };
  assert.equal(isConnectMetricDraftDirty(connectSnap.config, editedConnect), true);
  const builtConnect = validateAndBuildConnectMetricPatch(connectSnap.config, editedConnect);
  assert.equal(builtConnect.ok, true);
  if (builtConnect.ok) {
    const body = withExpectedHash(connectSnap, "config", builtConnect.patch);
    assert.equal(body.expected_hash, "hash-conn-1");
    assert.equal(body.config.retention_1d_days, 60);
    assert.equal(body.config.store.backend, "memory");
    assert.equal(body.config.store.custom_pragma, "wal");
  }

  const dnsMetricOrig = { enabled: true, store: { backend: "sqlite", max_mb: 128 }, retention_days: 7, retention_1m_days: 1 };
  const dnsMetricDraft = dnsMetricDraftFromSnapshot(dnsMetricOrig);
  assert.equal(isDnsMetricDraftDirty(dnsMetricOrig, dnsMetricDraft), false);
  assert.equal(validateAndBuildDnsMetricPatch(dnsMetricOrig, { ...dnsMetricDraft, retentionDays: "abc" }).ok, false);
  const validDnsMetric = validateAndBuildDnsMetricPatch(dnsMetricOrig, { ...dnsMetricDraft, retentionDays: "14" });
  assert.equal(validDnsMetric.ok, true);
  if (validDnsMetric.ok) assert.equal(validDnsMetric.patch.retention_days, 14);
});

test("optional self-monitor and gateway forms validate retention and distinct HTTP/HTTPS ports", () => {
  const monitorOrig = { enabled: true, history_enabled: true, retention_days: 7 };
  const monitorDraft = selfMonitorDraftFromSnapshot(monitorOrig);
  assert.equal(isSelfMonitorDraftDirty(monitorOrig, monitorDraft), false);
  assert.equal(validateAndBuildSelfMonitorPatch(monitorOrig, { ...monitorDraft, retentionDays: "-1" }).ok, false);
  const validMonitor = validateAndBuildSelfMonitorPatch(monitorOrig, { ...monitorDraft, historyEnabled: false, retentionDays: "14" });
  assert.equal(validMonitor.ok, true);
  if (validMonitor.ok) assert.deepEqual(validMonitor.patch, { enabled: true, history_enabled: false, retention_days: 14 });

  const gwOrig = { enable: true, http_port: 80, https_port: 443 };
  const gwDraft = gatewayDraftFromSnapshot(gwOrig);
  assert.equal(isGatewayDraftDirty(gwOrig, gwDraft), false);

  const samePorts = validateAndBuildGatewayPatch(gwOrig, { enable: true, httpPort: "8443", httpsPort: "8443" });
  assert.equal(samePorts.ok, false);
  if (!samePorts.ok) assert.equal(samePorts.errors.httpsPort?.code, "portsMustDiffer");

  const zeroPorts = validateAndBuildGatewayPatch(gwOrig, { enable: false, httpPort: "0", httpsPort: "0" });
  assert.equal(zeroPorts.ok, true);

  const validGw = validateAndBuildGatewayPatch(gwOrig, { enable: true, httpPort: "8080", httpsPort: "8443" });
  assert.equal(validGw.ok, true);
  if (validGw.ok) assert.deepEqual(validGw.patch, { enable: true, http_port: 8080, https_port: 8443 });
});
