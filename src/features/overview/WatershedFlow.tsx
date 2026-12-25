import { useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Box,
  ChevronDown,
  ChevronRight,
  CircleAlert,
  Info,
  Layers,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { DeviceArtwork } from "@/components/icons/DeviceArtwork";
import { LinkArtwork } from "@/components/icons/LinkArtwork";
import { Button } from "@/components/ui/button";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { Tooltip } from "@/components/ui/tooltip";
import { FLOW_COLOR_CSS } from "@/lib/domain/flow-identity";
import type { OverviewSnapshot, TopDeviceSummary, WanLinkSummary } from "@/lib/domain/overview";
import {
  buildWatershedModel,
  computeWatershedGeometry,
  isIpv4Address,
  nodeMetric,
  type TrafficUnitMode,
  type WatershedExitNode,
  type WatershedFlowColorKey,
  type WatershedModel,
} from "@/lib/domain/watershed";
import {
  cn,
  formatBitRateInline,
  formatBytesInline,
  formatCompactBitRate,
  formatCompactBytes,
  formatLatency,
  formatNumber,
} from "@/lib/utils";
import { formatFlowLabel } from "./useOverviewMotion";

export type WatershedFilter =
  | { kind: "device"; id: string; label: string; device: TopDeviceSummary | null }
  | { kind: "route"; id: string; label: string; flowId?: number; sampleDomain: string; isOtherRoutes?: boolean };

type FocusTarget =
  | { kind: "device"; id: string }
  | { kind: "route"; id: string }
  | { kind: "exit"; id: string }
  | { kind: "ribbon"; id: string };

interface ActiveGraph {
  devices: Set<string>;
  routes: Set<string>;
  exits: Set<string>;
  ribbons: Set<string>;
  exitEdges: Set<string>;
}

const FLOW_COLOR_KEYS: readonly WatershedFlowColorKey[] = ["0", "1", "2", "3", "4", "slate"];

const WATERSHED_GRID = cn(
  "mx-auto grid w-full max-w-[1508px] items-stretch gap-0",
  "grid-cols-[176px_minmax(64px,1fr)_168px_minmax(48px,88px)_216px]",
  "@min-[56rem]/watershed:grid-cols-[200px_minmax(120px,1fr)_184px_clamp(64px,8cqw,120px)_240px]",
  "@min-[66rem]/watershed:grid-cols-[220px_minmax(120px,1fr)_196px_clamp(80px,10cqw,140px)_256px]",
  "@min-[82rem]/watershed:grid-cols-[240px_minmax(140px,560px)_208px_clamp(120px,12cqw,200px)_300px]",
);

function computeActiveGraph(model: WatershedModel, focus: FocusTarget | null): ActiveGraph | null {
  if (!focus) return null;
  const devices = new Set<string>();
  const routes = new Set<string>();
  const exits = new Set<string>();
  const ribbons = new Set<string>();
  const exitEdges = new Set<string>();

  if (focus.kind === "device") {
    devices.add(focus.id);
    for (const r of model.ribbons) {
      if (r.deviceId === focus.id) {
        ribbons.add(r.id);
        routes.add(r.routeId);
      }
    }
    for (const e of model.exitEdges) {
      if (routes.has(e.routeId)) {
        exitEdges.add(e.id);
        exits.add(e.exitId);
      }
    }
  } else if (focus.kind === "route") {
    routes.add(focus.id);
    for (const r of model.ribbons) {
      if (r.routeId === focus.id) {
        ribbons.add(r.id);
        devices.add(r.deviceId);
      }
    }
    for (const e of model.exitEdges) {
      if (e.routeId === focus.id) {
        exitEdges.add(e.id);
        exits.add(e.exitId);
      }
    }
  } else if (focus.kind === "exit") {
    exits.add(focus.id);
    for (const e of model.exitEdges) {
      if (e.exitId === focus.id) {
        exitEdges.add(e.id);
        routes.add(e.routeId);
      }
    }
    for (const r of model.ribbons) {
      if (routes.has(r.routeId)) {
        ribbons.add(r.id);
        devices.add(r.deviceId);
      }
    }
  } else {
    const target = model.ribbons.find((r) => r.id === focus.id);
    if (target) {
      ribbons.add(target.id);
      devices.add(target.deviceId);
      routes.add(target.routeId);
      for (const e of model.exitEdges) {
        if (e.routeId === target.routeId) {
          exitEdges.add(e.id);
          exits.add(e.exitId);
        }
      }
    }
  }

  return { devices, routes, exits, ribbons, exitEdges };
}

function ribbonPath(y0a: number, y0b: number, y1a: number, y1b: number) {
  return `M 0 ${y0a} C 102 ${y0a}, 138 ${y1a}, 240 ${y1a} L 240 ${y1b} C 138 ${y1b}, 102 ${y0b}, 0 ${y0b} Z`;
}

function exitCurvePath(srcY: number, dstY: number) {
  return `M 0 ${srcY} C 102 ${srcY}, 138 ${dstY}, 240 ${dstY}`;
}

function CompactMetric({
  value,
  unitMode,
  mutedValue = false,
  className,
}: {
  value: number | null;
  unitMode: TrafficUnitMode;
  mutedValue?: boolean;
  className?: string;
}) {
  const formatted = unitMode === "bytes" ? formatCompactBytes(value) : formatCompactBitRate(value);
  return (
    <span className={cn("inline-flex items-baseline whitespace-nowrap tabular-nums", className)}>
      <span className={cn("text-xs font-medium", mutedValue ? "text-hint" : "text-ink")}>{formatted.value}</span>
      {formatted.unit ? <span className="ml-0.5 text-[0.6875rem] font-normal text-hint">{formatted.unit}</span> : null}
    </span>
  );
}

function formatInlineMetric(value: number, unitMode: TrafficUnitMode): string {
  return unitMode === "bytes" ? formatBytesInline(value) : formatBitRateInline(value);
}

function WanExitStatus({ link }: { link: WanLinkSummary }) {
  const { t } = useTranslation();
  if (link.state === "offline") {
    return (
      <span className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-danger">
        <CircleAlert className="size-3.5 shrink-0" strokeWidth={1.8} aria-hidden="true" />
        <span>{t("status.offline")}</span>
      </span>
    );
  }
  if (link.state === "degraded") {
    return (
      <span className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-warn tabular-nums">
        <AlertTriangle className="size-3.5 shrink-0" strokeWidth={1.8} aria-hidden="true" />
        <span>{link.latencyMs !== null ? formatLatency(link.latencyMs) : t("status.degraded")}</span>
      </span>
    );
  }
  if (link.probeEnabled && link.latencyMs !== null) {
    return (
      <span className="inline-flex shrink-0 items-center gap-1.5 text-xs font-medium text-healthy tabular-nums">
        <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-healthy" />
        {formatLatency(link.latencyMs)}
      </span>
    );
  }
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5 text-xs text-hint">
      {link.state === "online" || link.state === "running" ? (
        <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-healthy" />
      ) : null}
      {t(`status.${link.state}`)}
    </span>
  );
}

