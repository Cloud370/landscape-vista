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
  Layers,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { DeviceArtwork } from "@/components/icons/DeviceArtwork";
import { LinkArtwork } from "@/components/icons/LinkArtwork";
import { Button } from "@/components/ui/button";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import type { OverviewSnapshot, TopDeviceSummary, WanLinkSummary } from "@/lib/domain/overview";
import {
  buildWatershedModel,
  computeWatershedGeometry,
  type WatershedExitNode,
  type WatershedModel,
} from "@/lib/domain/watershed";
import { cn, formatBitRateInline, formatLatency } from "@/lib/utils";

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

const FLOW_COLOR_VARS = [
  "var(--vista-flow-0)",
  "var(--vista-flow-1)",
  "var(--vista-flow-2)",
  "var(--vista-flow-3)",
  "var(--vista-flow-4)",
] as const;

function routeAccentColor(route: { flowId?: number; routeLabel: string }, index: number): string {
  const isNeutralDefault =
    route.flowId === 0 || route.routeLabel === "Default" || route.routeLabel === "Direct";
  if (isNeutralDefault) return "var(--vista-text-tertiary)";
  return FLOW_COLOR_VARS[index % FLOW_COLOR_VARS.length]!;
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
      <span className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-warn">
        <AlertTriangle className="size-3.5 shrink-0" strokeWidth={1.8} aria-hidden="true" />
        <span>
          {link.latencyMs !== null ? formatLatency(link.latencyMs) : t("status.degraded")}
        </span>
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
    <span className="inline-flex shrink-0 items-center gap-1.5 text-xs text-muted">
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
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <LinkArtwork media={link.media} className="size-4 shrink-0" />
            <span className="truncate text-[0.8125rem] font-semibold text-ink">{link.name}</span>
            <span className="shrink-0 font-mono text-xs text-hint">{link.ifaceName}</span>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <WanExitStatus link={link} />
            <ChevronRight className="size-3.5 shrink-0 text-hint transition-transform group-hover:translate-x-0.5" />
          </div>
        </div>
        <div className="flex items-center justify-between gap-2 text-xs tabular-nums">
          <div className="flex min-w-0 items-center gap-2.5 text-muted">
            <span className="inline-flex items-center gap-0.5">
              <ArrowDown className="size-3 shrink-0 text-download" strokeWidth={1.9} aria-hidden="true" />
              <span className={cn("font-medium", isOffline ? "text-hint" : "text-ink")}>
                {formatBitRateInline(link.downloadBps)}
              </span>
            </span>
            <span className="inline-flex items-center gap-0.5">
              <ArrowUp className="size-3 shrink-0 text-upload" strokeWidth={1.9} aria-hidden="true" />
              <span className={cn("font-medium", isOffline ? "text-hint" : "text-ink")}>
                {formatBitRateInline(link.uploadBps)}
              </span>
            </span>
          </div>
          {isDegraded && loss !== null && loss > 0 ? (
            <span className="shrink-0 font-medium text-warn">
              {t("overview.packetLoss", { pct: loss })}
            </span>
          ) : isOffline ? (
            <span className="shrink-0 text-danger">{t("overview.noReply")}</span>
          ) : (
            <span className="shrink-0 text-hint">{t(`status.${link.role}`)}</span>
          )}
        </div>
      </div>
    );
  }

  if (exit.kind === "container") {
    return (
      <div className="flex min-w-0 flex-1 items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <Box className="size-3.5 shrink-0 text-accent" strokeWidth={1.8} aria-hidden="true" />
          <span className="truncate font-mono text-[0.8125rem] font-medium text-ink">
            {exit.containerName}
          </span>
        </div>
        <span className="shrink-0 text-xs text-hint">{t("overview.watershed.containerExit")}</span>
      </div>
    );
  }

  return (
    <div className="flex min-w-0 flex-1 items-center justify-between gap-2">
      <div className="flex min-w-0 items-center gap-2">
        <ArrowRight className="size-3.5 shrink-0 text-muted" strokeWidth={1.6} aria-hidden="true" />
        <span className="truncate text-[0.8125rem] font-medium text-muted">
          {t("overview.watershed.defaultExit")}
        </span>
      </div>
      <span className="shrink-0 text-xs text-hint">{t("overview.watershed.configuredExit")}</span>
    </div>
  );
}

