import assert from "node:assert/strict";
import { test } from "node:test";
import {
  computeRetentionRulerModel,
  computeTimeOffsetScale,
  decomposeCompactDuration,
  formatOffsetRange,
  formatOffsetTick,
  formatSignedOffset,
  formatSyncTimestamp,
  projectRetentionRatio,
  resolveOffsetNeedleTone,
  selectOffsetHalfRangeMs,
} from "../../src/features/system/general/telemetry-models.ts";
import { withExpectedHash } from "../../src/lib/domain/concurrency.ts";
import {
  UPSTREAM_CONFIG_DEFAULTS,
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
  resolveMetricBackend,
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
} from "../../src/lib/domain/system-config-forms.ts";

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

test("time form preserves omitted inherited servers and validates u8 samples and NTP endpoints", () => {
  // Omitted servers on an enabled config allows editing interval without forcing servers: []
  const inherited = { hash: "hash-time-inherited", time: { enabled: true } };
  const inheritedDraft = timeDraftFromSnapshot(inherited.time);
  assert.equal(isTimeDraftDirty(inherited.time, inheritedDraft), false);
  const intervalOnly = validateAndBuildTimePatch(inherited.time, {
    ...inheritedDraft,
    syncIntervalSecs: "1800",
  });
  assert.equal(intervalOnly.ok, true);
  if (intervalOnly.ok) {
    assert.equal("servers" in intervalOnly.patch, false);
    assert.equal(intervalOnly.patch.sync_interval_secs, 1800);
  }

  const original = {
    hash: "hash-time-1",
    time: {
      enabled: true,
      servers: ["ntp.aliyun.com:123", "time.cloudflare.com:123"],
      sync_interval_secs: 3600,
      timeout_secs: 3,
      step_threshold_ms: 500,
      samples_per_server: 3,
      future_ntp_mode: "strict",
    },
  };
  const draft = timeDraftFromSnapshot(original.time);
  assert.equal(isTimeDraftDirty(original.time, draft), false);
  assert.deepEqual(parseNtpServers("  ntp.aliyun.com:123 \r\n\n time.cloudflare.com:123  "), [
    "ntp.aliyun.com:123",
    "time.cloudflare.com:123",
  ]);

  // Enabled with explicitly cleared servers fails validation.
  const emptyServers = validateAndBuildTimePatch(original.time, { ...draft, serversText: "   \n  " });
  assert.equal(emptyServers.ok, false);
  if (!emptyServers.ok) assert.equal(emptyServers.errors.serversText?.code, "serversRequired");

  // Invalid NTP endpoints fail validation; valid host:port & IPv6 pass.
  for (const invalid of ["bad host.example", "host:0", "host:65536", "ntp://host", "[::1"]) {
    const res = validateAndBuildTimePatch(original.time, { ...draft, serversText: invalid });
    assert.equal(res.ok, false, invalid);
    if (!res.ok) assert.equal(res.errors.serversText?.code, "serverInvalid");
  }
  const validEndpoints = validateAndBuildTimePatch(original.time, {
    ...draft,
    serversText: "pool.ntp.org\ntime-1.lan.:124\n[::1]:123",
    samplesPerServer: "255",
  });
  assert.equal(validEndpoints.ok, true);

  // Out-of-range u8 samples (0, 256) and non-integer timing fields fail cleanly.
  const badInts = validateAndBuildTimePatch(original.time, {
    ...draft,
    syncIntervalSecs: "0",
    timeoutSecs: "3.5",
    stepThresholdMs: "-1",
    samplesPerServer: "256",
  });
  assert.equal(badInts.ok, false);
  if (!badInts.ok) {
    assert.equal(badInts.errors.syncIntervalSecs?.code, "minValue");
    assert.equal(badInts.errors.timeoutSecs?.code, "invalidInteger");
    assert.equal(badInts.errors.stepThresholdMs?.code, "invalidInteger");
    assert.equal(badInts.errors.samplesPerServer?.code, "outOfRange");
  }

  // Valid edit merges with expected_hash and retains unknown backend keys.
  const edited = { ...draft, serversText: "pool.ntp.org:123", syncIntervalSecs: "1800" };
  assert.equal(isTimeDraftDirty(original.time, edited), true);
  const built = validateAndBuildTimePatch(original.time, edited);
  assert.equal(built.ok, true);
  if (built.ok) {
    const body = withExpectedHash(original, "time", built.patch);
    assert.equal(body.expected_hash, "hash-time-1");
    assert.deepEqual(body.new_time.servers, ["pool.ntp.org:123"]);
    assert.equal(body.new_time.sync_interval_secs, 1800);
    assert.equal(body.new_time.future_ntp_mode, "strict");
  }
});

