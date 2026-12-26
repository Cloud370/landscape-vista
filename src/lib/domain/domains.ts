import type {
  ApiDdnsJob, CertAccountConfig, CertConfig, CertParsedInfo, CertTaskProgress, DdnsFamilyRuntime, DdnsJobRuntime,
  DdnsTaskProgress, DnsProviderProfile, GatewayStatus, HttpUpstreamRuleConfig,
} from "@landscape-router/types/api/schemas/index.ts";
export type { ApiDdnsJob, ApiDdnsSource, CertAccountConfig, CertConfig, CertType, DnsProviderConfig, DnsProviderProfile }
  from "@landscape-router/types/api/schemas/index.ts";
import { z } from "zod";
import { type ConfigEdit, portNumber, prepareConfig } from "./policy.ts";

export type GatewayRuleConfig = HttpUpstreamRuleConfig;
export type GatewayPathGroup = NonNullable<Extract<HttpUpstreamRuleConfig["match_rule"], { t: "host" }>["path_groups"]>[number];
export type GatewayUpstreamConfig = HttpUpstreamRuleConfig["upstream"];

const domainName = (value: string) => value.trim().toLowerCase().replace(/\.+$/, "");
const names = (values: string[]) => [...new Set(values.map(domainName).filter(Boolean))];

// SNI certificates cover a single label. Gateway wildcard routes use suffix matching.
function covers(pattern: string, host: string, certificate: boolean) {
  if (host === pattern) return true;
  if (!pattern.startsWith("*.") || !host.endsWith(pattern.slice(1))) return false;
  const prefix = host.slice(0, 1 - pattern.length);
  return !!prefix && (!certificate || !prefix.includes("."));
}

function familyStatus(runtime?: DdnsFamilyRuntime) {
  return runtime ? {
    status: runtime.status ?? null, reason: runtime.reason ?? null,
    ips: runtime.last_published_ips ?? [], lastSyncAt: runtime.last_sync_at ?? null,
    nextRetryAt: runtime.next_retry_at ?? null,
  } : null;
}

function jobSummary(job: ApiDdnsJob, runtime?: DdnsJobRuntime, task?: DdnsTaskProgress) {
  const zone = domainName(job.zone_name);
  const states = new Map(runtime?.records.map((record) => [domainName(record.name), record]));
  return {
    id: job.id, name: job.name, providerId: job.provider_profile_id, zone, enabled: job.enable ?? true,
    status: runtime?.status ?? null, reason: runtime?.reason ?? null, lastUpdateAt: runtime?.last_update_at ?? null,
    nextRetryAt: runtime?.next_retry_at ?? null, phase: task?.phase ?? null,
    records: (job.records ?? []).map(({ name, enable }) => {
      const label = domainName(name);
      const record = states.get(label);
      return {
        domain: label === "@" ? zone : [label, zone].join("."), enabled: enable ?? true,
        ipv4: familyStatus(record?.ipv4), ipv6: familyStatus(record?.ipv6),
      };
    }),
  };
}

// Both the persisted expiry and the parsed X.509 timestamps are Unix seconds.
function expiry(seconds: number | undefined, nowMs: number) {
  const expiresAt = seconds == null ? null : seconds * 1000;
  return { expiresAt, daysLeft: expiresAt == null ? null : Math.floor((expiresAt - nowMs) / 86_400_000) };
}

export function parsedCertificate(info: CertParsedInfo, nowMs: number) {
  const { fingerprint_sha256, issuer, not_after, not_before, serial_number, signature_algorithm, subject } = info;
  return {
    fingerprint_sha256, issuer, not_after, not_before, serial_number, signature_algorithm, subject,
    ...expiry(not_after, nowMs), domains: names(info.subject_alt_names),
  };
}

function certificateSummary(cert: CertConfig, nowMs: number, task?: CertTaskProgress) {
  const acme = cert.cert_type?.t === "acme" ? cert.cert_type : null;
  const challenge = acme?.challenge_type;
  const dates = expiry(cert.expires_at, nowMs);
  const expired = dates.expiresAt != null && dates.expiresAt <= nowMs;
  return {
    id: cert.id, name: cert.name, type: cert.cert_type?.t ?? "manual", domains: names(cert.domains),
    accountId: acme?.account_id ?? null, autoRenew: acme?.auto_renew ?? false,
    providerId: challenge && "dns" in challenge ? challenge.dns.provider_profile_id : null,
    forGateway: cert.for_gateway ?? false, forApi: cert.for_api ?? false, ...dates,
    status: cert.status === "valid" && expired ? "expired" as const : cert.status ?? "pending",
    phase: task?.phase ?? null,
  };
}

function upstreamTargets(targets: HttpUpstreamRuleConfig["upstream"]["targets"]) {
  return targets.map(({ address, port, tls, weight, skip_cert_verify }) => ({
    address, port, tls: tls ?? false, weight: weight ?? 1, skipCertVerify: skip_cert_verify ?? false,
  }));
}

