import assert from "node:assert/strict";
import { test } from "node:test";
import { buildDomainChains, parsedCertificate } from "../../src/lib/domain/domains.ts";
import { interceptRouter, loadApi } from "../helpers/sdk-test.mjs";

const { apiHttp, api } = await loadApi(() => import("../../src/lib/api/domains.ts"));
const now = 1_700_000_000;
const provider = {
  id: "p", name: "test", provider_config: { cloudflare: { api_token: "private" } }, update_at: 3.25,
};
const job = {
  id: "d", name: "Home", zone_name: "Example.com.", provider_profile_id: "p", update_at: 12,
  records: [{ name: "@" }, { name: "vpn" }, { name: "v6.vpn" }, { name: "*", enable: false }],
  sources: [{ t: "local_wan", link_id: "link", family: "ipv4" }],
};
const account = {
  id: "a", name: "certs", email: "test@example.com", account_private_key: "private", update_at: 5,
  provider_config: { zero_ssl: { eab_kid: "private", eab_hmac_key: "private" } }, status: "registered",
};
const cert = {
  id: "c", name: "order", domains: ["*.EXAMPLE.COM."], cert_type: {
    t: "acme", account_id: "a", challenge_type: { dns: { provider_profile_id: "validation" } }, acme_order_url: "private",
  },
  private_key: "private", certificate: "private", status_message: "private", update_at: 7, for_gateway: true,
  expires_at: now + 2.5 * 86400, status: "valid",
};
const rule = {
  id: "r", name: "proxy", enable: true, domains: ["*.example.com"], update_at: 9,
  match_rule: { t: "host" }, upstream: {
    targets: [{ address: "192.0.2.5", port: 443, tls: true }], request_headers: [{ name: "Authorization", value: "private" }],
  },
};
const readings = {
  providers: [provider, { ...provider, id: "validation", name: "validation" }],
  jobs: [job], statuses: [{
    job_id: "d", status: "success", reason: "published", message: "private",
    records: [{ name: "vpn", ipv4: { last_published_ips: ["192.0.2.1"], last_error: "private" }, ipv6: {} }],
  }],
  ddnsTasks: [{ job_id: "d", phase: "publishing", phase_detail: "private" }],
  accounts: [account], certs: [
    cert, { ...cert, id: "exact", domains: ["VPN.example.com."], expires_at: now },
    { id: "unissued", name: "future", domains: ["unrelated.test"], status: "pending" },
  ],
  certTasks: [{ cert_id: "c", phase: "finalizing", phase_detail: "private" }],
  gateway: {
    status: { supported: true, status: { t: "running" }, http_port: 80, https_port: 443,
      last_error: "private", https_ready: true, rule_count: 2 },
    rules: [rule, { ...rule, id: "sni", enable: false, domains: ["only.test"], match_rule: { t: "sni_proxy" } }],
  },
};

test("relative records, certificate orders and gateway routes join by name without leaking secrets", () => {
  const bundle = buildDomainChains(readings, now * 1000);
  assert.doesNotMatch(JSON.stringify(bundle), /private|api_token|eab_kid|request_headers|account_private_key|acme_order_url/);
  const find = (name) => bundle.chains.find(({ domain }) => name === domain);
  const vpn = find("vpn.example.com");
  assert.equal(vpn.ddns[0].provider.type, "cloudflare");
  assert.equal(vpn.ddns[0].job.status, "success");
  assert.equal(vpn.ddns[0].job.phase, "publishing");
  assert.deepEqual(vpn.ddns[0].ipv4.ips, ["192.0.2.1"]);
  assert.deepEqual(vpn.certificates.map((item) => [item.id, item.daysLeft, item.status]),
    [["c", 2, "valid"], ["exact", 0, "expired"]]);
  assert.equal(vpn.certificates[0].provider.id, "validation");
  assert.equal(vpn.certificates[0].account.status, "registered");
  assert.equal(vpn.certificates[0].phase, "finalizing");
  assert.equal(vpn.rules[0].targets[0].port, 443);
  assert.equal(find("example.com").certificates.length, 0);
  assert.equal(find("example.com").rules.length, 0);
  assert.equal(find("v6.vpn.example.com").certificates.length, 0);
  assert.equal(find("v6.vpn.example.com").rules.length, 1);
  assert.equal(find("*.example.com").ddns[0].enabled, false);
  assert.equal(find("unrelated.test").certificates[0].daysLeft, null);
  assert.equal(find("only.test").rules[0].enabled, false);
});

