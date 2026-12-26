import type { ComponentProps } from "react";
import type { LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tooltip } from "@/components/ui/tooltip";

type ActionProps = Pick<ComponentProps<typeof Button>, "onClick" | "disabled" | "aria-expanded" | "aria-controls"> & {
  icon: LucideIcon;
  label: string;
  "data-action"?: string;
  spinning?: boolean;
  visibleLabel?: boolean;
};

export function InsightToolbarAction({ icon: Icon, label, spinning, visibleLabel, ...props }: ActionProps) {
  return (
    <Tooltip content={label}>
      <Button type="button" variant={props["aria-expanded"] ? "subtle" : "ghost"} size={visibleLabel ? "sm" : "icon-sm"} aria-label={label} {...props}>
        <Icon className={spinning ? "size-4 motion-safe:animate-spin" : "size-4"} strokeWidth={1.75} aria-hidden="true" />
        {visibleLabel && label}
      </Button>
    </Tooltip>
  );
}
