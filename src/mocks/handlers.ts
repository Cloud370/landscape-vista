import { http, HttpResponse, delay } from "msw";
import { deviceMockHandlers, mockLanSummary } from "./devices-fixtures";
import { insightsMockHandlers } from "./insights-fixtures";
import { networkDnsMockHandlers } from "./network-dns-fixtures";
import { networkFlowsMockHandlers } from "./network-flows-fixtures";
import { networkGeoMockHandlers } from "./network-geo-fixtures";
import { networkSecurityMockHandlers } from "./network-security-fixtures";
import { networkTopologyMockHandlers } from "./network-topology-fixtures";
import { getMockScenario, getOverviewForCurrentScenario } from "./scenarios";
import { servicesContainersMockHandlers } from "./services-containers-fixtures";
import { servicesDomainsMockHandlers } from "./services-domains-fixtures";
import { servicesGatewayMockHandlers } from "./services-gateway-fixtures";
import { systemConfigMockHandlers } from "./system-config-fixtures";
import { historySrcIpStatsSample, memorySample } from "./telemetry";

export const demoCredentials = { username: "root", password: "root" };

function mockOption(name: string) {
  const { hash, search } = window.location;
  return new URLSearchParams(hash.split("?")[1]).get(name) ?? new URLSearchParams(search).get(name);
}

export function mockVersion() {
  return mockOption("routerVersion") ?? "0.29.2";
}

const bootTime = Math.floor(Date.now() / 1000) - 77 * 3600;

function encode(data: object) {
  return btoa(JSON.stringify(data)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

// Only the demo reads these claims. This token is never accepted by a router.
export function demoToken() {
  const claims = { sub: demoCredentials.username, exp: Math.floor(Date.now() / 1000) + 3600 };
  return `${encode({ typ: "JWT", alg: "mock" })}.${encode(claims)}.vista-demo`;
}

let failures = 0;
let windowStart = 0;
let blockedUntil = 0;

function rateLimited() {
  return HttpResponse.json({ error_id: "auth.too_many_attempts" }, { status: 429 });
}

export const handlers = [
  http.post("/api/auth/login", async ({ request }) => {
    const credentials = await request.json() as { username?: string; password?: string };
    await delay(320);
    const now = Date.now();
    if (blockedUntil > 0) {
      if (blockedUntil > now) return rateLimited();
      blockedUntil = 0;
      failures = 0;
      windowStart = 0;
    }
    if (credentials?.username === demoCredentials.username && credentials.password === demoCredentials.password) {
      failures = 0;
      windowStart = 0;
      return HttpResponse.json({ data: { success: true, token: demoToken() } });
    }
    if (now - windowStart >= 300_000 || failures === 0) {
      windowStart = now;
      failures = 0;
    }
    // Matches Landscape's LoginRateLimiter: the 5th failure arms lockout, and the 6th+ receives 429.
    if (++failures >= 5) {
      blockedUntil = now + 30_000;
    }
    return HttpResponse.json({ error_id: "auth.invalid_credentials" }, { status: 401 });
  }),

  http.get("/api/v1/system/info", () => HttpResponse.json({
    data: {
      landscape_version: mockVersion(),
      host_name: "vista-edge",
      system_name: "Debian GNU/Linux",
      os_version: "13",
      kernel_version: "6.12.48-amd64",
      cpu_arch: "x86_64",
      start_at: bootTime,
    },
  })),

  http.get("/api/v1/system/info/capabilities", () => {
    if (mockOption("mockCaps") === "503") {
      return HttpResponse.json({ error_id: "service.unavailable" }, { status: 503 });
    }
    const data = ["container"];
    if (getMockScenario() !== "onboarding" && mockOption("mockGateway") !== "absent") data.push("gateway");
    if (mockOption("mockPersistent") !== "absent" && mockOption("mockHistory") !== "absent") {
      data.push("metric_persistent");
    }
    if (mockOption("mockMemory") !== "absent") data.push("mem_track");
    return HttpResponse.json({ data });
  }),

  http.post("/api/v1/system/config/edit/auth", async () => {
    await delay(180);
    if (mockOption("mockPassword") === "managed") {
      return HttpResponse.json({ error_id: "auth.password_managed_externally" }, { status: 409 });
    }
    return HttpResponse.json({ data: null });
  }),

  http.get("/api/v1/system/config/export", () => {
    const version = mockVersion();
    // The unknown field keeps this sample from being installed on an actual router.
    const content = `version = ${JSON.stringify(version)}\nvista_demo_backup = true\n`;
    return HttpResponse.json({ data: { version, filename: `landscape_init_v${version}.toml`, content } });
  }),

  http.post("/api/v1/system/config/import", async ({ request }) => {
    const upload_only = new URL(request.url).searchParams.get("upload_only") !== "false";
    const file = (await request.formData()).get("file");
    const text = file instanceof File ? await file.text() : "";
    const version = /^version\s*=\s*"([^"]+)"\s*$/m.exec(text)?.[1];
    if (!version) return HttpResponse.json({ error_id: "init_config.invalid" }, { status: 400 });
    if (version !== mockVersion()) {
      return HttpResponse.json({ error_id: "init_config.version_mismatch" }, { status: 409 });
    }
    return HttpResponse.json({ data: { version, upload_only, filename: upload_only ? null : "landscape_init.toml" } });
  }),

  http.get("/api/v1/self-monitor/memory/modules", () => mockOption("mockMemory") === "missing"
    ? new HttpResponse(null, { status: 404 })
    : HttpResponse.json({ data: memorySample() })),

  http.get("/api/v1/system/config/metric", () => {
    const disabled = mockOption("mockMetrics") === "disabled";
    const backend = mockOption("mockHistory") === "absent" || mockOption("mockPersistent") === "absent"
      ? "memory"
      : "sqlite";
    return HttpResponse.json({
      data: {
        connect: {
          enabled: !disabled,
          store: { backend },
          summary_retention_days: 7,
          retention_1m_days: 1,
          retention_1h_days: 7,
          retention_1d_days: 30,
        },
        dns: {
          enabled: !disabled,
          store: { backend },
        },
      },
    });
  }),

  http.get("/api/v1/metrics/connections/history/src_ip_stats", async ({ request }) => {
    await delay(90);
    const sp = new URL(request.url).searchParams;
    const num = (key: string) => {
      const raw = sp.get(key);
      if (raw === null || raw === "") return undefined;
      const parsed = Number(raw);
      return Number.isFinite(parsed) ? parsed : undefined;
    };
    const data = historySrcIpStatsSample(getOverviewForCurrentScenario(), {
      startTime: num("start_time"),
      endTime: num("end_time"),
      flowId: num("flow_id"),
      sortKey: sp.get("sort_key") ?? undefined,
      sortOrder: sp.get("sort_order") ?? undefined,
      limit: num("limit"),
    });
    return HttpResponse.json({ data });
  }),

  ...systemConfigMockHandlers,

  http.get("/api/v1/vista/overview", async () => {
    await delay(120);
    const snapshot = getOverviewForCurrentScenario();
    return HttpResponse.json({ data: snapshot.capture ? snapshot : { ...snapshot, lan: mockLanSummary() } });
  }),

  ...deviceMockHandlers,
  ...insightsMockHandlers,
  ...networkFlowsMockHandlers,
  ...networkDnsMockHandlers,
  ...networkGeoMockHandlers,
  ...networkSecurityMockHandlers,
  ...networkTopologyMockHandlers,
  ...servicesContainersMockHandlers,
  ...servicesDomainsMockHandlers,
  ...servicesGatewayMockHandlers,
];
