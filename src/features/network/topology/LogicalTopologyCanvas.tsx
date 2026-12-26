import {
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  AlertTriangle,
  Cable,
  Cpu,
  Globe,
  Layers,
  Network,
  Plus,
  ShieldAlert,
  ShieldCheck,
  Tags,
  Unplug,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { StatusDot } from "@/components/ui/status-dot";
import { Tooltip } from "@/components/ui/tooltip";
import type { GuideTopic } from "@/lib/guide/registry";
import { useMediaQuery } from "@/lib/hooks/useMediaQuery";
import { cn, formatLatency } from "@/lib/utils";
import type {
  InterfaceNode,
  LanNetworkNode,
  TopologyEdge,
  TopologyNode,
  WanLinkNode,
} from "./topology-types";
import {
  topologyEdgeKey,
  type CallerStatusSummary,
  type FabricColumnRole,
  type ImpactOverlayState,
  type LogicalFabricLayout,
} from "./topology-workbench-model";

interface LogicalTopologyCanvasProps {
  layout: LogicalFabricLayout;
  callerSummary: CallerStatusSummary;
  selectedNodeId: string | null;
  impactOverlay: ImpactOverlayState | null;
  onSelectNode: (nodeId: string) => void;
  onNewLan: () => void;
  onNewWan: () => void;
}

interface NodeRect {
  left: number;
  right: number;
  top: number;
  bottom: number;
  centerY: number;
}

function columnTitleKey(role: FabricColumnRole): string {
  switch (role) {
    case "lan-phy":
      return "networkTopology.canvas.columns.lanPhy";
    case "lan-bridge":
      return "networkTopology.canvas.columns.lanBridge";
    case "lan-vlan":
      return "networkTopology.canvas.columns.lanVlan";
    case "lan-net":
      return "networkTopology.canvas.columns.lanNet";
    case "core":
      return "networkTopology.canvas.columns.core";
    case "wan-link":
      return "networkTopology.canvas.columns.wanLink";
    case "wan-vlan":
      return "networkTopology.canvas.columns.wanVlan";
    case "wan-phy":
      return "networkTopology.canvas.columns.wanPhy";
  }
}

function columnGuideTopic(role: FabricColumnRole): GuideTopic | null {
  switch (role) {
    case "lan-phy":
    case "wan-phy":
      return "nicQueueOffload";
    case "lan-bridge":
    case "lan-vlan":
    case "wan-vlan":
      return "bridgeAndVlan";
    case "lan-net":
      return "lanDhcpIpv6Service";
    case "wan-link":
      return "wanHealthDefaultRoute";
    case "core":
      return null;
  }
}

function topologyColumnWidth(role: FabricColumnRole): string {
  if (role === "core") return "2.75rem";
  if (role === "lan-net" || role === "wan-link") return "minmax(7.5rem, 1.65fr)";
  return "minmax(4.25rem, 1fr)";
}

function edgeDashArray(kind: TopologyEdge["kind"]): string | undefined {
  if (kind === "pppoe-over") return "8 4";
  if (kind === "vlan-parent" || kind === "member-tagged") return "3 3";
  return undefined;
}

function edgeRoleStroke(kind: TopologyEdge["kind"]): string {
  if (kind === "pppoe-over") return "var(--vista-download)";
  if (kind === "member-tagged" || kind === "vlan-parent") return "var(--vista-upload)";
  return "var(--vista-text-secondary)";
}

function edgeBaseWidth(kind: TopologyEdge["kind"]): number {
  switch (kind) {
    case "pppoe-over":
      return 1.75;
    case "uplink":
    case "vlan-parent":
      return 1.5;
    default:
      return 1.35;
  }
}

function stateDotTone(state: string): "healthy" | "warn" | "danger" | "hint" {
  if (state === "up" || state === "online" || state === "running") return "healthy";
  if (state === "degraded") return "warn";
  if (state === "offline" || state === "missing") return "danger";
  return "hint";
}

function serviceDotTone(state: string): "healthy" | "warn" | "danger" | "hint" {
  if (state === "running") return "healthy";
  if (state === "failed") return "danger";
  if (state === "stopped") return "warn";
  return "hint";
}

function buildCurvePath(from: NodeRect, to: NodeRect): { d: string; x1: number; y1: number; x2: number; y2: number } {
  // Left-to-right flow (LAN side into Core)
  if (from.right <= to.left + 2) {
    const x1 = from.right;
    const y1 = from.centerY;
    const x2 = to.left;
    const y2 = to.centerY;
    const dx = Math.max(20, (x2 - x1) * 0.48);
    return {
      d: `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`,
      x1,
      y1,
      x2,
      y2,
    };
  }
  // Right-to-left flow (WAN side into Core)
  if (from.left >= to.right - 2) {
    const x1 = from.left;
    const y1 = from.centerY;
    const x2 = to.right;
    const y2 = to.centerY;
    const dx = Math.max(20, (x1 - x2) * 0.48);
    return {
      d: `M ${x1} ${y1} C ${x1 - dx} ${y1}, ${x2 + dx} ${y2}, ${x2} ${y2}`,
      x1,
      y1,
      x2,
      y2,
    };
  }
  // Same-column vertical fallback arc
  const x1 = from.right;
  const y1 = from.centerY;
  const x2 = to.right;
  const y2 = to.centerY;
  const bend = Math.max(18, Math.abs(y2 - y1) * 0.28);
  return {
    d: `M ${x1} ${y1} C ${x1 + bend} ${y1}, ${x2 + bend} ${y2}, ${x2} ${y2}`,
    x1,
    y1,
    x2,
    y2,
  };
}

function ImpactBanner({ overlay }: { overlay: ImpactOverlayState }) {
  const { t } = useTranslation();
  const { assessment } = overlay;
  const riskVariant =
    assessment.level === "critical"
      ? "danger"
      : assessment.level === "high" || assessment.level === "caution"
        ? "warn"
        : "accent";

  return (
    <div
      data-slot="impact-overlay-banner"
      data-risk-level={assessment.level}
      className={cn(
        "glass-surface mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-control border px-3.5 py-2 text-xs shadow-float",
        assessment.level === "critical"
          ? "border-danger/40"
          : assessment.level === "high" || assessment.level === "caution"
            ? "border-warn/40"
            : "border-accent/35",
      )}
    >
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <Badge variant={riskVariant} size="sm">
          {assessment.level === "critical" ? (
            <ShieldAlert className="size-3 shrink-0" strokeWidth={2} aria-hidden="true" />
          ) : (
            <AlertTriangle className="size-3 shrink-0" strokeWidth={2} aria-hidden="true" />
          )}
          <span>{t(`networkTopology.impact.levels.${assessment.level}`)}</span>
        </Badge>
        <span className="font-medium text-ink">{t("networkTopology.impact.bannerTitle")}</span>
        {assessment.impactedPath.length > 0 ? (
          <span className="inline-flex flex-wrap items-center gap-1 font-mono text-[11px] text-muted">
            <span className="font-sans text-hint">{t("networkTopology.impact.pathLabel")}:</span>
            <span>{assessment.impactedPath.join(" -> ")}</span>
          </span>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {assessment.affectedServices.length > 0 ? (
          assessment.affectedServices.map((svc) => (
            <Badge key={svc} variant={riskVariant} size="sm">
              {t(`networkTopology.impact.services.${svc}`)}
            </Badge>
          ))
        ) : (
          <span className="text-[11px] text-hint">{t("networkTopology.impact.noServices")}</span>
        )}
      </div>
    </div>
  );
}

function NodeCard({
  node,
  callerLevel,
  selected,
  hovered,
  impactState,
  impactRiskLevel,
  registerRef,
  onHover,
  onSelect,
}: {
  node: TopologyNode;
  callerLevel: "critical" | "high" | null;
  selected: boolean;
  hovered: boolean;
  impactState: "impacted" | "dimmed" | "none";
  impactRiskLevel: ImpactOverlayState["assessment"]["level"] | null;
  registerRef?: (id: string, el: HTMLElement | null) => void;
  onHover: (id: string | null) => void;
  onSelect: (id: string) => void;
}) {
  const { t } = useTranslation();

  const handleRef = useCallback(
    (el: HTMLButtonElement | null) => {
      registerRef?.(node.id, el);
    },
    [node.id, registerRef],
  );

  const ringClass =
    impactState === "impacted"
      ? impactRiskLevel === "critical"
        ? "border-danger bg-danger-soft/60 ring-2 ring-danger/35"
        : impactRiskLevel === "high" || impactRiskLevel === "caution"
          ? "border-warn bg-warn-soft/60 ring-2 ring-warn/35"
          : "border-accent bg-accent-soft/60 ring-2 ring-accent/35"
      : selected
        ? "border-accent bg-accent-soft/55 ring-2 ring-accent/25"
        : hovered
          ? "border-accent/55 bg-surface shadow-card"
          : callerLevel === "critical"
            ? "border-accent/45 bg-surface"
            : callerLevel === "high"
              ? "border-warn/45 bg-surface"
              : "border-hairline bg-surface hover:border-muted/45";

  return (
    <button
      ref={handleRef}
      type="button"
      data-node-id={node.id}
      data-node-kind={node.kind}
      data-impact-state={impactState}
      data-caller-level={callerLevel ?? undefined}
      aria-label={t("networkTopology.canvas.nodeSelectLabel", { name: node.name })}
      onPointerEnter={() => onHover(node.id)}
      onPointerLeave={() => onHover(null)}
      onFocus={() => onHover(node.id)}
      onBlur={() => onHover(null)}
      onClick={() => onSelect(node.id)}
      className={cn(
        "group relative flex w-full cursor-pointer flex-col gap-1.5 rounded-card border px-3 py-2.5 text-left @max-[8.5rem]/node:px-1.5 @max-[8.5rem]/node:py-2 transition-[opacity,border-color,background-color,box-shadow] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40",
        ringClass,
        impactState === "dimmed" && "opacity-25",
      )}
    >
      {node.kind === "wan-link" ? (
        <WanNodeBody node={node} callerLevel={callerLevel} />
      ) : node.kind === "lan-network" ? (
        <LanNodeBody node={node} callerLevel={callerLevel} />
      ) : node.kind === "nic" || node.kind === "bridge" || node.kind === "vlan" ? (
        <InterfaceNodeBody node={node} callerLevel={callerLevel} />
      ) : null}
    </button>
  );
}

function InterfaceNodeBody({
  node,
  callerLevel,
}: {
  node: InterfaceNode;
  callerLevel: "critical" | "high" | null;
}) {
  const { t } = useTranslation();
  const Icon = node.kind === "bridge" ? Layers : node.kind === "vlan" ? Tags : Cable;

  return (
    <>
      <div className="flex items-center justify-between gap-0.5">
        <span className="flex min-w-0 items-center gap-1.5">
          <Icon className="size-3.5 shrink-0 text-muted @max-[7.5rem]/node:hidden" strokeWidth={1.7} aria-hidden="true" />
          <span className="font-mono text-[13px] [overflow-wrap:anywhere] font-semibold text-ink">
            {node.name}
          </span>
        </span>
        <span className="flex shrink-0 items-center gap-1 @max-[7.5rem]/node:gap-0.5">
          {callerLevel ? (
            <Tooltip
              content={t(
                callerLevel === "critical"
                  ? "networkTopology.caller.criticalBadge"
                  : "networkTopology.caller.highBadge",
              )}
            >
              <span className="inline-flex items-center @max-[7.5rem]/node:hidden">
                {callerLevel === "critical" ? (
                  <ShieldCheck className="size-3.5 text-accent" strokeWidth={2} aria-hidden="true" />
                ) : (
                  <AlertTriangle className="size-3.5 text-warn" strokeWidth={2} aria-hidden="true" />
                )}
              </span>
            </Tooltip>
          ) : null}
          <StatusDot
            tone={stateDotTone(node.state)}
            size="sm"
            pulse={node.state === "missing"}
          />
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted @max-[7.5rem]/node:hidden">
        <span className="rounded-badge bg-surface-subtle px-1.5 py-0.5 text-[10px] font-medium">
          {t(`networkTopology.inspector.kinds.${node.kind}`)}
        </span>
        {node.vlanId !== null ? (
          <span className="rounded-badge bg-surface-subtle px-1.5 py-0.5 font-mono text-[10px] text-ink">
            {t("networkTopology.canvas.vidBadge", { vid: node.vlanId })}
          </span>
        ) : null}
        {node.zone && node.zone !== "undefined" ? (
          <span className="font-mono text-[10px] uppercase text-hint">{node.zone}</span>
        ) : null}
        {node.mac ? (
          <span className="ml-auto truncate font-mono text-[10px] text-hint">
            {node.mac.slice(-8)}
          </span>
        ) : null}
      </div>
    </>
  );
}

function LanNodeBody({
  node,
  callerLevel,
}: {
  node: LanNetworkNode;
  callerLevel: "critical" | "high" | null;
}) {
  const { t } = useTranslation();

  return (
    <>
      <div className="flex w-full items-start justify-between gap-1">
        <span className="flex min-w-0 items-center gap-1.5">
          <Network className="size-3.5 shrink-0 text-upload @max-[9rem]/node:hidden" strokeWidth={1.75} aria-hidden="true" />
          <span className="text-[13px] font-semibold leading-tight text-ink [overflow-wrap:anywhere]">{node.name}</span>
        </span>
        <span className="flex shrink-0 items-center gap-1.5">
          {callerLevel ? (
            <ShieldCheck
              className={cn("size-3.5", callerLevel === "critical" ? "text-accent" : "text-warn")}
              strokeWidth={2}
              aria-hidden="true"
            />
          ) : null}
          <StatusDot tone={stateDotTone(node.state)} size="sm" />
        </span>
      </div>

      <div className="space-y-0.5 font-mono text-[11px] text-muted tabular-nums">
        {node.ipv4.length > 0 ? (
          <div className="truncate text-ink">{node.ipv4[0]}</div>
        ) : (
          <div className="truncate text-hint">{node.ifaceName}</div>
        )}
        {node.ipv6Prefixes.length > 0 ? (
          <div className="truncate text-[10px] text-muted @max-[9rem]/node:whitespace-normal @max-[9rem]/node:break-all">{node.ipv6Prefixes[0]}</div>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center gap-1.5 pt-0.5 text-[10px]">
        {node.mode.t === "vlan_filtering" ? (
          <span className="rounded-badge bg-surface-subtle px-1.5 py-0.5 font-mono font-medium text-muted">
            {t("networkTopology.canvas.sviBadge", { vid: node.mode.vid })}
          </span>
        ) : (
          <span className="rounded-badge bg-surface-subtle px-1.5 py-0.5 font-mono text-hint">
            {node.ifaceName}
          </span>
        )}

        <span className="ml-auto inline-flex items-center gap-2 text-hint @max-[9rem]/node:hidden">
          <span className="inline-flex items-center gap-1">
            <StatusDot size="sm" tone={serviceDotTone(node.services.dhcpv4)} />
            <span>{t("networkTopology.canvas.dhcpShort")}</span>
          </span>
          <span className="inline-flex items-center gap-1">
            <StatusDot size="sm" tone={serviceDotTone(node.services.lanIpv6)} />
            <span>{t("networkTopology.canvas.lanIpv6Short")}</span>
          </span>
        </span>
      </div>
    </>
  );
}

function WanNodeBody({
  node,
  callerLevel,
}: {
  node: WanLinkNode;
  callerLevel: "critical" | "high" | null;
}) {
  const { t } = useTranslation();
  const { link, vlan, pd } = node;
  const isOffline = node.state === "offline";
  const isDegraded = node.state === "degraded";
  const isUnprobedRunning = !link.probeEnabled && (node.state === "online" || node.state === "running");

  const vlanBadge =
    vlan?.t === "single"
      ? t("networkTopology.canvas.vlanSingle", { vid: vlan.vid })
      : vlan?.t === "qinq"
        ? t("networkTopology.canvas.vlanQinq", { svid: vlan.s_vid, cvid: vlan.c_vid })
        : null;

  return (
    <>
      <div className="flex w-full items-start justify-between gap-1">
        <span className="flex min-w-0 items-center gap-1.5">
          {isOffline ? (
            <Unplug className="size-3.5 shrink-0 text-danger @max-[9rem]/node:hidden" strokeWidth={1.75} aria-hidden="true" />
          ) : (
            <Globe className="size-3.5 shrink-0 text-download @max-[9rem]/node:hidden" strokeWidth={1.75} aria-hidden="true" />
          )}
          <span className="text-[13px] font-semibold leading-tight text-ink [overflow-wrap:anywhere]">{node.name}</span>
        </span>
        <span className="flex shrink-0 items-center gap-1.5">
          {callerLevel ? (
            <ShieldCheck
              className={cn("size-3.5", callerLevel === "critical" ? "text-accent" : "text-warn")}
              strokeWidth={2}
              aria-hidden="true"
            />
          ) : null}
          <StatusDot
            tone={stateDotTone(node.state)}
            size="sm"
            hollow={isUnprobedRunning}
            pulse={isOffline || isDegraded}
          />
        </span>
      </div>

      <div className="space-y-0.5 font-mono text-[11px] tabular-nums">
        <div className="flex w-full items-start justify-between gap-1">
          <span className={cn("truncate", link.ipv4 ? "text-ink" : "text-hint")}>
            {link.ipv4 ?? link.ifaceName}
          </span>
          {link.probeEnabled && link.latencyMs !== null ? (
            <span className={cn("shrink-0 text-[10px] @max-[9rem]/node:hidden", isDegraded ? "font-medium text-warn" : "text-hint")}>
              {formatLatency(link.latencyMs)}
            </span>
          ) : null}
        </div>
        {link.ipv6Prefix ? <p className="truncate text-[10px] text-muted @max-[9rem]/node:whitespace-normal @max-[9rem]/node:break-all">{link.ipv6Prefix}</p> : null}
        {pd?.meets_expected_pd_len === false ? (
          <p className="flex flex-wrap items-center gap-1 text-[10px] text-warn">
            <AlertTriangle className="size-3 shrink-0" aria-hidden="true" />
            {t("networkTopology.pdMatrix.mismatchBadge", {
              expected: pd.expected_pd_len, actual: pd.actual_prefix.prefix_len,
            })}
          </p>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center gap-1 pt-0.5 text-[10px]">
        <span className="rounded-badge bg-surface-subtle px-1.5 py-0.5 font-medium text-muted">
          {link.session.kind}
        </span>
        {link.defaultRoute ? (
          <span className="rounded-badge bg-accent-soft px-1.5 py-0.5 font-medium text-accent">
            {t("status.primary")}
          </span>
        ) : null}
        {vlanBadge ? (
          <span className="rounded-badge border border-hairline bg-surface-subtle px-1.5 py-0.5 font-mono text-ink">
            {vlanBadge}
          </span>
        ) : null}
      </div>
    </>
  );
}

function RouterCoreAnchor({
  impactActive,
  registerRef,
}: {
  impactActive: boolean;
  registerRef?: (id: string, el: HTMLElement | null) => void;
}) {
  const { t } = useTranslation();

  const handleRef = useCallback(
    (el: HTMLDivElement | null) => {
      registerRef?.("router-core", el);
    },
    [registerRef],
  );

  return (
    <div
      ref={handleRef}
      data-node-id="router-core"
      data-node-kind="router-core"
      role="img"
      aria-label={t("networkTopology.canvas.coreTitle")}
      className={cn(
        "mx-auto flex size-10 items-center justify-center rounded-control border bg-surface text-accent",
        impactActive ? "border-accent" : "border-hairline",
      )}
    >
      <Cpu className="size-5" strokeWidth={1.7} aria-hidden="true" />
    </div>
  );
}

function EdgeLegend({ caller, focused, onLocate }: { caller: CallerStatusSummary; focused: boolean; onLocate: () => void }) {
  const { t } = useTranslation();

  const items: { key: string; dash?: string; stroke: string; label: string }[] = [
    { key: "link", stroke: edgeRoleStroke("uplink"), label: t("networkTopology.canvas.legend.link") },
    { key: "wan", dash: edgeDashArray("pppoe-over"), stroke: edgeRoleStroke("pppoe-over"), label: t("networkTopology.canvas.legend.pppoeOver") },
    { key: "tag", dash: edgeDashArray("vlan-parent"), stroke: edgeRoleStroke("vlan-parent"), label: t("networkTopology.canvas.legend.tagged") },
  ];

  return (
    <div data-slot="topology-legend" className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-hairline bg-surface-subtle/40 px-4 py-2 text-[11px] text-muted">
      {items.map((item) => (
        <span key={item.key} className="inline-flex items-center gap-1.5">
          <svg className="h-2.5 w-6 shrink-0" viewBox="0 0 24 10" aria-hidden="true">
            <line
              x1="1"
              y1="5"
              x2="23"
              y2="5"
              stroke={item.stroke}
              strokeWidth={1.5}
              strokeDasharray={item.dash}
              strokeLinecap="round"
            />
          </svg>
          <span>{item.label}</span>
        </span>
      ))}
      {caller.status === "unknown" ? (
        <span data-slot="caller-identity" data-caller-status={caller.status}>{t("networkTopology.caller.unknownBadge")}</span>
      ) : (
        <Tooltip content={t(`networkTopology.caller.${caller.status}Tip`, { iface: caller.callerIface, ip: caller.callerIp })}>
          <Button type="button" variant={focused ? "subtle" : "link"} size="xs" data-slot="caller-identity"
            data-caller-status={caller.status} data-action="locate-management-path" aria-pressed={focused} onClick={onLocate}>
            <span className="h-0.5 w-5 rounded-full bg-accent" aria-hidden="true" />
            {t("networkTopology.canvas.legend.callerPath")}
            {caller.callerIface && <span className="font-mono">{caller.callerIface}</span>}
          </Button>
        </Tooltip>
      )}
      <GuideHoverCard
        topic="topologyGuard"
        facts={
          caller.callerIface && caller.callerIp
            ? [
                {
                  label: t("networkTopology.canvas.legend.callerPath"),
                  kind: "path",
                  chips: [
                    { text: caller.callerIp },
                    { text: caller.callerIface, tone: "accent" },
                  ],
                },
              ]
            : [
                {
                  label: t("networkTopology.canvas.legend.callerPath"),
                  value: caller.callerIface ?? t("networkTopology.caller.unknownBadge"),
                },
              ]
        }
      >
        {t("guide.topologyGuard.title")}
      </GuideHoverCard>

    </div>
  );
}

export function LogicalTopologyCanvas({
  layout,
  callerSummary,
  selectedNodeId,
  impactOverlay,
  onSelectNode,
  onNewLan,
  onNewWan,
}: LogicalTopologyCanvasProps) {
  const { t } = useTranslation();
  const isDesktop = useMediaQuery("(min-width: 64rem)");
  const [callerFocused, setCallerFocused] = useState(false);
  const canvasRef = useRef<HTMLDivElement>(null);
  const nodeRefs = useRef<Map<string, HTMLElement>>(new Map());
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);
  const [measured, setMeasured] = useState<{
    width: number;
    height: number;
    rects: Map<string, NodeRect>;
  }>({ width: 0, height: 0, rects: new Map() });

  const registerRef = useCallback((id: string, el: HTMLElement | null) => {
    if (el) nodeRefs.current.set(id, el);
    else nodeRefs.current.delete(id);
  }, []);

  const measureGeometry = useCallback(() => {
    const host = canvasRef.current;
    if (!host) return;
    const hostRect = host.getBoundingClientRect();
    if (hostRect.width <= 0 || hostRect.height <= 0) return;

    const rects = new Map<string, NodeRect>();
    for (const [id, el] of nodeRefs.current.entries()) {
      if (!host.contains(el)) continue;
      const box = el.getBoundingClientRect();
      rects.set(id, {
        left: box.left - hostRect.left,
        right: box.right - hostRect.left,
        top: box.top - hostRect.top,
        bottom: box.bottom - hostRect.top,
        centerY: box.top - hostRect.top + box.height / 2,
      });
    }
    setMeasured({ width: hostRect.width, height: hostRect.height, rects });
  }, []);

  useLayoutEffect(() => {
    if (!isDesktop) return;
    const frame = window.requestAnimationFrame(measureGeometry);
    const host = canvasRef.current;
    if (!host || typeof ResizeObserver === "undefined") {
      return () => window.cancelAnimationFrame(frame);
    }
    const observer = new ResizeObserver(() => measureGeometry());
    observer.observe(host);
    return () => {
      window.cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [isDesktop, layout, measureGeometry]);

  const activeFocusId = hoveredNodeId ?? selectedNodeId;
  const incidentEdgeKeys = useMemo(() => {
    if (!activeFocusId) return new Set<string>();
    const set = new Set<string>();
    for (const edge of layout.visibleEdges) {
      if (edge.from === activeFocusId || edge.to === activeFocusId) {
        set.add(topologyEdgeKey(edge));
      }
    }
    return set;
  }, [activeFocusId, layout.visibleEdges]);


  const nodeImpactState = (nodeId: string): "impacted" | "dimmed" | "none" => {
    if (!impactOverlay) return "none";
    if (impactOverlay.impactedNodeIds.has(nodeId)) return "impacted";
    if (impactOverlay.dimmedNodeIds.has(nodeId)) return "dimmed";
    return "none";
  };

  const columns = [...layout.leftColumns.map(({ role }) => role), "core" as const,
    ...layout.rightColumns.map(({ role }) => role)];
  const minCanvasWidth = columns.reduce((width, role) =>
    width + (role === "core" ? 44 : role === "wan-link" || role === "lan-net" ? 120 : 68), 0)
    + (columns.length - 1) * 8;

  return (
    <section data-slot="logical-topology-canvas" data-caller-focused={callerFocused || undefined}
      className="space-y-4 data-[caller-focused=true]:[&_[data-node-id]:not([data-caller-level])]:opacity-55
        data-[caller-focused=true]:[&_[data-caller-level=critical]]:ring-2 data-[caller-focused=true]:[&_[data-caller-level=critical]]:ring-accent/45">
      <div className="relative overflow-hidden border-b border-hairline bg-surface-subtle/35">
        <div
          aria-hidden="true"
          className="vista-graticule pointer-events-none absolute inset-0"
        />

        <div className="relative p-4 sm:p-5">
          {impactOverlay ? <ImpactBanner overlay={impactOverlay} /> : null}

          {isDesktop ? (
            <div className="overflow-x-auto">
              <div ref={canvasRef} className="relative min-h-64 py-2" style={{ minWidth: minCanvasWidth }}>
                {/* Live-measured SVG Connector Layer */}
                {measured.width > 0 && measured.height > 0 ? (
                  <svg
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 size-full overflow-visible"
                    viewBox={`0 0 ${measured.width} ${measured.height}`}
                  >
                    {layout.visibleEdges.map((edge) => {
                      const fromRect = measured.rects.get(edge.from);
                      const toRect = measured.rects.get(edge.to);
                      if (!fromRect || !toRect) return null;

                      const key = topologyEdgeKey(edge);
                      const { d, x1, y1, x2, y2 } = buildCurvePath(fromRect, toRect);
                      const isImpacted = impactOverlay?.impactedEdgeKeys.has(key) ?? false;
                      const isIncident = incidentEdgeKeys.has(key);
                      const isCriticalCaller = callerSummary.criticalEdgeKeys.has(key);
                      const isHighCaller = callerSummary.highEdgeKeys.has(key);

                      let stroke = edgeRoleStroke(edge.kind);
                      let opacity = 0.95;
                      let strokeWidth = edgeBaseWidth(edge.kind);

                      if (impactOverlay) {
                        if (isImpacted) {
                          stroke =
                            impactOverlay.assessment.level === "critical"
                              ? "var(--vista-danger)"
                              : impactOverlay.assessment.level === "high" ||
                                  impactOverlay.assessment.level === "caution"
                                ? "var(--vista-warn)"
                                : "var(--vista-accent)";
                          opacity = 1;
                          strokeWidth += 0.9;
                        } else {
                          stroke = "var(--vista-hairline)";
                          opacity = 0.2;
                        }
                      } else if (callerFocused) {
                        if (isCriticalCaller || isHighCaller) {
                          stroke = isCriticalCaller ? "var(--vista-accent)" : "var(--vista-warn)";
                          strokeWidth += 1.8;
                          opacity = 1;
                        } else {
                          opacity = 0.2;
                        }
                      } else if (isIncident) {
                        stroke = "var(--vista-accent)";
                        opacity = 0.95;
                        strokeWidth += 0.75;
                      } else if (isCriticalCaller) {
                        stroke = "var(--vista-accent)";
                        opacity = 0.65;
                        strokeWidth += 0.35;
                      } else if (isHighCaller) {
                        stroke = "var(--vista-warn)";
                        opacity = 0.6;
                        strokeWidth += 0.25;
                      }

                      const showDots = isImpacted || isIncident || isCriticalCaller;

                      return (
                        <g key={key} data-edge-kind={edge.kind} data-edge-impacted={isImpacted || undefined}>
                          <path
                            d={d}
                            fill="none"
                            stroke={stroke}
                            strokeWidth={strokeWidth}
                            strokeDasharray={edgeDashArray(edge.kind)}
                            strokeLinecap="round"
                            opacity={opacity}
                          />
                          {showDots ? (
                            <>
                              <circle cx={x1} cy={y1} r={2.5} fill={stroke} opacity={opacity} />
                              <circle cx={x2} cy={y2} r={2.5} fill={stroke} opacity={opacity} />
                            </>
                          ) : null}
                        </g>
                      );
                    })}
                  </svg>
                ) : null}

                {/* Symmetric Layered Hardware Fabric Columns */}
                <div
                  className="relative z-10 grid items-center gap-x-2 2xl:gap-x-5"
                  style={{
                    gridTemplateColumns: columns.map(topologyColumnWidth).join(" "),
                  }}
                >
                  {/* Left Fabric: LAN Physical -> Bridges -> VLANs -> LAN Networks */}
                  {layout.leftColumns.map((col) => {
                    const topic = columnGuideTopic(col.role);
                    return (
                    <div key={col.role} className="@container/node flex min-w-0 flex-col gap-2.5 self-stretch">
                      <div className="px-0.5 text-[11px] font-medium tracking-wide text-hint">
                        {topic ? (
                          <GuideHoverCard topic={topic} facts={[]}>
                            {t(columnTitleKey(col.role))}
                          </GuideHoverCard>
                        ) : t(columnTitleKey(col.role))}
                      </div>
                      <div className="my-auto flex flex-col gap-2.5">
                        {col.nodes.length > 0 ? (
                          col.nodes.map((node) => (
                            <NodeCard
                              key={node.id}
                              node={node}
                              callerLevel={callerSummary.nodeLevels.get(node.id) ?? null}
                              selected={selectedNodeId === node.id}
                              hovered={hoveredNodeId === node.id}
                              impactState={nodeImpactState(node.id)}
                              impactRiskLevel={impactOverlay?.assessment.level ?? null}
                              registerRef={registerRef}
                              onHover={setHoveredNodeId}
                              onSelect={onSelectNode}
                            />
                          ))
                        ) : (
                          <button
                            type="button"
                            onClick={onNewLan}
                            className="flex h-16 cursor-pointer items-center justify-center gap-1.5 rounded-card border border-dashed border-hairline bg-surface-subtle/60 px-3 text-xs font-medium text-muted transition-colors hover:border-accent/40 hover:text-ink"
                          >
                            <Plus className="size-3.5" aria-hidden="true" />
                            <span>{t("networkTopology.canvas.emptyLan")}</span>
                          </button>
                        )}
                      </div>
                    </div>
                    );
                  })}

                  {/* Center Anchor: Router Core */}
                  <div className="flex min-w-0 flex-col gap-2.5 self-stretch">
                    <div className="my-auto">
                      <RouterCoreAnchor
                        impactActive={Boolean(impactOverlay)}
                        registerRef={registerRef}
                      />
                    </div>
                  </div>

                  {/* Right Fabric: WAN Links <- WAN VLANs <- WAN Physical */}
                  {layout.rightColumns.map((col) => {
                    const topic = columnGuideTopic(col.role);
                    return (
                    <div key={col.role} className="@container/node flex min-w-0 flex-col gap-2.5 self-stretch">
                      <div className="px-0.5 text-[11px] font-medium tracking-wide text-hint">
                        {topic ? (
                          <GuideHoverCard topic={topic} facts={[]}>
                            {t(columnTitleKey(col.role))}
                          </GuideHoverCard>
                        ) : t(columnTitleKey(col.role))}
                      </div>
                      <div className="my-auto flex flex-col gap-2.5">
                        {col.nodes.length > 0 ? (
                          col.nodes.map((node) => (
                            <NodeCard
                              key={node.id}
                              node={node}
                              callerLevel={callerSummary.nodeLevels.get(node.id) ?? null}
                              selected={selectedNodeId === node.id}
                              hovered={hoveredNodeId === node.id}
                              impactState={nodeImpactState(node.id)}
                              impactRiskLevel={impactOverlay?.assessment.level ?? null}
                              registerRef={registerRef}
                              onHover={setHoveredNodeId}
                              onSelect={onSelectNode}
                            />
                          ))
                        ) : (
                          <button
                            type="button"
                            onClick={onNewWan}
                            className="flex h-16 cursor-pointer items-center justify-center gap-1.5 rounded-card border border-dashed border-hairline bg-surface-subtle/60 px-3 text-xs font-medium text-muted transition-colors hover:border-accent/40 hover:text-ink"
                          >
                            <Plus className="size-3.5" aria-hidden="true" />
                            <span>{t("networkTopology.canvas.emptyWan")}</span>
                          </button>
                        )}
                      </div>
                    </div>
                    );
                  })}
                </div>
              </div>
            </div>
          ) : (
            /* Narrow / Mobile Stacked Vertical Topology (zero horizontal overflow at 390px) */
            <div className="space-y-4">
              <RouterCoreAnchor
                impactActive={Boolean(impactOverlay)}
              />

              {/* WAN Stack */}
              <div className="space-y-3 border-l-2 border-download/35 pl-3">
                {layout.rightColumns.map((col) => {
                  const topic = columnGuideTopic(col.role);
                  return (
                  <div key={col.role} className="space-y-2">
                    <div className="text-[11px] font-medium text-hint">
                      {topic ? (
                        <GuideHoverCard topic={topic} facts={[]}>
                          {t(columnTitleKey(col.role))}
                        </GuideHoverCard>
                      ) : t(columnTitleKey(col.role))}
                    </div>
                    {col.nodes.length > 0 ? (
                      <div className="grid gap-2">
                        {col.nodes.map((node) => (
                          <NodeCard
                            key={node.id}
                            node={node}
                            callerLevel={callerSummary.nodeLevels.get(node.id) ?? null}
                            selected={selectedNodeId === node.id}
                            hovered={hoveredNodeId === node.id}
                            impactState={nodeImpactState(node.id)}
                            impactRiskLevel={impactOverlay?.assessment.level ?? null}
                            onHover={setHoveredNodeId}
                            onSelect={onSelectNode}
                          />
                        ))}
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={onNewWan}
                        className="flex h-12 w-full cursor-pointer items-center justify-center gap-1.5 rounded-card border border-dashed border-hairline bg-surface-subtle/60 px-3 text-xs font-medium text-muted"
                      >
                        <Plus className="size-3.5" aria-hidden="true" />
                        <span>{t("networkTopology.canvas.emptyWan")}</span>
                      </button>
                    )}
                  </div>
                  );
                })}
              </div>

              {/* LAN Stack (innermost LAN Networks first, then Bridges/VLANs, then Physical Ports) */}
              <div className="space-y-3 border-l-2 border-upload/35 pl-3">
                {[...layout.leftColumns].reverse().map((col) => {
                  const topic = columnGuideTopic(col.role);
                  return (
                  <div key={col.role} className="space-y-2">
                    <div className="text-[11px] font-medium text-hint">
                      {topic ? (
                        <GuideHoverCard topic={topic} facts={[]}>
                          {t(columnTitleKey(col.role))}
                        </GuideHoverCard>
                      ) : t(columnTitleKey(col.role))}
                    </div>
                    {col.nodes.length > 0 ? (
                      <div className="grid gap-2">
                        {col.nodes.map((node) => (
                          <NodeCard
                            key={node.id}
                            node={node}
                            callerLevel={callerSummary.nodeLevels.get(node.id) ?? null}
                            selected={selectedNodeId === node.id}
                            hovered={hoveredNodeId === node.id}
                            impactState={nodeImpactState(node.id)}
                            impactRiskLevel={impactOverlay?.assessment.level ?? null}
                            onHover={setHoveredNodeId}
                            onSelect={onSelectNode}
                          />
                        ))}
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={onNewLan}
                        className="flex h-12 w-full cursor-pointer items-center justify-center gap-1.5 rounded-card border border-dashed border-hairline bg-surface-subtle/60 px-3 text-xs font-medium text-muted"
                      >
                        <Plus className="size-3.5" aria-hidden="true" />
                        <span>{t("networkTopology.canvas.emptyLan")}</span>
                      </button>
                    )}
                  </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <EdgeLegend caller={callerSummary} focused={callerFocused} onLocate={() => setCallerFocused(!callerFocused)} />
      </div>

      {layout.unassignedManaged.length > 0 ? (
        <div className="rounded-card border border-hairline bg-surface p-3">
          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
              <h2 className="text-xs font-semibold text-ink">
                {t("networkTopology.canvas.unassignedTitle")}
              </h2>
              <span className="text-[11px] text-hint">
                {t("networkTopology.canvas.unassignedHint")}
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              {layout.unassignedManaged.map((node) => (
                <button
                  key={node.id}
                  type="button"
                  onClick={() => onSelectNode(node.id)}
                  className={cn(
                    "inline-flex cursor-pointer items-center gap-2 rounded-control border px-2.5 py-1.5 text-xs transition-colors",
                    selectedNodeId === node.id
                      ? "border-accent bg-accent-soft text-accent"
                      : "border-hairline bg-surface-subtle text-ink hover:border-muted/45",
                  )}
                >
                  <StatusDot tone={stateDotTone(node.state)} size="sm" />
                  <span className="font-mono font-medium">{node.name}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
