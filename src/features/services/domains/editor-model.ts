import type {
  ApiDdnsJob, CertAccountConfig, CertConfig, DnsProviderConfig, DnsProviderProfile,
} from "../../../lib/domain/domains.ts";
import { prepareAccount, prepareCertificate, prepareDdns, prepareProvider } from "../../../lib/domain/domains.ts";

export type AutomatedProvider = Exclude<DnsProviderConfig, "manual">;
export type ProviderKind = AutomatedProvider extends infer T ? T extends object ? keyof T : never : never;

export const providerDefaults = {
  cloudflare: { cloudflare: { api_token: "" } },
  aliyun: { aliyun: { access_key_id: "", access_key_secret: "" } },
  tencent: { tencent: { secret_id: "", secret_key: "" } },
  aws: { aws: { access_key_id: "", secret_access_key: "", region: "" } },
  google: { google: { service_account_json: "" } },
} satisfies Record<ProviderKind, AutomatedProvider>;

export function providerKind(config: DnsProviderConfig | undefined): ProviderKind | "manual" {
  const key = config && typeof config === "object" ? Object.keys(config)[0] : undefined;
  return key && Object.hasOwn(providerDefaults, key) ? key as ProviderKind : "manual";
}

export function providerCredentials(config: DnsProviderConfig | undefined, kind: ProviderKind) {
  const values: Partial<Record<ProviderKind, Record<string, string>>> = typeof config === "object" ? config : {};
  return values[kind] ?? {};
}

export function providerCredentialFields(kind: ProviderKind) {
  return Object.keys(providerCredentials(providerDefaults[kind], kind));
}

function validProviderCredentials(config?: DnsProviderConfig) {
  const kind = providerKind(config);
  if (kind === "manual") return false;
  const values = providerCredentials(config, kind);
  return providerCredentialFields(kind).every((key) => typeof values[key] === "string" && values[key].trim().length > 0);
}

function preparedIssues(result: { kind: string; error?: { issues: string[] } }) {
  return result.error?.issues.map((issue) => issue.split(".")[0]!) ?? [];
}

export function validateProviderDraft(draft: DnsProviderProfile) {
  return [...new Set([
    ...preparedIssues(prepareProvider(null, draft)),
    ...(!validProviderCredentials(draft.provider_config) ? ["provider_config"] : []),
  ])];
}

export function validateJobDraft(draft: ApiDdnsJob) {
  const prepared = prepareDdns(null, draft);
  return [...new Set([
    ...(prepared.kind === "validation" ? prepared.error.issues : []),
    ...(!draft.name.trim() ? ["name"] : []),
  ])];
}

export function validateAccountDraft(draft: CertAccountConfig) {
  const zero = typeof draft.provider_config === "object" ? draft.provider_config.zero_ssl : null;
  return [
    ...preparedIssues(prepareAccount(null, draft)),
    ...(!draft.name.trim() ? ["name"] : []),
    ...(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(draft.email.trim()) ? ["email"] : []),
    ...(zero && (!zero.eab_kid.trim() || !zero.eab_hmac_key.trim()) ? ["provider_config"] : []),
  ];
}

export function validateCertificateDraft(draft: CertConfig) {
  const issues = preparedIssues(prepareCertificate(null, draft));
  if (!draft.name.trim()) issues.push("name");
  const config = draft.cert_type;
  if (config?.t === "generated" && config.validity_days !== undefined
    && (!Number.isInteger(config.validity_days) || config.validity_days < 1 || config.validity_days > 4_294_967_295)) issues.push("validity_days");
  if (config?.t === "acme") {
    const challenge = config.challenge_type;
    if (challenge && "dns" in challenge && !challenge.dns.provider_profile_id) issues.push("challenge");
    if (config.renew_before_days !== undefined && (!Number.isInteger(config.renew_before_days)
      || config.renew_before_days < 0 || config.renew_before_days > 4_294_967_295)) issues.push("renew_before_days");
  }
  return [...new Set(issues)];
}
