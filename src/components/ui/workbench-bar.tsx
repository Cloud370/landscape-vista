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
}

export function WorkbenchBar({ heading, headingMeta, views, scope, search, meta, tools, actions, compact = false }: WorkbenchBarProps) {
  const hasControls = views || scope || search || meta || tools || (!heading && actions);
  return (
    <div data-slot="workbench-bar" className={cn("@container/workbench-bar grid min-w-0 gap-2 border-b border-hairline px-4 py-3 sm:gap-3 sm:px-5", !compact && "sm:py-4")}>
      <div className={cn("contents", compact && "@min-[62rem]/workbench-bar:grid @min-[62rem]/workbench-bar:grid-cols-[auto_minmax(0,1fr)_auto] @min-[62rem]/workbench-bar:items-center @min-[62rem]/workbench-bar:gap-4")}>
        {heading && (
          <div data-slot="workbench-heading" className={cn("flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2",
            compact && "grid grid-cols-[minmax(0,1fr)_auto] @min-[62rem]/workbench-bar:contents")}>
            <div className={cn("flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1",
              compact && "@min-[62rem]/workbench-bar:col-start-1 @min-[62rem]/workbench-bar:row-start-1 @min-[62rem]/workbench-bar:grid @min-[62rem]/workbench-bar:gap-0.5")}>
              {heading}
              {headingMeta && <div className="min-w-0 text-xs tabular-nums text-muted">{headingMeta}</div>}
            </div>
            {actions && <div className={cn("ml-auto flex flex-wrap items-center gap-1.5",
              compact && "@min-[62rem]/workbench-bar:col-start-3 @min-[62rem]/workbench-bar:row-start-1")}>{actions}</div>}
          </div>
        )}
        {hasControls && (
          <div data-slot="workbench-controls" className={cn("flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-2",
            compact && "@min-[62rem]/workbench-bar:col-start-2 @min-[62rem]/workbench-bar:row-start-1 @min-[62rem]/workbench-bar:flex-nowrap")}>
            {views && <div className="min-w-0 max-w-full">{views}</div>}
            {scope && <div className={cn("flex min-w-0 max-w-full", search && "max-w-[45%] sm:max-w-64", compact && "@min-[62rem]/workbench-bar:max-w-36")}>{scope}</div>}
            {search && <div className={cn("min-w-32 flex-[1_1_11rem] sm:max-w-80", compact && "@min-[62rem]/workbench-bar:min-w-52")}>{search}</div>}
            {meta && <div className="min-w-0 text-xs tabular-nums text-muted">{meta}</div>}
            {(tools || (!heading && actions)) && (
              <div className={cn("ml-auto flex min-w-0 flex-wrap items-center gap-1.5", compact && "@min-[62rem]/workbench-bar:shrink-0")}>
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