test("UI defaults preserve untouched optional fields and LAN hostname defaults to enabled/lan", () => {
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

  // Omitted lan_hostname defaults to enable=true and never emits enable:false on suffix-only edit!
  const omittedLan = {};
  const omittedLanDraft = lanHostnameDraftFromSnapshot(omittedLan);
  assert.equal(omittedLanDraft.enable, UPSTREAM_CONFIG_DEFAULTS.lanHostname.enable);
  assert.equal(omittedLanDraft.enable, true);
  assert.equal(isLanHostnameDraftDirty(omittedLan, omittedLanDraft), false);
  const suffixOnly = validateAndBuildLanHostnamePatch(omittedLan, {
    ...omittedLanDraft,
    lanSuffix: "home.arpa",
  });
  assert.equal(suffixOnly.ok, true);
  if (suffixOnly.ok) {
    assert.deepEqual(suffixOnly.patch, { lan_suffix: "home.arpa" });
    assert.equal("enable" in suffixOnly.patch, false);
  }

  // Upstream allows empty suffix (falls back to "lan"), trims surrounding dots, and rejects reserved zones.
  const lanOriginal = { enable: true, lan_suffix: "home.arpa" };
  assert.equal(validateAndBuildLanHostnamePatch(lanOriginal, { enable: true, lanSuffix: "" }).ok, true);
  assert.equal(validateAndBuildLanHostnamePatch(lanOriginal, { enable: true, lanSuffix: ".Home.ARPA." }).ok, true);
  assert.equal(validateAndBuildLanHostnamePatch(lanOriginal, { enable: true, lanSuffix: "home..arpa" }).ok, false);
  const reserved = validateAndBuildLanHostnamePatch(lanOriginal, { enable: true, lanSuffix: "home.local" });
  assert.equal(reserved.ok, false);
  if (!reserved.ok) assert.equal(reserved.errors.lanSuffix?.code, "reservedSuffix");
});

test("DNS cache and DoH forms align with upstream bounds (port 0 allowed, port 53 reserved)", () => {
  const cacheOrig = { capacity: 4096, ttl: 86_400, negative_ttl: 120 };
  const cacheDraft = dnsCacheDraftFromSnapshot(cacheOrig);
  assert.equal(isDnsCacheDraftDirty(cacheOrig, cacheDraft), false);
  assert.equal(validateAndBuildDnsCachePatch(cacheOrig, { ...cacheDraft, ttl: "-10" }).ok, false);
  const validCache = validateAndBuildDnsCachePatch(cacheOrig, { ...cacheDraft, ttl: "900" });
  assert.equal(validCache.ok, true);
  if (validCache.ok) assert.deepEqual(validCache.patch, { capacity: 4096, ttl: 900, negative_ttl: 120 });

  const dohOrig = { listen_port: 6053, http_endpoint: "/dns-query" };
  const dohDraft = dohDraftFromSnapshot(dohOrig);
  assert.equal(isDohDraftDirty(dohOrig, dohDraft), false);

  const port53 = validateAndBuildDohPatch(dohOrig, { listenPort: "53", httpEndpoint: "/dns-query" });
  assert.equal(port53.ok, false);
  if (!port53.ok) assert.equal(port53.errors.listenPort?.code, "dohPortReserved");

  const badDoh = validateAndBuildDohPatch(dohOrig, { listenPort: "70000", httpEndpoint: "dns-query" });
  assert.equal(badDoh.ok, false);
  if (!badDoh.ok) {
    assert.equal(badDoh.errors.listenPort?.code, "outOfRange");
    assert.equal(badDoh.errors.httpEndpoint?.code, "invalidEndpoint");
  }

  // Port 0 is allowed (requests an OS-assigned ephemeral port).
  const ephemeralDoh = validateAndBuildDohPatch(dohOrig, { listenPort: "0", httpEndpoint: "/resolve" });
  assert.equal(ephemeralDoh.ok, true);
  if (ephemeralDoh.ok) assert.deepEqual(ephemeralDoh.patch, { listen_port: 0, http_endpoint: "/resolve" });
});

