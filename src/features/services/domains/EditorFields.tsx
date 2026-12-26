import { useId, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { FormField, Input, PasswordInput } from "@/components/ui/input";
import { SelectMenu } from "@/components/ui/select-menu";
import { SegmentedControl } from "@/components/ui/segmented-control";
import type { GuideTopic } from "@/lib/guide/registry";

export type Choice<T extends string = string> = { value: T; label: string };
export type DraftFieldsProps<T> = { draft: T; setDraft: (value: T) => void; errors: readonly string[]; disabled: boolean };

interface FieldProps {
  name: string;
  invalid?: boolean;
  disabled?: boolean;
}

export function DraftInput({ name, invalid, disabled, value, onChange, multiline, secret, numeric, optional }: FieldProps & {
  value: string | number | undefined; onChange: (value: string) => void;
  multiline?: boolean; secret?: boolean; numeric?: boolean; optional?: boolean;
}) {
  const { t } = useTranslation();
  const id = useId();
  const [numberText, setNumberText] = useState<string>();
  const display = numeric && numberText !== undefined && (Object.is(Number(numberText), value)
    || (numberText === "" && (value === undefined || Number.isNaN(value)))) ? numberText : value;
  const props = {
    id, disabled, value: display ?? "",
    "aria-invalid": Boolean(invalid),
    "aria-describedby": invalid ? `${id}-error` : undefined,
    placeholder: optional ? t("domains.value.default") : undefined,
  };
  const InputControl = secret ? PasswordInput : Input;
  return (
    <FormField htmlFor={id} label={t(`domains.fields.${name}`)} error={invalid ? t(`domains.validation.${name}`, { defaultValue: t("domains.validation.generic") }) : undefined}>
      {multiline ? (
        <textarea {...props} rows={3} autoComplete="off" spellCheck={false}
          className="min-w-0 rounded-control border border-hairline bg-surface px-3 py-2 font-mono text-base outline-accent focus-visible:outline-2 aria-invalid:border-danger md:text-sm"
          onChange={(event) => onChange(event.target.value)} />
      ) : (
        <InputControl {...props} inputMode={numeric ? "numeric" : undefined} autoComplete={secret ? "new-password" : "off"}
          onChange={(event) => {
            if (numeric) setNumberText(event.target.value);
            onChange(event.target.value);
          }} />
      )}
    </FormField>
  );
}

export function DraftSelect<T extends string>({ name, invalid, disabled, value, options, searchable, guideTopic, onChange }: FieldProps & {
  value: T; options: readonly Choice<T>[]; searchable?: boolean; guideTopic?: GuideTopic; onChange: (value: T) => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const label = t(`domains.fields.${name}`);
  const available = value && !options.some((option) => option.value === value)
    ? [...options, { value, label: t("domains.unavailableOption", { value }) }]
    : options;
  return (
    <FormField htmlFor={id} label={label} guideTopic={guideTopic} error={invalid ? t(`domains.validation.${name}`, { defaultValue: t("domains.validation.generic") }) : undefined}>
      <SelectMenu id={id} variant="field" label={label} value={value} disabled={disabled}
        options={available} searchable={searchable} onChange={onChange} aria-invalid={Boolean(invalid)} aria-describedby={invalid ? `${id}-error` : undefined} />
    </FormField>
  );
}

export function DraftSegment<T extends string>({ name, value, options, onChange, disabled }: FieldProps & {
  value: T; options: readonly Choice<T>[]; onChange: (value: T) => void;
}) {
  const { t } = useTranslation();
  const label = t(`domains.fields.${name}`);
  return <div className="grid min-w-0 content-start gap-1.5">
    <span className="text-[13px] font-medium">{label}</span>
    <SegmentedControl variant="field" value={value} options={options} ariaLabel={label} onChange={onChange} disabled={disabled} />
  </div>;
}

export function FieldGrid({ children }: { children: ReactNode }) {
  return <div className="grid min-w-0 items-start gap-3 sm:grid-cols-2">{children}</div>;
}

export function useDraftFields<T extends object>({ draft, setDraft, disabled, errors }: DraftFieldsProps<T>) {
  const { t } = useTranslation();
  return {
    t, draft, disabled,
    invalid: (key: string) => errors.includes(key),
    patch: (changes: Partial<T>) => setDraft({ ...draft, ...changes }),
  };
}
