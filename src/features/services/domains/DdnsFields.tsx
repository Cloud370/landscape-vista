import { useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Plus, X } from "lucide-react";
import type { ApiDdnsJob, ApiDdnsSource, DnsProviderProfile } from "@/lib/domain/domains";
import { Button } from "@/components/ui/button";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { FormError } from "@/components/ui/input";
import { SwitchRow } from "@/components/ui/switch";
import { fetchDdnsSourceChoices } from "@/lib/api/domains";
import { queryKeys } from "@/lib/query-keys";
import { DraftInput, DraftSelect, FieldGrid, useDraftFields, type Choice, type DraftFieldsProps } from "./EditorFields";
import { providerCredentialFields, providerCredentials, providerDefaults, providerKind, type AutomatedProvider, type ProviderKind } from "./editor-model";

export function ProviderFields(props: DraftFieldsProps<DnsProviderProfile>) {
  const { t, draft, disabled, invalid, patch } = useDraftFields(props);
  const kind = providerKind(draft.provider_config);
  const credentials = kind === "manual" ? {} : providerCredentials(draft.provider_config, kind);
  const fields = kind === "manual" ? [] : providerCredentialFields(kind);
  return (
    <>
      <FieldGrid>
        <DraftInput name="name" value={draft.name} invalid={invalid("name")} disabled={disabled} onChange={(name) => patch({ name })} />
        <DraftSelect name="providerType" guideTopic="dnsProviders" value={kind} disabled={disabled} options={(Object.keys(providerDefaults) as ProviderKind[])
          .map((value) => ({ value, label: t(`domains.providerType.${value}`) }))}
          onChange={(value) => value !== "manual" && value !== kind && patch({ provider_config: providerDefaults[value] })} />
      </FieldGrid>
      {invalid("provider_config") && fields.length === 0 && <FormError>{t("domains.validation.provider_config")}</FormError>}
      <FieldGrid>
        {fields.map((field) => (
          <DraftInput key={field} name={field} value={credentials?.[field]} disabled={disabled} invalid={invalid(field) || (invalid("provider_config") && !credentials[field]?.trim())}
            multiline={field === "service_account_json"} secret={field !== "region" && field !== "access_key_id" && field !== "secret_id"}
            onChange={(value) => patch({ provider_config: { [kind]: { ...credentials, [field]: value } } as AutomatedProvider })} />
        ))}
      </FieldGrid>
      <FieldGrid>
        <DraftInput name="ttl" numeric optional disabled={disabled} invalid={invalid("ddns_default_ttl")} value={draft.ddns_default_ttl}
          onChange={(value) => patch({ ddns_default_ttl: value ? Number(value) : undefined })} />
        <DraftInput name="remark" value={draft.remark} onChange={(remark) => patch({ remark })} disabled={disabled} />
      </FieldGrid>
    </>
  );
}