test("metric forms preserve omitted store.backend, derive default from capability, and enforce upstream limits", () => {
  assert.equal(resolveMetricBackend(null, true), "sqlite");
  assert.equal(resolveMetricBackend(null, false), "memory");
  assert.equal(resolveMetricBackend(null, null), "sqlite");
  assert.equal(resolveMetricBackend("memory", true), "memory");

  // Omitted store: {} on persistent-capable router must NOT materialize backend: "memory" on retention edit!
  const omittedConnect = { hash: "hash-conn-omitted", config: { store: {} } };
  const omittedDraft = connectMetricDraftFromSnapshot(omittedConnect.config);
  assert.equal(omittedDraft.backend, null);
  assert.equal(isConnectMetricDraftDirty(omittedConnect.config, omittedDraft), false);
  const retentionOnly = validateAndBuildConnectMetricPatch(omittedConnect.config, {
    ...omittedDraft,
    retention1dDays: "45",
  });
  assert.equal(retentionOnly.ok, true);
  if (retentionOnly.ok) {
    assert.equal("store" in retentionOnly.patch, false);
    const body = withExpectedHash(omittedConnect, "config", retentionOnly.patch);
    assert.equal("backend" in body.config.store, false);
    assert.equal(body.config.retention_1d_days, 45);
  }

  // Same guarantee for DNS metrics with store: {}
  const omittedDns = { hash: "hash-dns-omitted", config: { store: {} } };
  const omittedDnsDraft = dnsMetricDraftFromSnapshot(omittedDns.config);
  assert.equal(isDnsMetricDraftDirty(omittedDns.config, omittedDnsDraft), false);
  assert.equal(isDnsMetricDraftDirty(omittedDns.config, { ...omittedDnsDraft, retentionDays: "14" }), true);
  const dnsRetentionOnly = validateAndBuildDnsMetricPatch(omittedDns.config, {
    ...omittedDnsDraft,
    retentionDays: "14",
  });
  assert.equal(dnsRetentionOnly.ok, true);
  if (dnsRetentionOnly.ok) {
    const body = withExpectedHash(omittedDns, "config", dnsRetentionOnly.patch);
    assert.equal("backend" in body.config.store, false);
    assert.equal(body.config.retention_days, 14);
  }

  // Upstream limits: max_mb must be 0 or 16..=1048576; cleanup_time_budget_secs must be 1..=60.
  const invalidLimits = validateAndBuildConnectMetricPatch(omittedConnect.config, {
    ...omittedDraft,
    maxMb: "8",
    cleanupTimeBudgetSecs: "61",
  });
  assert.equal(invalidLimits.ok, false);
  if (!invalidLimits.ok) {
    assert.equal(invalidLimits.errors.maxMb?.code, "invalidDbMaxMb");
    assert.equal(invalidLimits.errors.cleanupTimeBudgetSecs?.code, "outOfRange");
  }
  assert.equal(
    validateAndBuildConnectMetricPatch(omittedConnect.config, {
      ...omittedDraft,
      maxMb: "0",
      cleanupTimeBudgetSecs: "60",
    }).ok,
    true,
  );
  assert.equal(
    validateAndBuildDnsMetricPatch(omittedDns.config, {
      ...omittedDnsDraft,
      maxMb: "15",
      cleanupTimeBudgetSecs: "0",
    }).ok,
    false,
  );

  // Unknown nested store fields survive explicit edits through withExpectedHash.
  const connectSnap = {
    hash: "hash-conn-1",
    config: {
      enabled: true,
      store: { backend: "sqlite", max_mb: 512, custom_pragma: "wal" },
      retention_1d_days: 30,
    },
  };
  const connectDraft = connectMetricDraftFromSnapshot(connectSnap.config);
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
});

