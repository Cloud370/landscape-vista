import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

interface WorkbenchBarProps {
  heading?: ReactNode;
  headingMeta?: ReactNode;
  views?: ReactNode;
  scope?: ReactNode;
  search?: ReactNode;
  meta?: ReactNode;
  tools?: ReactNode;
  actions?: ReactNode;
  compact?: boolean;
  inline?: boolean;
}

export function WorkbenchBar({ heading, headingMeta, views, scope, search, meta, tools, actions, compact = false, inline = false }: WorkbenchBarProps) {
  const hasControls = views || scope || search || meta || tools || (!heading && actions);
  return (
    <div data-slot="workbench-bar" className="@container/workbench-bar grid min-w-0 gap-3 border-b border-hairline px-4 py-2.5 sm:px-5 sm:py-3">
      <div className={cn("contents", compact && "@min-[62rem]/workbench-bar:grid @min-[62rem]/workbench-bar:grid-cols-[auto_minmax(0,1fr)_auto] @min-[62rem]/workbench-bar:items-center @min-[62rem]/workbench-bar:gap-3")}>
        {heading && (
          <div data-slot="workbench-heading" className={cn("flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2",
            compact && "grid grid-cols-[minmax(0,1fr)_auto] @min-[62rem]/workbench-bar:contents")}>
            <div className={cn("flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1",
              compact && "@min-[62rem]/workbench-bar:col-start-1 @min-[62rem]/workbench-bar:row-start-1 @min-[62rem]/workbench-bar:grid @min-[62rem]/workbench-bar:gap-0.5")}>
              {heading}
              {headingMeta && <div className="min-w-0 text-xs tabular-nums text-muted">{headingMeta}</div>}
            </div>
            {actions && <div className={cn("ml-auto flex flex-wrap items-center gap-2",
              compact && "@min-[62rem]/workbench-bar:col-start-3 @min-[62rem]/workbench-bar:row-start-1")}>{actions}</div>}
          </div>
        )}
        {hasControls && (
          <div data-slot="workbench-controls" className={cn("flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2",
            compact && "@min-[62rem]/workbench-bar:col-start-2 @min-[62rem]/workbench-bar:row-start-1 @min-[62rem]/workbench-bar:flex-nowrap")}>
            {views && <div className={cn("min-w-0 max-w-full", inline && "sm:shrink-0")}>{views}</div>}
            {scope && <div className={cn("flex min-w-0 max-w-full", search && "max-w-[45%] sm:max-w-64", compact && "@min-[62rem]/workbench-bar:max-w-36")}>{scope}</div>}
            {search && <div className={cn("min-w-32 sm:max-w-80", inline ? "flex-[1_1_8rem]" : "flex-[1_1_11rem]", compact && "@min-[62rem]/workbench-bar:min-w-52")}>{search}</div>}
            {meta && <div className="min-w-0 text-xs tabular-nums text-muted">{meta}</div>}
            {(tools || (!heading && actions)) && (
              <div className={cn("ml-auto flex min-w-0 flex-wrap items-center gap-2", inline && "md:shrink-0 md:flex-nowrap", compact && "@min-[62rem]/workbench-bar:shrink-0")}>
                {tools}
                {!heading && actions}
              </div>
            )}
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
    <div data-slot="workbench-view-tabs" role="group" aria-label={label} className="flex min-w-0 flex-wrap items-center gap-1 sm:shrink-0 sm:flex-nowrap">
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