function gatewaySummary({ status, rules }: { status: GatewayStatus; rules: HttpUpstreamRuleConfig[] }) {
  return {
    state: status.status.t, httpPort: status.http_port, httpsPort: status.https_port,
    httpsReady: status.https_ready, hasError: !!status.last_error, ruleCount: status.rule_count,
    rules: rules.map(({ id, name, enable, domains, match_rule, upstream }) => ({
      id, name, enabled: enable, domains: names(domains ?? []), type: match_rule.t,
      loadBalance: upstream.load_balance ?? null,
      healthCheck: upstream.health_check != null,
      targets: upstreamTargets(upstream.targets),
      legacyPrefix: match_rule.t === "legacy_path_prefix" ? match_rule.prefix : null,
      paths: match_rule.t === "host" ? match_rule.path_groups?.map(({ prefix }) => prefix) ?? [] : [],
      pathGroups: match_rule.t === "host"
        ? (match_rule.path_groups ?? []).map(({ prefix, rewrite_mode, upstream: groupUpstream }) => ({
          prefix,
          rewriteMode: rewrite_mode ?? "preserve",
          loadBalance: groupUpstream.load_balance ?? null,
          healthCheck: groupUpstream.health_check != null,
          targets: upstreamTargets(groupUpstream.targets),
        }))
        : [],
    })),
  };
}

interface DomainReadings {
  providers: DnsProviderProfile[];
  jobs: ApiDdnsJob[];
  statuses: DdnsJobRuntime[];
  ddnsTasks: DdnsTaskProgress[];
  accounts: CertAccountConfig[];
  certs: CertConfig[];
  certTasks: CertTaskProgress[];
  gateway: { status: GatewayStatus; rules: HttpUpstreamRuleConfig[] } | null;
}

export function buildDomainChains(readings: DomainReadings, nowMs: number) {
  // Project before joining. Raw responses include credentials, PEMs and arbitrary proxy headers.
  const providers = readings.providers.map(({ id, name, provider_config, ddns_default_ttl }) => ({
    id, name, ttl: ddns_default_ttl ?? null,
    type: typeof provider_config === "object" && provider_config ? Object.keys(provider_config)[0] : "manual",
  }));
  const accounts = readings.accounts.map(({ id, name, email, provider_config, status, use_staging }) => ({
    id, name, email, staging: use_staging ?? false, status: status ?? "unregistered",
    type: typeof provider_config === "object" ? "zero_ssl" : "lets_encrypt",
  }));
  const byProvider = new Map(providers.map((item) => [item.id, item]));
  const byAccount = new Map(accounts.map((item) => [item.id, item]));
  const statuses = new Map(readings.statuses.map((item) => [item.job_id, item]));
  const tasks = new Map(readings.ddnsTasks.map((item) => [item.job_id, item]));
  const orders = new Map(readings.certTasks.map((item) => [item.cert_id, item]));
  const ddns = readings.jobs.map((job) => jobSummary(
    job, job.id ? statuses.get(job.id) : undefined, job.id ? tasks.get(job.id) : undefined,
  ));
  const certificates = readings.certs.map((cert) => {
    const summary = certificateSummary(cert, nowMs, cert.id ? orders.get(cert.id) : undefined);
    return {
      ...summary, account: summary.accountId ? byAccount.get(summary.accountId) ?? null : null,
      provider: summary.providerId ? byProvider.get(summary.providerId) ?? null : null,
    };
  });
  const gateway = readings.gateway?.status.supported ? gatewaySummary(readings.gateway) : null;
  const records = ddns.flatMap(({ records, ...job }) => records.map((record) => ({
    ...record, job, provider: byProvider.get(job.providerId) ?? null,
  })));
  const domains = new Set([
    ...records.map(({ domain }) => domain), ...certificates.flatMap((cert) => cert.domains),
    ...(gateway?.rules.flatMap((rule) => rule.domains) ?? []),
  ]);
  // These associations describe configured names, not proof of a successful TLS handshake.
  const chains = [...domains].sort().map((domain) => ({
    domain, ddns: records.filter((record) => record.domain === domain),
    certificates: certificates.filter((cert) => cert.domains.some((name) => covers(name, domain, true))),
    rules: gateway?.rules.filter((rule) => rule.domains.some((name) => covers(name, domain, false))) ?? null,
  }));
  return { providers, ddns, accounts, certificates, gateway, chains };
}

// Externally tagged Rust enums have exactly one branch. Never merge credentials across providers.
function changesBranch(before: unknown, after: unknown) {
  return before && after && typeof before === "object" && typeof after === "object"
    && Object.keys(after).some((tag) => !Object.hasOwn(before, tag));
}