test("self-monitor rejects 0 retention and gateway rejects port 0 or collision with omitted 80/443 defaults", () => {
  const monitorOrig = { enabled: true, history_enabled: true, retention_days: 30 };
  const monitorDraft = selfMonitorDraftFromSnapshot(monitorOrig);
  assert.equal(isSelfMonitorDraftDirty(monitorOrig, monitorDraft), false);
  const zeroRetention = validateAndBuildSelfMonitorPatch(monitorOrig, { ...monitorDraft, retentionDays: "0" });
  assert.equal(zeroRetention.ok, false);
  if (!zeroRetention.ok) assert.equal(zeroRetention.errors.retentionDays?.code, "minValue");
  const validMonitor = validateAndBuildSelfMonitorPatch(monitorOrig, {
    ...monitorDraft,
    historyEnabled: false,
    retentionDays: "14",
  });
  assert.equal(validMonitor.ok, true);
  if (validMonitor.ok) assert.deepEqual(validMonitor.patch, { enabled: true, history_enabled: false, retention_days: 14 });

  // Gateway: port 0 rejected on both HTTP and HTTPS
  const omittedGw = {};
  const omittedGwDraft = gatewayDraftFromSnapshot(omittedGw);
  assert.equal(isGatewayDraftDirty(omittedGw, omittedGwDraft), false);
  assert.equal(validateAndBuildGatewayPatch(omittedGw, { ...omittedGwDraft, httpPort: "0" }).ok, false);
  assert.equal(validateAndBuildGatewayPatch(omittedGw, { ...omittedGwDraft, httpsPort: "0" }).ok, false);

  // Gateway: setting http_port=443 collides with omitted default https_port=443!
  const collideDefaultHttps = validateAndBuildGatewayPatch(omittedGw, { ...omittedGwDraft, httpPort: "443" });
  assert.equal(collideDefaultHttps.ok, false);
  if (!collideDefaultHttps.ok) assert.equal(collideDefaultHttps.errors.httpPort?.code, "portsMustDiffer");

  // Gateway: setting https_port=80 collides with omitted default http_port=80!
  const collideDefaultHttp = validateAndBuildGatewayPatch(omittedGw, { ...omittedGwDraft, httpsPort: "80" });
  assert.equal(collideDefaultHttp.ok, false);
  if (!collideDefaultHttp.ok) assert.equal(collideDefaultHttp.errors.httpsPort?.code, "portsMustDiffer");

  // Gateway: explicit distinct ports pass and preserve omitted enable unless changed
  const validGw = validateAndBuildGatewayPatch(omittedGw, { ...omittedGwDraft, httpPort: "8080", httpsPort: "8443" });
  assert.equal(validGw.ok, true);
  if (validGw.ok) assert.deepEqual(validGw.patch, { http_port: 8080, https_port: 8443 });
});

