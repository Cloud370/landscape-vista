import { useId, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { FormField, Input } from "@/components/ui/input";
import { SelectMenu } from "@/components/ui/select-menu";
import { fetchGeoOverview } from "@/lib/api/geo";
import { queryKeys } from "@/lib/query-keys";

interface CatalogOption {
  value: string;
  label: string;
  meta?: string | null;
  icon?: ReactNode;
}

export function PolicyCatalogField({
  id, label, value, options, onChange, disabled, invalid, describedBy,
}: {
  id: string;
  label: string;
  value: string;
  options: readonly CatalogOption[];
  onChange: (value: string) => void;
  disabled?: boolean;
  invalid?: boolean;
  describedBy?: string;
}) {
  const { t } = useTranslation();
  const unset = useId();
  const custom = useId();
  const [manual, setManual] = useState(false);
  const typing = options.length === 0 || manual;
  const known = options.some((option) => option.value === value);

  return (
    <>
      {options.length > 0 && (
        <SelectMenu id={typing ? undefined : id} label={label} variant="field" searchable
          aria-invalid={!typing && invalid} aria-describedby={describedBy}
          disabled={disabled} value={manual ? custom : value || unset}
          options={[
            { value: unset, label },
            ...options,
            ...(value && !known ? [{ value, label: value }] : []),
            { value: custom, label: t("networkDns.catalog.custom") },
          ]}
          onChange={(next) => {
            setManual(next === custom);
            if (next !== custom) onChange(next === unset ? "" : next);
          }} />
      )}
      {typing && (
        <Input id={id} type="text" aria-label={label} aria-invalid={invalid} aria-describedby={describedBy}
          autoCapitalize="none" spellCheck={false} value={value} disabled={disabled}
          onChange={(event) => onChange(event.target.value)} />
      )}
    </>
  );
}

export function GeoSourceFields({
  id, kind, name, keyValue, nameLabel, keyLabel, onName, onKey, disabled, invalid, describedBy,
}: {
  id: string;
  kind: "site" | "ip";
  name: string;
  keyValue: string;
  nameLabel: string;
  keyLabel: string;
  onName: (name: string) => void;
  onKey: (key: string) => void;
  disabled?: boolean;
  invalid?: boolean;
  describedBy?: string;
}) {
  const query = useQuery({
    queryKey: queryKeys.geo.all,
    queryFn: ({ signal }) => fetchGeoOverview(signal),
    staleTime: 10_000,
  });
  const catalog = kind === "site" ? query.data?.sites : query.data?.ips;
  const names = Array.from(new Set([
    ...(catalog?.sources.map(({ config }) => config.name) ?? []),
    ...(catalog?.keys?.map((entry) => entry.name) ?? []),
  ])).sort();
  const keys = Array.from(new Set(catalog?.keys?.filter((entry) => entry.name === name.trim())
    .map((entry) => entry.key) ?? [])).sort();

  return (
    <>
      <FormField htmlFor={`${id}-name`} label={nameLabel}>
        <PolicyCatalogField id={`${id}-name`} label={nameLabel} value={name}
          options={names.map((value) => ({ value, label: value }))} onChange={onName}
          disabled={disabled} invalid={invalid} describedBy={describedBy} />
      </FormField>
      <FormField htmlFor={`${id}-key`} label={keyLabel}>
        <PolicyCatalogField id={`${id}-key`} label={keyLabel} value={keyValue}
          options={keys.map((value) => ({ value, label: value }))} onChange={onKey}
          disabled={disabled} invalid={invalid} describedBy={describedBy} />
      </FormField>
    </>
  );
}
