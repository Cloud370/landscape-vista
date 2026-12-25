import { cva, type VariantProps } from "class-variance-authority";
import type { LucideIcon } from "lucide-react";
import type { HTMLAttributes, ReactNode } from "react";
import { cn } from "@/lib/utils";

const cardVariants = cva(
  "rounded-[var(--radius-card)] border border-hairline bg-surface shadow-card",
  {
    variants: {
      padding: {
        none: "",
        xs: "px-3.5 py-2.5",
        sm: "p-3.5",
        md: "p-4",
      },
      tone: {
        default: "",
        subtle: "border-transparent bg-surface-subtle shadow-none",
        warn: "border-warn/20 bg-warn/6 shadow-none",
        danger: "border-danger/20 bg-danger/6 shadow-none",
      },
    },
    defaultVariants: {
      padding: "md",
      tone: "default",
    },
  },
);

interface CardProps
  extends HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof cardVariants> {}

export function Card({ className, padding, tone, ...props }: CardProps) {
  return (
    <div
      data-slot="card"
      className={cn(cardVariants({ padding, tone }), className)}
      {...props}
    />
  );
}

export function CardTitle({ icon: Icon, children }: { icon: LucideIcon; children: ReactNode }) {
  return (
    <h2 className="flex min-w-0 items-center gap-2 text-sm font-semibold">
      <Icon className="size-4 shrink-0 text-accent" strokeWidth={1.7} aria-hidden="true" />
      {children}
    </h2>
  );
}

export function CardHeader({
  children,
  actions,
  wrap = false,
}: {
  children: ReactNode;
  actions?: ReactNode;
  wrap?: boolean;
}) {
  return (
    <div
      data-slot="card-header"
      className={cn(
        "flex items-center justify-between gap-2 border-b border-hairline px-4 py-3",
        (wrap || actions) && "flex-wrap",
      )}
    >
      {actions ? (
        <>
          <div className="min-w-0 flex-1">{children}</div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>
        </>
      ) : (
        children
      )}
    </div>
  );
}