interface WatershedFlowProps {
  data: OverviewSnapshot;
  selectedWanId: string;
  onSelectDevice: (device: TopDeviceSummary) => void;
  onSelectWan: (link: WanLinkSummary) => void;
  onTraceRoute: (domain: string, flowId?: number) => void;
  onConfigureNetwork: () => void;
}

export function WatershedFlow({
  data,
  selectedWanId,
  onSelectDevice,
  onSelectWan,
  onTraceRoute,
  onConfigureNetwork,
}: WatershedFlowProps) {
  const { t } = useTranslation();
  const [focus, setFocus] = useState<FocusTarget | null>(null);
  const [expandedRouteId, setExpandedRouteId] = useState<string | null>(null);

  const model = useMemo(() => buildWatershedModel(data, { maxDevices: 5 }), [data]);
  const geo = useMemo(() => computeWatershedGeometry(model), [model]);
  const active = useMemo(() => computeActiveGraph(model, focus), [model, focus]);

  const routeColors = useMemo(() => {
    const map = new Map<string, string>();
    let colorIndex = 0;
    for (const route of model.routes) {
      const isNeutral =
        route.flowId === 0 || route.routeLabel === "Default" || route.routeLabel === "Direct";
      const color = routeAccentColor(route, colorIndex);
      if (!isNeutral) colorIndex++;
      map.set(route.id, color);
    }
    return map;
  }, [model.routes]);

  const exitById = useMemo(() => new Map(model.exits.map((e) => [e.id, e])), [model.exits]);
  const deviceById = useMemo(() => new Map(model.devices.map((d) => [d.id, d])), [model.devices]);

  const wanGuideFacts = useMemo(() => {
    const primary = data.wanLinks[0];
    if (!primary) return [];
    return [
      { label: t("overview.linkName"), value: primary.name },
      { label: t("overview.wanDrawer.session"), value: `${primary.session.kind} · ${primary.ifaceName}` },
      { label: t("overview.wanDrawer.iface"), value: primary.session.physicalIface },
      { label: t("overview.probeLabel"), value: t(`status.${primary.services.healthCheck}`) },
    ];
  }, [data.wanLinks, t]);

  const flowGuideFacts = useMemo(() => [
    { label: t("overview.routeDist.routes"), value: data.kpis.activeFlowsCount ?? "--" },
    { label: t("overview.routeDist.rules"), value: data.kpis.matchedRulesCount ?? "--" },
    { label: t("overview.routeDist.topRoute"), value: model.routes[0]?.routeLabel ?? "--" },
    { label: t("overview.routeDist.scope"), value: t(data.capture ? "overview.capture.flowScope" : "overview.routeDist.scopeValue") },
  ], [data.capture, data.kpis.activeFlowsCount, data.kpis.matchedRulesCount, model.routes, t]);

  const isEmpty = model.mode !== "active";

  return (
    <div className="mt-3">
      {/* Desktop 3-column Watershed SVG + HTML aligned diagram */}
      <div className="hidden md:block">
        {/* Column headers */}
        <div className="mb-2 grid grid-cols-[minmax(12rem,16rem)_minmax(5.5rem,1.25fr)_minmax(9.5rem,13rem)_minmax(4.5rem,0.8fr)_minmax(14.5rem,19rem)] items-baseline gap-0 text-xs">
          <div className="flex items-baseline justify-between gap-2 px-2.5 text-hint">
            <span className="font-medium">{t("overview.watershed.colDevices")}</span>
            {!isEmpty ? (
              <span className="tabular-nums">{formatBitRateInline(model.totalFlowBps)}</span>
            ) : null}
          </div>
          <div />
          <div className="px-2.5 text-hint">
            <GuideHoverCard
              topic="flow"
              tip={data.capture ? t("overview.capture.flowTip") : undefined}
              facts={flowGuideFacts}
            >
              <span className="font-medium">{t("overview.watershed.colRoutes")}</span>
            </GuideHoverCard>
          </div>
          <div className="text-center text-hint">
            <span>{t("overview.watershed.configuredExit")}</span>
          </div>
          <div className="flex items-baseline justify-between gap-2 px-3 text-hint">
            <GuideHoverCard topic="wan" facts={wanGuideFacts}>
              <span className="font-medium">{t("overview.watershed.colExits")}</span>
            </GuideHoverCard>
            <span>{t("overview.watershed.independentRate")}</span>
          </div>
        </div>

        {isEmpty ? (
          <div className="grid grid-cols-[minmax(0,1fr)_minmax(15rem,20rem)] items-center gap-8 py-4">
            <div className="space-y-2 px-2.5 py-6">
              <p className="text-[0.9375rem] font-medium text-ink">
                {t(model.mode === "metricsOff" ? "overview.watershed.metricsOffTitle" : "overview.watershed.zeroTitle")}
              </p>
              <p className="max-w-lg text-[0.8125rem] leading-relaxed text-muted">
                {t(model.mode === "metricsOff" ? "overview.watershed.metricsOffDesc" : "overview.watershed.zeroDesc")}
              </p>
              {data.needsInitialSetup ? (
                <div className="pt-2">
                  <Button variant="primary" size="xs" onClick={onConfigureNetwork}>
                    {t("overview.configureNetwork")}
                  </Button>
                </div>
              ) : null}
            </div>
            <div className="space-y-2.5">
              {model.exits.map((exit) => {
                const wan = exit.wanLink;
                const isDegraded = wan?.state === "degraded";
                const isOffline = wan?.state === "offline";
                return wan ? (
                  <button
                    key={exit.id}
                    type="button"
                    onClick={() => onSelectWan(wan)}
                    aria-label={t("overview.wanDrawer.open", { name: wan.name })}
                    className={cn(
                      "group flex w-full cursor-pointer items-center rounded-control px-3 py-2.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-accent",
                      isOffline ? "bg-danger-soft" : isDegraded ? "bg-warn-soft" : "bg-surface-subtle/55 hover:bg-surface-subtle",
                    )}
                  >
                    <ExitRowContent exit={exit} />
                  </button>
                ) : null;
              })}
            </div>
          </div>
        ) : (
          <div
            className="grid grid-cols-[minmax(12rem,16rem)_minmax(5.5rem,1.25fr)_minmax(9.5rem,13rem)_minmax(4.5rem,0.8fr)_minmax(14.5rem,19rem)] grid-rows-[100%] items-stretch gap-0"
            style={{ height: geo.height }}
          >
            {/* Col 1: Devices (Source) */}
            <div className="relative h-full">
              {model.devices.map((node) => {
                const slot = geo.deviceSlots.get(node.id);
                if (!slot) return null;
                const dimmed = active !== null && !active.devices.has(node.id);
                const highlighted = active !== null && active.devices.has(node.id);
                const label = node.kind === "other"
                  ? t("overview.watershed.otherDevices", { count: node.otherCount ?? 0 })
                  : node.name;

                const inner = (
                  <>
                    {node.kind === "other" ? (
                      <Layers className="size-4 shrink-0 text-muted" strokeWidth={1.6} aria-hidden="true" />
                    ) : (
                      <DeviceArtwork kind={node.kind} className="size-[18px] shrink-0" />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="truncate text-[0.8125rem] font-medium text-ink">{label}</span>
                        <span className="shrink-0 text-xs font-medium text-ink tabular-nums">
                          {formatBitRateInline(node.totalBps)}
                        </span>
                      </div>
                      <div className="mt-0.5 flex items-center gap-2 text-xs text-hint tabular-nums">
                        <span className="inline-flex items-center gap-0.5">
                          <ArrowDown className="size-2.5 shrink-0 text-download" strokeWidth={2} aria-hidden="true" />
                          {formatBitRateInline(node.downloadBps)}
                        </span>
                        <span className="inline-flex items-center gap-0.5">
                          <ArrowUp className="size-2.5 shrink-0 text-upload" strokeWidth={2} aria-hidden="true" />
                          {formatBitRateInline(node.uploadBps)}
                        </span>
                      </div>
                    </div>
                  </>
                );

                const commonClass = cn(
                  "absolute inset-x-0 flex items-center gap-2.5 rounded-control px-2.5 text-left transition-all duration-150 focus-visible:outline-2 focus-visible:outline-accent",
                  highlighted && "bg-surface-subtle/85",
                  dimmed && "opacity-25",
                );

                return node.device ? (
                  <button
                    key={node.id}
                    type="button"
                    style={{ top: slot.y, height: slot.h }}
                    onClick={() => onSelectDevice(node.device!)}
                    onMouseEnter={() => setFocus({ kind: "device", id: node.id })}
                    onMouseLeave={() => setFocus(null)}
                    onFocus={() => setFocus({ kind: "device", id: node.id })}
                    onBlur={() => setFocus(null)}
                    className={cn(commonClass, "cursor-pointer hover:bg-surface-subtle/85")}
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
              })}
            </div>

            {/* Col 2: Device -> Route Dual-Color Translucent Bezier Ribbons */}
            <svg
              viewBox={`0 0 240 ${geo.height}`}
              height={geo.height}
              preserveAspectRatio="none"
              style={{ height: geo.height }}
              className="block w-full overflow-visible"
              aria-hidden="true"
            >
              <defs>
                <linearGradient id="vista-ribbon-dl" x1="0" y1="0" x2="1" y2="0">
                  <stop offset="0%" stopColor="var(--vista-download)" stopOpacity={0.86} />
                  <stop offset="50%" stopColor="var(--vista-download)" stopOpacity={0.62} />
                  <stop offset="100%" stopColor="var(--vista-download)" stopOpacity={0.84} />
                </linearGradient>
                <linearGradient id="vista-ribbon-ul" x1="0" y1="0" x2="1" y2="0">
                  <stop offset="0%" stopColor="var(--vista-upload)" stopOpacity={0.84} />
                  <stop offset="50%" stopColor="var(--vista-upload)" stopOpacity={0.58} />
                  <stop offset="100%" stopColor="var(--vista-upload)" stopOpacity={0.82} />
                </linearGradient>
              </defs>
              {geo.ribbons.map((item) => {
                const isLit = active === null || active.ribbons.has(item.ribbon.id);
                const isStrong = active !== null && active.ribbons.has(item.ribbon.id);
                const dlOpacity = isStrong ? 1 : isLit ? 0.85 : 0.1;
                const ulOpacity = isStrong ? 1 : isLit ? 0.82 : 0.1;
                const hasDl = item.dlSrcY1 - item.srcY0 > 0.05;
                const hasUl = item.srcY1 - item.dlSrcY1 > 0.05;
                return (
                  <g
                    key={item.ribbon.id}
                    className="cursor-pointer transition-opacity duration-150"
                    onMouseEnter={() => setFocus({ kind: "ribbon", id: item.ribbon.id })}
                    onMouseLeave={() => setFocus(null)}
                  >
                    {hasDl ? (
                      <path
                        d={ribbonPath(item.srcY0, item.dlSrcY1, item.dstY0, item.dlDstY1)}
                        fill="url(#vista-ribbon-dl)"
                        fillOpacity={dlOpacity}
                      />
                    ) : null}
                    {hasUl ? (
                      <path
                        d={ribbonPath(item.dlSrcY1, item.srcY1, item.dlDstY1, item.dstY1)}
                        fill="url(#vista-ribbon-ul)"
                        fillOpacity={ulOpacity}
                      />
                    ) : null}
                  </g>
                );
              })}
            </svg>

            {/* Col 3: Routes / Channels */}
            <div className="relative h-full">
              {model.routes.map((route) => {
                const slot = geo.routeSlots.get(route.id);
                if (!slot) return null;
                const dimmed = active !== null && !active.routes.has(route.id);
                const highlighted = active !== null && active.routes.has(route.id);
                const canTrace = Boolean(route.sampleDomain) && !data.capture;

                return (
                  <button
                    key={route.id}
                    type="button"
                    style={{ top: slot.y, height: slot.h }}
                    onClick={() => { if (canTrace) onTraceRoute(route.sampleDomain, route.flowId); }}
                    onMouseEnter={() => setFocus({ kind: "route", id: route.id })}
                    onMouseLeave={() => setFocus(null)}
                    onFocus={() => setFocus({ kind: "route", id: route.id })}
                    onBlur={() => setFocus(null)}
                    className={cn(
                      "absolute inset-x-0 flex items-center gap-2.5 rounded-control px-2.5 text-left transition-all duration-150 focus-visible:outline-2 focus-visible:outline-accent",
                      canTrace ? "cursor-pointer hover:bg-surface-subtle/85" : "cursor-default",
                      highlighted && "bg-surface-subtle/85",
                      dimmed && "opacity-25",
                    )}
                  >
                    <span
                      aria-hidden="true"
                      className="w-[3px] self-stretch rounded-full transition-opacity"
                      style={{
                        backgroundColor: routeColors.get(route.id) ?? "var(--vista-accent)",
                        opacity: dimmed ? 0.3 : 1,
                      }}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="truncate text-[0.8125rem] font-semibold text-ink">
                          {route.routeLabel}
                        </span>
                        <span className="shrink-0 text-xs font-medium text-ink tabular-nums">
                          {formatBitRateInline(route.totalBps)}
                        </span>
                      </div>
                      <div className="mt-0.5 flex items-center justify-between gap-2 text-xs text-hint tabular-nums">
                        <span className="truncate">
                          {t("overview.routeDist.devicesCount", { count: route.deviceCount })}
                        </span>
                        <span className="shrink-0">
                          {model.totalFlowBps > 0 ? `${Math.round((route.totalBps / model.totalFlowBps) * 100)}%` : "0%"}
                        </span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Col 4: Route -> Exit Uniform Thin Configured-Exit Curves */}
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
                const routeColor = routeColors.get(line.edge.routeId) ?? "var(--vista-accent)";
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
                    strokeWidth={isStrong ? 2.25 : 1.5}
                    strokeOpacity={isStrong ? 0.96 : isLit ? 0.72 : 0.14}
                    strokeDasharray={line.edge.isFallbackDefault ? "4 3" : undefined}
                    vectorEffect="non-scaling-stroke"
                    className="transition-opacity duration-150"
                  />
                );
              })}
            </svg>

            {/* Col 5: Exits (WAN links + Configured Containers) */}
            <div className="relative h-full">
              {model.exits.map((exit) => {
                const slot = geo.exitSlots.get(exit.id);
                if (!slot) return null;
                const dimmed = active !== null && !active.exits.has(exit.id);
                const highlighted = active !== null && active.exits.has(exit.id);
                const wan = exit.wanLink;
                const isSelectedWan = Boolean(wan && selectedWanId === wan.id);
                const isDegraded = wan?.state === "degraded";
                const isOffline = wan?.state === "offline";

                const baseClass = cn(
                  "group absolute inset-x-0 flex items-center rounded-control border px-3 text-left transition-all duration-150 focus-visible:outline-2 focus-visible:outline-accent",
                  isOffline
                    ? "border-danger/25 bg-danger-soft"
                    : isDegraded
                      ? "border-warn/25 bg-warn-soft"
                      : highlighted || isSelectedWan
                        ? "border-accent/35 bg-accent-soft/75"
                        : wan
                          ? "border-hairline/80 bg-surface-subtle/45 hover:border-accent/30 hover:bg-surface-subtle/85"
                          : "border-transparent hover:border-hairline/70 hover:bg-surface-subtle/60",
                  dimmed && "opacity-25",
                );

                return wan ? (
                  <button
                    key={exit.id}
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
                ) : (
                  <div
                    key={exit.id}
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
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Mobile 390px: Channel-grouped horizontal dual-color flow bands + expandable device breakdown */}
      <div className="md:hidden">
        {isEmpty ? (
          <div className="space-y-3 py-2">
            <p className="text-sm font-medium text-ink">
              {t(model.mode === "metricsOff" ? "overview.watershed.metricsOffTitle" : "overview.watershed.zeroTitle")}
            </p>
            <p className="text-xs leading-relaxed text-muted">
              {t(model.mode === "metricsOff" ? "overview.watershed.metricsOffDesc" : "overview.watershed.zeroDesc")}
            </p>
          </div>
        ) : (
          <div>
            <div className="mb-2 flex items-baseline justify-between text-xs text-hint">
              <GuideHoverCard
                topic="flow"
                tip={data.capture ? t("overview.capture.flowTip") : undefined}
                facts={flowGuideFacts}
              >
                <span className="font-medium">{t("overview.watershed.colRoutes")}</span>
              </GuideHoverCard>
              <span className="tabular-nums">{formatBitRateInline(model.totalFlowBps)}</span>
            </div>
            <div className="divide-y divide-hairline">
              {model.routes.map((route) => {
                const open = expandedRouteId === route.id;
                const sharePct = model.totalFlowBps > 0
                  ? Math.max(8, Math.round((route.totalBps / model.totalFlowBps) * 100))
                  : 0;
                const dlPct = route.totalBps > 0 ? (route.downloadBps / route.totalBps) * 100 : 100;
                const primaryExit = exitById.get(route.exitIds[0] ?? "");
                const exitLabel = !primaryExit || primaryExit.kind === "default"
                  ? t("overview.watershed.defaultExit")
                  : primaryExit.kind === "container"
                    ? primaryExit.containerName ?? primaryExit.name
                    : primaryExit.name;
                const exitAlert = primaryExit?.state === "offline"
                  ? "danger"
                  : primaryExit?.state === "degraded"
                    ? "warn"
                    : null;
                const routeRibbons = model.ribbons
                  .filter((r) => r.routeId === route.id)
                  .sort((a, b) => b.totalBps - a.totalBps);

                return (
                  <div key={route.id} className="py-3 first:pt-1">
                    <button
                      type="button"
                      aria-expanded={open}
                      onClick={() => setExpandedRouteId(open ? null : route.id)}
                      className="w-full cursor-pointer space-y-2 text-left focus-visible:outline-2 focus-visible:outline-accent"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex min-w-0 items-center gap-1.5">
                          <span className="truncate text-[0.875rem] font-semibold text-ink">
                            {route.routeLabel}
                          </span>
                          <span className="shrink-0 text-xs text-hint tabular-nums">
                            {t("overview.routeDist.devicesCount", { count: route.deviceCount })}
                          </span>
                          <ChevronDown
                            className={cn("size-3.5 shrink-0 text-hint transition-transform", open && "rotate-180")}
                            aria-hidden="true"
                          />
                        </span>
                        <span className="shrink-0 text-[0.8125rem] font-medium text-ink tabular-nums">
                          {formatBitRateInline(route.totalBps)}
                        </span>
                      </div>

                      {/* Dual-color horizontal river band */}
                      <div aria-hidden="true" className="h-2 w-full overflow-hidden rounded-full bg-surface-subtle">
                        <div className="flex h-full overflow-hidden rounded-full" style={{ width: `${sharePct}%` }}>
                          {route.downloadBps > 0 ? (
                            <span className="h-full bg-download" style={{ width: `${dlPct}%` }} />
                          ) : null}
                          {route.uploadBps > 0 ? (
                            <span className="h-full bg-upload" style={{ width: `${100 - dlPct}%` }} />
                          ) : null}
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-2 text-xs tabular-nums">
                        <span className="flex min-w-0 items-center gap-2.5 text-hint">
                          <span className="inline-flex items-center gap-0.5">
                            <ArrowDown className="size-3 text-download" strokeWidth={2} aria-hidden="true" />
                            {formatBitRateInline(route.downloadBps)}
                          </span>
                          <span className="inline-flex items-center gap-0.5">
                            <ArrowUp className="size-3 text-upload" strokeWidth={2} aria-hidden="true" />
                            {formatBitRateInline(route.uploadBps)}
                          </span>
                        </span>
                        <span className={cn(
                          "inline-flex shrink-0 items-center gap-1 font-medium",
                          exitAlert === "danger" ? "text-danger" : exitAlert === "warn" ? "text-warn" : "text-muted",
                        )}>
                          {exitAlert === "danger" ? (
                            <CircleAlert className="size-3 shrink-0" aria-hidden="true" />
                          ) : exitAlert === "warn" ? (
                            <AlertTriangle className="size-3 shrink-0" aria-hidden="true" />
                          ) : (
                            <ArrowRight className="size-3 shrink-0 text-hint" aria-hidden="true" />
                          )}
                          <span className={primaryExit?.kind === "container" ? "font-mono" : undefined}>
                            {exitLabel}
                          </span>
                        </span>
                      </div>
                    </button>

                    {open ? (
                      <div className="mt-2.5 space-y-1.5 border-l border-hairline pl-3">
                        {routeRibbons.map((r) => {
                          const dev = deviceById.get(r.deviceId);
                          if (!dev) return null;
                          const devLabel = dev.kind === "other"
                            ? t("overview.watershed.otherDevices", { count: dev.otherCount ?? 0 })
                            : dev.name;
                          const rowContent = (
                            <div className="flex min-w-0 flex-1 items-center justify-between gap-2">
                              <span className="flex min-w-0 items-center gap-2">
                                {dev.kind === "other" ? (
                                  <Layers className="size-3.5 shrink-0 text-muted" aria-hidden="true" />
                                ) : (
                                  <DeviceArtwork kind={dev.kind} className="size-4 shrink-0" />
                                )}
                                <span className="truncate text-xs font-medium text-ink">{devLabel}</span>
                              </span>
                              <span className="shrink-0 text-xs text-muted tabular-nums">
                                {formatBitRateInline(r.totalBps)}
                              </span>
                            </div>
                          );
                          return dev.device ? (
                            <button
                              key={r.id}
                              type="button"
                              onClick={() => onSelectDevice(dev.device!)}
                              className="flex w-full cursor-pointer items-center gap-2 rounded-control py-1.5 text-left hover:bg-surface-subtle/60"
                            >
                              {rowContent}
                              <ChevronRight className="size-3.5 shrink-0 text-hint" />
                            </button>
                          ) : (
                            <div key={r.id} className="flex items-center py-1.5">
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

        {/* Mobile WAN exits (independent rates, tappable for WanDetailDrawer) */}
        {data.wanLinks.length > 0 ? (
          <div className="mt-4 border-t border-hairline pt-4">
            <div className="mb-2 flex items-baseline justify-between text-xs text-hint">
              <GuideHoverCard topic="wan" facts={wanGuideFacts}>
                <span className="font-medium">{t("overview.watershed.colExits")}</span>
              </GuideHoverCard>
              <span>{t("overview.watershed.independentRate")}</span>
            </div>
            <div className="space-y-2">
              {model.exits.filter((e) => e.kind === "wan" && e.wanLink).map((exit) => {
                const link = exit.wanLink!;
                const isDegraded = link.state === "degraded";
                const isOffline = link.state === "offline";
                return (
                  <button
                    key={exit.id}
                    type="button"
                    aria-label={t("overview.wanDrawer.open", { name: link.name })}
                    onClick={() => onSelectWan(link)}
                    className={cn(
                      "group flex w-full cursor-pointer items-center rounded-control px-3 py-2.5 text-left transition-colors",
                      isOffline ? "bg-danger-soft" : isDegraded ? "bg-warn-soft" : "bg-surface-subtle/55",
                    )}
                  >
                    <ExitRowContent exit={exit} />
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}
      </div>

      {/* Onboarding single-route quiet guidance or capture scope footnote */}
      {model.isOnboardingSingleRoute && !isEmpty ? (
        <div className="mt-3.5 flex flex-wrap items-center justify-between gap-3 border-t border-hairline pt-3 text-xs">
          <p className="min-w-0 text-muted">{t("overview.watershed.onboardingNote")}</p>
          <Button variant="primary" size="xs" onClick={onConfigureNetwork}>
            {t("overview.configureNetwork")}
          </Button>
        </div>
      ) : data.capture ? (
        <p className="mt-3 border-t border-hairline pt-2.5 text-xs text-hint">
          {t("overview.watershed.sampleNote")}
        </p>
      ) : null}
    </div>
  );
}
