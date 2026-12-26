import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { cn } from "@/lib/utils";
import {
  portFilters, protocolFilters, statusFilters, type facetSecurityRules,
  type SecurityPortFilter, type SecurityProtocolFilter, type SecurityStatusFilter,
} from "./security-workbench-model";

type Facets = ReturnType<typeof facetSecurityRules>;

export function SecurityFilters({ facets, protocol, status, port, onProtocol, onStatus, onPort, onClear }: {
  facets: Facets;
  protocol: SecurityProtocolFilter;
  status: SecurityStatusFilter;
  port: SecurityPortFilter;
  onProtocol: (value: SecurityProtocolFilter) => void;
  onStatus: (value: SecurityStatusFilter) => void;
  onPort: (value: SecurityPortFilter) => void;
  onClear?: () => void;
}) {
  const { t } = useTranslation();

  function filter(label: string, count: number, pressed: boolean, change: () => void, warning = false) {
    return (
      <button key={label} type="button" aria-pressed={pressed} onClick={change}
        className={cn("inline-flex h-8 shrink-0 cursor-pointer items-center gap-1 rounded-control px-1.5 text-xs whitespace-nowrap xl:px-2 outline-accent focus-visible:outline-2 max-md:h-7",
          pressed ? "bg-accent-soft font-medium text-accent" : warning ? "bg-warn/10 font-medium text-warn" : "text-muted hover:bg-surface-subtle hover:text-ink")}>
        {label}
        <span className="font-mono text-[11px] tabular-nums">{count}</span>
      </button>
    );
  }

  return (
    <div data-slot="security-quick-filters"
      className="flex items-center gap-3 overflow-x-auto border-b border-hairline px-4 sm:px-5 py-1.5">
      <div role="group" aria-label={t("networkSecurity.quick.protocolLabel")} className="flex shrink-0 items-center gap-1">
        {protocolFilters.map((value) => filter(t(`networkSecurity.quick.protocol.${value}`), facets.protocols[value],
          protocol === value, () => onProtocol(value)))}
      </div>
      <div role="group" aria-label={t("networkSecurity.quick.statusLabel")} className="flex shrink-0 items-center gap-1 border-l border-hairline pl-3">
        {statusFilters.map((value) => filter(t(`networkSecurity.quick.status.${value}`), facets.statuses[value],
          status === value, () => onStatus(value)))}
      </div>
      <div role="group" aria-label={t("networkSecurity.quick.portLabel")} className="flex shrink-0 items-center gap-1 border-l border-hairline pl-3">
        {portFilters.map((value) => filter(t(`networkSecurity.quick.port.${value}`), facets.ports[value],
          port === value, () => onPort(port === value ? "all" : value), value === "risk" && facets.ports.risk > 0))}
        <GuideHoverCard
          topic="ipv6AllPorts"
          facts={[
            { label: t("networkSecurity.quick.port.risk"), value: facets.ports.risk },
          ]}
        />
      </div>
      {onClear && <Button type="button" variant="link" size="xs" onClick={onClear}>{t("networkSecurity.search.clearFilters")}</Button>}
    </div>
  );
}
