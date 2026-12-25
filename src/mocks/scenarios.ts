import { mapDnsMetrics } from "@/lib/domain/telemetry";
import { lanSample, systemSample, traceSamples } from "./telemetry";
import type { OverviewSnapshot } from "@/lib/domain/overview";

export type MockScenarioId = "onboarding" | "home" | "power" | "incident" | "sample";

const SCENARIO_STORAGE_KEY = "landscape_vista_mock_scenario";

// Only a loopback mock development server can provide a private capture.
let sample: OverviewSnapshot | null = null;
export const scenarios: MockScenarioId[] = ["onboarding", "home", "power", "incident"];


let currentScenario: MockScenarioId = loadInitialScenario();
const listeners = new Set<(id: MockScenarioId) => void>();

export async function loadLocalCapture() {
  if (!__VISTA_HAS_CAPTURE__) return;
  try {
    const response = await fetch("/__vista/capture", { cache: "no-store", credentials: "omit" });
    if (!response.ok) return;
    const { scenarioId, ...snapshot }: OverviewSnapshot & { scenarioId?: string } = await response.json();
    if (scenarioId !== "sample" || !snapshot.capture) return;
    // Older capture files used a fixed 15-minute DNS window and omitted unassigned LAN counters.
    if (snapshot.kpis.dns) snapshot.kpis.dns.windowSeconds ??= 15 * 60;
    const ports = snapshot.lan.ports.filter((port) => Boolean(port.ifaceName));
    const dropped = snapshot.lan.ports.filter((port) => !port.ifaceName);
    const unassignedOnline = snapshot.lan.unassignedOnline ?? dropped.reduce((sum, p) => sum + p.online, 0);
    const unassignedCount = snapshot.lan.unassignedCount ?? dropped.reduce((sum, p) => sum + p.discovered, 0);
    sample = {
      ...snapshot,
      lan: { ...snapshot.lan, ports, unassignedOnline, unassignedCount },
      needsInitialSetup: false,
    };
    scenarios.push("sample");
    currentScenario = loadInitialScenario();
  } catch {
    // The four public scenarios are independent of the optional local file.
  }
}

function loadInitialScenario(): MockScenarioId {
  if (typeof window === "undefined") return "power";
  let saved: string | null = null;
  try {
    saved = window.localStorage.getItem(SCENARIO_STORAGE_KEY);
  } catch {
    // Fall back to default mock scenario when storage is disabled.
  }
  if (sample && new URLSearchParams(window.location.search).get("scenario") === "sample") return "sample";
  return scenarios.find((id) => id === saved) ?? (sample ? "sample" : "power");
}

export function getMockScenario(): MockScenarioId {
  return currentScenario;
}

export function setMockScenario(next: MockScenarioId): void {
  currentScenario = next;
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(SCENARIO_STORAGE_KEY, next);
    } catch {
      // Keep scenario switch in memory when storage is unavailable.
    }
  }
  for (const listener of listeners) {
    listener(next);
  }
}

