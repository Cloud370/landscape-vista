import { http, HttpResponse } from "msw";
import type { CertConfig, GatewayStatus, HttpUpstreamRuleConfig } from "@landscape-router/types/api/schemas/index.ts";
import { prepareGatewayRule } from "@/lib/domain/domains";
import { queryClient } from "@/lib/query-client";
import { queryKeys } from "@/lib/query-keys";
import { getMockScenario, subscribeMockScenario, type MockScenarioId } from "./scenarios";

const root = "/api/v1/gateway";
const demoCheck = { interval_secs: 10, timeout_secs: 3, unhealthy_threshold: 3, healthy_threshold: 2 };

function seed(scenario: MockScenarioId): HttpUpstreamRuleConfig[] {
  if (scenario === "onboarding") return [];
  const rules: HttpUpstreamRuleConfig[] = [
    {
      id: "proxy-nas", name: "NAS", enable: true, domains: ["nas.example.net", "files.example.net"], update_at: 1,
      match_rule: {
        t: "host",
        path_groups: [
          {
            prefix: "/api", rewrite_mode: "strip_prefix",
            upstream: {
              targets: [{ address: "192.0.2.20", port: 8443, tls: true }, { address: "192.0.2.21", port: 8443, tls: true }],
              load_balance: "consistent", health_check: demoCheck,
              request_headers: [{ name: "X-Demo-Route", value: "demo-nas-api" }],
            },
          },
          { prefix: "/ws", upstream: { targets: [{ address: "192.0.2.22", port: 9000 }], load_balance: "random" } },
          { prefix: "/static", upstream: { targets: [{ address: "2001:db8::23", port: 8080 }] } },
        ],
      },
      upstream: {
        targets: [
          { address: "192.0.2.10", port: 5001, tls: true, weight: 3 },
          { address: "192.0.2.11", port: 5001, tls: true, weight: 1, skip_cert_verify: true },
        ],
        health_check: demoCheck,
        request_headers: [{ name: "X-Demo-Service", value: "demo-nas" }],
      },
    },
    {
      id: "proxy-git", name: "Git", enable: true, domains: ["git.example.net"], update_at: 1,
      match_rule: { t: "sni_proxy" }, upstream: { targets: [{ address: "192.0.2.30", port: 443 }], client_ip_headers: "none" },
    },
    {
      id: "proxy-media", name: "Media", enable: false, domains: ["media.example.org"], update_at: 1,
      match_rule: { t: "host" }, upstream: { targets: [{ address: "192.0.2.40", port: 8096 }] },
    },
    {
      id: "proxy-archive", name: "Archive", enable: true, update_at: 1,
      match_rule: { t: "legacy_path_prefix", prefix: "/archive" }, upstream: { targets: [{ address: "192.0.2.50", port: 8080 }] },
    },
  ];
  if (scenario === "power" || scenario === "sample") {
    const extras = ["photos", "metrics", "notes", "docs", "office", "status", "sync", "feeds"];
    extras.forEach((name, index) => rules.push({
      id: `proxy-${name}`, name, enable: index !== 5, domains: [`${name}.apps.example.net`], update_at: 1,
      match_rule: { t: "host" }, upstream: {
        targets: [{ address: `198.51.100.${index + 10}`, port: 8000 + index }],
        health_check: index % 2 === 0 ? demoCheck : null,
      },
    }));
  }
  return rules;
}

interface ScenarioStore {
  rules: HttpUpstreamRuleConfig[];
  status: GatewayStatus;
  certificates: CertConfig[];
}

const stores = new Map<MockScenarioId, ScenarioStore>();

function currentStore() {
  const scenario = getMockScenario();
  const existing = stores.get(scenario);
  if (existing) return existing;
  const rules = seed(scenario);
  const expires_at = Math.floor(Date.now() / 1000) + 62.5 * 86400;
  const store: ScenarioStore = {
    rules,
    status: {
      supported: scenario !== "onboarding", status: { t: scenario === "onboarding" ? "disabled" : "running" },
      http_port: 80, https_port: 443, https_ready: scenario !== "incident" && scenario !== "onboarding",
      rule_count: rules.length,
      last_error: scenario === "incident" ? "The HTTPS listener could not bind to port 443. The port is already in use." : null,
    },
    certificates: scenario === "onboarding" ? [] : [
      { id: "cert-demo-edge", name: "Example edge certificate", domains: ["*.example.net", "*.apps.example.net"], for_gateway: true, status: "valid", expires_at },
      { id: "cert-demo-admin", name: "Example API certificate", domains: ["media.example.org"], for_api: true, status: "valid", expires_at },
    ],
  };
  stores.set(scenario, store);
  return store;
}