test("gatewaySummary projects per-path-group upstreams, rewrite modes, and legacy prefixes without leaking headers", () => {
  const pathRule = {
    ...rule,
    id: "r-paths",
    match_rule: {
      t: "host",
      path_groups: [
        {
          prefix: "/api",
          rewrite_mode: "strip_prefix",
          upstream: {
            load_balance: "ip_hash",
            health_check: { interval_secs: 10, timeout_secs: 2, healthy_threshold: 2, unhealthy_threshold: 3 },
            request_headers: [{ name: "X-Api-Key", value: "private-group-secret" }],
            targets: [{ address: "192.0.2.20", port: 8080, tls: false, weight: 3 }],
          },
        },
      ],
    },
  };
  const legacyRule = {
    ...rule,
    id: "r-legacy",
    match_rule: { t: "legacy_path_prefix", prefix: "/old" },
  };
  const bundle = buildDomainChains({
    ...readings,
    gateway: { status: readings.gateway.status, rules: [pathRule, legacyRule] },
  }, now * 1000);
  assert.doesNotMatch(JSON.stringify(bundle), /private-group-secret|X-Api-Key/);
  const projected = bundle.gateway.rules.find((item) => item.id === "r-paths");
  assert.deepEqual(projected.paths, ["/api"]);
  assert.deepEqual(projected.pathGroups, [{
    prefix: "/api",
    rewriteMode: "strip_prefix",
    loadBalance: "ip_hash",
    healthCheck: true,
    targets: [{ address: "192.0.2.20", port: 8080, tls: false, weight: 3, skipCertVerify: false }],
  }]);
  const legacy = bundle.gateway.rules.find((item) => item.id === "r-legacy");
  assert.equal(legacy.legacyPrefix, "/old");
  assert.deepEqual(legacy.pathGroups, []);
});

test("absent references, missing runtime, unavailable gateway and revoked material remain distinct", () => {
  const { chains } = buildDomainChains({
    ...readings, providers: [], accounts: [], statuses: [], gateway: null,
    certs: [{ ...cert, expires_at: now - 3600, status: "revoked" }],
  }, now * 1000);
  const vpn = chains.find(({ domain }) => domain === "vpn.example.com");
  assert.equal(vpn.ddns[0].provider, null);
  assert.equal(vpn.ddns[0].job.status, null);
  assert.equal(vpn.rules, null);
  assert.equal(vpn.certificates[0].status, "revoked");
  assert.equal(vpn.certificates[0].account, null);
  assert.equal(vpn.certificates[0].daysLeft, -1);
  const info = parsedCertificate({ subject_alt_names: ["A.example.", "a.example"], not_after: now + 86400 }, now * 1000);
  assert.deepEqual(info.domains, ["a.example"]);
  assert.equal(info.daysLeft, 1);
});

test("gateway is opt-in, 404/501 degrade without hiding failures or exposing raw edit payloads", async (t) => {
  const data = {
    "dns/provider_profiles": readings.providers, "dns/ddns": readings.jobs, "dns/ddns/status": readings.statuses,
    "dns/ddns/tasks": readings.ddnsTasks, "cert/accounts": readings.accounts, "cert/certs": readings.certs,
    "cert/certs/tasks": readings.certTasks, "gateway/status": readings.gateway.status, "gateway/rules": readings.gateway.rules,
  };
  let status = 0;
  const requests = interceptRouter(t, apiHttp, ({ url }) => {
    if (status && url.includes("/gateway/")) throw { response: { status } };
    return data[url.replace("/api/v1/", "")];
  });
  assert.equal((await api.fetchDomainsAndGatewayBundle()).gateway, null);
  assert.equal(requests.length, 7);
  const fetch = () => api.fetchDomainsAndGatewayBundle(undefined, { includeGateway: true });
  const result = await fetch();
  assert.equal(result.gateway.httpsReady, true);
  assert.doesNotMatch(JSON.stringify(result), /private/);
  for (status of [404, 501]) assert.equal((await fetch()).gateway, null);
  for (status of [401, 500]) await assert.rejects(fetch(), { status });
});

