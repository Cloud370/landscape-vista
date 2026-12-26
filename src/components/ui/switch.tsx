import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

type SwitchProps = Pick<
  ComponentProps<"button">,
  "id" | "disabled" | "className" | "aria-label" | "aria-labelledby" | "aria-describedby"
> & {
  checked: boolean;
  size?: "sm" | "md";
  onCheckedChange: (checked: boolean) => void;
};

export function Switch({
  checked,
  size = "md",
  onCheckedChange,
  className,
  ...props
}: SwitchProps) {
  return (
    <button
      {...props}
      type="button"
      data-slot="switch"
      role="switch"
      aria-checked={checked}
      onClick={() => onCheckedChange(!checked)}
      className={cn(
        "inline-flex shrink-0 cursor-pointer items-center rounded-full p-0.5 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-none",
        size === "sm" ? "h-4.5 w-8" : "h-5 w-9",
        checked ? "bg-accent" : "bg-switch-off",
        className,
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          "pointer-events-none rounded-full bg-surface shadow-control transition-transform motion-reduce:transition-none",
          size === "sm" ? "size-3.5" : "size-4",
          checked && (size === "sm" ? "translate-x-3.5" : "translate-x-4"),
        )}
      />
    </button>
  );
}
