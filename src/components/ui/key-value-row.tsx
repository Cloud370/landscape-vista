import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

interface KeyValueRowProps {
  label: ReactNode;
  children: ReactNode;
  variant?: "detail" | "compact" | "status";
  mono?: boolean;
}

// Render inside a dl. Both long translated labels and unbroken values can wrap.
export function KeyValueRow({ label, children, variant = "detail", mono }: KeyValueRowProps) {
  return (
    <div className={cn("grid min-w-0 items-baseline gap-2 [overflow-wrap:anywhere]",
      variant === "compact" ? "grid-cols-[5rem_minmax(0,1fr)]" : "grid-cols-[fit-content(45%)_minmax(0,1fr)]",
      variant === "detail" && "py-2.5", variant === "status" && "py-2",
    )}>
      <dt className="min-w-0 text-muted">{label}</dt>
      <dd className={cn("min-w-0 text-right font-medium tabular-nums",
        mono && "font-mono", variant === "status" && "flex flex-wrap items-center justify-end gap-1.5",
      )}>{children}</dd>
    </div>
  );
}
