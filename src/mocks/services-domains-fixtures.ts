import { http, HttpResponse } from "msw";
import type {
  ApiDdnsJob, CertAccountConfig, CertConfig, CertTaskProgress, DdnsFamilyRuntime, DdnsJobRuntime,
  DdnsTaskProgress, DnsProviderProfile, GatewayStatus, HttpUpstreamRuleConfig,
} from "@landscape-router/types/api/schemas/index.ts";
import { getMockScenario, getOverviewForCurrentScenario, type MockScenarioId } from "./scenarios";

type Stored<T> = T & { id: string; update_at: number };
type DdnsTask = DdnsTaskProgress & { until: number };
type CertTask = CertTaskProgress & { until: number };

const seconds = () => Math.floor(Date.now() / 1000);
const day = 86_400;

function makeStore(scenario: MockScenarioId) {
  const now = seconds();
  const incident = scenario === "incident";
  const full = scenario === "power" || scenario === "sample" || incident;
  const providers: Stored<DnsProviderProfile>[] = [
    { id: "provider-edge", name: "Edge DNS", ddns_default_ttl: 120, provider_config: { cloudflare: { api_token: "mock-edge-token" } }, update_at: now },
  ];
  const accounts: Stored<CertAccountConfig>[] = [
    {
      id: "account-edge", name: "Edge ACME", email: "admin@example.net", provider_config: "lets_encrypt",
      status: "registered", terms_agreed: true, account_private_key: "mock-account-key", use_staging: false, update_at: now,
    },
  ];
  const jobs: Stored<ApiDdnsJob>[] = [{
    id: "ddns-edge", name: "Edge dual-stack", provider_profile_id: "provider-edge", zone_name: "example.net", enable: true,
    update_at: now, records: [{ name: "vpn" }, { name: "media" }, { name: "files" }, { name: "legacy", enable: false }],
    sources: [{ t: "local_wan", link_id: "wan-fiber-1", family: "ipv4" }, { t: "local_wan", link_id: "wan-fiber-1", family: "ipv6" }],
  }];
  function cert(id: string, name: string, domains: string[], days?: number, gateway = false): Stored<CertConfig> {
    return {
      id, name, domains, expires_at: days == null ? undefined : now + days * day,
      for_gateway: gateway, for_api: id === "cert-local", update_at: now, issued_at: now - 45 * day,
      cert_type: gateway ? {
        t: "acme", account_id: "account-edge", auto_renew: true, renew_before_days: 30,
        challenge_type: { dns: { provider_profile_id: "provider-edge" } },
      } : { t: "generated", validity_days: 365 },
      status: days == null ? "pending" : days < 0 ? "expired" : "valid",
      private_key: days == null ? undefined : "mock-certificate-key",
      certificate: days == null ? undefined : "mock-certificate-pem",
    };
  }
  const certs = [
    cert("cert-edge", "Edge wildcard", ["*.example.net", "example.net", "files.example.net"], incident ? 4 : 53, true),
    cert("cert-local", "Local services", ["*.home.arpa", "router.home.arpa"], 140),
  ];
  if (full) {
    providers.push({ id: "provider-secondary", name: "Secondary DNS", provider_config: { aws: { access_key_id: "mock-access-id", region: "us-east-1", secret_access_key: "mock-access-key" } }, ddns_default_ttl: 180, update_at: now });
    accounts.push({ id: "account-staging", name: "Staging ACME", email: "ops@example.net", provider_config: "lets_encrypt", status: "unregistered", use_staging: true, terms_agreed: true, update_at: now });
    jobs.push({ ...jobs[0]!, id: "ddns-lab", name: "Lab uplink", zone_name: "lab.example.net", enable: false, records: [{ name: "build" }, { name: "mirror" }] });
    certs.push(
      cert("cert-archive", "Archive legacy", ["archive.home.arpa"], -4),
      cert("cert-tunnel", "Tunnel endpoint", ["tunnel.example.net"], 4, true),
      cert("cert-report", "Reporting", ["reports.example.net"], 18, true),
      cert("cert-services", "Build services", ["build.lab.example.net", "logs.lab.example.net"], 46),
      { ...cert("cert-new", "New service order", ["new.example.net"], undefined, true), for_gateway: false },
    );
  }
  const runtimes = new Map<string, DdnsJobRuntime>();
  const ddnsTasks = new Map<string, DdnsTask>();
  const certTasks = new Map<string, CertTask>();
  const accountTasks = new Map<string, { until: number; status: "registered" | "unregistered" }>();
  const rules: HttpUpstreamRuleConfig[] = [
    { id: "proxy-vpn", name: "Remote access", enable: true, domains: ["vpn.example.net"], match_rule: { t: "host" }, upstream: { targets: [{ address: "192.0.2.31", port: 8443 }] } },
    { id: "proxy-media", name: "Media library", enable: true, domains: ["media.example.net"], match_rule: { t: "host" }, upstream: { targets: [{ address: "192.0.2.32", port: 8096 }] } },
  ];
  if (incident) rules.push({
    id: "proxy-uncovered", name: "Archive preview", enable: true, domains: ["preview.archive.example.net"],
    match_rule: { t: "host" }, upstream: { targets: [{ address: "192.0.2.33", port: 8080 }] },
  });
  if (scenario === "onboarding") {
    providers.length = accounts.length = jobs.length = certs.length = rules.length = 0;
  }
  for (const job of jobs) runtimes.set(job.id, publish(job, incident && job.id === "ddns-edge"));
  return { providers, accounts, jobs, certs, incident, runtimes, ddnsTasks, certTasks, accountTasks, rules };
}

