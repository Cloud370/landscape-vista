import assert from "node:assert/strict";
import { test } from "node:test";
import { QueryClient } from "@tanstack/react-query";
import { buildDomainChains, parsedCertificate, prepareCertificate, prepareDdns } from "../../src/lib/domain/domains.ts";
import {
  aggregateFamily, certificateDays, compareExpiry, coverageRows, dayMs, expiryBucket, matchingWildcard,
  selectCoverageCertificate, selectDomainScope, selectExpiry,
} from "../../src/features/services/domains/workbench-model.ts";
import {
  providerDefaults, validateAccountDraft, validateCertificateDraft, validateJobDraft, validateProviderDraft,
} from "../../src/features/services/domains/editor-model.ts";
import { interceptRouter, loadApi } from "../helpers/sdk-test.mjs";

const now = 1_800_000_000_000;
const secret = "never-cache-this-value";
const zone = "example.net";
const provider = { id: "p", name: "Cloud DNS", provider_config: { cloudflare: { api_token: secret } }, update_at: 4.25 };
const account = { id: "a", name: "ACME", email: "ops@example.net", account_private_key: secret, status_message: secret };
const source = { t: "local_wan", link_id: "link", family: "ipv4", future_field: 42 };
const job = { id: "d", name: "Edge", zone_name: zone, provider_profile_id: "p", sources: [source], records: [{ name: "vpn", future_field: 42 }, { name: "deep.vpn" }], update_at: 3.25 };
const ok = { status: "success", reason: "published", ips: ["192.0.2.1"], lastSyncAt: now / 1000 };
const failed = { status: "error", reason: "timeout", ips: ["2001:db8::1"], lastSyncAt: now / 1000 };

function sample(wildcardDays = 4) {
  const cert = (id, days, domains, for_gateway = true) => ({
    id, name: id, domains, for_gateway, cert_type: {
      t: "acme", account_id: "a", auto_renew: true, challenge_type: { dns: { provider_profile_id: "p" } },
      acme_order_url: secret,
    },
    private_key: secret, certificate: secret, certificate_chain: secret,
    status_message: secret, status: days == null ? "pending" : "valid",
    expires_at: days == null ? undefined : (now + days * dayMs) / 1000,
  });
  const rule = (name, host, enable = true, type = "host") => ({
    id: name, name, enable, domains: [host], match_rule: { t: type },
    upstream: { targets: [{ address: "192.0.2.50", port: 8443 }], request_headers: [{ value: secret }] },
  });
  const ipv4 = { status: "success", last_published_ips: ok.ips };
  return buildDomainChains({
    providers: [provider], accounts: [account], jobs: [job], statuses: [{
      job_id: "d", status: "success", reason: "published", message: secret,
      records: [
        { name: "vpn", ipv4, ipv6: { status: "error", last_error: secret, last_published_ips: failed.ips } },
        { name: "deep.vpn", ipv4 },
      ],
    }],
    ddnsTasks: [], certTasks: [],
    certs: [
      cert("wildcard", wildcardDays, ["*.example.net"]),
      cert("healthy", 82, ["example.net"]),
      cert("retired", -2, ["archive.home.arpa"]),
      cert("long", 92, ["new.home.arpa"]),
      cert("pending", null, ["pending.home.arpa"]),
      cert("api-only", 13, ["api.example.net"], false),
    ],
    gateway: {
      status: { supported: true, status: { t: "running" }, https_ready: true },
      rules: [
        rule("Edge", "vpn.example.net"),
        rule("Missing", "deep.vpn.example.net"),
        rule("Paused", "pause.home.arpa", false),
        rule("Pass-through", "external.home.arpa", true, "sni_proxy"),
      ],
    },
  }, now);
}

test("time-true buckets honor all six boundaries and retain fractional positions", () => {
  for (const [days, bucket] of [
    [-1, "expired"], [0, "expired"], [0.00001, "urgent"], [7, "urgent"], [7.00001, "soon"],
    [8, "soon"], [30, "soon"], [30.00001, "later"], [90, "later"], [90.00001, "beyond"],
    [null, "unknown"], [NaN, "unknown"], [Infinity, "unknown"],
  ]) assert.equal(expiryBucket(days), bucket);
  assert.equal(certificateDays({ expiresAt: now + 8.25 * dayMs }, now), 8.25);
  const certs = sample().certificates;
  assert.deepEqual([...certs].sort((a, b) => compareExpiry(a, b, now)).map(({ id }) => id),
    ["retired", "wildcard", "api-only", "healthy", "long", "pending"]);
  assert.deepEqual([...certs].sort((a, b) => compareExpiry(a, b, now, true)).map(({ id }) => id),
    ["long", "healthy", "api-only", "wildcard", "retired", "pending"]);
});

