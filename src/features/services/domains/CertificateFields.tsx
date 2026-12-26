import type { CertAccountConfig, CertConfig, CertType } from "@/lib/domain/domains";
import { SwitchRow } from "@/components/ui/switch";
import { DraftInput, DraftSegment, DraftSelect, FieldGrid, useDraftFields, type Choice, type DraftFieldsProps } from "./EditorFields";

const certificateTypes = ["acme", "manual", "generated"] as const;
const keyTypes = ["ecdsa_p256", "ecdsa_p384", "rsa2048", "rsa4096"] as const;

export function CertificateFields({ providers, accounts, ...props }: DraftFieldsProps<CertConfig> & {
  providers: Choice[]; accounts: Choice[];
}) {
  const { t, draft, disabled, invalid, patch } = useDraftFields(props);
  const type = draft.cert_type ?? { t: "manual" };
  const setType = (cert_type: CertType) => patch({ cert_type });
  const changeType = (next: CertType["t"]) => {
    if (next === type.t) return;
    const reset: Partial<CertConfig> = {
      private_key: undefined, certificate: undefined, certificate_chain: undefined,
      expires_at: undefined, issued_at: undefined, status_message: undefined, status: "pending",
    };
    if (next === "acme") patch({ ...reset, cert_type: {
      t: "acme", account_id: "", auto_renew: true, renew_before_days: 30, challenge_type: { dns: { provider_profile_id: "" } },
    } });
    if (next === "generated") patch({ ...reset, cert_type: { t: "generated", validity_days: 365 } });
    if (next === "manual") patch({ ...reset, cert_type: { t: "manual" }, domains: [] });
  };
  const legacyHttp = type.t === "acme" && (!type.challenge_type || "http" in type.challenge_type);
  return (
    <>
      <FieldGrid>
        <DraftInput name="name" value={draft.name} onChange={(name) => patch({ name })} invalid={invalid("name")} disabled={disabled} />
        <DraftSegment name="type" value={type.t} options={certificateTypes.map((value) => ({ value, label: t(`domains.certType.${value}`) }))} onChange={changeType} disabled={disabled} />
      </FieldGrid>
      <DraftInput name="domains" value={draft.domains.join(",")} onChange={(value) => patch({ domains: value.split(",") })}
        invalid={invalid("domains")} disabled={disabled} />
      {type.t === "manual" && <>
        <FieldGrid>
          <DraftInput name="certificate" value={draft.certificate} onChange={(certificate) => patch({ certificate })} multiline invalid={invalid("certificate") && !draft.certificate?.trim()} disabled={disabled} />
          <DraftInput name="privateKey" value={draft.private_key} onChange={(private_key) => patch({ private_key })} multiline invalid={invalid("privateKey") || (invalid("certificate") && !draft.private_key?.trim())} disabled={disabled} />
        </FieldGrid>
        <DraftInput name="chain" value={draft.certificate_chain} onChange={(certificate_chain) => patch({ certificate_chain })} multiline optional disabled={disabled} />
      </>}
      {type.t === "generated" && <DraftInput name="validity_days" value={type.validity_days}
        onChange={(value) => setType({ ...type, validity_days: value ? Number(value) : undefined })}
        numeric optional invalid={invalid("validity_days")} disabled={disabled} />}
      {type.t === "acme" && <>
        <FieldGrid>
          <DraftSelect name="account_id" searchable guideTopic="acmeAccounts" value={type.account_id} options={accounts} onChange={(account_id) => setType({ ...type, account_id })} invalid={invalid("account_id")} disabled={disabled} />
          <DraftSelect name="keyType" value={type.key_type ?? "ecdsa_p256"} options={keyTypes.map((value) => ({ value, label: t(`domains.keyType.${value}`) }))}
            onChange={(key_type) => setType({ ...type, key_type })} disabled={disabled} />
        </FieldGrid>
        {legacyHttp && <>
          <DraftSegment name="challenge" value="http" options={[{ value: "http", label: "HTTP-01" }, { value: "dns", label: "DNS-01" }]}
            onChange={(value) => {
              if (value === "dns") setType({ ...type, challenge_type: { dns: { provider_profile_id: "" } } });
            }} disabled={disabled} />
          <p className="text-xs text-muted">{t("domains.hint.legacyHttp")}</p>
        </>}
        {!legacyHttp && <DraftSelect name="challenge" searchable guideTopic="dnsProviders" value={type.challenge_type && "dns" in type.challenge_type ? type.challenge_type.dns.provider_profile_id : ""}
          options={providers} invalid={invalid("challenge")} onChange={(provider_profile_id) => setType({ ...type, challenge_type: { dns: { provider_profile_id } } })} disabled={disabled} />}
        <SwitchRow label={t("domains.fields.autoRenew")} info={t("domains.hint.autoRenew")} guideTopic="certExpiryRuler" checked={type.auto_renew ?? false}
          onChange={(auto_renew) => setType({ ...type, auto_renew })} disabled={disabled} />
        {type.auto_renew && <DraftInput name="renew_before_days" value={type.renew_before_days ?? 30}
          onChange={(value) => setType({ ...type, renew_before_days: value ? Number(value) : Number.NaN })}
          numeric invalid={invalid("renew_before_days")} disabled={disabled} />}
      </>}
      <FieldGrid>
        <SwitchRow label={t("domains.webGateway")} info={t("domains.hint.forGateway")} guideTopic="domainCoverageChain" checked={draft.for_gateway ?? false}
          onChange={(for_gateway) => patch({ for_gateway })} disabled={disabled} />
        <SwitchRow label={t("domains.api")} info={t("domains.hint.forApi")} checked={draft.for_api ?? false}
          onChange={(for_api) => patch({ for_api })} disabled={disabled} />
      </FieldGrid>
    </>
  );
}