subscribeMockScenario((scenario) => {
  if (scenario === "onboarding") void queryClient.cancelQueries({ queryKey: queryKeys.gateway.all });
  void queryClient.invalidateQueries({ queryKey: queryKeys.system.capabilities });
  void queryClient.invalidateQueries({ queryKey: queryKeys.gateway.all, refetchType: scenario === "onboarding" ? "none" : "active" });
});

const data = (value: unknown) => HttpResponse.json({ data: value });
const error = (status: number, error_id: string) => HttpResponse.json({ error_id }, { status });
const unsupported = () => error(501, "gateway.unsupported_target");
const missing = () => error(404, "gateway.rule_not_found");

function normalizeDomain(domain: string) {
  return domain.trim().toLowerCase().replace(/\.+$/, "");
}

function overlaps(a: string, b: string) {
  return a === b || (a.startsWith("*.") && b.endsWith(a.slice(1))) || (b.startsWith("*.") && a.endsWith(b.slice(1)));
}

async function writeRule(request: Request, id?: string) {
  const store = currentStore();
  if (!store.status.supported) return unsupported();
  const candidate = await request.json() as HttpUpstreamRuleConfig;
  const original = id ? store.rules.find((rule) => rule.id === id) : null;
  if (id && !original) return missing();
  if (original && candidate.update_at !== original.update_at) return error(409, "config.conflict");

  const prepared = original ? prepareGatewayRule(original, candidate) : prepareGatewayRule(null, candidate);
  if (prepared.kind === "validation") return error(400, "gateway.invalid_rule");

  const candidateDomains = (prepared.data.domains ?? []).map(normalizeDomain);
  if (store.rules.some((rule) => rule.id !== id && rule.match_rule.t !== "legacy_path_prefix"
    && rule.domains?.map(normalizeDomain).some((domain) => candidateDomains.some((host) => overlaps(domain, host))))) {
    return error(409, "gateway.host_conflict");
  }

  const now = Date.now() / 1000;
  const saved = {
    ...prepared.data, id: id ?? crypto.randomUUID(),
    update_at: Math.max(now, (original?.update_at ?? 0) + 0.001),
  };
  store.rules = original ? store.rules.map((rule) => rule.id === id ? saved : rule) : [...store.rules, saved];
  return data(saved);
}

// TODO(wave4-merge): replace with stateful services-domains-fixtures.ts
const domainFallbackHandlers = [
  http.get("/api/v1/dns/provider_profiles", () => data([])),
  http.get("/api/v1/dns/ddns", () => data([])),
  http.get("/api/v1/dns/ddns/status", () => data([])),
  http.get("/api/v1/dns/ddns/tasks", () => data([])),
  http.get("/api/v1/cert/accounts", () => data([])),
  http.get("/api/v1/cert/certs", () => data(currentStore().certificates)),
  http.get("/api/v1/cert/certs/tasks", () => data([])),
];

export const servicesGatewayMockHandlers = [
  http.get(`${root}/status`, () => {
    const { status, rules } = currentStore();
    return data({ ...status, rule_count: rules.length });
  }),
  http.get(`${root}/rules`, () => {
    const store = currentStore();
    return store.status.supported ? data(store.rules) : unsupported();
  }),
  http.get(`${root}/rules/:id`, ({ params }) => {
    const store = currentStore();
    if (!store.status.supported) return unsupported();
    const rule = store.rules.find((item) => item.id === params.id);
    return rule ? data(rule) : missing();
  }),
  http.post(`${root}/rules`, ({ request }) => writeRule(request)),
  http.put(`${root}/rules/:id`, ({ request, params }) => writeRule(request, String(params.id))),
  http.delete(`${root}/rules/:id`, ({ params }) => {
    const store = currentStore();
    if (!store.status.supported) return unsupported();
    if (!store.rules.some((rule) => rule.id === params.id)) return missing();
    store.rules = store.rules.filter((rule) => rule.id !== params.id);
    return data(null);
  }),
  http.post(`${root}/restart`, () => {
    const store = currentStore();
    if (!store.status.supported) return unsupported();
    store.status = { ...store.status, status: { t: "running" }, https_ready: true, last_error: null };
    return data(null);
  }),
  ...domainFallbackHandlers,
];