const nonempty = z.string().trim().min(1);
export function prepareProvider(...edit: ConfigEdit<DnsProviderProfile>) {
  const [original, patch] = edit;
  if (original && changesBranch(original.provider_config, patch?.provider_config)) {
    edit = [{ ...original, provider_config: undefined }, patch];
  }
  return prepareConfig(edit, z.object({ name: nonempty, ddns_default_ttl: z.uint32().positive().nullish() }),
    ({ provider_config }) => !provider_config || provider_config === "manual" || Object.keys(provider_config).length !== 1
      ? ["provider_config"] : []);
}

export const prepareDdns = (...edit: ConfigEdit<ApiDdnsJob>) => prepareConfig(edit, z.object({
  zone_name: nonempty, provider_profile_id: nonempty, ttl: z.uint32().positive().nullish(),
  max_ips_per_record: z.uint32().positive().optional(),
  sources: z.array(z.discriminatedUnion("t", [
    z.object({ t: z.literal("local_wan"), link_id: nonempty, family: z.enum(["ipv4", "ipv6"]) }),
    z.object({ t: z.literal("enrolled_device"), device_id: nonempty, wan_pd_link_id: nonempty, family: z.enum(["ipv4", "ipv6"]) }),
  ])).min(1),
  records: z.array(z.object({ name: nonempty })).min(1),
}), ({ records = [], zone_name, sources }) => {
  const zone = domainName(zone_name);
  if (!zone || zone.includes("*") || zone.split(".").includes("")) return ["zone_name"];
  const ids = sources.map((source) => source.t === "local_wan" ? [source.link_id, source.family]
    : [source.device_id, source.wan_pd_link_id, source.family]);
  if (new Set(ids.map((id) => id.join("/"))).size !== sources.length) return ["sources"];
  const unique = names(records.map(({ name }) => name));
  return unique.length === records.length && unique.every((name) => name.split(".").every((label, index) =>
    !!label && (!label.includes("*") || (index === 0 && label === "*")))) ? [] : ["records"];
});

export const prepareAccount = (...edit: ConfigEdit<CertAccountConfig>) =>
  prepareConfig(edit, z.object({ name: z.string(), email: z.string() }),
    (account) => account.use_staging && typeof account.provider_config === "object" ? ["use_staging"] : []);

export function prepareCertificate(...edit: ConfigEdit<CertConfig>) {
  const [original, patch] = edit;
  const before = original?.cert_type;
  const after = patch?.cert_type;
  if (original && after?.t && (before?.t ?? "manual") !== after.t) {
    edit = [{
      ...original, cert_type: undefined, private_key: undefined, certificate: undefined, certificate_chain: undefined,
      issued_at: undefined, expires_at: undefined, status_message: undefined, status: "pending",
    }, patch];
  } else if (original && before?.t === "acme" && after && "challenge_type" in after
    && changesBranch(before.challenge_type, after.challenge_type)) {
    edit = [{ ...original, cert_type: { ...before, challenge_type: undefined } }, patch];
  }
  return prepareConfig(edit, z.object({ name: z.string(), domains: z.array(z.string()) }), (cert) => {
    const type = cert.cert_type;
    if (!type || type.t === "manual") return !!cert.certificate?.trim() !== !!cert.private_key?.trim() ? ["certificate"] : [];
    if (!names(cert.domains).length) return ["domains"];
    if (type.t === "generated" && type.validity_days === 0) return ["validity_days"];
    return type.t === "acme" && !type.account_id ? ["account_id"] : [];
  });
}

const gatewayUpstream = z.object({
  targets: z.array(z.object({ address: nonempty, port: portNumber, weight: z.uint32().optional() })),
});
const gatewayRule = z.object({
  domains: z.array(nonempty).min(1), enable: z.boolean(), upstream: gatewayUpstream,
  match_rule: z.discriminatedUnion("t", [
    z.object({ t: z.literal("host"), path_groups: z.array(z.object({
      prefix: z.string().trim().startsWith("/"), upstream: gatewayUpstream,
    })).optional() }),
    z.object({ t: z.literal("sni_proxy") }),
  ]),
});

export function prepareGatewayRule(...edit: ConfigEdit<HttpUpstreamRuleConfig>) {
  const [original, patch] = edit;
  if (original?.match_rule.t === "legacy_path_prefix") {
    return { kind: "validation" as const, error: { issues: ["match_rule"] } };
  }
  // The tagged match branch is replaced on a mode change. Host forks must never ride along on a passthrough rule.
  if (original && patch?.match_rule?.t === "sni_proxy" && original.match_rule.t !== "sni_proxy") {
    edit = [{ ...original, match_rule: { t: "sni_proxy" } }, patch];
  } else if (original && patch?.match_rule?.t === "host" && original.match_rule.t !== "host") {
    edit = [{ ...original, match_rule: { t: "host" } }, patch];
  }
  return prepareConfig(edit, gatewayRule);
}
