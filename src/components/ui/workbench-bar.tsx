import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

interface WorkbenchBarProps {
  views?: ReactNode;
  scope?: ReactNode;
  search?: ReactNode;
  meta?: ReactNode;
  liveLock?: ReactNode;
  actions?: ReactNode;
}

export function WorkbenchBar({ views, scope, search, meta, liveLock, actions }: WorkbenchBarProps) {
  return (
    <div data-slot="workbench-bar" className="@container/workbench-bar">
      <div className="flex min-h-12 min-w-0 flex-col justify-center gap-x-2.5 gap-y-1.5 border-b border-hairline py-1.5 @min-[44rem]/workbench-bar:flex-row @min-[44rem]/workbench-bar:items-center @min-[44rem]/workbench-bar:py-0">
        {(views || meta || actions) && (
          <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1.5 sm:gap-x-2 @min-[44rem]/workbench-bar:contents">
            {views && <div className="min-w-0 max-w-full sm:shrink-0">{views}</div>}
            {views && (scope || search) && (
              <span aria-hidden="true" className="hidden h-4 w-px shrink-0 bg-hairline @min-[44rem]/workbench-bar:block" />
            )}
            {meta && <div className="order-3 min-w-0 text-xs whitespace-nowrap tabular-nums text-muted">{meta}</div>}
            {actions && <div className="order-5 ml-auto flex shrink-0 items-center gap-1.5">{actions}</div>}
          </div>
        )}
        {(scope || search || liveLock) && (
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1.5 @min-[44rem]/workbench-bar:contents">
            {scope && (
              <div
                className={cn(
                  "order-1 flex min-w-0",
                  search
                    ? cn("@min-[44rem]/workbench-bar:max-w-[16rem]", liveLock ? "max-w-[55%]" : "max-w-[45%]")
                    : cn("@min-[44rem]/workbench-bar:max-w-[22rem]", liveLock ? "max-w-[65%]" : "max-w-full flex-1"),
                )}
              >
                {scope}
              </div>
            )}
            {search && (
              <div
                className={cn(
                  "order-2 min-w-0 flex-1 @min-[44rem]/workbench-bar:max-w-52",
                  scope && liveLock && "order-last basis-full @min-[44rem]/workbench-bar:order-2 @min-[44rem]/workbench-bar:basis-auto",
                )}
              >
                {search}
              </div>
            )}
            {liveLock && <div className="order-4 ml-auto flex shrink-0 items-center">{liveLock}</div>}
          </div>
        )}
      </div>
    </div>
  );
}

export function WorkbenchViewTabs<T extends string>({ label, items, value, onChange }: {
  label: string;
  items: readonly { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div data-slot="workbench-view-tabs" role="group" aria-label={label} className="flex min-w-0 flex-wrap items-center gap-0.5 sm:shrink-0 sm:flex-nowrap sm:gap-1">
      {items.map((item) => (
        <button
          key={item.value}
          type="button"
          aria-pressed={item.value === value}
          className={cn(
            "h-8 shrink-0 cursor-pointer rounded-control px-1.5 text-xs font-medium whitespace-nowrap outline-accent focus-visible:outline-2 sm:px-2",
            item.value === value ? "bg-accent-soft text-accent" : "text-muted hover:bg-surface-subtle hover:text-ink",
          )}
          onClick={() => onChange(item.value)}
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}
