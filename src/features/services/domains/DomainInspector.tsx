import { useQuery } from "@tanstack/react-query";
import { ArrowUpRight } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { ResponsiveDrawer } from "@/components/ui/drawer";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { KeyValueRow } from "@/components/ui/key-value-row";
import { fetchCertificateInfo } from "@/lib/api/domains";
import { queryKeys } from "@/lib/query-keys";
import { ExpiryValue } from "./DomainLedgers";
import { certificateDays, certificateKey, matchingWildcard, type Certificate, type coverageRows, type FamilyReading } from "./workbench-model";

type CoverageRow = ReturnType<typeof coverageRows>[number];

function CertificateDetails({ cert, now }: { cert: Certificate; now: number }) {
  const { t, i18n } = useTranslation();
  const reading = useQuery({
    queryKey: [...queryKeys.domains.all, "certificate-info", cert.id],
    queryFn: ({ signal }) => fetchCertificateInfo(cert.id!, signal),
    enabled: !!cert.id && (cert.expiresAt !== null || cert.status === "valid" || cert.status === "revoked"),
    retry: false,
  });
  const info = reading.data;
  const format = (seconds: number) => new Date(seconds * 1000).toLocaleDateString(i18n.language);
  return (
    <dl className="divide-y divide-hairline">
      <KeyValueRow label={t("domains.fields.type")}>{t(`domains.certType.${cert.type}`)}</KeyValueRow>
      <KeyValueRow label={t("domains.fields.expires")}><ExpiryValue days={certificateDays(cert, now)} /></KeyValueRow>
      <KeyValueRow label={t("domains.fields.domains")} mono>{(info?.domains.length ? info.domains : cert.domains).join(", ") || t("domains.value.unconfigured")}</KeyValueRow>
      <KeyValueRow label={t("domains.fields.autoRenew")}>{t(cert.autoRenew ? "domains.rulerRenewOn" : "domains.rulerRenewOff")}</KeyValueRow>
      {info ? <>
        <KeyValueRow label={t("domains.fields.subject")}>{info.subject}</KeyValueRow>
        <KeyValueRow label={t("domains.fields.issuer")}>{info.issuer}</KeyValueRow>
        <KeyValueRow label={t("domains.fields.validFrom")}>{format(info.not_before)}</KeyValueRow>
        <KeyValueRow label={t("domains.fields.validUntil")}>{format(info.not_after)}</KeyValueRow>
        <KeyValueRow label={t("domains.fields.signature")}>{info.signature_algorithm}</KeyValueRow>
        <KeyValueRow label={t("domains.fields.serial")} mono>{info.serial_number}</KeyValueRow>
        <KeyValueRow label={t("domains.fields.fingerprint")} mono>{info.fingerprint_sha256}</KeyValueRow>
      </> : <KeyValueRow label={t("domains.fields.parsedInfo")}>{t(reading.isFetching ? "domains.loading" : "domains.value.unavailable")}</KeyValueRow>}
    </dl>
  );
}

function FamilyDetails({ family, reading, paused }: { family: "IPv4" | "IPv6"; reading: FamilyReading; paused: boolean }) {
  const { t, i18n } = useTranslation();
  const state = paused ? "disabled" : reading?.reason === "not_configured" ? "unconfigured" : reading?.status ?? "unknown";
  return (
    <KeyValueRow label={family}>
      <span className="block">{t(`domains.value.${state}`)}</span>
      {reading?.reason && !paused && <span className="block text-muted">{t(`domains.reason.${reading.reason}`)}</span>}
      {reading?.ips.length ? <span className="block font-mono">{reading.ips.join(", ")}</span> : null}
      {reading?.lastSyncAt != null && <span className="block text-muted">{t("domains.updatedAt", { time: new Date(reading.lastSyncAt * 1000).toLocaleString(i18n.language) })}</span>}
      {reading?.nextRetryAt != null && !paused && <span className="block text-muted">{t("domains.retryAt", { time: new Date(reading.nextRetryAt * 1000).toLocaleString(i18n.language) })}</span>}
    </KeyValueRow>
  );
}

