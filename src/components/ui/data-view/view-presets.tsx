import { Fragment } from "react";
import { cn } from "@/lib/utils";

export interface ViewPresetItem {
  id: string;
  label: string;
  count?: number;
  disabled?: boolean;
  dividerBefore?: boolean;
}

interface ViewPresetsProps {
  items: readonly ViewPresetItem[];
  value: string | null;
  onChange: (id: string) => void;
  ariaLabel: string;
  className?: string;
}

export function ViewPresets({
  items,
  value,
  onChange,
  ariaLabel,
  className,
}: ViewPresetsProps) {
  if (items.length === 0) return null;

  return (
    <div
      data-slot="view-presets"
      role="tablist"
      aria-label={ariaLabel}
      className={cn(
        "flex max-w-full items-center gap-1 overflow-x-auto py-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
        className,
      )}
    >
      {items.map((item) => {
        const active = item.id === value;
        const disabled = Boolean(item.disabled && !active);
        return (
          <Fragment key={item.id}>
            {item.dividerBefore ? (
              <span
                aria-hidden="true"
                data-slot="view-preset-divider"
                className="mx-1 h-4 w-px shrink-0 bg-hairline"
              />
            ) : null}
            <button
              type="button"
              role="tab"
              aria-selected={active}
              disabled={disabled}
              onClick={() => onChange(item.id)}
              className={cn(
                "inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-control border px-2.5 text-xs font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-accent",
                active
                  ? "border-accent/25 bg-accent-soft text-accent"
                  : "border-transparent bg-surface-subtle/75 text-muted hover:bg-surface-subtle hover:text-ink",
                disabled && "cursor-not-allowed opacity-50 hover:bg-surface-subtle/75 hover:text-muted",
              )}
            >
              <span>{item.label}</span>
              {item.count !== undefined ? (
                <span
                  className={cn(
                    "text-[0.6875rem] tabular-nums",
                    active ? "text-accent/80" : "text-hint",
                  )}
                >
                  {item.count}
                </span>
              ) : null}
            </button>
          </Fragment>
        );
      })}
    </div>
  );
}