export function DdnsFields({ providers, ...props }: DraftFieldsProps<ApiDdnsJob> & { providers: Choice[] }) {
  const { t, draft, disabled, invalid, patch } = useDraftFields(props);
  const choices = useQuery({ queryKey: [...queryKeys.domains.all, "source-choices"], queryFn: ({ signal }) => fetchDdnsSourceChoices(signal) });
  const sequence = useRef(0);
  const [sourceKeys, setSourceKeys] = useState(() => draft.sources.map((_, index) => `existing-${index}`));
  const [recordKeys, setRecordKeys] = useState(() => (draft.records ?? []).map((_, index) => `existing-${index}`));
  const records = draft.records ?? [];
  const patchSource = (index: number, source: ApiDdnsSource) => patch({ sources: draft.sources.map((item, at) => at === index ? source : item) });
  return (
    <>
      <FieldGrid>
        <DraftInput name="name" value={draft.name} onChange={(name) => patch({ name })} invalid={invalid("name")} disabled={disabled} />
        <DraftInput name="zone_name" value={draft.zone_name} onChange={(zone_name) => patch({ zone_name })} invalid={invalid("zone_name")} disabled={disabled} />
        <DraftSelect name="provider_profile_id" searchable guideTopic="dnsProviders" value={draft.provider_profile_id} options={providers} onChange={(provider_profile_id) => patch({ provider_profile_id })}
          invalid={invalid("provider_profile_id")} disabled={disabled} />
        <DraftInput name="ttl" value={draft.ttl} onChange={(value) => patch({ ttl: value ? Number(value) : undefined })} numeric optional invalid={invalid("ttl")} disabled={disabled} />
        <DraftInput name="max_ips_per_record" value={draft.max_ips_per_record}
          onChange={(value) => patch({ max_ips_per_record: value ? Number(value) : undefined })} numeric optional invalid={invalid("max_ips_per_record")} disabled={disabled} />
        <SwitchRow label={t("domains.fields.enabled")} info={t("domains.hint.ddns")} checked={draft.enable ?? true}
          onChange={(enable) => patch({ enable })} disabled={disabled} />
      </FieldGrid>
      <fieldset className="grid min-w-0 gap-2 border-t border-hairline pt-2">
        <legend className="pr-2 text-xs font-semibold">
          <span className="inline-flex items-center gap-1">
            {t("domains.fields.sources")}
            <GuideHoverCard topic="dynamicDns" facts={[]} />
          </span>
        </legend>
        {invalid("sources") && <FormError>{t("domains.validation.sources")}</FormError>}
        {choices.isError && <div className="flex flex-wrap items-center justify-between gap-2">
          <FormError>{t("domains.sourceLoadError")}</FormError>
          <Button type="button" size="xs" onClick={() => void choices.refetch()}>{t("domains.action.retry")}</Button>
        </div>}
        {draft.sources.map((source, index) => {
          const wan = source.t === "local_wan";
          const link = wan ? source.link_id : source.wan_pd_link_id;
          return (
            <div key={sourceKeys[index]} className="grid min-w-0 gap-2 border-b border-hairline pb-2 last:border-b-0">
              <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-start gap-2">
                <div className="min-w-0 flex-1">
                  <FieldGrid>
                    <DraftSelect name="sourceType" value={source.t}
                      options={[{ value: "local_wan", label: t("domains.localWan") }, { value: "enrolled_device", label: t("domains.fixedDevice") }]}
                      onChange={(value) => {
                        if (value === source.t) return;
                        patchSource(index, value === "local_wan" ? { t: value, link_id: link, family: source.family }
                          : { t: value, wan_pd_link_id: link, device_id: "", family: "ipv6" });
                      }} disabled={disabled} />
                    <DraftSelect name="family" value={source.family} invalid={invalid(`sources.${index}.family`)}
                      options={wan ? [{ value: "ipv4", label: "IPv4" }, { value: "ipv6", label: "IPv6" }] : [{ value: "ipv6", label: "IPv6" }]}
                      onChange={(family) => patchSource(index, { ...source, family })} disabled={disabled} />
                  </FieldGrid>
                </div>
                <Button type="button" variant="ghost" size="icon-sm" className="mt-7"
                  aria-label={t("domains.action.removeSource")} disabled={disabled} onClick={() => {
                    setSourceKeys(sourceKeys.filter((_, at) => at !== index));
                    patch({ sources: draft.sources.filter((_, at) => at !== index) });
                  }}><X className="size-3.5" aria-hidden="true" /></Button>
              </div>
              <FieldGrid>
                <DraftSelect name={wan ? "wanLink" : "pdLink"} searchable value={link}
                  invalid={invalid(`sources.${index}.${wan ? "link_id" : "wan_pd_link_id"}`)} options={choices.data?.links ?? []}
                  onChange={(value) => patchSource(index, wan ? { ...source, link_id: value } : { ...source, wan_pd_link_id: value })} disabled={disabled} />
                {!wan && <DraftSelect name="device" searchable value={source.device_id} invalid={invalid(`sources.${index}.device_id`)} options={choices.data?.devices ?? []}
                  onChange={(device_id) => patchSource(index, { ...source, device_id })} disabled={disabled} />}
              </FieldGrid>
            </div>
          );
        })}
        <div><Button type="button" size="xs" disabled={disabled} onClick={() => {
          setSourceKeys([...sourceKeys, `new-${++sequence.current}`]);
          patch({ sources: [...draft.sources, { t: "local_wan", family: "ipv4", link_id: "" }] });
        }}><Plus className="size-3.5" />{t("domains.action.addSource")}</Button></div>
      </fieldset>
      <fieldset className="grid min-w-0 gap-2 border-t border-hairline pt-2">
        <legend className="pr-2 text-xs font-semibold">{t("domains.fields.records")}</legend>
        {invalid("records") && <FormError>{t("domains.validation.records")}</FormError>}
        {records.map((record, index) => {
          const change = (next: typeof record) => patch({ records: records.map((item, at) => at === index ? next : item) });
          return (
            <div key={recordKeys[index]} className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto_auto] items-start gap-2">
              <div className="min-w-0"><DraftInput name="record" invalid={invalid(`records.${index}.name`)} value={record.name} onChange={(name) => change({ ...record, name })} disabled={disabled} /></div>
              <div className="mt-6"><SwitchRow label={t("domains.fields.enabled")} info={t("domains.hint.record")} checked={record.enable ?? true}
                onChange={(enable) => change({ ...record, enable })} disabled={disabled} /></div>
              <Button type="button" variant="ghost" size="icon-sm" className="mt-7"
                aria-label={t("domains.action.removeRecord")} disabled={disabled} onClick={() => {
                  setRecordKeys(recordKeys.filter((_, at) => at !== index));
                  patch({ records: records.filter((_, at) => at !== index) });
                }}><X className="size-3.5" aria-hidden="true" /></Button>
            </div>
          );
        })}
        <div><Button type="button" size="xs" disabled={disabled} onClick={() => {
          setRecordKeys([...recordKeys, `new-${++sequence.current}`]);
          patch({ records: [...records, { name: "", enable: true }] });
        }}><Plus className="size-3.5" />{t("domains.action.addRecord")}</Button></div>
      </fieldset>
    </>
  );
}
