import { cva, type VariantProps } from "class-variance-authority";
import type { HTMLAttributes } from "react";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex shrink-0 items-center gap-1.5 rounded-[var(--radius-badge)] border font-medium whitespace-nowrap",
  {
    variants: {
      variant: {
        neutral: "border-hairline bg-surface-subtle text-muted",
        accent: "border-transparent bg-accent-soft text-accent",
        healthy: "border-transparent bg-healthy-soft text-healthy",
        warn: "border-transparent bg-warn-soft text-warn",
        danger: "border-transparent bg-danger-soft text-danger",
      },
      size: {
        sm: "px-1.5 py-0.5 text-[11px] leading-tight",
        md: "px-2 py-0.5 text-xs leading-tight",
      },
      quiet: {
        true: "border-transparent bg-transparent px-0 text-ink",
      },
    },
    defaultVariants: {
      variant: "neutral",
      size: "sm",
    },
  },
);

interface BadgeProps
  extends HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {
  dot?: boolean;
}

export function Badge({
  className,
  variant,
  size,
  quiet,
  dot = false,
  children,
  ...props
}: BadgeProps) {
  return (
    <span
      data-slot="badge"
      className={cn(badgeVariants({ variant, size, quiet }), className)}
      {...props}
    >
      {dot ? (
        <span
          aria-hidden="true"
          className={cn(
            "h-1.5 w-1.5 shrink-0 rounded-full",
            variant === "healthy" && "bg-healthy",
            variant === "warn" && "bg-warn",
            variant === "danger" && "bg-danger",
            variant === "accent" && "bg-accent",
            (!variant || variant === "neutral") && "bg-muted",
          )}
        />
      ) : null}
      {children}
    </span>
  );
}