type Store = ReturnType<typeof makeStore>;
const scenarios = new Map<MockScenarioId, Store>();
function currentStore() {
  const scenario = getMockScenario();
  const existing = scenarios.get(scenario);
  if (existing) return existing;
  const store = makeStore(scenario);
  scenarios.set(scenario, store);
  return store;
}

function publish(job: Stored<ApiDdnsJob>, failing: boolean): DdnsJobRuntime {
  const now = seconds();
  const configured = (family: "ipv4" | "ipv6") => job.sources.some((source) => source.family === family);
  const failV6 = failing && configured("ipv6");
  const jobEnabled = job.enable !== false;
  return {
    job_id: job.id, status: !jobEnabled ? "idle" : failV6 ? "error" : "success",
    reason: !jobEnabled ? "disabled" : failV6 ? "waiting_wan_pd_prefix" : "published",
    last_update_at: now - 32, next_retry_at: jobEnabled && failV6 ? now + 90 : undefined,
    records: (job.records ?? []).map(({ name, enable }, index) => {
      const address = (family: "ipv4" | "ipv6", fails: boolean): DdnsFamilyRuntime => {
        if (!(jobEnabled && enable !== false)) return { status: "idle", reason: "disabled" };
        if (!configured(family)) return { status: "idle", reason: "not_configured" };
        if (fails) return { status: "error", reason: "waiting_wan_pd_prefix", retryable: true, next_retry_at: now + 90 };
        return {
          status: "success", reason: "published", last_sync_at: now - 32,
          last_published_ips: [family === "ipv4" ? `198.51.100.${42 + index % 100}` : `2001:db8:41::${42 + index % 100}`],
        };
      };
      return { name, ipv4: address("ipv4", false), ipv6: address("ipv6", failV6) };
    }),
  };
}

function settle(store: Store) {
  const now = Date.now();
  for (const [id, task] of store.ddnsTasks) {
    if (task.until > now) continue;
    store.ddnsTasks.delete(id);
    const job = store.jobs.find((item) => item.id === id);
    if (job) store.runtimes.set(id, publish(job, store.incident && id === "ddns-edge"));
  }
  for (const [id, task] of store.certTasks) {
    if (task.until > now) continue;
    store.certTasks.delete(id);
    const cert = store.certs.find((item) => item.id === id);
    if (cert) {
      cert.status = "valid";
      cert.expires_at = seconds() + (cert.cert_type?.t === "generated" ? cert.cert_type.validity_days ?? 365 : 90) * day;
      cert.issued_at = seconds();
      cert.certificate = "mock-issued-pem";
      cert.private_key = "mock-issued-key";
    }
  }
  for (const [id, task] of store.accountTasks) {
    if (task.until > now) continue;
    store.accountTasks.delete(id);
    const account = store.accounts.find((item) => item.id === id);
    if (account) account.status = task.status;
  }
  return store;
}