test("TimeOffsetDial scale normalization keeps ±50ms baseline, auto-expands honestly, and handles absent readings", () => {
  // Absent / non-finite readings never fabricate a 0.0ms lock
  for (const missing of [null, undefined, Number.NaN, Number.POSITIVE_INFINITY]) {
    const model = computeTimeOffsetScale(missing);
    assert.equal(model.hasReading, false);
    assert.equal(model.halfRangeMs, 50);
    assert.equal(model.positionPct, 50);
    assert.equal(model.direction, "none");
    assert.equal(model.displayValue, "--");
    assert.equal(model.displayUnit, null);
    assert.equal(resolveOffsetNeedleTone("healthy", model), "neutral");
  }

  // Calm steady-state offset (-2.4ms) stays on ±50ms baseline with typographic minus sign
  const steady = computeTimeOffsetScale(-2.4, 500);
  assert.equal(steady.hasReading, true);
  assert.equal(steady.halfRangeMs, 50);
  assert.equal(steady.expanded, false);
  assert.equal(steady.direction, "behind");
  assert.equal(steady.displayValue, "\u22122.4");
  assert.equal(steady.displayUnit, "ms");
  assert.ok(Math.abs(steady.normalized - -0.048) < 1e-9);
  assert.ok(Math.abs(steady.positionPct - 47.6) < 1e-9);
  assert.deepEqual(steady.majorTicksMs, [-50, -25, 0, 25, 50]);
  assert.equal(steady.exceedsStepThreshold, false);
  assert.equal(resolveOffsetNeedleTone("healthy", steady), "healthy");

  // Near-zero negative (-0.01) formats cleanly as 0.0 without negative zero sign
  assert.deepEqual(formatSignedOffset(-0.01), { value: "0.0", unit: "ms" });
  assert.equal(computeTimeOffsetScale(0).direction, "zero");

  // Large offsets auto-expand cleanly into industrial steps and stay within [0, 100]
  assert.equal(selectOffsetHalfRangeMs(50), 50);
  assert.equal(selectOffsetHalfRangeMs(50.1), 100);
  assert.equal(selectOffsetHalfRangeMs(320), 500);
  assert.equal(selectOffsetHalfRangeMs(1400), 2500);
  assert.equal(selectOffsetHalfRangeMs(24_000), 50_000);

  const drift = computeTimeOffsetScale(640, 500);
  assert.equal(drift.halfRangeMs, 1000);
  assert.equal(drift.expanded, true);
  assert.equal(drift.direction, "ahead");
  assert.equal(drift.exceedsStepThreshold, true);
  assert.equal(drift.displayValue, "+640.0");
  assert.equal(drift.displayUnit, "ms");
  assert.ok(drift.positionPct > 50 && drift.positionPct <= 100);
  assert.equal(resolveOffsetNeedleTone("healthy", drift), "warn");

  // Huge drift (>= 10s) switches unit cleanly to seconds without overflowing
  const huge = computeTimeOffsetScale(-12_500, 500);
  assert.equal(huge.displayValue, "\u221212.50");
  assert.equal(huge.displayUnit, "s");
  assert.equal(huge.halfRangeMs, 20_000);
  assert.ok(huge.positionPct >= 0 && huge.positionPct < 50);

  // Tick and range formatters never emit duplicate units
  assert.equal(formatOffsetTick(0), "0");
  assert.equal(formatOffsetTick(-50), "\u221250");
  assert.equal(formatOffsetTick(2500), "+2.5s");
  assert.equal(formatOffsetRange(50), "±50 ms");
  assert.equal(formatOffsetRange(2500), "±2.5 s");
});