export function DomainInspector({ coverage, certificate, now, onClose }: {
  coverage?: CoverageRow; certificate?: Certificate; now: number; onClose: () => void;
}) {
  const { t } = useTranslation();
  const cert = coverage?.certificate ?? certificate;
  const wildcard = coverage && cert && matchingWildcard(cert, coverage.domain);
  const otherCertificates = coverage && cert
    ? coverage.certificates.filter((item) => certificateKey(item) !== certificateKey(cert))
    : [];
  return (
    <ResponsiveDrawer open title={coverage?.domain ?? cert?.name ?? t("domains.certificate")}
      subtitle={t(coverage ? "domains.views.coverage" : "domains.fields.parsedInfo")}
      closeLabel={t("command.close")} size="compact" onOpenChange={(open) => { if (!open) onClose(); }}>
      <div className="grid gap-4">
        {coverage && <section className="grid gap-1.5">
          <h3 className="text-sm font-semibold">{t("domains.views.ddns")}</h3>
          {coverage.ddns.length ? coverage.ddns.map(({ job, provider, enabled, ipv4, ipv6 }) => (
            <div key={job.id ?? job.name} className="border-b border-hairline">
              <div className="flex flex-wrap gap-x-2 text-xs">
                <strong>{job.name}</strong>
                {provider && <span className="text-muted">{provider.name}</span>}
              </div>
              <dl className="divide-y divide-hairline">
                <FamilyDetails family="IPv4" reading={ipv4} paused={!job.enabled || !enabled} />
                <FamilyDetails family="IPv6" reading={ipv6} paused={!job.enabled || !enabled} />
              </dl>
            </div>
          )) : <p className="text-xs text-muted">{t("domains.value.unconfigured")}</p>}
        </section>}
        <section className="grid gap-1">
          <h3 className="text-sm font-semibold">{coverage ? t("domains.certificate") : cert?.name}</h3>
          {coverage && cert && <p className="text-xs text-muted">{wildcard ? t("domains.certVia", { name: cert.name, wildcard }) : cert.name}</p>}
          {cert ? <CertificateDetails cert={cert} now={now} /> : <p className="text-xs text-muted">{t("domains.value.unconfigured")}</p>}
          {otherCertificates.length > 0 && (
            <dl><KeyValueRow label={t("domains.fields.otherCertificates")}>{otherCertificates.map(({ name }) => name).join(", ")}</KeyValueRow></dl>
          )}
        </section>
        {coverage && <section className="grid gap-1.5">
          <h3 className="text-sm font-semibold">
            <GuideHoverCard topic="domainCoverageChain" facts={[]}>
              {t("domains.webGateway")}
            </GuideHoverCard>
          </h3>
          {coverage.rules?.length ? <>
            <ul className="divide-y divide-hairline">
              {coverage.rules.map((rule) => (
                <li key={rule.id ?? rule.name} className="flex flex-wrap items-baseline justify-between gap-x-2 py-1.5 text-xs">
                  <span className="font-medium [overflow-wrap:anywhere]">{rule.name}</span>
                  <span className="text-muted">{t(rule.enabled ? "domains.value.configured" : "domains.value.disabled")}</span>
                </li>
              ))}
            </ul>
            <Link to={`/services/gateway?${new URLSearchParams({ host: coverage.domain })}`} className="inline-flex w-fit items-center gap-1 text-xs font-medium text-accent hover:underline">
              {t("domains.openGateway")}<ArrowUpRight className="size-3.5" aria-hidden="true" />
            </Link>
          </> : <p className="text-xs text-muted">{t(coverage.rules === null ? "domains.value.unavailable" : "domains.value.unconfigured")}</p>}
        </section>}
        {coverage?.attention.length ? <section className="grid gap-1">
          <h3 className="text-sm font-semibold">{t("domains.attention")}</h3>
          {coverage.attention.map((item) => <p key={item} className="text-xs text-warn">{t(`domains.finding.${item}`)}</p>)}
        </section> : null}
      </div>
    </ResponsiveDrawer>
  );
}
