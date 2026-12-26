import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

interface DataViewProps {
  header?: ReactNode;
  toolbar?: ReactNode;
  activeFilters?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
  variant?: "card" | "embedded";
  dataSlot?: string;
  className?: string;
}

export function DataView({
  header,
  toolbar,
  activeFilters,
  footer,
  children,
  variant = "card",
  dataSlot = "data-view",
  className,
}: DataViewProps) {
  return (
    <section
      data-slot={dataSlot}
      data-variant={variant}
      className={cn(
        "@container/dataview min-w-0",
        variant === "card"
          ? "rounded-card border border-hairline bg-surface pt-3.5 pb-1.5 shadow-card"
          : "border-t border-hairline pt-3.5 pb-1.5",
        className,
      )}
    >
      {header ? (
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 pb-2.5 sm:px-5 lg:px-6">
          {header}
        </div>
      ) : null}
      {toolbar ? <div data-slot="data-view-toolbar" className="px-4 pb-2.5 sm:px-5">{toolbar}</div> : null}
      {activeFilters ? <div className="px-4 pb-2.5 sm:px-5 lg:px-6">{activeFilters}</div> : null}
      <div className="min-w-0">{children}</div>
      {footer ? <div className="min-w-0">{footer}</div> : null}
    </section>
  );
}