const response = (data: unknown) => HttpResponse.json({ data });
const error = (status: number, error_id: string) => HttpResponse.json({ error_id }, { status });
const missing = () => error(404, "config.not_found");

function collection<T extends object>(path: string, rows: (store: Store) => Stored<T>[], {
  canDelete, beforeSave,
}: {
  canDelete?: (store: Store, id: string) => boolean;
  beforeSave?: (draft: T, existing?: T) => T;
} = {}) {
  const root = `/api/v1/${path}`;
  return [
    http.get(root, () => response(rows(settle(currentStore())))),
    http.get(`${root}/:id`, ({ params }) => {
      const row = rows(settle(currentStore())).find(({ id }) => id === params.id);
      return row ? response(row) : missing();
    }),
    http.post(root, async ({ request }) => {
      const store = settle(currentStore());
      const draft = await request.json() as T;
      const data = beforeSave ? beforeSave(draft) : draft;
      const added = { ...data, id: crypto.randomUUID(), update_at: Date.now() / 1000 };
      rows(store).push(added);
      return response(added);
    }),
    http.put(`${root}/:id`, async ({ params, request }) => {
      const store = settle(currentStore());
      const draft = await request.json() as Stored<T>;
      const list = rows(store);
      const index = list.findIndex(({ id }) => id === params.id);
      const before = list[index];
      if (!before) return missing();
      if (before.update_at !== draft.update_at) return error(409, "config.conflict");
      const data = beforeSave ? beforeSave(draft, before) : draft;
      const updated = { ...data, id: before.id, update_at: Math.max(Date.now() / 1000, before.update_at + 0.001) };
      list[index] = updated;
      if (path === "dns/ddns") store.runtimes.delete(before.id);
      return response(updated);
    }),
    http.delete(`${root}/:id`, ({ params }) => {
      const store = settle(currentStore());
      const list = rows(store);
      const index = list.findIndex(({ id }) => id === params.id);
      if (canDelete && !canDelete(store, String(params.id))) return error(409, "domains.still_in_use");
      if (index >= 0) list.splice(index, 1);
      return response(null);
    }),
  ];
}

