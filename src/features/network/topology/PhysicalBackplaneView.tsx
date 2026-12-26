import type { RefObject } from "react";
import {
  AlertTriangle,
  Cable,
  Info,
  Layers,
  Plus,
  Power,
  ShieldCheck,
  Tags,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { StatusDot } from "@/components/ui/status-dot";
import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import type {
  InterfaceNode,
  PhysicalPortModel,
  PhysicalPortRole,
  TopologySnapshot,
} from "./topology-types";
import {
  formatMacTail,
  orderPhysicalPortRoles,
  PHYSICAL_ROLE_ORDER,
  sortPhysicalPorts,
  type CallerStatusSummary,
} from "./topology-workbench-model";

interface PhysicalBackplaneViewProps {
  physicalPorts: readonly PhysicalPortModel[];
  unmanagedCandidates: readonly InterfaceNode[];
  unmanagedTrayRef: RefObject<HTMLDivElement | null>;
  switchStatus: TopologySnapshot["switchStatus"];
  callerSummary: CallerStatusSummary;
  selectedNodeId: string | null;
  onSelectNode: (nodeId: string) => void;
  onManageInterface: (iface: InterfaceNode) => void;
}

const ROLE_STRIPE_CLASS: Record<PhysicalPortRole, string> = {
  wan: "bg-download",
  pppoe: "bg-accent",
  lan: "bg-upload",
  "bridge-member": "bg-healthy",
  "vlan-parent": "bg-warn",
};

function Rj45PortGlyph({ state }: { state: PhysicalPortModel["state"] }) {
  const isUp = state === "up";
  const isMissing = state === "missing";
  return (
    <svg
      viewBox="0 0 40 30"
      className={cn(
        "h-7 w-9 shrink-0",
        isUp ? "text-ink" : isMissing ? "text-danger/70" : "text-muted/75",
      )}
      fill="none"
      aria-hidden="true"
    >
      {/* Outer RJ45 faceplate frame */}
      <rect
        x="1.5"
        y="1.5"
        width="37"
        height="27"
        rx="3.5"
        stroke="currentColor"
        strokeWidth="1.4"
        fill={isUp ? "var(--vista-accent-soft)" : "var(--vista-surface-subtle)"}
      />
      {/* Top latch keyway */}
      <path
        d="M14 2V6.5H11V9.5H29V6.5H26V2"
        stroke="currentColor"
        strokeWidth="1.25"
        strokeLinejoin="round"
      />
      {/* 8 recessed contact pins */}
      {[10, 12.8, 15.6, 18.4, 21.2, 24, 26.8, 29.6].map((x) => (
        <line
          key={x}
          x1={x}
          y1="21.5"
          x2={x}
          y2="27"
          stroke={isUp ? "var(--vista-accent)" : "currentColor"}
          strokeWidth="1.35"
          strokeLinecap="round"
          opacity={isUp ? 0.9 : 0.45}
        />
      ))}
    </svg>
  );
}

function carrierStateKey(state: PhysicalPortModel["state"]): string {
  switch (state) {
    case "up":
      return "networkTopology.backplane.carrierUp";
    case "down":
      return "networkTopology.backplane.carrierDown";
    case "missing":
      return "networkTopology.backplane.carrierMissing";
    default:
      return "networkTopology.backplane.carrierUnknown";
  }
}

function carrierDotTone(state: PhysicalPortModel["state"]): "healthy" | "danger" | "hint" {
  if (state === "up") return "healthy";
  if (state === "missing") return "danger";
  return "hint";
}

function FaceplatePortTile({
  port,
  callerLevel,
  selected,
  onSelect,
}: {
  port: PhysicalPortModel;
  callerLevel: "critical" | "high" | null;
  selected: boolean;
  onSelect: () => void;
}) {
  const { t } = useTranslation();
  const roles = orderPhysicalPortRoles(port.roles);
  const macTail = formatMacTail(port.mac);
  const vlanCount = port.children.filter((c) => c.kind === "vlan").length;
  const hasPppoe = port.children.some((c) => c.kind === "pppoe") || port.roles.includes("pppoe");
  const isMissing = port.state === "missing";

  const rolesTooltip =
    roles.length > 0
      ? roles.map((r) => t(`networkTopology.backplane.roles.${r}`)).join(" · ")
      : undefined;

  return (
    <button
      type="button"
      data-slot="faceplate-port"
      data-port-name={port.name}
      data-port-state={port.state}
      onClick={onSelect}
      className={cn(
        "group relative flex min-w-0 cursor-pointer flex-col overflow-hidden rounded-card border bg-surface text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40",
        selected
          ? "border-accent bg-accent-soft/45 ring-2 ring-accent/20"
          : isMissing
            ? "border-danger/35 bg-danger-soft/35"
            : "border-hairline hover:border-muted/45",
      )}
    >
      <div className="flex flex-1 flex-col gap-2.5 p-3">
        {/* Top row: Port name + Caller indicator + Boot dot + Carrier LED */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-1.5">
            <span className="truncate font-mono text-[13px] font-semibold text-ink">
              {port.name}
            </span>
            {port.managed === false ? (
              <span className="shrink-0 rounded-badge bg-surface-subtle px-1.5 py-0.5 text-[10px] font-medium text-hint">
                {t("networkTopology.backplane.unmanagedTag")}
              </span>
            ) : null}
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {callerLevel ? (
              <Tooltip
                content={t(
                  callerLevel === "critical"
                    ? "networkTopology.caller.criticalBadge"
                    : "networkTopology.caller.highBadge",
                )}
              >
                <span className="inline-flex items-center">
                  {callerLevel === "critical" ? (
                    <ShieldCheck className="size-3.5 text-accent" strokeWidth={2} aria-hidden="true" />
                  ) : (
                    <AlertTriangle className="size-3.5 text-warn" strokeWidth={2} aria-hidden="true" />
                  )}
                </span>
              </Tooltip>
            ) : null}

            {port.boot !== null ? (
              <Tooltip
                content={t(
                  port.boot
                    ? "networkTopology.backplane.bootEnabledTip"
                    : "networkTopology.backplane.bootDisabledTip",
                )}
              >
                <span
                  className={cn(
                    "inline-flex items-center",
                    port.boot ? "text-accent" : "text-hint/50",
                  )}
                >
                  <Power className="size-3" strokeWidth={2} aria-hidden="true" />
                </span>
              </Tooltip>
            ) : null}

            <StatusDot
              tone={carrierDotTone(port.state)}
              size="md"
              pulse={isMissing}
            />
          </div>
        </div>

        {/* Middle row: RJ45 Glyph + Carrier State + MAC tail */}
        <div className="flex items-center gap-3">
          <Rj45PortGlyph state={port.state} />
          <div className="min-w-0 flex-1 space-y-0.5">
            <div
              className={cn(
                "truncate text-xs font-medium",
                port.state === "up"
                  ? "text-healthy"
                  : isMissing
                    ? "text-danger"
                    : "text-muted",
              )}
            >
              {t(carrierStateKey(port.state))}
            </div>
            {macTail ? (
              <Tooltip content={t("networkTopology.backplane.macFullTip", { mac: port.mac })}>
                <span className="block truncate font-mono text-[11px] text-muted tabular-nums">
                  {macTail}
                </span>
              </Tooltip>
            ) : null}
          </div>
        </div>

        {/* Bottom pills: Zone + Child VLAN / PPPoE pills */}
        <div className="mt-auto flex flex-wrap items-center gap-1 pt-0.5">
          {port.zone && port.zone !== "undefined" ? (
            <span className="rounded-badge bg-surface-subtle px-1.5 py-0.5 font-mono text-[10px] font-medium uppercase text-muted">
              {port.zone}
            </span>
          ) : null}
          {vlanCount > 0 ? (
            <span className="rounded-badge bg-warn-soft px-1.5 py-0.5 font-mono text-[10px] font-medium text-warn">
              {t("networkTopology.backplane.childVlanPill", { count: vlanCount })}
            </span>
          ) : null}
          {hasPppoe ? (
            <span className="rounded-badge bg-accent-soft px-1.5 py-0.5 font-mono text-[10px] font-medium text-accent">
              {t("networkTopology.backplane.childPppoePill")}
            </span>
          ) : null}
        </div>
      </div>

      {/* 3px Multi-Role Bottom Stripe */}
      {rolesTooltip ? (
        <Tooltip content={rolesTooltip}>
          <div
            data-slot="port-role-stripe"
            className="flex h-[3px] w-full shrink-0 gap-px bg-surface-subtle"
          >
            {roles.map((role) => (
              <span
                key={role}
                data-role={role}
                className={cn("h-full flex-1", ROLE_STRIPE_CLASS[role])}
              />
            ))}
          </div>
        </Tooltip>
      ) : (
        <div
          data-slot="port-role-stripe"
          className="h-[3px] w-full shrink-0 bg-hairline/50"
        />
      )}
    </button>
  );
}

export function PhysicalBackplaneView({
  physicalPorts,
  unmanagedCandidates,
  unmanagedTrayRef,
  switchStatus,
  callerSummary,
  selectedNodeId,
  onSelectNode,
  onManageInterface,
}: PhysicalBackplaneViewProps) {
  const { t } = useTranslation();
  const sortedPorts = sortPhysicalPorts(physicalPorts);

  return (
    <section data-slot="physical-backplane-view" className="space-y-4">
      {/* Main Hardware Chassis Faceplate Card */}
      <div className="overflow-hidden border-b border-hairline bg-surface">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-hairline px-4 py-3 sm:px-5">
          <div className="min-w-0 space-y-0.5">
            <h2 className="flex items-center gap-1.5 text-sm font-semibold text-ink">
              <Cable className="size-4 shrink-0 text-accent" strokeWidth={1.7} aria-hidden="true" />
              <GuideHoverCard
                topic="nicQueueOffload"
                facts={[
                  { label: t("networkTopology.modes.physicalShort"), value: sortedPorts.length },
                  { label: t("networkTopology.backplane.carrierUp"), value: sortedPorts.filter((p) => p.state === "up").length },
                  { label: t("networkTopology.kpi.unmanagedCandidates"), value: unmanagedCandidates.length },
                ]}
              >
                {t("networkTopology.backplane.chassisTitle")}
              </GuideHoverCard>
            </h2>
            <p className="text-xs text-muted">
              {t("networkTopology.backplane.chassisSubtitle")}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted">
            {PHYSICAL_ROLE_ORDER.map((role) => (
              <span key={role} className="inline-flex items-center gap-1.5">
                <span className={cn("h-1.5 w-3 rounded-[2px]", ROLE_STRIPE_CLASS[role])} aria-hidden="true" />
                <span>{t(`networkTopology.backplane.roles.${role}`)}</span>
              </span>
            ))}
          </div>
        </div>

        {/* Faceplate Port Grid */}
        <div className="bg-surface-subtle/35 p-4 sm:p-5">
          <div data-slot="physical-port-grid" className="grid grid-cols-1 gap-3 @min-[34rem]/topology-graph:grid-cols-2 @min-[56rem]/topology-graph:grid-cols-3 @min-[72rem]/topology-graph:grid-cols-4 @min-[100rem]/topology-graph:grid-cols-6">
            {sortedPorts.map((port) => (
              <FaceplatePortTile
                key={port.id}
                port={port}
                callerLevel={callerSummary.nodeLevels.get(port.id) ?? null}
                selected={selectedNodeId === port.id}
                onSelect={() => onSelectNode(port.id)}
              />
            ))}
          </div>
        </div>

        {/* Honest Telemetry Footer & Optional Switch Strip */}
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 border-t border-hairline bg-surface px-4 py-2.5 text-xs text-muted sm:px-5">
          <span className="inline-flex items-center gap-1.5">
            <Info className="size-3.5 shrink-0 text-hint" strokeWidth={1.75} aria-hidden="true" />
            <span>{t("networkTopology.backplane.honestSpeedNote")}</span>
          </span>

          {switchStatus ? (
            <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] tabular-nums">
              <span>
                {t("networkTopology.backplane.switchStrip", {
                  ifaces: switchStatus.ifaces.length,
                  svis: switchStatus.svis.length,
                })}
              </span>
              {switchStatus.missing_ifaces.length > 0 ? (
                <Badge variant="danger" size="sm">
                  {t("networkTopology.backplane.switchMissing", {
                    list: switchStatus.missing_ifaces.join(", "),
                  })}
                </Badge>
              ) : null}
              {switchStatus.unsupported_ifaces && switchStatus.unsupported_ifaces.length > 0 ? (
                <Badge variant="neutral" size="sm">
                  {t("networkTopology.backplane.switchUnsupported", {
                    list: switchStatus.unsupported_ifaces.join(", "),
                  })}
                </Badge>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>

      {/* Dedicated Unmanaged Interfaces Tray */}
      <div
        ref={unmanagedTrayRef}
        tabIndex={-1}
        data-slot="unmanaged-tray"
        className="scroll-mt-[calc(var(--workspace-content-top)+0.75rem)] overflow-hidden border-b border-hairline bg-surface"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline px-4 py-3 sm:px-5">
          <div className="min-w-0 space-y-0.5">
            <h3 className="text-sm font-semibold text-ink">
              {t("networkTopology.backplane.unmanagedTitle")}
            </h3>
            <p className="text-xs text-muted">
              {t("networkTopology.backplane.unmanagedSubtitle")}
            </p>
          </div>
          <Badge variant={unmanagedCandidates.length > 0 ? "accent" : "neutral"} size="sm">
            {unmanagedCandidates.length}
          </Badge>
        </div>

        {unmanagedCandidates.length === 0 ? (
          <p className="px-5 py-6 text-center text-xs text-muted">
            {t("networkTopology.backplane.unmanagedEmpty")}
          </p>
        ) : (
          <div className="divide-y divide-hairline">
            {unmanagedCandidates.map((iface) => {
              const Icon = iface.kind === "bridge" ? Layers : iface.kind === "vlan" ? Tags : Cable;
              return (
                <div
                  key={iface.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-5"
                >
                  <button
                    type="button"
                    onClick={() => onSelectNode(iface.id)}
                    className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/35"
                  >
                    <div className="flex size-8 shrink-0 items-center justify-center rounded-control border border-hairline bg-surface-subtle text-muted">
                      <Icon className="size-4" strokeWidth={1.65} aria-hidden="true" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-[13px] font-semibold text-ink">
                          {iface.name}
                        </span>
                        <Badge variant="neutral" size="sm">
                          {t(`networkTopology.inspector.kinds.${iface.kind}`)}
                        </Badge>
                        <span className="inline-flex items-center gap-1 text-xs text-muted">
                          <StatusDot size="sm" tone={carrierDotTone(iface.state)} />
                          <span>{t(carrierStateKey(iface.state))}</span>
                        </span>
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 font-mono text-[11px] text-hint">
                        {iface.mac ? <span>{iface.mac}</span> : null}
                        {iface.parent && iface.vlanId !== null ? (
                          <span>
                            {t("networkTopology.backplane.parentVlanMeta", {
                              parent: iface.parent,
                              vid: iface.vlanId,
                            })}
                          </span>
                        ) : null}
                      </div>
                    </div>
                  </button>

                  <Button
                    type="button"
                    variant="secondary"
                    size="xs"
                    onClick={() => onManageInterface(iface)}
                  >
                    <Plus className="size-3.5" strokeWidth={2} aria-hidden="true" />
                    <span>{t("networkTopology.actions.manage")}</span>
                  </Button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