test("coverage sorts actionable rows first then by expiry, with no finding on healthy, paused, or pass-through rows", () => {
  const { chains, gateway } = sample();
  const rows = coverageRows(chains, gateway, now);
  const row = (domain) => rows.find((item) => item.domain === domain);
  assert.equal(rows[0].domain, "archive.home.arpa");
  assert.ok(rows.findIndex(({ domain }) => domain === "deep.vpn.example.net")
    < rows.findIndex(({ domain }) => domain === "example.net"));
  assert.deepEqual(row("vpn.example.net").attention, ["inspectUpstream", "renewalWindow"]);
  assert.deepEqual(row("deep.vpn.example.net").attention, ["coverageGap"]);
  assert.deepEqual(row("example.net").attention, []);
  assert.deepEqual(row("pause.home.arpa").attention, []);
  assert.deepEqual(row("external.home.arpa").attention, []);
  assert.equal(matchingWildcard(row("vpn.example.net").certificate, "vpn.example.net"), "*.example.net");
  assert.equal(row("deep.vpn.example.net").certificate, null);
  const vpn = row("vpn.example.net");
  const apiExact = { ...vpn.certificate, id: "api", forGateway: false, domains: [vpn.domain] };
  assert.equal(selectCoverageCertificate(vpn, [apiExact, vpn.certificate], now).id, "wildcard");
});

test("IPv4 success never hides IPv6 failure or turns a mixed family into success", () => {
  const records = [{ enabled: true, ipv4: ok, ipv6: failed }, { enabled: true, ipv4: ok, ipv6: null }];
  assert.deepEqual(aggregateFamily(records, "ipv4"), { status: "success", reason: null, ips: ok.ips });
  assert.deepEqual(aggregateFamily(records, "ipv6"), { status: "error", reason: "timeout", ips: failed.ips });
  assert.equal(aggregateFamily([{ enabled: false, ipv6: failed }, { enabled: true, ipv6: ok }], "ipv6").status, "success");
  assert.equal(aggregateFamily([{ enabled: true, ipv6: null }, { enabled: true, ipv6: ok }], "ipv6").status, null);
  assert.equal(aggregateFamily([{ enabled: true, ipv6: { status: "idle", reason: "not_configured", ips: [] } }], "ipv6").reason, "not_configured");
});

test("scope counts follow observed health and the actual certificate renewal window", () => {
  const bundle = sample();
  const coverage = coverageRows(bundle.chains, bundle.gateway, now);
  const read = (scope) => selectDomainScope(bundle, coverage, scope, now);
  assert.deepEqual(read("expiring").certificates.map(({ id }) => id), ["wildcard", "api-only"]);
  assert.deepEqual(read("attention").ddns.map(({ id }) => id), ["d"]);
  assert.deepEqual(read("healthy").ddns, []);
  assert.deepEqual(read("healthy").certificates.map(({ id }) => id), ["healthy", "long"]);
  assert.deepEqual(read("healthy").coverage.map(({ domain }) => domain), ["example.net", "new.home.arpa"]);
});

test("expiry selections scope all five ledgers through certificate associations", () => {
  const bundle = sample();
  const filter = selectExpiry(bundle, { bucket: "urgent" }, now);
  assert.deepEqual(filter.certificates.map(({ id }) => id), ["wildcard"]);
  assert.deepEqual(filter.ddns.map(({ id }) => id), ["d"]);
  assert.deepEqual(filter.providers.map(({ id }) => id), ["p"]);
  assert.deepEqual(filter.accounts.map(({ id }) => id), ["a"]);
  assert.ok(filter.chains.some(({ domain }) => domain === "vpn.example.net"));
  assert.ok(!filter.chains.some(({ domain }) => domain === "deep.vpn.example.net"));
  const dot = selectExpiry(bundle, { certificates: [{ ...bundle.certificates.find(({ id }) => id === "long") }] }, now);
  assert.deepEqual(dot.certificates.map(({ id }) => id), ["long"]);
  assert.deepEqual(dot.ddns, []);
});

test("an expiry bucket keeps Coverage matches when a refresh replaces certificate objects", (t) => {
  const client = new QueryClient();
  t.after(() => client.clear());
  const key = ["domains", "workbench"];
  const filter = { bucket: "urgent" };
  const initial = client.setQueryData(key, sample(50));
  assert.deepEqual(selectExpiry(initial, filter, now).chains, []);

  const refreshed = client.setQueryData(key, sample(5));
  const latest = refreshed.certificates.find(({ id }) => id === "wildcard");
  const coverage = refreshed.chains.find(({ domain }) => domain === "vpn.example.net");
  assert.notStrictEqual(coverage.certificates[0], latest);
  assert.equal(coverage.certificates[0].id, latest.id);

  const scoped = selectExpiry(refreshed, filter, now);
  assert.deepEqual(scoped.certificates.map(({ id }) => id), ["wildcard"]);
  const matched = scoped.chains.find(({ domain }) => domain === coverage.domain);
  assert.ok(matched);
  assert.equal(matched.certificates[0], latest);
  assert.equal(certificateDays(selectCoverageCertificate(coverage, matched.certificates, now), now), 5);
  assert.deepEqual(scoped.ddns.map(({ id }) => id), ["d"]);
});