export const servicesDomainsMockHandlers = [
  http.get("/api/v1/services/wan-links", () => response(getOverviewForCurrentScenario().wanLinks.map((link) => ({
    id: link.id, name: link.name, attach_iface_name: link.ifaceName,
  })))),
  http.get("/api/v1/dns/ddns/status", () => {
    const store = settle(currentStore());
    return response(store.jobs.map((job) => {
      const reading = store.runtimes.get(job.id) ?? publish(job, store.incident && job.id === "ddns-edge");
      store.runtimes.set(job.id, reading);
      return store.ddnsTasks.has(job.id) ? { ...reading, status: "syncing", reason: "publishing" } : reading;
    }));
  }),
  http.get("/api/v1/dns/ddns/tasks", () => response([...settle(currentStore()).ddnsTasks.values()])),
  http.post("/api/v1/dns/ddns/:id/sync", ({ params }) => {
    const store = settle(currentStore());
    const job = store.jobs.find(({ id }) => id === params.id);
    if (!job) return missing();
    if (job.enable === false || store.ddnsTasks.has(job.id)) return error(409, "ddns.busy");
    const now = seconds();
    store.ddnsTasks.set(job.id, { job_id: job.id, phase: "publishing", started_at: now, updated_at: now, until: Date.now() + 4200 });
    return response(null);
  }),
  http.post("/api/v1/dns/ddns/:id/cancel", ({ params }) => {
    settle(currentStore()).ddnsTasks.delete(String(params.id));
    return response(null);
  }),
  http.post("/api/v1/dns/provider_profiles/validate", async ({ request }) => {
    const { provider_config } = await request.json() as DnsProviderProfile;
    if (!provider_config || typeof provider_config !== "object") return error(422, "domains.invalid_credentials");
    const fields = Object.values(provider_config).flatMap((values) => Object.values(values));
    return fields.length && fields.every((field) => typeof field === "string" && field.trim() && !field.includes("mock-rejected"))
      ? response({ message: "verified" }) : error(422, "domains.invalid_credentials");
  }),
  http.post("/api/v1/cert/accounts/:id/:action", ({ params }) => {
    const store = settle(currentStore());
    const account = store.accounts.find(({ id }) => id === params.id);
    if (!account) return missing();
    if (params.action === "register" && !account.terms_agreed) return error(422, "account.terms_required");
    if (params.action === "verify") return account.status === "registered" ? response(account) : error(409, "account.unregistered");
    if (params.action !== "register" && params.action !== "deactivate") return missing();
    const registering = params.action === "register";
    account.status = registering ? "registering" : "deactivating";
    store.accountTasks.set(account.id, { until: Date.now() + 1800, status: registering ? "registered" : "unregistered" });
    return response(account);
  }),
  http.get("/api/v1/cert/certs/tasks", () => response([...settle(currentStore()).certTasks.values()])),
  http.get("/api/v1/cert/certs/:id/info", ({ params }) => {
    const cert = settle(currentStore()).certs.find(({ id }) => id === params.id);
    if (!cert || !cert.expires_at) return missing();
    return response({
      subject: `CN=${cert.domains[0] ?? "localhost"}`, issuer: "CN=Vista Demo CA",
      not_before: cert.issued_at, not_after: cert.expires_at, subject_alt_names: cert.domains,
      serial_number: "24:01", fingerprint_sha256: "00:00:24:01", signature_algorithm: "ECDSA",
    });
  }),
  http.post("/api/v1/cert/certs/:id/:action", ({ params }) => {
    const store = settle(currentStore());
    const cert = store.certs.find(({ id }) => id === params.id);
    if (!cert) return missing();
    if (params.action === "cancel") {
      store.certTasks.delete(cert.id);
      cert.status = "cancelled";
    } else if (params.action === "revoke") {
      cert.status = "revoked";
    } else if (params.action === "issue" || params.action === "renew") {
      if (store.certTasks.has(cert.id)) return error(409, "certificate.busy");
      const now = seconds();
      cert.status = "processing";
      store.certTasks.set(cert.id, {
        cert_id: cert.id, phase: "finalizing", started_at: now, updated_at: now, until: Date.now() + 4500,
      });
    } else return missing();
    return response(cert);
  }),
  ...collection("dns/provider_profiles", (store) => store.providers, {
    canDelete: (store, id) => !store.jobs.some((job) => job.provider_profile_id === id)
      && !store.certs.some(({ cert_type }) => cert_type?.t === "acme" && cert_type.challenge_type
        && "dns" in cert_type.challenge_type && cert_type.challenge_type.dns.provider_profile_id === id),
  }),
  ...collection("dns/ddns", (store) => store.jobs),
  ...collection("cert/accounts", (store) => store.accounts, {
    canDelete: (store, id) => !store.certs.some(({ cert_type }) => cert_type?.t === "acme" && cert_type.account_id === id),
  }),
  ...collection<CertConfig>("cert/certs", (store) => store.certs, {
    beforeSave(draft, existing) {
      if (draft.cert_type?.t !== "generated" && !(draft.cert_type?.t === "manual" && draft.certificate && draft.private_key)) return draft;
      const days = draft.cert_type?.t === "generated" ? draft.cert_type.validity_days ?? 365 : 90;
      if (existing?.status === "valid" && existing.cert_type?.t === draft.cert_type?.t
        && JSON.stringify(existing.cert_type) === JSON.stringify(draft.cert_type)
        && JSON.stringify(existing.domains) === JSON.stringify(draft.domains) && existing.certificate === draft.certificate) return draft;
      return {
        ...draft, status: "valid", issued_at: seconds(), expires_at: seconds() + days * day,
        certificate: draft.certificate ?? "mock-issued-pem", private_key: draft.private_key ?? "mock-issued-key",
      };
    },
  }),

  // TODO(wave4-merge): replace with stateful services-gateway-fixtures.ts
  http.get("/api/v1/gateway/status", () => {
    const { rules } = currentStore();
    return response({ supported: true, status: { t: "running" }, http_port: 80, https_port: 443, https_ready: true, rule_count: rules.length } satisfies GatewayStatus);
  }),
  http.get("/api/v1/gateway/rules", () => response(currentStore().rules)),
];
