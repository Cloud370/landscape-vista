import { cn } from "@/lib/utils";

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  disabled?: boolean;
}

interface SegmentedControlProps<T extends string> {
  options: readonly SegmentedOption<T>[];
  value: T;
  onChange: (next: T) => void;
  ariaLabel: string;
  variant?: "compact" | "field";
  size?: "xs" | "sm";
  disabled?: boolean;
  className?: string;
}

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  size = "xs",
  variant = "compact",
  disabled: groupDisabled = false,
  className,
}: SegmentedControlProps<T>) {
  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      data-slot="segmented-control"
      className={cn(
        "inline-flex max-w-full items-center overflow-x-auto rounded-[var(--radius-control)] bg-surface-subtle p-0.5",
        variant === "field" ? "h-9 w-full items-stretch border border-hairline max-md:h-10" : "h-8",
        className,
      )}
    >
      {options.map((opt) => {
        const active = opt.value === value;
        const disabled = Boolean(groupDisabled || opt.disabled);
        return (
          <button
            key={opt.value}
            type="button"
            role="radio"
            aria-checked={active}
            disabled={disabled}
            onClick={() => { if (!disabled) onChange(opt.value); }}
            className={cn(
              "rounded-[var(--radius-badge)] font-medium transition-colors",
              variant === "field" ? "min-w-0 flex-1 px-1 text-sm max-md:text-base [overflow-wrap:anywhere]" : "shrink-0 whitespace-nowrap",
              disabled ? "cursor-not-allowed opacity-45" : "cursor-pointer",
              variant === "compact" && (size === "xs" ? "px-2 py-1.5 text-xs sm:px-2.5 sm:py-1" : "px-3 py-1 text-xs"),
              active
                ? "bg-surface text-ink shadow-control"
                : disabled
                  ? "text-hint"
                  : "text-muted hover:text-ink",
            )}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