test("ledger projections and certificate details omit credentials, private material and raw error messages", () => {
  const bundle = sample();
  assert.doesNotMatch(JSON.stringify(bundle), new RegExp(secret));
  assert.doesNotMatch(JSON.stringify(bundle), /api_token|account_private_key|private_key|acme_order_url|request_headers/);
  const info = parsedCertificate({
    subject: "CN=vpn.example.net", subject_alt_names: ["VPN.EXAMPLE.NET."], not_after: now / 1000,
    private_key: secret, certificate: secret, status_message: secret,
  }, now);
  assert.deepEqual(info.domains, ["vpn.example.net"]);
  assert.doesNotMatch(JSON.stringify(info), new RegExp(secret));
});

test("edit reads are separate and a versioned save preserves full DDNS subtrees and undisplayed fields", async (t) => {
  const { apiHttp, api } = await loadApi(() => import("../../src/lib/api/domains.ts"));
  const original = { ...job, future_field: secret };
  const requests = interceptRouter(t, apiHttp, ({ body }) => body ?? original);
  const snapshot = await api.fetchDdnsJob(job.id);
  const result = await api.saveDdnsJob(snapshot, { records: snapshot.records.map((record) => ({ ...record, enable: false })) });
  assert.equal(result.kind, "success");
  assert.deepEqual(requests.map(({ method, url }) => [method, url]), [
    ["get", "/api/v1/dns/ddns/d"], ["put", "/api/v1/dns/ddns/d"],
  ]);
  assert.equal(result.data.update_at, job.update_at);
  assert.equal(result.data.records[0].future_field, 42);
  assert.equal(result.data.sources[0].future_field, 42);
  assert.equal(result.data.future_field, secret);
});

test("editor validation rejects incomplete credentials, unsafe numeric input and contradictory certificate choices", () => {
  assert.deepEqual(validateProviderDraft({ ...provider, provider_config: providerDefaults.cloudflare }), ["provider_config"]);
  assert.deepEqual(validateProviderDraft(provider), []);
  assert.ok(validateJobDraft({ ...job, ttl: 0 }).includes("ttl"));
  assert.ok(validateJobDraft({ ...job, sources: [source, source] }).includes("sources"));
  assert.ok(validateJobDraft({ ...job, records: [{ name: "vpn" }, { name: "VPN." }] }).includes("records"));
  assert.equal(prepareDdns(job, { enable: false }).kind, "update");
  assert.deepEqual(validateAccountDraft({ ...account, email: "invalid" }), ["email"]);
  assert.deepEqual(validateAccountDraft({ ...account, use_staging: true, provider_config: { zero_ssl: { eab_kid: "known", eab_hmac_key: "" } } }),
    ["use_staging", "provider_config"]);
  assert.deepEqual(validateCertificateDraft({ name: "manual", domains: [], cert_type: { t: "manual" }, private_key: secret }), ["certificate"]);
  assert.deepEqual(validateCertificateDraft({ name: "generated", domains: ["router.home.arpa"], cert_type: { t: "generated", validity_days: -1 } }), ["validity_days"]);
  assert.deepEqual(validateCertificateDraft({
    name: "wildcard", domains: ["*.example.net"], cert_type: { t: "acme", account_id: "a", challenge_type: { dns: { provider_profile_id: "" } } },
  }), ["challenge"]);
  const original = { id: "cert", update_at: 10, name: "wildcard", domains: ["*.example.net"], cert_type: {
    t: "acme", account_id: "a", challenge_type: { http: { port: 80, future: 1 } }, future: 9,
  } };
  const changed = prepareCertificate(original, { cert_type: { challenge_type: { dns: { provider_profile_id: "p" } } } });
  assert.deepEqual(changed.data.cert_type, { t: "acme", account_id: "a", challenge_type: { dns: { provider_profile_id: "p" } }, future: 9 });
  const converted = prepareCertificate({ ...original, private_key: secret, expires_at: now / 1000, future: 42 }, {
    cert_type: { t: "generated", validity_days: 90 },
  });
  assert.equal(converted.data.status, "pending");
  assert.equal(converted.data.future, 42);
  assert.equal(converted.data.update_at, original.update_at);
  assert.doesNotMatch(JSON.stringify(converted), new RegExp(secret));
});
