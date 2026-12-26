import { SelectMenu } from "./select-menu";
import { StatusDot } from "./status-dot";

export interface ScopePickerOption<T extends string = string> {
  value: T;
  label: string;
  code?: string;
  count?: string | number;
  statusTone?: "healthy" | "degraded" | "offline" | "muted";
  badge?: string;
  searchText?: string;
}

const tones = { healthy: "healthy", degraded: "warn", offline: "danger", muted: "hint" } as const;

export function ScopePicker<T extends string>({ label, value, onChange, options, all, disabled, searchable }: {
  label: string;
  value: T;
  onChange: (value: T) => void;
  options: readonly ScopePickerOption<T>[];
  all?: ScopePickerOption<T>;
  disabled?: boolean;
  searchable?: boolean;
}) {
  const scopes = all ? [all, ...options] : options;
  return (
    <div data-slot="scope-picker" className="flex min-w-0 max-w-full">
      <SelectMenu
        variant="scope"
        label={label}
        value={value}
        onChange={onChange}
        disabled={disabled}
        searchable={searchable}
        options={scopes.map(({ code, count, statusTone, badge, searchText, ...option }) => ({
          ...option,
          icon: code || statusTone ? (
            <span className="inline-flex shrink-0 items-center gap-1.5">
              {statusTone && <StatusDot tone={tones[statusTone]} size="sm" />}
              {code && <span className="font-mono text-muted">{code}</span>}
            </span>
          ) : undefined,
          meta: count,
          description: badge,
          searchText: [code, count, searchText].filter((part) => part != null).join(" "),
        }))}
      />
    </div>
  );
}