export function AccountFields(props: DraftFieldsProps<CertAccountConfig>) {
  const { t, draft, disabled, invalid, patch } = useDraftFields(props);
  const zero = typeof draft.provider_config === "object" ? draft.provider_config.zero_ssl : null;
  return (
    <>
      <FieldGrid>
        <DraftInput name="name" value={draft.name} onChange={(name) => patch({ name })} invalid={invalid("name")} disabled={disabled} />
        <DraftInput name="email" value={draft.email} onChange={(email) => patch({ email })} invalid={invalid("email")} disabled={disabled} />
      </FieldGrid>
      <DraftSegment name="type" value={zero ? "zero_ssl" : "lets_encrypt"}
        options={([{ value: "lets_encrypt", label: t("domains.accountType.lets_encrypt") }, { value: "zero_ssl", label: t("domains.accountType.zero_ssl") }] as const)}
        onChange={(value) => {
          if (value === "zero_ssl" && !zero) patch({ provider_config: { zero_ssl: { eab_kid: "", eab_hmac_key: "" } }, use_staging: false });
          if (value === "lets_encrypt" && zero) patch({ provider_config: "lets_encrypt" });
        }} disabled={disabled} />
      {zero ? <FieldGrid>
        <DraftInput name="eabKid" value={zero.eab_kid} disabled={disabled} invalid={invalid("eabKid") || (invalid("provider_config") && !zero.eab_kid.trim())}
          onChange={(eab_kid) => patch({ provider_config: { zero_ssl: { ...zero, eab_kid } } })} />
        <DraftInput name="eabKey" value={zero.eab_hmac_key} disabled={disabled} invalid={invalid("eabKey") || (invalid("provider_config") && !zero.eab_hmac_key.trim())} secret
          onChange={(eab_hmac_key) => patch({ provider_config: { zero_ssl: { ...zero, eab_hmac_key } } })} />
      </FieldGrid> : <SwitchRow label={t("domains.staging")} info={t("domains.hint.staging")} guideTopic="acmeAccounts" checked={draft.use_staging ?? false}
        onChange={(use_staging) => patch({ use_staging })} disabled={disabled} />}
      <SwitchRow label={t("domains.fields.terms")} info={t("domains.hint.terms")} checked={draft.terms_agreed ?? false}
        onChange={(terms_agreed) => patch({ terms_agreed })} disabled={disabled} />
    </>
  );
}
