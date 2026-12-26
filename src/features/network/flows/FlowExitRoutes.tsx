import { useTranslation } from "react-i18next";
import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import type { CrossbarExitItem } from "./flows-workbench-model";

export function FlowExitRoutes({ exit, compact = false }: { exit: CrossbarExitItem; compact?: boolean }) {
  const { t } = useTranslation();
  return (
    <span data-slot="exit-route-observations" className={cn("flex items-center text-xs text-muted", compact ? "shrink-0 gap-1" : "flex-wrap gap-x-3 gap-y-1")}>
      {([["ipv4", exit.ipv4Route], ["ipv6", exit.ipv6Route]] as const).map(([family, route]) => {
        const observed = route.state === "observed";
        const unhealthy = observed && route.health === "unhealthy";
        const fault = route.state === "read_failed" || route.state === "missing";
        const label = `${t(`networkFlows.detail.${family}`)} ${t(`networkFlows.detail.route.${observed && route.isDefault ? "defaultObserved" : route.state}`)}${unhealthy ? ` · ${t("networkFlows.detail.route.unhealthy")}` : ""}`;
        const color = unhealthy ? "text-danger" : fault ? "text-warn" : observed && route.health === "healthy" ? "text-healthy" : "text-hint";
        const mark = (
          <span key={family} data-family={family} data-route-state={route.state} aria-label={compact ? label : undefined}
            className={cn(color, compact && "grid size-4 place-items-center rounded-badge border border-current/30 font-mono text-[10px] leading-none",
              compact && observed && route.isDefault && "bg-surface-subtle font-semibold")}>
            {compact ? family === "ipv4" ? "4" : "6" : label}
          </span>
        );
        return compact ? <Tooltip key={family} content={label}>{mark}</Tooltip> : mark;
      })}
    </span>
  );
}
