import type { buildDomainChains } from "../../../lib/domain/domains.ts";

export type DomainBundle = ReturnType<typeof buildDomainChains>;
export type Certificate = DomainBundle["certificates"][number];
export type DdnsJob = DomainBundle["ddns"][number];
export type FamilyReading = DdnsJob["records"][number]["ipv4"];
type DomainChain = DomainBundle["chains"][number];

export const expiryBuckets = ["expired", "urgent", "soon", "later", "beyond", "unknown"] as const;
export type ExpiryBucket = typeof expiryBuckets[number];
export type ExpiryFilter = { bucket: ExpiryBucket } | { certificates: readonly Certificate[] };
export const dayMs = 86_400_000;

function daysUntil(expiresAt: number | null, now: number) {
  return expiresAt != null && Number.isFinite(expiresAt) ? (expiresAt - now) / dayMs : null;
}

export function expiryBucket(days: number | null): ExpiryBucket {
  if (days == null || !Number.isFinite(days)) return "unknown";
  if (days <= 0) return "expired";
  if (days <= 7) return "urgent";
  if (days <= 30) return "soon";
  if (days <= 90) return "later";
  return "beyond";
}

export function certificateDays(cert: Certificate, now: number) {
  return daysUntil(cert.expiresAt, now);
}

export function certificateKey({ id, name }: Pick<Certificate, "id" | "name">) {
  return id ? `id:${id}` : `name:${name}`;
}

export function compareExpiry(a: Certificate, b: Certificate, now: number, descending = false) {
  const aDays = certificateDays(a, now);
  const bDays = certificateDays(b, now);
  if (aDays == null) return bDays == null ? 0 : 1;
  if (bDays == null) return -1;
  return (aDays - bDays) * (descending ? -1 : 1);
}

export function aggregateFamily(records: readonly {
  enabled: boolean; ipv4: FamilyReading; ipv6: FamilyReading;
}[], family: "ipv4" | "ipv6") {
  const readings = records.filter((record) => record.enabled).map((record) => record[family]);
  const errors = readings.filter((reading) => reading?.status === "error");
  const ips = [...new Set(readings.flatMap((reading) => reading?.ips ?? []))];
  const prioritized = errors[0] ?? readings.find((reading) => reading?.status === "syncing");
  const hasSuccess = readings.some((reading) => reading?.status === "success");
  const complete = readings.every((reading) => reading?.status === "success" || reading?.reason === "not_configured");
  return {
    status: prioritized ? prioritized.status : hasSuccess && complete ? "success" : null,
    reason: prioritized?.reason ?? (readings.length && readings.every((reading) => reading?.reason === "not_configured") ? "not_configured" : null),
    ips,
  };
}

function isUsable(cert: Certificate, now: number) {
  const days = certificateDays(cert, now);
  return cert.status === "valid" && (days === null || days > 0);
}

export function selectCoverageCertificate(chain: DomainChain, certificates: readonly Certificate[], now: number) {
  const needsGateway = chain.rules?.some((rule) => rule.enabled && rule.type === "host") ?? false;
  const rank = (cert: Certificate) => Number(isUsable(cert, now)) * 2 + Number(needsGateway && cert.forGateway) * 3;
  return [...certificates].sort((a, b) => rank(b) - rank(a)
    || Number(b.domains.includes(chain.domain)) - Number(a.domains.includes(chain.domain))
    || compareExpiry(a, b, now, true))[0] ?? null;
}

export function coverageRows(chains: readonly DomainChain[], gateway: DomainBundle["gateway"], now: number) {
  return chains.map((chain) => {
    const certificate = selectCoverageCertificate(chain, chain.certificates, now);
    const enabledRules = chain.rules?.filter((rule) => rule.enabled) ?? [];
    const records = chain.ddns.filter((record) => record.job.enabled);
    const ipv4 = aggregateFamily(records, "ipv4");
    const ipv6 = aggregateFamily(records, "ipv6");
    const days = certificate ? certificateDays(certificate, now) : null;
    const attention: ("coverageGap" | "inspectUpstream" | "renewalWindow")[] = [];
    if (enabledRules.some((rule) => rule.type === "host")
      && !chain.certificates.some((cert) => cert.forGateway && isUsable(cert, now))) attention.push("coverageGap");
    if (ipv4.status === "error" || ipv6.status === "error"
      || (enabledRules.length && (gateway?.hasError || gateway?.state === "failed"))
      || enabledRules.some((rule) => !rule.targets.length && !rule.pathGroups.some((group) => group.targets.length))) {
      attention.push("inspectUpstream");
    }
    if (days !== null && days <= 30 && certificate?.status !== "revoked") attention.push("renewalWindow");
    return { ...chain, certificate, ipv4, ipv6, attention, days };
  }).sort((a, b) => Number(!!b.attention.length) - Number(!!a.attention.length)
    || (a.days ?? Infinity) - (b.days ?? Infinity) || a.domain.localeCompare(b.domain));
}

export function selectExpiry(bundle: DomainBundle, filter: ExpiryFilter, now: number) {
  const certificates = bundle.certificates.filter((item) => "bucket" in filter
    ? expiryBucket(certificateDays(item, now)) === filter.bucket
    : filter.certificates.some((cert) => cert.id ? cert.id === item.id : cert.name === item.name));
  const byCertificateKey = new Map(certificates.map((cert) => [certificateKey(cert), cert]));
  const chains = bundle.chains.flatMap((chain) => {
    const matches = chain.certificates.flatMap((cert) => {
      const latest = byCertificateKey.get(certificateKey(cert));
      return latest ? [latest] : [];
    });
    return matches.length ? [{ ...chain, certificates: matches }] : [];
  });
  const ddnsIds = new Set(chains.flatMap((chain) => chain.ddns.map((record) => record.job.id)));
  const ddns = bundle.ddns.filter((job) => ddnsIds.has(job.id));
  const providerIds = new Set([...ddns.map((job) => job.providerId), ...certificates.map((cert) => cert.providerId)]);
  return {
    ...bundle, certificates, chains, ddns,
    providers: bundle.providers.filter(({ id }) => id && providerIds.has(id)),
    accounts: bundle.accounts.filter(({ id }) => id && certificates.some((cert) => cert.accountId === id)),
  };
}

export function matchingWildcard(certificate: Certificate, domain: string) {
  if (certificate.domains.includes(domain)) return null;
  return certificate.domains.find((name) => name === `*.${domain.split(".").slice(1).join(".")}`) ?? null;
}