function ExitRowContent({ exit }: { exit: WatershedExitNode }) {
  const { t } = useTranslation();

  if (exit.kind === "wan" && exit.wanLink) {
    const link = exit.wanLink;
    const loss = link.packetLossPct;
    const isDegraded = link.state === "degraded";
    const isOffline = link.state === "offline";
    return (
      <div className="flex min-w-0 flex-1 items-center gap-2.5">
        <span className="grid size-7 shrink-0 place-items-center rounded-[8px] bg-surface-subtle">
          <LinkArtwork media={link.media} className="size-4" />
        </span>
        <div className="min-w-0 flex-1 space-y-0.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-1.5">
              <span className="truncate text-[0.8125rem] font-semibold text-ink">{link.name}</span>
              <span className="shrink-0 rounded-badge bg-surface-subtle px-1.5 py-0.5 text-[0.6875rem] leading-none text-hint">
                {t(`status.${link.role}`)}
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              <WanExitStatus link={link} />
              <ChevronRight className="size-3.5 shrink-0 text-hint transition-transform group-hover:translate-x-0.5" />
            </div>
          </div>
          <div className="flex items-center justify-between gap-2 text-xs tabular-nums">
            <div className="flex min-w-0 items-center gap-2 text-muted">
              <span className="inline-flex items-center gap-0.5">
                <ArrowDown className="size-3 shrink-0 text-download" strokeWidth={1.9} aria-hidden="true" />
                <CompactMetric value={link.downloadBps} unitMode="bps" mutedValue={isOffline} />
              </span>
              <span className="inline-flex items-center gap-0.5">
                <ArrowUp className="size-3 shrink-0 text-upload" strokeWidth={1.9} aria-hidden="true" />
                <CompactMetric value={link.uploadBps} unitMode="bps" mutedValue={isOffline} />
              </span>
            </div>
            {isDegraded && loss !== null && loss > 0 ? (
              <span className="shrink-0 text-[0.6875rem] font-medium text-warn">
                {t("overview.packetLoss", { pct: loss })}
              </span>
            ) : isOffline ? (
              <span className="shrink-0 text-[0.6875rem] text-danger">{t("overview.noReply")}</span>
            ) : (
              <span className="shrink-0 font-mono text-[0.6875rem] text-hint">{link.ifaceName}</span>
            )}
          </div>
        </div>
      </div>
    );
  }

  if (exit.kind === "container") {
    const fullName = exit.containerName ?? exit.name;
    return (
      <div className="flex min-w-0 flex-1 items-center gap-2.5">
        <span className="grid size-7 shrink-0 place-items-center rounded-[8px] bg-accent-soft text-accent">
          <Box className="size-3.5" strokeWidth={1.85} aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1 space-y-0.5">
          <div className="flex items-center justify-between gap-2">
            <Tooltip content={fullName}>
              <span className="truncate font-mono text-[0.8125rem] font-semibold text-ink">
                {exit.displayName}
              </span>
            </Tooltip>
            <span className="shrink-0 rounded-badge bg-surface-subtle px-1.5 py-0.5 text-[0.6875rem] leading-none text-hint">
              {t("overview.watershed.containerTag")}
            </span>
          </div>
          <p className="truncate text-xs text-hint">{t("overview.watershed.containerSub")}</p>
        </div>
      </div>
    );
  }

  if (exit.kind === "idle-group") {
    return (
      <div className="flex min-w-0 flex-1 items-center gap-2.5">
        <span className="grid size-7 shrink-0 place-items-center rounded-[8px] bg-surface-subtle text-hint">
          <Layers className="size-3.5" strokeWidth={1.7} aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1 space-y-0.5">
          <p className="truncate text-[0.8125rem] font-medium text-muted">
            {t("overview.watershed.idleExits", { count: exit.otherCount ?? 0 })}
          </p>
          <p className="truncate text-xs text-hint">{t("overview.watershed.idleExitsSub")}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-w-0 flex-1 items-center gap-2.5">
      <span className="grid size-7 shrink-0 place-items-center rounded-[8px] border border-dashed border-hairline bg-transparent text-muted">
        <ArrowRight className="size-3.5" strokeWidth={1.8} aria-hidden="true" />
      </span>
      <div className="min-w-0 flex-1 space-y-0.5">
        <div className="flex items-center justify-between gap-2">
          <span className="truncate text-[0.8125rem] font-semibold text-ink">
            {t("overview.watershed.defaultExit")}
          </span>
          <span className="shrink-0 rounded-badge bg-surface-subtle px-1.5 py-0.5 text-[0.6875rem] leading-none text-hint">
            {t("overview.watershed.defaultTag")}
          </span>
        </div>
        <p className="truncate text-xs text-hint">{t("overview.watershed.defaultSub")}</p>
      </div>
    </div>
  );
}

interface WatershedFlowProps {
  data: OverviewSnapshot;
  model?: WatershedModel;
  selectedFilter?: WatershedFilter | null;
  onToggleFilter?: (filter: WatershedFilter | null) => void;
  onExpandIdleExits?: () => void;
  onSelectDevice: (device: TopDeviceSummary) => void;
  onSelectWan: (link: WanLinkSummary) => void;
  onTraceRoute: (domain: string, flowId?: number) => void;
  onConfigureNetwork: () => void;
}

export function WatershedFlow({
  data,
  model: externalModel,
  selectedFilter = null,
  onToggleFilter,
  onExpandIdleExits,
  onSelectDevice,
  onSelectWan,
  onTraceRoute,
  onConfigureNetwork,
}: WatershedFlowProps) {
  const { t } = useTranslation();
  const [focus, setFocus] = useState<FocusTarget | null>(null);
  const [expandedRouteId, setExpandedRouteId] = useState<string | null>(null);
  const [localExpandIdleExits, setLocalExpandIdleExits] = useState(false);

  const fallbackModel = useMemo(
    () => (externalModel
      ? null
      : buildWatershedModel(data, { maxDevices: 6, maxRoutes: 6, maxIdleExits: localExpandIdleExits ? 99 : 2 })),
    [data, externalModel, localExpandIdleExits],
  );
  const model = externalModel ?? fallbackModel!;
  const unitMode: TrafficUnitMode = model.unitMode ?? "bps";
  const totalMetricValue = model.totalFlowValue ?? model.totalFlowBps;

  const geo = useMemo(() => computeWatershedGeometry(model), [model]);
  const active = useMemo(() => {
    const effectiveFocus: FocusTarget | null = focus
      ?? (selectedFilter ? { kind: selectedFilter.kind, id: selectedFilter.id } : null);
    return computeActiveGraph(model, effectiveFocus);
  }, [model, focus, selectedFilter]);

  const routeById = useMemo(() => new Map(model.routes.map((r) => [r.id, r])), [model.routes]);
  const exitById = useMemo(() => new Map(model.exits.map((e) => [e.id, e])), [model.exits]);
  const deviceById = useMemo(() => new Map(model.devices.map((d) => [d.id, d])), [model.devices]);

  // Primary incoming flow color per exit (for the 8px hollow anchor ring).
  const exitAnchorColor = useMemo(() => {
    const map = new Map<string, { color: string; hasIncoming: boolean }>();
    const bestVal = new Map<string, number>();
    for (const edge of model.exitEdges) {
      const route = routeById.get(edge.routeId);
      const val = route ? nodeMetric(route) : 0;
      const prev = bestVal.get(edge.exitId) ?? -1;
      if (val >= prev) {
        bestVal.set(edge.exitId, val);
        map.set(edge.exitId, {
          color: FLOW_COLOR_CSS[route?.colorKey ?? "slate"],
          hasIncoming: true,
        });
      }
    }
    return map;
  }, [model.exitEdges, routeById]);

  const wanGuideFacts = useMemo(() => {
    const primary = data.wanLinks.find((l) => l.state !== "unconfigured");
    if (!primary) return [];
    return [
      { label: t("overview.linkName"), value: primary.name },
      { label: t("overview.wanDrawer.session"), value: `${primary.session.kind} · ${primary.ifaceName}` },
      { label: t("overview.wanDrawer.iface"), value: primary.session.physicalIface },
      { label: t("overview.probeLabel"), value: t(`status.${primary.services.healthCheck}`) },
    ];
  }, [data.wanLinks, t]);

  const flowGuideFacts = useMemo(() => {
    const topRoute = [...model.routes].sort((a, b) => nodeMetric(b) - nodeMetric(a))[0];
    return [
      { label: t("overview.routeDist.routes"), value: data.kpis.activeFlowsCount ?? model.routes.length },
      { label: t("overview.routeDist.rules"), value: data.kpis.matchedRulesCount ?? "--" },
      { label: t("overview.routeDist.topRoute"), value: topRoute ? formatFlowLabel(t, topRoute) : "--" },
      { label: t("overview.routeDist.scope"), value: t(data.capture ? "overview.capture.flowScope" : "overview.routeDist.scopeValue") },
    ];
  }, [data.capture, data.kpis.activeFlowsCount, data.kpis.matchedRulesCount, model.routes, t]);

  const isEmpty = model.mode !== "active";
  const keepRightTopology = model.routes.length > 0 || model.exits.length > 0;
  const scopeNote = unitMode === "bytes"
    ? t("overview.watershed.historyExitScopeNote")
    : t("overview.watershed.sampleNote");

  const emptyTitleKey = model.mode === "metricsOff"
    ? "overview.watershed.metricsOffTitle"
    : unitMode === "bytes"
      ? "overview.watershed.historyZeroTitle"
      : "overview.watershed.zeroTitle";
  const emptyDescKey = model.mode === "metricsOff"
    ? "overview.watershed.metricsOffDesc"
    : unitMode === "bytes"
      ? "overview.watershed.historyZeroDesc"
      : "overview.watershed.zeroDesc";

  const handleExpandIdle = () => {
    if (onExpandIdleExits) onExpandIdleExits();
    else setLocalExpandIdleExits(true);
  };

  return (
    <div className="mt-2.5">
      {/* Desktop 3-column Watershed SVG + HTML aligned diagram */}
      <div className="@container/watershed hidden md:block">
        {/* Exactly 3 restrained column headers */}
        <div className={cn(WATERSHED_GRID, "mb-2 items-center text-xs font-medium text-hint")}>
          <div className="flex items-baseline justify-between gap-2 pr-2.5 pl-1.5">
            <span>{t("overview.watershed.colDevices")}</span>
            {!isEmpty ? <CompactMetric value={totalMetricValue} unitMode={unitMode} mutedValue /> : null}
          </div>
          <div />
          <div className="pl-4">
            <GuideHoverCard
              topic="flow"
              tip={data.capture ? t("overview.capture.flowTip") : undefined}
              facts={flowGuideFacts}
            >
              <span>{t("overview.watershed.colRoutes")}</span>
            </GuideHoverCard>
          </div>
          <div />
          <div className="flex items-center justify-between gap-2 px-2">
            <div className="flex items-center gap-1.5">
              <GuideHoverCard topic="wan" facts={wanGuideFacts}>
                <span>{t("overview.watershed.colExits")}</span>
              </GuideHoverCard>
              {unitMode === "bytes" ? (
                <span className="rounded-badge bg-surface-subtle px-1.5 py-0.5 text-[0.6875rem] leading-none font-normal text-hint">
                  {t("overview.watershed.liveRateTag")}
                </span>
              ) : null}
            </div>
            <Tooltip content={scopeNote}>
              <button
                type="button"
                aria-label={t("overview.watershed.scopeHintLabel")}
                className="inline-flex size-5 cursor-help items-center justify-center rounded-badge text-hint transition-colors hover:bg-surface-subtle hover:text-ink focus-visible:outline-2 focus-visible:outline-accent"
              >
                <Info className="size-3.5" strokeWidth={1.7} aria-hidden="true" />
              </button>
            </Tooltip>
          </div>
        </div>

        {isEmpty && !keepRightTopology ? (
          <div className="space-y-2 px-2 py-8">
            <p className="text-[0.9375rem] font-medium text-ink">{t(emptyTitleKey)}</p>
            <p className="max-w-lg text-[0.8125rem] leading-relaxed text-muted">{t(emptyDescKey)}</p>
            {data.needsInitialSetup ? (
              <div className="pt-2">
                <Button variant="primary" size="xs" onClick={onConfigureNetwork}>
                  {t("overview.configureNetwork")}
                </Button>
              </div>
            ) : null}
          </div>
        ) : (
          <div className={cn(WATERSHED_GRID, "grid-rows-[100%]")} style={{ height: geo.height }}>
            {/* Col 1: Devices (44px fixed frameless rows + right 3px flow-colored bar, or quiet empty notice while right topology stays anchored) */}
            <div className="relative h-full">
              {isEmpty ? (
                <div className="flex h-full flex-col justify-center gap-1.5 px-1.5 py-2">
                  <p className="text-[0.8125rem] font-medium text-ink">{t(emptyTitleKey)}</p>
                  <p className="text-xs leading-relaxed text-muted">{t(emptyDescKey)}</p>
                  {unitMode === "bps" && (model.idleDeviceCount ?? 0) > 0 ? (
                    <p className="text-xs text-hint tabular-nums">
                      {t("overview.topDevicesIdle", { count: formatNumber(model.idleDeviceCount ?? 0) })}
                    </p>
                  ) : null}
                  {data.needsInitialSetup ? (
                    <div className="pt-1.5">
                      <Button variant="primary" size="xs" onClick={onConfigureNetwork}>
                        {t("overview.configureNetwork")}
                      </Button>
                    </div>
                  ) : null}
                </div>
              ) : (
                model.devices.map((node) => {
                  const slot = geo.deviceSlots.get(node.id);
                  if (!slot) return null;
                  const barH = geo.deviceBarHeights.get(node.id) ?? 6;
                  const metricVal = nodeMetric(node);
                  const isSelected = selectedFilter?.kind === "device" && selectedFilter.id === node.id;
                  const dimmed = active !== null && !active.devices.has(node.id);
                  const highlighted = isSelected || (active !== null && active.devices.has(node.id));
                  const label = node.kind === "other"
                    ? t("overview.watershed.otherDevices", { count: node.otherCount ?? 0 })
                    : node.displayName;
                  const isIp = node.kind !== "other" && isIpv4Address(label);
                  const baseTip = `${node.kind === "other" ? label : node.name} · ↓ ${formatInlineMetric(node.downloadBps, unitMode)} · ↑ ${formatInlineMetric(node.uploadBps, unitMode)}`;
                  const tooltipText = unitMode === "bytes" && node.connectCount !== undefined
                    ? `${baseTip} · ${t("insights.traffic.connectionsCount", { count: formatNumber(node.connectCount) })}`
                    : baseTip;

                  const handleClick = () => {
                    if (onToggleFilter) {
                      onToggleFilter(
                        isSelected
                          ? null
                          : { kind: "device", id: node.id, label, device: node.device },
                      );
                    } else if (node.device) {
                      onSelectDevice(node.device);
                    }
                  };

                  const inner = (
                    <>
                      <span className="grid size-6 shrink-0 place-items-center rounded-[6px] bg-surface-subtle">
                        {node.kind === "other" ? (
                          <Layers className="size-3.5 text-muted" strokeWidth={1.7} aria-hidden="true" />
                        ) : (
                          <DeviceArtwork kind={node.kind} className="size-3.5" />
                        )}
                      </span>
                      <Tooltip content={tooltipText}>
                        <span
                          className={cn(
                            "min-w-0 flex-1 truncate font-medium text-ink",
                            isIp ? "font-mono text-[0.78125rem]" : "text-[0.8125rem]",
                          )}
                        >
                          {label}
                        </span>
                      </Tooltip>
                      <span className="w-[4.25rem] shrink-0 text-right">
                        <CompactMetric value={metricVal} unitMode={unitMode} />
                      </span>
                      <span
                        aria-hidden="true"
                        className="vista-watershed-bar ml-1 w-[3px] shrink-0 rounded-full"
                        style={{
                          height: barH,
                          backgroundColor: FLOW_COLOR_CSS[node.colorKey],
                          opacity: dimmed ? 0.2 : highlighted ? 1 : 0.72,
                        }}
                      />
                    </>
                  );

                  const commonClass = cn(
                    "vista-watershed-row absolute inset-x-0 flex items-center gap-1.5 rounded-[8px] pr-0 pl-1.5 text-left focus-visible:outline-2 focus-visible:outline-accent",
                    isSelected
                      ? "bg-surface-subtle ring-1 ring-accent/35"
                      : highlighted
                        ? "bg-surface-subtle"
                        : "bg-transparent",
                    dimmed && "opacity-25",
                  );

                  const interactive = Boolean(onToggleFilter || node.device);
                  return interactive ? (
                    <button
                      key={node.id}
                      type="button"
                      aria-pressed={onToggleFilter ? isSelected : undefined}
                      style={{ top: slot.y, height: slot.h }}
                      onClick={handleClick}
                      onMouseEnter={() => setFocus({ kind: "device", id: node.id })}
                      onMouseLeave={() => setFocus(null)}
                      onFocus={() => setFocus({ kind: "device", id: node.id })}
                      onBlur={() => setFocus(null)}
                      className={cn(commonClass, "cursor-pointer hover:bg-surface-subtle")}
                    >
                      {inner}
                    </button>
                  ) : (
                    <div
                      key={node.id}
                      tabIndex={0}
                      style={{ top: slot.y, height: slot.h }}
                      onMouseEnter={() => setFocus({ kind: "device", id: node.id })}
                      onMouseLeave={() => setFocus(null)}
                      onFocus={() => setFocus({ kind: "device", id: node.id })}
                      onBlur={() => setFocus(null)}
                      className={cn(commonClass, "cursor-default")}
                    >
                      {inner}
                    </div>
                  );
                })
              )}
            </div>

            {/* Col 2: Device -> Flow Gradients colored by target Flow */}
            <svg
              viewBox={`0 0 240 ${geo.height}`}
              height={geo.height}
              preserveAspectRatio="none"
              style={{ height: geo.height }}
              className="block w-full overflow-visible"
              aria-hidden="true"
            >
              <defs>
                {FLOW_COLOR_KEYS.map((key) => (
                  <linearGradient key={key} id={`vista-flow-ribbon-${key}`} x1="0" y1="0" x2="1" y2="0">
                    <stop offset="0%" stopColor={FLOW_COLOR_CSS[key]} stopOpacity={0.42} />
                    <stop offset="32%" stopColor={FLOW_COLOR_CSS[key]} stopOpacity={0.82} />
                    <stop offset="100%" stopColor={FLOW_COLOR_CSS[key]} stopOpacity={1} />
                  </linearGradient>
                ))}
              </defs>
              {geo.ribbons.map((item) => {
                const isLit = active === null || active.ribbons.has(item.ribbon.id);
                const isStrong = active !== null && active.ribbons.has(item.ribbon.id);
                const opacity = isStrong ? 0.68 : isLit ? 0.34 : 0.12;
                return (
                  <path
                    key={item.ribbon.id}
                    d={ribbonPath(item.srcY0, item.srcY1, item.dstY0, item.dstY1)}
                    fill={`url(#vista-flow-ribbon-${item.ribbon.colorKey})`}
                    fillOpacity={opacity}
                    className="cursor-pointer transition-opacity duration-150"
                    onMouseEnter={() => setFocus({ kind: "ribbon", id: item.ribbon.id })}
                    onMouseLeave={() => setFocus(null)}
                  />
                );
              })}
            </svg>

            {/* Col 3: Flows (6px rounded traffic rail + fixed 52px frameless label row + 6px right dot) */}
            <div className="relative h-full">
              {model.routes.map((route) => {
                const slot = geo.routeSlots.get(route.id);
                if (!slot) return null;
                const railH = geo.routeRailHeights.get(route.id) ?? 6;
                const metricVal = nodeMetric(route);
                const isIdle = metricVal <= 0;
                const isSelected = selectedFilter?.kind === "route" && selectedFilter.id === route.id;
                const dimmed = active !== null && !active.routes.has(route.id);
                const highlighted = isSelected || (active !== null && active.routes.has(route.id));
                const flowColor = FLOW_COLOR_CSS[route.colorKey];
                const routeName = route.isOtherRoutes
                  ? t("overview.watershed.otherRoutes", { count: route.otherRoutesCount ?? 0 })
                  : formatFlowLabel(t, route);
                const sharePct = totalMetricValue > 0
                  ? Math.round((metricVal / totalMetricValue) * 100)
                  : 0;
                const canTrace = Boolean(route.sampleDomain) && !data.capture && !route.isOtherRoutes && !route.isUnattributed;
                const interactive = Boolean((onToggleFilter && !isIdle) || (!onToggleFilter && canTrace));
                const hasOutgoing = route.exitIds.length > 0;
                const routeTip = isIdle
                  ? `${routeName} · ${t("overview.watershed.idleFlow")}`
                  : unitMode === "bytes" && route.connectCount !== undefined
                    ? `${routeName} · ↓ ${formatBytesInline(route.downloadBps)} · ↑ ${formatBytesInline(route.uploadBps)} · ${t("insights.traffic.connectionsCount", { count: formatNumber(route.connectCount) })}`
                    : `${routeName} · ↓ ${formatBitRateInline(route.downloadBps)} · ↑ ${formatBitRateInline(route.uploadBps)}`;

                const handleRouteClick = () => {
                  if (onToggleFilter) {
                    if (isIdle) return;
                    onToggleFilter(
                      isSelected
                        ? null
                        : {
                            kind: "route",
                            id: route.id,
                            label: routeName,
                            flowId: route.flowId,
                            sampleDomain: route.sampleDomain,
                            isOtherRoutes: route.isOtherRoutes,
                          },
                    );
                  } else if (canTrace) {
                    onTraceRoute(route.sampleDomain, route.flowId);
                  }
                };

                return (
                  <div key={route.id}>
                    {/* 6px rounded flow traffic rail (2px subtle gray bar if idle) */}
                    <span
                      aria-hidden="true"
                      className={cn(
                        "vista-watershed-bar pointer-events-none absolute left-0",
                        isIdle ? "w-[2px] rounded-full bg-hint/45" : "w-[6px] rounded-[3px]",
                      )}
                      style={{
                        top: slot.centerY - railH / 2,
                        height: railH,
                        backgroundColor: isIdle ? undefined : flowColor,
                        opacity: dimmed ? 0.2 : 1,
                      }}
                    />

                    {/* Fixed 52px frameless flow label row */}
                    <button
                      type="button"
                      aria-pressed={onToggleFilter && !isIdle ? isSelected : undefined}
                      style={{ top: slot.y, height: slot.h }}
                      onClick={handleRouteClick}
                      onMouseEnter={() => setFocus({ kind: "route", id: route.id })}
                      onMouseLeave={() => setFocus(null)}
                      onFocus={() => setFocus({ kind: "route", id: route.id })}
                      onBlur={() => setFocus(null)}
                      className={cn(
                        "vista-watershed-row absolute right-1.5 left-3 flex flex-col justify-center rounded-[8px] px-2 text-left focus-visible:outline-2 focus-visible:outline-accent",
                        isSelected
                          ? "bg-surface-subtle ring-1 ring-accent/35"
                          : highlighted
                            ? "bg-surface-subtle"
                            : "bg-transparent hover:bg-surface-subtle",
                        interactive ? "cursor-pointer" : "cursor-default",
                        dimmed && "opacity-25",
                      )}
                    >
                      <div className="flex items-baseline justify-between gap-2">
                        <Tooltip content={routeTip}>
                          <span
                            className={cn(
                              "min-w-0 flex-1 truncate text-[0.8125rem] font-semibold",
                              isIdle ? "text-hint" : "text-ink",
                            )}
                          >
                            {routeName}
                          </span>
                        </Tooltip>
                        {isIdle ? (
                          <span className="shrink-0 text-xs text-hint">{t("overview.watershed.idleFlow")}</span>
                        ) : (
                          <CompactMetric value={metricVal} unitMode={unitMode} className="shrink-0" />
                        )}
                      </div>
                      <p className="mt-0.5 truncate text-xs text-hint tabular-nums">
                        {isIdle
                          ? t("overview.watershed.idleFlow")
                          : t("overview.watershed.flowMeta", { count: route.deviceCount, pct: sharePct })}
                      </p>
                    </button>

                    {/* 6px solid start dot on the right edge */}
                    {hasOutgoing ? (
                      <span
                        aria-hidden="true"
                        className="vista-watershed-bar pointer-events-none absolute -right-[3px] z-10 size-[6px] rounded-full"
                        style={{
                          top: slot.centerY - 3,
                          backgroundColor: isIdle ? "var(--vista-flow-slate)" : flowColor,
                          opacity: dimmed ? 0.15 : isIdle ? 0.45 : highlighted ? 1 : 0.85,
                        }}
                      />
                    ) : null}
                  </div>
                );
              })}
            </div>

            {/* Col 4: Flow -> Exit Log-Scaled Bezier Connectors */}
            <svg
              viewBox={`0 0 240 ${geo.height}`}
              height={geo.height}
              preserveAspectRatio="none"
              style={{ height: geo.height }}
              className="block w-full overflow-visible"
              aria-hidden="true"
            >
              {geo.exitLines.map((line) => {
                const isLit = active === null || active.exitEdges.has(line.edge.id);
                const isStrong = active !== null && active.exitEdges.has(line.edge.id);
                const targetExit = exitById.get(line.edge.exitId);
                const sourceRoute = routeById.get(line.edge.routeId);
                const sourceIdle = !sourceRoute || nodeMetric(sourceRoute) <= 0;
                const routeColor = sourceIdle
                  ? "var(--vista-flow-slate)"
                  : FLOW_COLOR_CSS[sourceRoute.colorKey];
                const strokeColor = targetExit?.state === "offline"
                  ? "var(--vista-danger)"
                  : targetExit?.state === "degraded"
                    ? "var(--vista-warn)"
                    : routeColor;
                return (
                  <path
                    key={line.edge.id}
                    d={exitCurvePath(line.srcY, line.dstY)}
                    fill="none"
                    stroke={strokeColor}
                    strokeWidth={line.strokeWidth}
                    strokeOpacity={isStrong ? 0.95 : isLit ? (sourceIdle ? 0.35 : 0.55) : 0.12}
                    strokeDasharray={line.isDashed ? "4 3" : undefined}
                    strokeLinecap="round"
                    vectorEffect="non-scaling-stroke"
                    className="transition-opacity duration-150"
                  />
                );
              })}
            </svg>

            {/* Col 5: Exits (Unified 52px two-line frameless rows on stable even slots + 8px left hollow anchor ring) */}
            <div className="relative h-full">
              {model.exits.map((exit) => {
                const slot = geo.exitSlots.get(exit.id);
                if (!slot) return null;
                const dimmed = active !== null && !active.exits.has(exit.id);
                const highlighted = active !== null && active.exits.has(exit.id);
                const wan = exit.wanLink;
                const isDegraded = wan?.state === "degraded";
                const isOffline = wan?.state === "offline";
                const anchorInfo = exitAnchorColor.get(exit.id);
                const anchorColor = isOffline
                  ? "var(--vista-danger)"
                  : isDegraded
                    ? "var(--vista-warn)"
                    : anchorInfo?.color ?? "var(--vista-flow-slate)";

                const baseClass = cn(
                  "vista-watershed-row group absolute right-0 left-1.5 flex items-center rounded-[8px] border px-2 text-left focus-visible:outline-2 focus-visible:outline-accent",
                  isOffline
                    ? "border-danger/20 bg-danger/6"
                    : isDegraded
                      ? "border-warn/20 bg-warn/6"
                      : highlighted
                        ? "border-transparent bg-surface-subtle"
                        : "border-transparent bg-transparent hover:bg-surface-subtle",
                  dimmed && "opacity-25",
                );

                return (
                  <div key={exit.id}>
                    {/* 8px hollow interface anchor ring on the left edge */}
                    {anchorInfo?.hasIncoming ? (
                      <span
                        aria-hidden="true"
                        className="vista-watershed-bar pointer-events-none absolute -left-[4px] z-10 size-[8px] rounded-full border-2 bg-surface"
                        style={{
                          top: slot.centerY - 4,
                          borderColor: anchorColor,
                          opacity: dimmed ? 0.15 : highlighted ? 1 : 0.9,
                        }}
                      />
                    ) : null}

                    {wan ? (
                      <button
                        type="button"
                        style={{ top: slot.y, height: slot.h }}
                        aria-label={t("overview.wanDrawer.open", { name: wan.name })}
                        onClick={() => onSelectWan(wan)}
                        onMouseEnter={() => setFocus({ kind: "exit", id: exit.id })}
                        onMouseLeave={() => setFocus(null)}
                        onFocus={() => setFocus({ kind: "exit", id: exit.id })}
                        onBlur={() => setFocus(null)}
                        className={cn(baseClass, "cursor-pointer")}
                      >
                        <ExitRowContent exit={exit} />
                      </button>
                    ) : exit.kind === "idle-group" ? (
                      <button
                        type="button"
                        style={{ top: slot.y, height: slot.h }}
                        onClick={handleExpandIdle}
                        onMouseEnter={() => setFocus({ kind: "exit", id: exit.id })}
                        onMouseLeave={() => setFocus(null)}
                        onFocus={() => setFocus({ kind: "exit", id: exit.id })}
                        onBlur={() => setFocus(null)}
                        className={cn(baseClass, "cursor-pointer")}
                      >
                        <ExitRowContent exit={exit} />
                      </button>
                    ) : (
                      <div
                        tabIndex={0}
                        style={{ top: slot.y, height: slot.h }}
                        onMouseEnter={() => setFocus({ kind: "exit", id: exit.id })}
                        onMouseLeave={() => setFocus(null)}
                        onFocus={() => setFocus({ kind: "exit", id: exit.id })}
                        onBlur={() => setFocus(null)}
                        className={cn(baseClass, "cursor-default")}
                      >
                        <ExitRowContent exit={exit} />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Mobile 390px: Flow list with per-device segmented bar + unified 52px exit rows */}
      <div className="md:hidden">
        {isEmpty ? (
          <div className="space-y-2 py-2">
            <p className="text-sm font-medium text-ink">{t(emptyTitleKey)}</p>
            <p className="text-xs leading-relaxed text-muted">{t(emptyDescKey)}</p>
          </div>
        ) : (
          <div>
            <div className="mb-2 flex items-center justify-between text-xs font-medium text-hint">
              <div className="flex items-center gap-1.5">
                <GuideHoverCard
                  topic="flow"
                  tip={data.capture ? t("overview.capture.flowTip") : undefined}
                  facts={flowGuideFacts}
                >
                  <span>{t("overview.watershed.colRoutes")}</span>
                </GuideHoverCard>
                <Tooltip content={scopeNote}>
                  <button
                    type="button"
                    aria-label={t("overview.watershed.scopeHintLabel")}
                    className="inline-flex size-5 items-center justify-center rounded-badge text-hint hover:text-ink"
                  >
                    <Info className="size-3.5" strokeWidth={1.7} aria-hidden="true" />
                  </button>
                </Tooltip>
              </div>
              <CompactMetric value={totalMetricValue} unitMode={unitMode} mutedValue />
            </div>

            <div className="divide-y divide-hairline">
              {model.routes.map((route) => {
                const open = expandedRouteId === route.id;
                const metricVal = nodeMetric(route);
                const isIdle = metricVal <= 0;
                const flowColor = FLOW_COLOR_CSS[route.colorKey];
                const routeName = route.isOtherRoutes
                  ? t("overview.watershed.otherRoutes", { count: route.otherRoutesCount ?? 0 })
                  : formatFlowLabel(t, route);
                const sharePct = totalMetricValue > 0
                  ? Math.round((metricVal / totalMetricValue) * 100)
                  : 0;
                const barWidthPct = totalMetricValue > 0 && !isIdle ? Math.max(8, sharePct) : 0;
                const resolvedExits = route.exitIds
                  .map((id) => exitById.get(id))
                  .filter((node): node is WatershedExitNode => Boolean(node));
                const primaryExit = resolvedExits[0];
                const formatOneExit = (node: WatershedExitNode) =>
                  node.kind === "default" ? t("overview.watershed.defaultExit") : node.displayName;
                const exitLabel = route.isUnattributed
                  ? t("overview.flows.exitUnknown")
                  : resolvedExits.length === 0
                    ? t("overview.watershed.defaultExit")
                    : resolvedExits.length === 1
                      ? formatOneExit(resolvedExits[0]!)
                      : t("insights.traffic.table.multiExit", {
                          primary: formatOneExit(resolvedExits[0]!),
                          count: resolvedExits.length,
                        });
                const exitAlert = primaryExit?.state === "offline"
                  ? "danger"
                  : primaryExit?.state === "degraded"
                    ? "warn"
                    : null;
                const routeRibbons = model.ribbons
                  .filter((r) => r.routeId === route.id)
                  .sort((a, b) => nodeMetric(b) - nodeMetric(a));

                return (
                  <div key={route.id} className="py-2.5 first:pt-1">
                    <button
                      type="button"
                      aria-expanded={open}
                      onClick={() => setExpandedRouteId(open ? null : route.id)}
                      className="w-full cursor-pointer space-y-1.5 text-left focus-visible:outline-2 focus-visible:outline-accent"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex min-w-0 items-center gap-2">
                          <span
                            aria-hidden="true"
                            className="size-2 shrink-0 rounded-full"
                            style={{ backgroundColor: flowColor, opacity: isIdle ? 0.45 : 1 }}
                          />
                          <span className={cn("truncate text-[0.8125rem] font-semibold", isIdle ? "text-hint" : "text-ink")}>
                            {routeName}
                          </span>
                          {!isIdle ? (
                            <ChevronDown
                              className={cn("size-3.5 shrink-0 text-hint transition-transform", open && "rotate-180")}
                              aria-hidden="true"
                            />
                          ) : null}
                        </span>
                        {isIdle ? (
                          <span className="shrink-0 text-xs text-hint">{t("overview.watershed.idleFlow")}</span>
                        ) : (
                          <CompactMetric value={metricVal} unitMode={unitMode} className="shrink-0" />
                        )}
                      </div>

                      {/* Device-share segmented horizontal flow bar */}
                      <div aria-hidden="true" className="h-1.5 w-full overflow-hidden rounded-full bg-surface-subtle">
                        <div className="flex h-full gap-px overflow-hidden rounded-full" style={{ width: `${barWidthPct}%` }}>
                          {routeRibbons.map((r, idx) => (
                            <span
                              key={r.id}
                              className="h-full"
                              style={{
                                flexGrow: Math.max(1, nodeMetric(r)),
                                backgroundColor: flowColor,
                                opacity: Math.max(0.35, 1 - idx * 0.16),
                              }}
                            />
                          ))}
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="text-hint tabular-nums">
                          {isIdle
                            ? t("overview.watershed.idleFlow")
                            : t("overview.watershed.flowMeta", { count: route.deviceCount, pct: sharePct })}
                        </span>
                        <span className={cn(
                          "inline-flex min-w-0 items-center gap-1 font-medium",
                          exitAlert === "danger" ? "text-danger" : exitAlert === "warn" ? "text-warn" : "text-muted",
                        )}>
                          {exitAlert === "danger" ? (
                            <CircleAlert className="size-3 shrink-0" aria-hidden="true" />
                          ) : exitAlert === "warn" ? (
                            <AlertTriangle className="size-3 shrink-0" aria-hidden="true" />
                          ) : (
                            <ArrowRight className="size-3 shrink-0 text-hint" aria-hidden="true" />
                          )}
                          <span className={cn("truncate", primaryExit?.kind === "container" && "font-mono")}>
                            {exitLabel}
                          </span>
                        </span>
                      </div>
                    </button>

                    {open && routeRibbons.length > 0 ? (
                      <div className="mt-2 space-y-1 border-l border-hairline pl-3">
                        {routeRibbons.map((r) => {
                          const dev = deviceById.get(r.deviceId);
                          if (!dev) return null;
                          const devLabel = dev.kind === "other"
                            ? t("overview.watershed.otherDevices", { count: dev.otherCount ?? 0 })
                            : dev.displayName;
                          const rowContent = (
                            <div className="flex min-w-0 flex-1 items-center justify-between gap-2">
                              <span className="flex min-w-0 items-center gap-2">
                                <span className="grid size-5 shrink-0 place-items-center rounded-[5px] bg-surface-subtle">
                                  {dev.kind === "other" ? (
                                    <Layers className="size-3 text-muted" aria-hidden="true" />
                                  ) : (
                                    <DeviceArtwork kind={dev.kind} className="size-3" />
                                  )}
                                </span>
                                <span className="truncate text-xs font-medium text-ink">{devLabel}</span>
                              </span>
                              <CompactMetric value={nodeMetric(r)} unitMode={unitMode} className="shrink-0" />
                            </div>
                          );
                          return dev.device ? (
                            <button
                              key={r.id}
                              type="button"
                              onClick={() => onSelectDevice(dev.device!)}
                              className="flex w-full cursor-pointer items-center gap-2 rounded-[8px] px-1.5 py-1.5 text-left hover:bg-surface-subtle"
                            >
                              {rowContent}
                              <ChevronRight className="size-3.5 shrink-0 text-hint" />
                            </button>
                          ) : (
                            <div key={r.id} className="flex items-center px-1.5 py-1.5">
                              {rowContent}
                            </div>
                          );
                        })}
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Mobile Exits reusing unified 52px rows */}
        {model.exits.length > 0 ? (
          <div className="mt-3.5 border-t border-hairline pt-3">
            <div className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-hint">
              <GuideHoverCard topic="wan" facts={wanGuideFacts}>
                <span>{t("overview.watershed.colExits")}</span>
              </GuideHoverCard>
              {unitMode === "bytes" ? (
                <span className="rounded-badge bg-surface-subtle px-1.5 py-0.5 text-[0.6875rem] leading-none font-normal text-hint">
                  {t("overview.watershed.liveRateTag")}
                </span>
              ) : null}
            </div>
            <div className="space-y-1">
              {model.exits.map((exit) => {
                const link = exit.wanLink;
                const isDegraded = link?.state === "degraded";
                const isOffline = link?.state === "offline";
                const rowClass = cn(
                  "group flex h-[52px] w-full items-center rounded-[8px] border px-2 text-left transition-colors",
                  isOffline
                    ? "border-danger/20 bg-danger/6"
                    : isDegraded
                      ? "border-warn/20 bg-warn/6"
                      : "border-transparent bg-transparent hover:bg-surface-subtle",
                );
                if (link) {
                  return (
                    <button
                      key={exit.id}
                      type="button"
                      aria-label={t("overview.wanDrawer.open", { name: link.name })}
                      onClick={() => onSelectWan(link)}
                      className={cn(rowClass, "cursor-pointer")}
                    >
                      <ExitRowContent exit={exit} />
                    </button>
                  );
                }
                if (exit.kind === "idle-group") {
                  return (
                    <button
                      key={exit.id}
                      type="button"
                      onClick={handleExpandIdle}
                      className={cn(rowClass, "cursor-pointer")}
                    >
                      <ExitRowContent exit={exit} />
                    </button>
                  );
                }
                return (
                  <div key={exit.id} className={rowClass}>
                    <ExitRowContent exit={exit} />
                  </div>
                );
              })}
            </div>
          </div>
        ) : null}
      </div>

      {/* Onboarding single-route quiet guidance */}
      {model.isOnboardingSingleRoute && !isEmpty ? (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-hairline pt-3 text-xs">
          <p className="min-w-0 text-muted">{t("overview.watershed.onboardingNote")}</p>
          <Button variant="primary" size="xs" onClick={onConfigureNetwork}>
            {t("overview.configureNetwork")}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