export function subscribeMockScenario(listener: (id: MockScenarioId) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const SCENARIOS: Record<Exclude<MockScenarioId, "sample">, OverviewSnapshot> = {
  onboarding: {
    needsInitialSetup: true,
    updatedAtIso: "2026-12-25T00:15:00.000Z",
    isStale: false,
    totalDownloadBps: 14_600_000,
    totalUploadBps: 2_800_000,
    primaryLatencyMs: 9,
    kpis: {
      tcpConnections: 94,
      udpConnections: 28,
      dns: mapDnsMetrics({
        total_queries: 3600, total_effective_queries: 3500, cache_hit_count: 1890,
        block_count: 36, filter_count: 64, nxdomain_count: 15, error_count: 0,
        avg_duration_ms: 6, p50_duration_ms: 3, p95_duration_ms: 16, p99_duration_ms: 28,
      }, 15 * 60),
      activeFlowsCount: 1,
      matchedRulesCount: 2,
    },
    lan: lanSample(1, ["enp2s0", 3, 3, 14_600_000, 2_800_000]),
    tracePolicies: traceSamples("onboarding"),
    wanLinks: [
      {
        id: "wan-fiber-1",
        ifaceName: "ppp1",
        session: { kind: "PPPoE", physicalIface: "enp1s0" },
        probeEnabled: true,
        services: {
          session: "running", v4: "running", pd: "running", nat: "running",
          mss: "running", firewall: "running", healthCheck: "running",
          mssValue: 1492,
        },
        name: "Fiber",
        role: "primary",
        media: "fiber",
        state: "online",
        latencyMs: 9,
        packetLossPct: 0,
        downloadBps: 14_600_000,
        uploadBps: 2_800_000,
        ipv4: "203.0.113.8",
        ipv6Prefix: "2001:db8:100::/56",
        sparklineMs: [9, 10, 9, 8, 9, 10, 9, 9, 8, 9],
        lastProbeSecondsAgo: 4,
      },
    ],
    seriesByRange: {
      "15m": {
        all: [
          { timeLabel: "10:00", downloadMbps: 6.2, uploadMbps: 1.4, latencyMs: 9 },
          { timeLabel: "10:03", downloadMbps: 12.8, uploadMbps: 2.1, latencyMs: 10 },
          { timeLabel: "10:06", downloadMbps: 18.4, uploadMbps: 3.0, latencyMs: 9 },
          { timeLabel: "10:09", downloadMbps: 11.2, uploadMbps: 2.2, latencyMs: 8 },
          { timeLabel: "10:12", downloadMbps: 15.1, uploadMbps: 2.6, latencyMs: 9 },
          { timeLabel: "10:15", downloadMbps: 14.6, uploadMbps: 2.8, latencyMs: 9 },
        ],
        byWan: {
          "wan-fiber-1": [
            { timeLabel: "10:00", downloadMbps: 6.2, uploadMbps: 1.4, latencyMs: 9 },
            { timeLabel: "10:03", downloadMbps: 12.8, uploadMbps: 2.1, latencyMs: 10 },
            { timeLabel: "10:06", downloadMbps: 18.4, uploadMbps: 3.0, latencyMs: 9 },
            { timeLabel: "10:09", downloadMbps: 11.2, uploadMbps: 2.2, latencyMs: 8 },
            { timeLabel: "10:12", downloadMbps: 15.1, uploadMbps: 2.6, latencyMs: 9 },
            { timeLabel: "10:15", downloadMbps: 14.6, uploadMbps: 2.8, latencyMs: 9 },
          ],
        },
      },
      "1h": {
        all: [
          { timeLabel: "09:15", downloadMbps: 4.1, uploadMbps: 0.9, latencyMs: 9 },
          { timeLabel: "09:25", downloadMbps: 8.6, uploadMbps: 1.5, latencyMs: 9 },
          { timeLabel: "09:35", downloadMbps: 22.0, uploadMbps: 3.2, latencyMs: 11 },
          { timeLabel: "09:45", downloadMbps: 14.3, uploadMbps: 2.1, latencyMs: 9 },
          { timeLabel: "09:55", downloadMbps: 9.8, uploadMbps: 1.8, latencyMs: 8 },
          { timeLabel: "10:05", downloadMbps: 16.4, uploadMbps: 2.7, latencyMs: 9 },
          { timeLabel: "10:15", downloadMbps: 14.6, uploadMbps: 2.8, latencyMs: 9 },
        ],
        byWan: {
          "wan-fiber-1": [
            { timeLabel: "09:15", downloadMbps: 4.1, uploadMbps: 0.9, latencyMs: 9 },
            { timeLabel: "09:25", downloadMbps: 8.6, uploadMbps: 1.5, latencyMs: 9 },
            { timeLabel: "09:35", downloadMbps: 22.0, uploadMbps: 3.2, latencyMs: 11 },
            { timeLabel: "09:45", downloadMbps: 14.3, uploadMbps: 2.1, latencyMs: 9 },
            { timeLabel: "09:55", downloadMbps: 9.8, uploadMbps: 1.8, latencyMs: 8 },
            { timeLabel: "10:05", downloadMbps: 16.4, uploadMbps: 2.7, latencyMs: 9 },
            { timeLabel: "10:15", downloadMbps: 14.6, uploadMbps: 2.8, latencyMs: 9 },
          ],
        },
      },
      "24h": {
        all: [
          { timeLabel: "08:15", downloadMbps: 1.2, uploadMbps: 0.3, latencyMs: 9 },
          { timeLabel: "08:45", downloadMbps: 5.4, uploadMbps: 1.1, latencyMs: 9 },
          { timeLabel: "09:15", downloadMbps: 9.8, uploadMbps: 1.8, latencyMs: 9 },
          { timeLabel: "09:45", downloadMbps: 18.2, uploadMbps: 2.9, latencyMs: 10 },
          { timeLabel: "10:15", downloadMbps: 14.6, uploadMbps: 2.8, latencyMs: 9 },
        ],
        byWan: {
          "wan-fiber-1": [
            { timeLabel: "08:15", downloadMbps: 1.2, uploadMbps: 0.3, latencyMs: 9 },
            { timeLabel: "08:45", downloadMbps: 5.4, uploadMbps: 1.1, latencyMs: 9 },
            { timeLabel: "09:15", downloadMbps: 9.8, uploadMbps: 1.8, latencyMs: 9 },
            { timeLabel: "09:45", downloadMbps: 18.2, uploadMbps: 2.9, latencyMs: 10 },
            { timeLabel: "10:15", downloadMbps: 14.6, uploadMbps: 2.8, latencyMs: 9 },
          ],
        },
      },
    },
    topDevices: [
      {
        entryId: "obs-macbook",
        deviceId: "dev-macbook",
        name: "MacBook Pro",
        kind: "laptop",
        ip: "192.0.2.12",
        ipv6: "2001:db8:100::12",
        mac: "02:83:e7:29:11:04",
        ifaceName: "enp2s0",
        routeLabel: "Default",
        routeShares: [
          { flowId: 0, routeLabel: "Default", downloadBps: 9_800_000, uploadBps: 1_700_000 },
        ],
        downloadBps: 9_800_000,
        uploadBps: 1_700_000,
        sharePct: 66,
        online: true,
      },
      {
        entryId: "obs-iphone",
        deviceId: null,
        name: "iPhone 16 Pro",
        kind: "phone",
        ip: "192.0.2.18",
        ipv6: null,
        mac: "02:4d:73:88:20:9a",
        ifaceName: "enp2s0",
        routeLabel: "Default",
        routeShares: [
          { flowId: 0, routeLabel: "Default", downloadBps: 3_600_000, uploadBps: 800_000 },
        ],
        downloadBps: 3_600_000,
        uploadBps: 800_000,
        sharePct: 25,
        online: true,
      },
      {
        entryId: "obs-ipad",
        deviceId: null,
        name: "iPad Air",
        kind: "iot",
        ip: "192.0.2.24",
        ipv6: null,
        mac: "02:8d:6c:12:41:0f",
        ifaceName: "enp2s0",
        routeLabel: "Default",
        routeShares: [
          { flowId: 0, routeLabel: "Default", downloadBps: 1_200_000, uploadBps: 300_000 },
        ],
        downloadBps: 1_200_000,
        uploadBps: 300_000,
        sharePct: 9,
        online: true,
      },
    ],
    events: [
      {
        id: "ev-init",
        timeLabel: "10:12",
        level: "healthy",
        titleKey: "events.initialReadyTitle",
        detailKey: "events.initialReadyDetail",
        params: { count: 3 },
      },
      {
        id: "ev-join",
        timeLabel: "10:05",
        level: "info",
        titleKey: "events.newDeviceTitle",
        detailKey: "events.newDeviceDetail",
        params: { device: "iPhone 16 Pro", ip: "192.0.2.18" },
      },
      {
        id: "ev-dhcp",
        timeLabel: "09:58",
        level: "info",
        titleKey: "events.newDeviceTitle",
        detailKey: "events.newDeviceDetail",
        params: { device: "MacBook Pro", ip: "192.0.2.12" },
      },
    ],
    vitals: {
      ...systemSample("ARM Cortex-A53", [[4, 816], [8, 1200]], [0.23, 0.19, 0.16], 37, 2, 1966, 0),
      history: {
        cpuPct: [5, 6, 6, 9, 8, 6, 8, 5, 4, 12, 8, 9, 11, 7, 5, 6],
        memoryPct: [21, 22, 21, 21, 23, 22, 22, 24, 25, 26, 25, 25, 23, 23, 24, 24],
      },
      dnsStatus: "online",
    },
  },

  home: {
    needsInitialSetup: false,
    updatedAtIso: "2026-12-25T00:15:00.000Z",
    isStale: false,
    totalDownloadBps: 92_400_000,
    totalUploadBps: 12_800_000,
    primaryLatencyMs: null,
    kpis: {
      tcpConnections: 612,
      udpConnections: 148,
      dns: mapDnsMetrics({
        total_queries: 17103, total_effective_queries: 16500, cache_hit_count: 11880,
        block_count: 320, filter_count: 280, nxdomain_count: 56, error_count: 3,
        avg_duration_ms: 5, p50_duration_ms: 2, p95_duration_ms: 12, p99_duration_ms: 28,
      }, 15 * 60),
      activeFlowsCount: 2,
      matchedRulesCount: 14,
    },
    lan: lanSample(6, ["enp2s0", 13, 20, 90_100_000, 12_200_000],
      ["enp3s0", 1, 2, 2_300_000, 600_000]),
    tracePolicies: traceSamples("home"),
    wanLinks: [
      {
        id: "wan-fiber-1",
        ifaceName: "ppp1",
        session: { kind: "PPPoE", physicalIface: "enp1s0" },
        probeEnabled: false,
        services: {
          session: "running", v4: "running", pd: "disabled", nat: "running",
          mss: "running", firewall: "running", healthCheck: "disabled",
          mssValue: 1492,
        },
        name: "Fiber",
        role: "primary",
        media: "fiber",
        state: "running",
        latencyMs: null,
        packetLossPct: null,
        downloadBps: 92_400_000,
        uploadBps: 12_800_000,
        ipv4: "203.0.113.8",
        ipv6Prefix: null,
        sparklineMs: [],
        lastProbeSecondsAgo: null,
      },
    ],
    seriesByRange: {
      "15m": {
        all: [
          { timeLabel: "10:00", downloadMbps: 64.0, uploadMbps: 9.2, latencyMs: null },
          { timeLabel: "10:02", downloadMbps: 118.5, uploadMbps: 11.4, latencyMs: null },
          { timeLabel: "10:04", downloadMbps: 82.1, uploadMbps: 10.6, latencyMs: null },
          { timeLabel: "10:06", downloadMbps: 74.8, uploadMbps: 11.0, latencyMs: null },
          { timeLabel: "10:08", downloadMbps: 106.4, uploadMbps: 14.2, latencyMs: null },
          { timeLabel: "10:10", downloadMbps: 98.2, uploadMbps: 12.1, latencyMs: null },
          { timeLabel: "10:12", downloadMbps: 88.6, uploadMbps: 11.9, latencyMs: null },
          { timeLabel: "10:15", downloadMbps: 92.4, uploadMbps: 12.8, latencyMs: null },
        ],
        byWan: {
          "wan-fiber-1": [
            { timeLabel: "10:00", downloadMbps: 64.0, uploadMbps: 9.2, latencyMs: null },
            { timeLabel: "10:02", downloadMbps: 118.5, uploadMbps: 11.4, latencyMs: null },
            { timeLabel: "10:04", downloadMbps: 82.1, uploadMbps: 10.6, latencyMs: null },
            { timeLabel: "10:06", downloadMbps: 74.8, uploadMbps: 11.0, latencyMs: null },
            { timeLabel: "10:08", downloadMbps: 106.4, uploadMbps: 14.2, latencyMs: null },
            { timeLabel: "10:10", downloadMbps: 98.2, uploadMbps: 12.1, latencyMs: null },
            { timeLabel: "10:12", downloadMbps: 88.6, uploadMbps: 11.9, latencyMs: null },
            { timeLabel: "10:15", downloadMbps: 92.4, uploadMbps: 12.8, latencyMs: null },
          ],
        },
      },
      "1h": {
        all: [
          { timeLabel: "09:15", downloadMbps: 42.0, uploadMbps: 6.8, latencyMs: null },
          { timeLabel: "09:25", downloadMbps: 58.4, uploadMbps: 8.1, latencyMs: null },
          { timeLabel: "09:35", downloadMbps: 134.2, uploadMbps: 14.9, latencyMs: null },
          { timeLabel: "09:45", downloadMbps: 76.5, uploadMbps: 10.2, latencyMs: null },
          { timeLabel: "09:55", downloadMbps: 84.1, uploadMbps: 11.4, latencyMs: null },
          { timeLabel: "10:05", downloadMbps: 102.8, uploadMbps: 13.0, latencyMs: null },
          { timeLabel: "10:15", downloadMbps: 92.4, uploadMbps: 12.8, latencyMs: null },
        ],
        byWan: {
          "wan-fiber-1": [
            { timeLabel: "09:15", downloadMbps: 42.0, uploadMbps: 6.8, latencyMs: null },
            { timeLabel: "09:25", downloadMbps: 58.4, uploadMbps: 8.1, latencyMs: null },
            { timeLabel: "09:35", downloadMbps: 134.2, uploadMbps: 14.9, latencyMs: null },
            { timeLabel: "09:45", downloadMbps: 76.5, uploadMbps: 10.2, latencyMs: null },
            { timeLabel: "09:55", downloadMbps: 84.1, uploadMbps: 11.4, latencyMs: null },
            { timeLabel: "10:05", downloadMbps: 102.8, uploadMbps: 13.0, latencyMs: null },
            { timeLabel: "10:15", downloadMbps: 92.4, uploadMbps: 12.8, latencyMs: null },
          ],
        },
      },
      "24h": {
        all: [
          { timeLabel: "12:00", downloadMbps: 54.0, uploadMbps: 8.4, latencyMs: null },
          { timeLabel: "16:00", downloadMbps: 72.6, uploadMbps: 9.8, latencyMs: null },
          { timeLabel: "20:00", downloadMbps: 168.0, uploadMbps: 18.2, latencyMs: null },
          { timeLabel: "00:00", downloadMbps: 34.2, uploadMbps: 16.4, latencyMs: null },
          { timeLabel: "04:00", downloadMbps: 12.4, uploadMbps: 22.1, latencyMs: null },
          { timeLabel: "08:00", downloadMbps: 48.9, uploadMbps: 7.5, latencyMs: null },
          { timeLabel: "10:15", downloadMbps: 92.4, uploadMbps: 12.8, latencyMs: null },
        ],
        byWan: {
          "wan-fiber-1": [
            { timeLabel: "12:00", downloadMbps: 54.0, uploadMbps: 8.4, latencyMs: null },
            { timeLabel: "16:00", downloadMbps: 72.6, uploadMbps: 9.8, latencyMs: null },
            { timeLabel: "20:00", downloadMbps: 168.0, uploadMbps: 18.2, latencyMs: null },
            { timeLabel: "00:00", downloadMbps: 34.2, uploadMbps: 16.4, latencyMs: null },
            { timeLabel: "04:00", downloadMbps: 12.4, uploadMbps: 22.1, latencyMs: null },
            { timeLabel: "08:00", downloadMbps: 48.9, uploadMbps: 7.5, latencyMs: null },
            { timeLabel: "10:15", downloadMbps: 92.4, uploadMbps: 12.8, latencyMs: null },
          ],
        },
      },
    },
    topDevices: [
      {
        entryId: "obs-tv",
        deviceId: "dev-tv",
        name: "Living Room Apple TV",
        kind: "tv",
        ip: "192.0.2.30",
        ipv6: null,
        mac: "02:a6:37:91:55:10",
        ifaceName: "enp2s0",
        routeLabel: "HK Stream",
        routeShares: [
          { flowId: 102, routeLabel: "HK Stream", downloadBps: 38_400_000, uploadBps: 1_400_000 },
          { flowId: 0, routeLabel: "Direct", downloadBps: 3_800_000, uploadBps: 400_000 },
        ],
        downloadBps: 42_200_000,
        uploadBps: 1_800_000,
        sharePct: 45,
        online: true,
      },
      {
        entryId: "obs-mac",
        deviceId: "dev-mac",
        name: "MacBook Pro",
        kind: "laptop",
        ip: "192.0.2.12",
        ipv6: null,
        mac: "02:83:e7:29:11:04",
        ifaceName: "enp2s0",
        routeLabel: "Direct",
        routeShares: [
          { flowId: 0, routeLabel: "Direct", downloadBps: 18_200_000, uploadBps: 3_800_000 },
          { flowId: 102, routeLabel: "HK Stream", downloadBps: 6_400_000, uploadBps: 1_400_000 },
        ],
        downloadBps: 24_600_000,
        uploadBps: 5_200_000,
        sharePct: 28,
        online: true,
      },
      {
        entryId: "obs-nas",
        deviceId: "dev-nas",
        name: "Home NAS",
        kind: "nas",
        ip: "192.0.2.2",
        ipv6: null,
        mac: "02:11:32:aa:90:12",
        ifaceName: "enp2s0",
        routeLabel: "Direct",
        routeShares: [
          { flowId: 0, routeLabel: "Direct", downloadBps: 12_400_000, uploadBps: 3_600_000 },
        ],
        downloadBps: 12_400_000,
        uploadBps: 3_600_000,
        sharePct: 15,
        online: true,
      },
      {
        entryId: "obs-iphone",
        deviceId: "dev-iphone",
        name: "iPhone 16 Pro",
        kind: "phone",
        ip: "192.0.2.18",
        ipv6: null,
        mac: "02:4d:73:88:20:9a",
        ifaceName: "enp2s0",
        routeLabel: "Direct",
        routeShares: [
          { flowId: 0, routeLabel: "Direct", downloadBps: 5_600_000, uploadBps: 1_000_000 },
          { flowId: 102, routeLabel: "HK Stream", downloadBps: 2_800_000, uploadBps: 400_000 },
        ],
        downloadBps: 8_400_000,
        uploadBps: 1_400_000,
        sharePct: 8,
        online: true,
      },
      {
        entryId: "obs-hub",
        deviceId: "dev-hub",
        name: "HomePod Hub",
        kind: "iot",
        ip: "192.0.2.54",
        ipv6: null,
        mac: "02:07:0b:19:e0:2c",
        ifaceName: "enp2s0",
        routeLabel: "Direct",
        routeShares: [
          { flowId: 0, routeLabel: "Direct", downloadBps: 4_800_000, uploadBps: 800_000 },
        ],
        downloadBps: 4_800_000,
        uploadBps: 800_000,
        sharePct: 4,
        online: true,
      },
    ],
    events: [
      {
        id: "ev-home-1",
        timeLabel: "10:08",
        level: "info",
        titleKey: "events.newDeviceTitle",
        detailKey: "events.newDeviceDetail",
        params: { device: "iPad Air", ip: "192.0.2.44" },
      },
      {
        id: "ev-home-2",
        timeLabel: "09:42",
        level: "healthy",
        titleKey: "events.wanRestoredTitle",
        detailKey: "events.wanRestoredDetail",
        params: { link: "Fiber", minutes: 1 },
      },
      {
        id: "ev-home-3",
        timeLabel: "09:15",
        level: "info",
        titleKey: "events.geoSyncedTitle",
        detailKey: "events.geoSyncedDetail",
        params: { rules: 14 },
      },
      {
        id: "ev-home-4",
        timeLabel: "08:30",
        level: "healthy",
        titleKey: "events.dnsCacheWarmedTitle",
        detailKey: "events.dnsCacheWarmedDetail",
        params: { hit: 72 },
      },
    ],
    vitals: {
      ...systemSample("Intel N100", [
        [8, 1400], [12, 2400], [16, 2800], [8, 1700],
      ], [0.42, 0.36, 0.29], 41, 146, 2785, 16),
      history: {
        cpuPct: [7, 11, 14, 12, 9, 11, 10, 21, 18, 12, 9, 8, 13, 15, 11, 11],
        memoryPct: [30, 30, 32, 32, 31, 32, 34, 35, 33, 34, 33, 35, 36, 35, 35, 34],
      },
      dnsStatus: "online",
    },
  },

  power: {
    needsInitialSetup: false,
    updatedAtIso: "2026-12-25T00:15:00.000Z",
    isStale: false,
    totalDownloadBps: 128_400_000,
    totalUploadBps: 18_600_000,
    primaryLatencyMs: 8,
    kpis: {
      tcpConnections: 1428,
      udpConnections: 312,
      dns: mapDnsMetrics({
        total_queries: 37805, total_effective_queries: 37000, cache_hit_count: 25160,
        block_count: 186, filter_count: 614, nxdomain_count: 123, error_count: 5,
        avg_duration_ms: 4, p50_duration_ms: 2, p95_duration_ms: 11, p99_duration_ms: 32,
      }, 15 * 60),
      activeFlowsCount: 4,
      matchedRulesCount: 38,
    },
    lan: lanSample(14, ["enp2s0", 54, 68, 125_000_000, 17_400_000],
      ["enp3s0", 1, 1, 2_900_000, 900_000],
      ["ens20", 1, 1, 500_000, 300_000, "disabled"]),
    tracePolicies: traceSamples("power"),
    wanLinks: [
      {
        id: "wan-fiber-1",
        ifaceName: "ppp1",
        session: { kind: "PPPoE", physicalIface: "enp1s0" },
        probeEnabled: true,
        services: {
          session: "running", v4: "running", pd: "running", nat: "running",
          mss: "running", firewall: "running", healthCheck: "running",
          mssValue: 1492,
        },
        name: "Fiber",
        role: "primary",
        media: "fiber",
        state: "online",
        latencyMs: 8,
        packetLossPct: 0,
        downloadBps: 124_200_000,
        uploadBps: 17_800_000,
        ipv4: "203.0.113.8",
        ipv6Prefix: "2001:db8:100::/56",
        sparklineMs: [8, 9, 8, 7, 8, 10, 9, 8, 8, 8],
        lastProbeSecondsAgo: 2,
      },
      {
        id: "wan-5g-2",
        ifaceName: "enp5s0",
        session: { kind: "Ethernet", physicalIface: "enp5s0" },
        probeEnabled: true,
        services: {
          session: "running", v4: "running", pd: "disabled", nat: "running",
          mss: "running", firewall: "running", healthCheck: "running",
          mssValue: 1500,
        },
        name: "5G Backup",
        role: "backup",
        media: "cellular",
        state: "online",
        latencyMs: 32,
        packetLossPct: 0,
        downloadBps: 4_200_000,
        uploadBps: 800_000,
        ipv4: "198.51.100.9",
        ipv6Prefix: null,
        sparklineMs: [34, 31, 33, 35, 32, 30, 33, 32, 31, 32],
        lastProbeSecondsAgo: 5,
      },
    ],
    seriesByRange: {
      "15m": {
        all: [
          { timeLabel: "10:00", downloadMbps: 72.0, uploadMbps: 11.2, latencyMs: 8 },
          { timeLabel: "10:02", downloadMbps: 178.4, uploadMbps: 14.8, latencyMs: 9 },
          { timeLabel: "10:04", downloadMbps: 56.2, uploadMbps: 12.1, latencyMs: 8 },
          { timeLabel: "10:06", downloadMbps: 132.0, uploadMbps: 16.4, latencyMs: 8 },
          { timeLabel: "10:08", downloadMbps: 68.5, uploadMbps: 15.0, latencyMs: 17 },
          { timeLabel: "10:10", downloadMbps: 146.2, uploadMbps: 17.8, latencyMs: 9 },
          { timeLabel: "10:12", downloadMbps: 91.4, uploadMbps: 15.9, latencyMs: 8 },
          { timeLabel: "10:15", downloadMbps: 128.4, uploadMbps: 18.6, latencyMs: 8 },
        ],
        byWan: {
          "wan-fiber-1": [
            { timeLabel: "10:00", downloadMbps: 68.4, uploadMbps: 10.6, latencyMs: 8 },
            { timeLabel: "10:02", downloadMbps: 173.8, uploadMbps: 14.1, latencyMs: 9 },
            { timeLabel: "10:04", downloadMbps: 52.8, uploadMbps: 11.4, latencyMs: 8 },
            { timeLabel: "10:06", downloadMbps: 127.6, uploadMbps: 15.6, latencyMs: 8 },
            { timeLabel: "10:08", downloadMbps: 64.9, uploadMbps: 14.2, latencyMs: 17 },
            { timeLabel: "10:10", downloadMbps: 141.8, uploadMbps: 17.0, latencyMs: 9 },
            { timeLabel: "10:12", downloadMbps: 87.3, uploadMbps: 15.2, latencyMs: 8 },
            { timeLabel: "10:15", downloadMbps: 124.2, uploadMbps: 17.8, latencyMs: 8 },
          ],
          "wan-5g-2": [
            { timeLabel: "10:00", downloadMbps: 3.6, uploadMbps: 0.6, latencyMs: 34 },
            { timeLabel: "10:02", downloadMbps: 4.6, uploadMbps: 0.7, latencyMs: 31 },
            { timeLabel: "10:04", downloadMbps: 3.4, uploadMbps: 0.7, latencyMs: 33 },
            { timeLabel: "10:06", downloadMbps: 4.4, uploadMbps: 0.8, latencyMs: 35 },
            { timeLabel: "10:08", downloadMbps: 3.6, uploadMbps: 0.8, latencyMs: 32 },
            { timeLabel: "10:10", downloadMbps: 4.4, uploadMbps: 0.8, latencyMs: 30 },
            { timeLabel: "10:12", downloadMbps: 4.1, uploadMbps: 0.7, latencyMs: 33 },
            { timeLabel: "10:15", downloadMbps: 4.2, uploadMbps: 0.8, latencyMs: 32 },
          ],
        },
      },
      "1h": {
        all: [
          { timeLabel: "09:15", downloadMbps: 86.2, uploadMbps: 13.4, latencyMs: 8 },
          { timeLabel: "09:25", downloadMbps: 142.0, uploadMbps: 16.2, latencyMs: 9 },
          { timeLabel: "09:35", downloadMbps: 194.6, uploadMbps: 22.8, latencyMs: 11 },
          { timeLabel: "09:45", downloadMbps: 64.0, uploadMbps: 11.4, latencyMs: 24 },
          { timeLabel: "09:55", downloadMbps: 112.4, uploadMbps: 15.1, latencyMs: 9 },
          { timeLabel: "10:05", downloadMbps: 136.8, uploadMbps: 17.2, latencyMs: 8 },
          { timeLabel: "10:15", downloadMbps: 128.4, uploadMbps: 18.6, latencyMs: 8 },
        ],
        byWan: {
          "wan-fiber-1": [
            { timeLabel: "09:15", downloadMbps: 82.4, uploadMbps: 12.6, latencyMs: 8 },
            { timeLabel: "09:25", downloadMbps: 137.8, uploadMbps: 15.4, latencyMs: 9 },
            { timeLabel: "09:35", downloadMbps: 190.2, uploadMbps: 21.9, latencyMs: 11 },
            { timeLabel: "09:45", downloadMbps: 18.6, uploadMbps: 4.2, latencyMs: 24 },
            { timeLabel: "09:55", downloadMbps: 108.1, uploadMbps: 14.3, latencyMs: 9 },
            { timeLabel: "10:05", downloadMbps: 132.4, uploadMbps: 16.4, latencyMs: 8 },
            { timeLabel: "10:15", downloadMbps: 124.2, uploadMbps: 17.8, latencyMs: 8 },
          ],
          "wan-5g-2": [
            { timeLabel: "09:15", downloadMbps: 3.8, uploadMbps: 0.8, latencyMs: 33 },
            { timeLabel: "09:25", downloadMbps: 4.2, uploadMbps: 0.8, latencyMs: 32 },
            { timeLabel: "09:35", downloadMbps: 4.4, uploadMbps: 0.9, latencyMs: 34 },
            { timeLabel: "09:45", downloadMbps: 45.4, uploadMbps: 7.2, latencyMs: 36 },
            { timeLabel: "09:55", downloadMbps: 4.3, uploadMbps: 0.8, latencyMs: 31 },
            { timeLabel: "10:05", downloadMbps: 4.4, uploadMbps: 0.8, latencyMs: 32 },
            { timeLabel: "10:15", downloadMbps: 4.2, uploadMbps: 0.8, latencyMs: 32 },
          ],
        },
      },
      "24h": {
        all: [
          { timeLabel: "12:00", downloadMbps: 94.2, uploadMbps: 15.4, latencyMs: 8 },
          { timeLabel: "16:00", downloadMbps: 118.6, uploadMbps: 19.2, latencyMs: 9 },
          { timeLabel: "20:00", downloadMbps: 242.0, uploadMbps: 28.4, latencyMs: 10 },
          { timeLabel: "00:00", downloadMbps: 164.8, uploadMbps: 32.1, latencyMs: 9 },
          { timeLabel: "04:00", downloadMbps: 42.6, uploadMbps: 46.8, latencyMs: 8 },
          { timeLabel: "08:00", downloadMbps: 76.4, uploadMbps: 14.2, latencyMs: 8 },
          { timeLabel: "10:15", downloadMbps: 128.4, uploadMbps: 18.6, latencyMs: 8 },
        ],
        byWan: {
          "wan-fiber-1": [
            { timeLabel: "12:00", downloadMbps: 90.4, uploadMbps: 14.6, latencyMs: 8 },
            { timeLabel: "16:00", downloadMbps: 114.2, uploadMbps: 18.4, latencyMs: 9 },
            { timeLabel: "20:00", downloadMbps: 236.4, uploadMbps: 27.4, latencyMs: 10 },
            { timeLabel: "00:00", downloadMbps: 160.2, uploadMbps: 31.2, latencyMs: 9 },
            { timeLabel: "04:00", downloadMbps: 39.2, uploadMbps: 46.0, latencyMs: 8 },
            { timeLabel: "08:00", downloadMbps: 72.4, uploadMbps: 13.4, latencyMs: 8 },
            { timeLabel: "10:15", downloadMbps: 124.2, uploadMbps: 17.8, latencyMs: 8 },
          ],
          "wan-5g-2": [
            { timeLabel: "12:00", downloadMbps: 3.8, uploadMbps: 0.8, latencyMs: 32 },
            { timeLabel: "16:00", downloadMbps: 4.4, uploadMbps: 0.8, latencyMs: 33 },
            { timeLabel: "20:00", downloadMbps: 5.6, uploadMbps: 1.0, latencyMs: 35 },
            { timeLabel: "00:00", downloadMbps: 4.6, uploadMbps: 0.9, latencyMs: 31 },
            { timeLabel: "04:00", downloadMbps: 3.4, uploadMbps: 0.8, latencyMs: 30 },
            { timeLabel: "08:00", downloadMbps: 4.0, uploadMbps: 0.8, latencyMs: 32 },
            { timeLabel: "10:15", downloadMbps: 4.2, uploadMbps: 0.8, latencyMs: 32 },
          ],
        },
      },
    },
    topDevices: [
      {
        entryId: "obs-tv",
        deviceId: "dev-tv",
        name: "Living Room TV",
        kind: "tv",
        ip: "192.0.2.30",
        ipv6: "2001:db8:100::30",
        mac: "02:a6:37:91:55:10",
        ifaceName: "enp2s0",
        routeLabel: "HK Stream",
        routeShares: [
          { flowId: 102, routeLabel: "HK Stream", downloadBps: 48_200_000, uploadBps: 1_400_000 },
          { flowId: 0, routeLabel: "Direct", downloadBps: 4_200_000, uploadBps: 300_000 },
        ],
        downloadBps: 52_400_000,
        uploadBps: 1_700_000,
        sharePct: 37,
        online: true,
      },
      {
        entryId: "obs-mac",
        deviceId: "dev-mac",
        name: "MacBook Pro",
        kind: "laptop",
        ip: "192.0.2.12",
        ipv6: "2001:db8:100::12",
        mac: "02:83:e7:29:11:04",
        ifaceName: "enp2s0",
        routeLabel: "Work",
        routeShares: [
          { flowId: 104, routeLabel: "Work", downloadBps: 22_800_000, uploadBps: 5_600_000 },
          { flowId: 0, routeLabel: "Direct", downloadBps: 11_400_000, uploadBps: 2_200_000 },
        ],
        downloadBps: 34_200_000,
        uploadBps: 7_800_000,
        sharePct: 29,
        online: true,
      },
      {
        entryId: "obs-nas",
        deviceId: "dev-nas",
        name: "Synology NAS",
        kind: "nas",
        ip: "192.0.2.2",
        ipv6: "2001:db8:100::2",
        mac: "02:11:32:aa:90:12",
        ifaceName: "enp2s0",
        routeLabel: "Direct",
        routeShares: [
          { flowId: 0, routeLabel: "Direct", downloadBps: 10_600_000, uploadBps: 4_100_000 },
          { flowId: 104, routeLabel: "Work", downloadBps: 2_600_000, uploadBps: 800_000 },
        ],
        downloadBps: 13_200_000,
        uploadBps: 4_900_000,
        sharePct: 12,
        online: true,
      },
      {
        entryId: "obs-ps5",
        deviceId: "dev-ps5",
        name: "PS5 Pro",
        kind: "console",
        ip: "192.0.2.62",
        ipv6: null,
        mac: "02:9e:29:44:21:08",
        ifaceName: "enp2s0",
        routeLabel: "Gaming JP",
        routeShares: [
          { flowId: 106, routeLabel: "Gaming JP", downloadBps: 10_200_000, uploadBps: 1_500_000 },
          { flowId: 0, routeLabel: "Direct", downloadBps: 1_600_000, uploadBps: 300_000 },
        ],
        downloadBps: 11_800_000,
        uploadBps: 1_800_000,
        sharePct: 9,
        online: true,
      },
      {
        entryId: "obs-iphone",
        deviceId: "dev-iphone",
        name: "iPhone 16 Pro",
        kind: "phone",
        ip: "192.0.2.18",
        ipv6: null,
        mac: "02:4d:73:88:20:9a",
        ifaceName: "enp2s0",
        routeLabel: "Direct",
        routeShares: [
          { flowId: 0, routeLabel: "Direct", downloadBps: 5_200_000, uploadBps: 700_000 },
          { flowId: 102, routeLabel: "HK Stream", downloadBps: 2_400_000, uploadBps: 300_000 },
          { flowId: 104, routeLabel: "Work", downloadBps: 1_000_000, uploadBps: 200_000 },
        ],
        downloadBps: 8_600_000,
        uploadBps: 1_200_000,
        sharePct: 7,
        online: true,
      },
      {
        entryId: "obs-ipad",
        deviceId: "dev-ipad",
        name: "iPad Pro",
        kind: "laptop",
        ip: "192.0.2.24",
        ipv6: null,
        mac: "02:8d:6c:12:41:0f",
        ifaceName: "enp2s0",
        routeLabel: "Work",
        routeShares: [
          { flowId: 104, routeLabel: "Work", downloadBps: 3_200_000, uploadBps: 500_000 },
          { flowId: 0, routeLabel: "Direct", downloadBps: 2_200_000, uploadBps: 300_000 },
        ],
        downloadBps: 5_400_000,
        uploadBps: 800_000,
        sharePct: 4,
        online: true,
      },
      {
        entryId: "obs-atv-studio",
        deviceId: null,
        name: "Studio Apple TV",
        kind: "tv",
        ip: "192.0.2.38",
        ipv6: null,
        mac: "02:41:8b:30:92:1c",
        ifaceName: "enp2s0",
        routeLabel: "HK Stream",
        routeShares: [
          { flowId: 102, routeLabel: "HK Stream", downloadBps: 1_600_000, uploadBps: 200_000 },
          { flowId: 0, routeLabel: "Direct", downloadBps: 300_000, uploadBps: 100_000 },
        ],
        downloadBps: 1_900_000,
        uploadBps: 300_000,
        sharePct: 1,
        online: true,
      },
      {
        entryId: "obs-homepod",
        deviceId: null,
        name: "HomePod Hub",
        kind: "iot",
        ip: "192.0.2.54",
        ipv6: null,
        mac: "02:07:0b:19:e0:2c",
        ifaceName: "enp2s0",
        routeLabel: "Direct",
        routeShares: [
          { flowId: 0, routeLabel: "Direct", downloadBps: 900_000, uploadBps: 100_000 },
        ],
        downloadBps: 900_000,
        uploadBps: 100_000,
        sharePct: 1,
        online: true,
      },
    ],
    events: [
      {
        id: "ev-p-1",
        timeLabel: "10:08",
        level: "info",
        titleKey: "events.newDeviceTitle",
        detailKey: "events.newDeviceDetail",
        params: { device: "PS5 Pro", ip: "192.0.2.62" },
      },
      {
        id: "ev-p-2",
        timeLabel: "09:42",
        level: "healthy",
        titleKey: "events.wanRestoredTitle",
        detailKey: "events.wanRestoredDetail",
        params: { link: "Fiber", minutes: 2 },
      },
      {
        id: "ev-p-3",
        timeLabel: "09:40",
        level: "warn",
        titleKey: "events.switchedBackupTitle",
        detailKey: "events.switchedBackupDetail",
        params: { link: "5G Backup" },
      },
      {
        id: "ev-p-4",
        timeLabel: "09:12",
        level: "info",
        titleKey: "events.geoSyncedTitle",
        detailKey: "events.geoSyncedDetail",
        params: { rules: 38 },
      },
    ],
    vitals: {
      ...systemSample("Ryzen 7 5700G", [
        [6, 1800], [11, 2200], [8, 2000], [4, 1600], [46, 4350], [13, 2600], [8, 1800], [6, 1700],
        [17, 3100], [6, 1800], [9, 2200], [24, 3600], [5, 1600], [13, 2800], [10, 2200], [6, 1800],
      ], [0.51, 0.45, 0.37], null, 77 * 24 + 6, 3113, 0, 0),
      history: {
        cpuPct: [8, 10, 18, 12, 8, 11, 15, 11, 9, 12, 23, 16, 10, 13, 9, 12],
        memoryPct: [31, 31, 33, 34, 33, 34, 36, 36, 35, 35, 38, 40, 39, 37, 38, 38],
      },
      dnsStatus: "online",
    },
  },

  incident: {
    needsInitialSetup: false,
    updatedAtIso: "2026-12-25T00:15:00.000Z",
    isStale: false,
    totalDownloadBps: 42_100_000,
    totalUploadBps: 94_800_000,
    primaryLatencyMs: 148,
    kpis: {
      tcpConnections: 2184,
      udpConnections: 496,
      dns: mapDnsMetrics({
        total_queries: 60479, total_effective_queries: 59000, cache_hit_count: 24190,
        block_count: 344, filter_count: 956, nxdomain_count: 807, error_count: 179,
        avg_duration_ms: 84, p50_duration_ms: 38, p95_duration_ms: 216, p99_duration_ms: 389,
      }, 15 * 60),
      activeFlowsCount: 4,
      matchedRulesCount: 38,
    },
    lan: lanSample(12, ["enp2s0", 26, 36, 39_400_000, 93_000_000],
      ["enp3s0", 2, 3, 2_700_000, 1_800_000]),
    tracePolicies: traceSamples("incident"),
    wanLinks: [
      {
        id: "wan-fiber-1",
        ifaceName: "ppp1",
        session: { kind: "PPPoE", physicalIface: "enp1s0" },
        probeEnabled: true,
        services: {
          session: "running", v4: "running", pd: "running", nat: "running",
          mss: "running", firewall: "running", healthCheck: "running",
          mssValue: 1492,
        },
        name: "Fiber",
        role: "primary",
        media: "fiber",
        state: "degraded",
        latencyMs: 148,
        packetLossPct: 4.2,
        downloadBps: 42_100_000,
        uploadBps: 94_800_000,
        ipv4: "203.0.113.8",
        ipv6Prefix: "2001:db8:100::/56",
        sparklineMs: [12, 16, 48, 92, 134, 162, 140, 155, 142, 148],
        lastProbeSecondsAgo: 3,
      },
      {
        id: "wan-5g-2",
        ifaceName: "enp5s0",
        session: { kind: "Ethernet", physicalIface: "enp5s0" },
        probeEnabled: true,
        services: {
          session: "stopped", v4: "stopped", pd: "disabled", nat: "stopped",
          mss: "stopped", firewall: "stopped", healthCheck: "running",
          mssValue: 1500,
        },
        name: "5G Backup",
        role: "backup",
        media: "cellular",
        state: "offline",
        latencyMs: null,
        packetLossPct: 100,
        downloadBps: 0,
        uploadBps: 0,
        ipv4: null,
        ipv6Prefix: null,
        sparklineMs: [32, 35, 88],
        lastProbeSecondsAgo: 18,
      },
    ],
    seriesByRange: {
      "15m": {
        all: [
          { timeLabel: "10:00", downloadMbps: 95.0, uploadMbps: 14.0, latencyMs: 12 },
          { timeLabel: "10:02", downloadMbps: 88.2, uploadMbps: 42.5, latencyMs: 36 },
          { timeLabel: "10:04", downloadMbps: 62.4, uploadMbps: 89.2, latencyMs: 112 },
          { timeLabel: "10:06", downloadMbps: 44.1, uploadMbps: 96.8, latencyMs: 164 },
          { timeLabel: "10:08", downloadMbps: 38.6, uploadMbps: 95.4, latencyMs: 152 },
          { timeLabel: "10:10", downloadMbps: 41.2, uploadMbps: 94.0, latencyMs: 138 },
          { timeLabel: "10:12", downloadMbps: 45.8, uploadMbps: 96.1, latencyMs: 156 },
          { timeLabel: "10:15", downloadMbps: 42.1, uploadMbps: 94.8, latencyMs: 148 },
        ],
        byWan: {
          "wan-fiber-1": [
            { timeLabel: "10:00", downloadMbps: 92.2, uploadMbps: 13.4, latencyMs: 12 },
            { timeLabel: "10:02", downloadMbps: 86.0, uploadMbps: 42.0, latencyMs: 36 },
            { timeLabel: "10:04", downloadMbps: 62.4, uploadMbps: 89.2, latencyMs: 112 },
            { timeLabel: "10:06", downloadMbps: 44.1, uploadMbps: 96.8, latencyMs: 164 },
            { timeLabel: "10:08", downloadMbps: 38.6, uploadMbps: 95.4, latencyMs: 152 },
            { timeLabel: "10:10", downloadMbps: 41.2, uploadMbps: 94.0, latencyMs: 138 },
            { timeLabel: "10:12", downloadMbps: 45.8, uploadMbps: 96.1, latencyMs: 156 },
            { timeLabel: "10:15", downloadMbps: 42.1, uploadMbps: 94.8, latencyMs: 148 },
          ],
          "wan-5g-2": [
            { timeLabel: "10:00", downloadMbps: 2.8, uploadMbps: 0.6, latencyMs: 32 },
            { timeLabel: "10:02", downloadMbps: 2.2, uploadMbps: 0.5, latencyMs: 88 },
            { timeLabel: "10:04", downloadMbps: 0, uploadMbps: 0, latencyMs: null },
            { timeLabel: "10:06", downloadMbps: 0, uploadMbps: 0, latencyMs: null },
            { timeLabel: "10:08", downloadMbps: 0, uploadMbps: 0, latencyMs: null },
            { timeLabel: "10:10", downloadMbps: 0, uploadMbps: 0, latencyMs: null },
            { timeLabel: "10:12", downloadMbps: 0, uploadMbps: 0, latencyMs: null },
            { timeLabel: "10:15", downloadMbps: 0, uploadMbps: 0, latencyMs: null },
          ],
        },
      },
      "1h": {
        all: [
          { timeLabel: "09:15", downloadMbps: 112.0, uploadMbps: 15.2, latencyMs: 9 },
          { timeLabel: "09:25", downloadMbps: 104.6, uploadMbps: 16.0, latencyMs: 10 },
          { timeLabel: "09:35", downloadMbps: 98.4, uploadMbps: 14.8, latencyMs: 10 },
          { timeLabel: "09:45", downloadMbps: 96.1, uploadMbps: 18.2, latencyMs: 12 },
          { timeLabel: "09:55", downloadMbps: 92.8, uploadMbps: 22.4, latencyMs: 18 },
          { timeLabel: "10:05", downloadMbps: 48.2, uploadMbps: 94.1, latencyMs: 154 },
          { timeLabel: "10:15", downloadMbps: 42.1, uploadMbps: 94.8, latencyMs: 148 },
        ],
        byWan: {
          "wan-fiber-1": [
            { timeLabel: "09:15", downloadMbps: 108.4, uploadMbps: 14.5, latencyMs: 9 },
            { timeLabel: "09:25", downloadMbps: 101.2, uploadMbps: 15.3, latencyMs: 10 },
            { timeLabel: "09:35", downloadMbps: 95.1, uploadMbps: 14.1, latencyMs: 10 },
            { timeLabel: "09:45", downloadMbps: 92.9, uploadMbps: 17.5, latencyMs: 12 },
            { timeLabel: "09:55", downloadMbps: 90.0, uploadMbps: 21.8, latencyMs: 18 },
            { timeLabel: "10:05", downloadMbps: 48.2, uploadMbps: 94.1, latencyMs: 154 },
            { timeLabel: "10:15", downloadMbps: 42.1, uploadMbps: 94.8, latencyMs: 148 },
          ],
          "wan-5g-2": [
            { timeLabel: "09:15", downloadMbps: 3.6, uploadMbps: 0.7, latencyMs: 32 },
            { timeLabel: "09:25", downloadMbps: 3.4, uploadMbps: 0.7, latencyMs: 33 },
            { timeLabel: "09:35", downloadMbps: 3.3, uploadMbps: 0.7, latencyMs: 34 },
            { timeLabel: "09:45", downloadMbps: 3.2, uploadMbps: 0.7, latencyMs: 35 },
            { timeLabel: "09:55", downloadMbps: 2.8, uploadMbps: 0.6, latencyMs: 44 },
            { timeLabel: "10:05", downloadMbps: 0, uploadMbps: 0, latencyMs: null },
            { timeLabel: "10:15", downloadMbps: 0, uploadMbps: 0, latencyMs: null },
          ],
        },
      },
      "24h": {
        all: [
          { timeLabel: "12:00", downloadMbps: 88.4, uploadMbps: 14.0, latencyMs: 9 },
          { timeLabel: "16:00", downloadMbps: 122.0, uploadMbps: 18.5, latencyMs: 10 },
          { timeLabel: "20:00", downloadMbps: 186.4, uploadMbps: 22.1, latencyMs: 11 },
          { timeLabel: "00:00", downloadMbps: 74.2, uploadMbps: 34.8, latencyMs: 12 },
          { timeLabel: "04:00", downloadMbps: 32.1, uploadMbps: 41.2, latencyMs: 11 },
          { timeLabel: "08:00", downloadMbps: 96.8, uploadMbps: 16.4, latencyMs: 10 },
          { timeLabel: "10:15", downloadMbps: 42.1, uploadMbps: 94.8, latencyMs: 148 },
        ],
        byWan: {
          "wan-fiber-1": [
            { timeLabel: "12:00", downloadMbps: 84.8, uploadMbps: 13.3, latencyMs: 9 },
            { timeLabel: "16:00", downloadMbps: 118.2, uploadMbps: 17.8, latencyMs: 10 },
            { timeLabel: "20:00", downloadMbps: 182.0, uploadMbps: 21.3, latencyMs: 11 },
            { timeLabel: "00:00", downloadMbps: 71.0, uploadMbps: 34.1, latencyMs: 12 },
            { timeLabel: "04:00", downloadMbps: 29.2, uploadMbps: 40.6, latencyMs: 11 },
            { timeLabel: "08:00", downloadMbps: 93.2, uploadMbps: 15.7, latencyMs: 10 },
            { timeLabel: "10:15", downloadMbps: 42.1, uploadMbps: 94.8, latencyMs: 148 },
          ],
          "wan-5g-2": [
            { timeLabel: "12:00", downloadMbps: 3.6, uploadMbps: 0.7, latencyMs: 32 },
            { timeLabel: "16:00", downloadMbps: 3.8, uploadMbps: 0.7, latencyMs: 33 },
            { timeLabel: "20:00", downloadMbps: 4.4, uploadMbps: 0.8, latencyMs: 34 },
            { timeLabel: "00:00", downloadMbps: 3.2, uploadMbps: 0.7, latencyMs: 31 },
            { timeLabel: "04:00", downloadMbps: 2.9, uploadMbps: 0.6, latencyMs: 31 },
            { timeLabel: "08:00", downloadMbps: 3.6, uploadMbps: 0.7, latencyMs: 32 },
            { timeLabel: "10:15", downloadMbps: 0, uploadMbps: 0, latencyMs: null },
          ],
        },
      },
    },
    topDevices: [
      {
        entryId: "obs-nas",
        deviceId: "dev-nas",
        name: "Synology NAS",
        kind: "nas",
        ip: "192.0.2.2",
        ipv6: "2001:db8:100::2",
        mac: "02:11:32:aa:90:12",
        ifaceName: "enp2s0",
        routeLabel: "Direct",
        routeShares: [
          { flowId: 0, routeLabel: "Direct", downloadBps: 7_800_000, uploadBps: 78_200_000 },
          { flowId: 104, routeLabel: "Work HK", downloadBps: 2_400_000, uploadBps: 8_200_000 },
        ],
        downloadBps: 10_200_000,
        uploadBps: 86_400_000,
        sharePct: 68,
        online: true,
      },
      {
        entryId: "obs-desktop",
        deviceId: "dev-desktop",
        name: "Studio Workstation",
        kind: "desktop",
        ip: "192.0.2.21",
        ipv6: "2001:db8:100::21",
        mac: "02:27:eb:11:4c:20",
        ifaceName: "enp2s0",
        routeLabel: "Work HK",
        routeShares: [
          { flowId: 104, routeLabel: "Work HK", downloadBps: 12_600_000, uploadBps: 3_800_000 },
          { flowId: 0, routeLabel: "Direct", downloadBps: 3_800_000, uploadBps: 1_000_000 },
        ],
        downloadBps: 16_400_000,
        uploadBps: 4_800_000,
        sharePct: 16,
        online: true,
      },
      {
        entryId: "obs-console",
        deviceId: "dev-console",
        name: "PS5 Pro",
        kind: "console",
        ip: "192.0.2.62",
        ipv6: null,
        mac: "02:9e:29:44:21:08",
        ifaceName: "enp2s0",
        routeLabel: "Gaming JP",
        routeShares: [
          { flowId: 106, routeLabel: "Gaming JP", downloadBps: 7_400_000, uploadBps: 1_400_000 },
          { flowId: 0, routeLabel: "Direct", downloadBps: 1_100_000, uploadBps: 200_000 },
        ],
        downloadBps: 8_500_000,
        uploadBps: 1_600_000,
        sharePct: 8,
        online: true,
      },
      {
        entryId: "obs-tv",
        deviceId: "dev-tv",
        name: "Living Room TV",
        kind: "tv",
        ip: "192.0.2.30",
        ipv6: "2001:db8:100::30",
        mac: "02:a6:37:91:55:10",
        ifaceName: "enp2s0",
        routeLabel: "HK Stream",
        routeShares: [
          { flowId: 102, routeLabel: "HK Stream", downloadBps: 4_100_000, uploadBps: 1_000_000 },
          { flowId: 0, routeLabel: "Direct", downloadBps: 700_000, uploadBps: 200_000 },
        ],
        downloadBps: 4_800_000,
        uploadBps: 1_200_000,
        sharePct: 5,
        online: true,
      },
      {
        entryId: "obs-mac",
        deviceId: "dev-mac",
        name: "MacBook Pro",
        kind: "laptop",
        ip: "192.0.2.12",
        ipv6: "2001:db8:100::12",
        mac: "02:83:e7:29:11:04",
        ifaceName: "enp2s0",
        routeLabel: "Work HK",
        routeShares: [
          { flowId: 104, routeLabel: "Work HK", downloadBps: 1_600_000, uploadBps: 600_000 },
          { flowId: 0, routeLabel: "Direct", downloadBps: 600_000, uploadBps: 200_000 },
        ],
        downloadBps: 2_200_000,
        uploadBps: 800_000,
        sharePct: 3,
        online: true,
      },
    ],
    events: [
      {
        id: "ev-inc-1",
        timeLabel: "10:14",
        level: "danger",
        titleKey: "events.backupDownTitle",
        detailKey: "events.backupDownDetail",
        params: { link: "5G Backup", iface: "enp5s0" },
      },
      {
        id: "ev-inc-2",
        timeLabel: "10:11",
        level: "warn",
        titleKey: "events.highLatencyTitle",
        detailKey: "events.highLatencyDetail",
        params: { link: "Fiber", ms: 148, loss: 4.2 },
      },
      {
        id: "ev-inc-3",
        timeLabel: "10:07",
        level: "warn",
        titleKey: "events.deviceUploadSpikeTitle",
        detailKey: "events.deviceUploadSpikeDetail",
        params: { device: "Synology NAS", rate: "86.4 Mbps" },
      },
      {
        id: "ev-inc-4",
        timeLabel: "10:05",
        level: "warn",
        titleKey: "events.dnsTimeoutTitle",
        detailKey: "events.dnsTimeoutDetail",
        params: { count: 7 },
      },
    ],
    vitals: {
      ...systemSample("Intel Core i3-12100", [
        [84, 3980], [82, 3960], [83, 4020], [94, 4280], [84, 4100], [81, 3850], [84, 4090], [80, 3910],
      ], [6.93, 5.78, 3.34], 77, 318, 6226, 512),
      history: {
        cpuPct: [18, 21, 29, 33, 41, 54, 68, 64, 82, 77, 79, 89, 86, 81, 90, 84],
        memoryPct: [46, 45, 44, 46, 49, 50, 52, 57, 61, 61, 62, 68, 71, 70, 75, 76],
      },
      dnsStatus: "degraded",
    },
  },
};

export function getOverviewForCurrentScenario(): OverviewSnapshot {
  if (currentScenario === "sample" && sample) {
    return { ...sample, tracePolicies: SCENARIOS.power.tracePolicies };
  }
  return SCENARIOS[currentScenario === "sample" ? "power" : currentScenario];
}