test("editor CRUD keeps original versions, nested fields and secret values solely on the requested edit path", async (t) => {
  const requests = interceptRouter(t, apiHttp, ({ body }) => body);
  const editors = [
    ["dns/provider_profiles", provider, api.fetchProviderProfile, api.saveProviderProfile, api.deleteProviderProfile],
    ["dns/ddns", job, api.fetchDdnsJob, api.saveDdnsJob, api.deleteDdnsJob],
    ["cert/accounts", account, api.fetchCertificateAccount, api.saveCertificateAccount, api.deleteCertificateAccount],
    ["cert/certs", cert, api.fetchCertificate, api.saveCertificate, api.deleteCertificate],
    ["gateway/rules", rule, api.fetchGatewayRule, api.saveGatewayRule, api.deleteGatewayRule],
  ];
  for (const [path, row, fetch, save, remove] of editors) {
    const root = "/api/v1/" + path;
    const item = root + "/" + row.id;
    await fetch(row.id);
    const created = await save(null, row);
    assert.equal(created.kind, "success");
    assert.equal(created.data.id, undefined);
    assert.equal(created.data.update_at, undefined);
    const updated = await save({ ...row, future: true }, { id: "other", update_at: -1, name: "new" });
    assert.deepEqual(updated.data, { ...row, future: true, name: "new" });
    await remove(row.id);
    assert.deepEqual(requests.slice(-4).map(({ method, url }) => [method, url]),
      [["get", item], ["post", root], ["put", item], ["delete", item]]);
  }
});

test("switching a provider or ACME challenge replaces the old enum branch without dropping unrelated fields", async (t) => {
  const requests = interceptRouter(t, apiHttp, ({ body }) => body);
  const google = { google: { service_account_json: "fixture" } };
  await api.saveProviderProfile(provider, { provider_config: google });
  assert.deepEqual(requests.at(-1).body, { ...provider, provider_config: google });
  assert.doesNotMatch(JSON.stringify(requests.at(-1).body), /cloudflare|private/);
  const challenge_type = { http: { port: 80 } };
  await api.saveCertificate(cert, { cert_type: { challenge_type } });
  assert.deepEqual(requests.at(-1).body.cert_type, { ...cert.cert_type, challenge_type });
  await api.saveCertificate(cert, { cert_type: { t: "generated", validity_days: 90 } });
  assert.deepEqual(requests.at(-1).body.cert_type, { t: "generated", validity_days: 90 });
  assert.equal(provider.provider_config.cloudflare.api_token, "private");
});

test("invalid writes fail before transport and do not echo credentials or PEMs", async (t) => {
  const requests = interceptRouter(t, apiHttp);
  for (const result of await Promise.all([
    api.saveProviderProfile(provider, { provider_config: "manual" }),
    api.saveDdnsJob(job, { records: [{ name: "a" }, { name: "A." }] }),
    api.saveDdnsJob(job, { records: [{ name: "vpn.*" }] }),
    api.saveDdnsJob(job, { sources: [...job.sources, ...job.sources] }),
    api.saveCertificateAccount(account, { use_staging: true }),
    api.saveCertificate(null, { name: "manual", domains: [], certificate: "private" }),
    api.saveGatewayRule(rule, { match_rule: { t: "legacy_path_prefix", prefix: "/" } }),
  ])) {
    assert.equal(result.kind, "validation");
    assert.doesNotMatch(JSON.stringify(result), /private/);
  }
  assert.equal(requests.length, 0);
});

test("manual operations use the dedicated action routes, including account lifecycle and certificate parsing", async (t) => {
  const requests = interceptRouter(t, apiHttp, ({ url }) => url.endsWith("/info")
    ? { subject_alt_names: ["vpn.example.com"], not_after: now } : {});
  await api.checkProviderCredentials({ provider_config: provider.provider_config });
  assert.deepEqual(requests[0].body, { provider_config: provider.provider_config });
  await api.syncDdnsJob("d");
  await api.cancelDdnsSync("d");
  await api.registerCertificateAccount("a");
  await api.verifyCertificateAccount("a");
  await api.deactivateCertificateAccount("a");
  await api.issueCertificate("c");
  await api.renewCertificate("c");
  await api.cancelCertificate("c");
  await api.revokeCertificate("c");
  await api.restartGateway();
  assert.ok(requests.every(({ method }) => method === "post"));
  assert.deepEqual(requests.map(({ url }) => url.replace("/api/v1/", "")), [
    "dns/provider_profiles/validate", "dns/ddns/d/sync", "dns/ddns/d/cancel", "cert/accounts/a/register",
    "cert/accounts/a/verify", "cert/accounts/a/deactivate", "cert/certs/c/issue", "cert/certs/c/renew",
    "cert/certs/c/cancel", "cert/certs/c/revoke", "gateway/restart",
  ]);
  assert.equal((await api.fetchCertificateInfo("c")).expiresAt, now * 1000);
  assert.equal(requests.at(-1).url, "/api/v1/cert/certs/c/info");
});