test("RetentionTimeRuler computes honest proportions, tick spacing, and edge-case boundaries", () => {
  // Typical defaults: Connect (1, 7, 30, 30) + DNS (7, 30)
  const standard = computeRetentionRulerModel([
    { id: "connect1m", group: "connect", days: 1, active: true, memoryOnly: false },
    { id: "connect1h", group: "connect", days: 7, active: true, memoryOnly: false },
    { id: "connect1d", group: "connect", days: 30, active: true, memoryOnly: false },
    { id: "connectSummary", group: "connect", days: 30, active: true, memoryOnly: false },
    { id: "dnsLogs", group: "dns", days: 7, active: true, memoryOnly: false },
    { id: "dns1m", group: "dns", days: 30, active: true, memoryOnly: false },
  ]);
  assert.equal(standard.axisMaxDays, 30);
  assert.equal(standard.maxConfiguredDays, 30);
  assert.equal(standard.ticks[0]?.days, 0);
  assert.equal(standard.ticks[standard.ticks.length - 1]?.days, 30);
  assert.deepEqual(standard.ticks.map((tick) => tick.days), [0, 1, 7, 30]);
  assert.equal(standard.lanes[2]?.widthPct, 100);
  assert.ok(standard.lanes[0].widthPct > 0 && standard.lanes[0].widthPct < standard.lanes[1].widthPct);
  assert.ok(standard.lanes[1].widthPct < standard.lanes[2].widthPct);
  // Ticks never collide (>= 18% separation on standard, >= 22% on compact rail)
  for (let i = 1; i < standard.ticks.length; i++) {
    assert.ok(standard.ticks[i].positionPct - standard.ticks[i - 1].positionPct >= 17.9);
  }
  const compactStandard = computeRetentionRulerModel(
    [
      { id: "connect1m", group: "connect", days: 1, active: true, memoryOnly: false },
      { id: "connect1h", group: "connect", days: 7, active: true, memoryOnly: false },
      { id: "connect1d", group: "connect", days: 30, active: true, memoryOnly: false },
    ],
    { minTickGapPct: 20 },
  );
  assert.deepEqual(compactStandard.ticks.map((tick) => tick.days), [0, 1, 7, 30]);
  for (let i = 1; i < compactStandard.ticks.length; i++) {
    assert.ok(compactStandard.ticks[i].positionPct - compactStandard.ticks[i - 1].positionPct >= 19.9);
  }

  // All-zero & invalid/negative inputs never divide by zero or produce NaN
  const zeroModel = computeRetentionRulerModel([
    { id: "a", group: "connect", days: 0, active: true, memoryOnly: false },
    { id: "b", group: "connect", days: -5, active: false, memoryOnly: true },
    { id: "c", group: "dns", days: Number.NaN, active: true, memoryOnly: false },
    { id: "d", group: "dns", days: undefined, active: true, memoryOnly: false },
  ]);
  assert.equal(zeroModel.axisMaxDays, 30);
  assert.equal(zeroModel.maxConfiguredDays, 0);
  for (const lane of zeroModel.lanes) {
    assert.equal(lane.days, 0);
    assert.equal(lane.ratio, 0);
    assert.equal(lane.widthPct, 0);
  }

  // Tiny single retention (1d) clamps axis minimum to 7d so 1d is not exaggerated to 100%
  const tiny = computeRetentionRulerModel([
    { id: "connect1m", group: "connect", days: 1, active: true, memoryOnly: false },
  ]);
  assert.equal(tiny.axisMaxDays, 7);
  assert.ok(tiny.lanes[0].widthPct > 20 && tiny.lanes[0].widthPct < 45);

  // Wide span (1d vs 365d) keeps 1d visible (> 10%) and 365d at 100% with well-spaced ticks
  const wide = computeRetentionRulerModel([
    { id: "connect1m", group: "connect", days: 1, active: true, memoryOnly: false },
    { id: "connectSummary", group: "connect", days: 365, active: true, memoryOnly: false },
  ]);
  assert.equal(wide.axisMaxDays, 365);
  assert.ok(wide.lanes[0].widthPct > 10 && wide.lanes[0].widthPct < 20);
  assert.equal(wide.lanes[1].widthPct, 100);
  for (let i = 1; i < wide.ticks.length; i++) {
    assert.ok(wide.ticks[i].positionPct - wide.ticks[i - 1].positionPct >= 15.9);
  }

  // Direct ratio helper boundaries
  assert.equal(projectRetentionRatio(0, 30), 0);
  assert.equal(projectRetentionRatio(30, 0), 0);
  assert.equal(projectRetentionRatio(60, 30), 1);

  // Compact duration & timezone formatting safety
  assert.deepEqual(decomposeCompactDuration(45), { unit: "s", primary: 45 });
  assert.deepEqual(decomposeCompactDuration(3180), { unit: "m", primary: 53 });
  assert.deepEqual(decomposeCompactDuration(3600), { unit: "h", primary: 1 });
  assert.deepEqual(decomposeCompactDuration(5400), { unit: "hm", primary: 1, secondary: 30 });
  assert.deepEqual(decomposeCompactDuration(86_400), { unit: "d", primary: 1 });
  assert.equal(decomposeCompactDuration(-1), null);
  assert.equal(formatSyncTimestamp(null, "en-US"), null);
  assert.equal(formatSyncTimestamp(1_735_000_000_000, "en-US", "UTC"), "00:26:40");
  // Invalid timezone falls back gracefully instead of throwing
  assert.ok(typeof formatSyncTimestamp(1_735_000_000_000, "en-US", "Invalid/Zone") === "string");
});
