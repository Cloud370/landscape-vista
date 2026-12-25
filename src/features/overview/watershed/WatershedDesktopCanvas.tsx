import { ArrowRight, Ban, Globe, Info, Layers } from "lucide-react";
import { useTranslation } from "react-i18next";
import { DeviceArtwork } from "@/components/icons/DeviceArtwork";
import { Button } from "@/components/ui/button";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { IconTile } from "@/components/ui/icon-tile";
import { Tooltip } from "@/components/ui/tooltip";
import { FLOW_COLOR_CSS } from "@/lib/domain/flow-identity";
import type { OverviewSnapshot, TopDeviceSummary, WanLinkSummary } from "@/lib/domain/overview";
import {
  isIpv4Address,
  middleEllipsis,
  nodeMetric,
  type TrafficUnitMode,
  type WatershedExitNode,
  type WatershedModel,
  type WatershedRouteNode,
} from "@/lib/domain/watershed";
import { cn, formatBitRateInline, formatBytesInline, formatNumber } from "@/lib/utils";
import { formatFlowLabel } from "../useOverviewMotion";
import {
  CompactMetric,
  exitCurvePath,
  ExitRowContent,
  FLOW_COLOR_KEYS,
  formatInlineMetric,
  ribbonPath,
  WATERSHED_GRID,
  type ActiveGraph,
  type FocusTarget,
  type GuideFactItem,
  type WatershedFilter,
  type WatershedGeometry,
} from "./watershed-shared";

interface WatershedDesktopCanvasProps {
  data: OverviewSnapshot;
  model: WatershedModel;
  geo: WatershedGeometry;
  active: ActiveGraph | null;
  unitMode: TrafficUnitMode;
  totalMetricValue: number;
  isEmpty: boolean;
  keepRightTopology: boolean;
  emptyTitleKey: string;
  emptyDescKey: string;
  scopeNote: string;
  flowGuideFacts: readonly GuideFactItem[];
  wanGuideFacts: readonly GuideFactItem[];
  routeById: ReadonlyMap<string, WatershedRouteNode>;
  exitById: ReadonlyMap<string, WatershedExitNode>;
  exitAnchorColor: ReadonlyMap<string, { color: string; hasIncoming: boolean }>;
  selectedFilter: WatershedFilter | null;
  onFocusChange: (focus: FocusTarget | null) => void;
  onToggleFilter?: (filter: WatershedFilter | null) => void;
  onExpandIdleExits: () => void;
  onSelectDevice: (device: TopDeviceSummary) => void;
  onSelectWan: (link: WanLinkSummary) => void;
  onTraceRoute: (domain: string, flowId?: number) => void;
  onConfigureNetwork: () => void;
}

export function WatershedDesktopCanvas({
  data,
  model,
  geo,
  active,
  unitMode,
  totalMetricValue,
  isEmpty,
  keepRightTopology,
  emptyTitleKey,
  emptyDescKey,
  scopeNote,
  flowGuideFacts,
  wanGuideFacts,
  routeById,
  exitById,
  exitAnchorColor,
  selectedFilter,
  onFocusChange,
  onToggleFilter,
  onExpandIdleExits,
  onSelectDevice,
  onSelectWan,
  onTraceRoute,
  onConfigureNetwork,
}: WatershedDesktopCanvasProps) {
  const { t } = useTranslation();

  return (
    <div className="@container/watershed">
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
            facts={[...flowGuideFacts]}
          >
            <span>{t("overview.watershed.colRoutes")}</span>
          </GuideHoverCard>
        </div>
        <div />
        <div className="flex items-center justify-between gap-2 px-2">
          <div className="flex items-center gap-1.5">
            <GuideHoverCard topic="wan" facts={[...wanGuideFacts]}>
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
          {/* Col 1: Devices */}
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
                const isRouter = node.sourceKind === "router";
                const isExternal = node.sourceKind === "external";
                const isUnidentified = node.sourceKind === "unidentified";
                const rawLabel = node.kind === "other"
                  ? t("overview.watershed.otherDevices", { count: node.otherCount ?? 0 })
                  : isRouter
                    ? t("insights.traffic.routerSelf")
                    : node.displayName;
                const isIp = node.kind !== "other" && !isRouter && isIpv4Address(rawLabel);
                const visibleLabel = node.kind === "other" || isRouter || isIp
                  ? rawLabel
                  : middleEllipsis(rawLabel, isExternal || isUnidentified ? 16 : 20);
                const tipHead = node.kind === "other"
                  ? rawLabel
                  : isRouter
                    ? `${rawLabel} (${node.displayName})`
                    : isExternal
                      ? `${node.displayName} · ${t("insights.traffic.sourceExternalTag")}`
                      : isUnidentified
                        ? `${node.displayName} · ${t("insights.traffic.sourceUnidentifiedTag")}`
                        : node.name;
                const baseTip = `${tipHead} · ↓ ${formatInlineMetric(node.downloadBps, unitMode)} · ↑ ${formatInlineMetric(node.uploadBps, unitMode)}`;
                const tooltipText = unitMode === "bytes" && node.connectCount !== undefined
                  ? `${baseTip} · ${t("insights.traffic.connectionsCount", { count: formatNumber(node.connectCount) })}`
                  : baseTip;

                const handleClick = () => {
                  if (onToggleFilter) {
                    onToggleFilter(
                      isSelected
                        ? null
                        : { kind: "device", id: node.id, label: rawLabel, device: node.device },
                    );
                  } else if (node.device) {
                    onSelectDevice(node.device);
                  }
                };

                const inner = (
                  <>
                    <IconTile size="sm" tone="subtle">
                      {node.kind === "other" ? (
                        <Layers className="size-3.5 text-muted" strokeWidth={1.7} aria-hidden="true" />
                      ) : isRouter ? (
                        <DeviceArtwork kind="router" className="size-3.5" />
                      ) : isExternal ? (
                        <Globe className="size-3.5 text-muted" strokeWidth={1.7} aria-hidden="true" />
                      ) : (
                        <DeviceArtwork kind={node.kind} className="size-3.5" />
                      )}
                    </IconTile>
                    <Tooltip content={tooltipText}>
                      <span className="flex min-w-0 flex-1 items-center gap-1">
                        <span
                          className={cn(
                            "min-w-0 truncate font-medium text-ink",
                            (isIp || isExternal || isUnidentified) ? "font-mono text-[0.78125rem]" : "text-[0.8125rem]",
                          )}
                        >
                          {visibleLabel}
                        </span>
                        {isRouter ? (
                          <span className="shrink-0 rounded-badge bg-surface-subtle px-1 py-0.5 text-[0.625rem] leading-none font-medium text-muted">
                            {t("insights.traffic.sourceRouterTag")}
                          </span>
                        ) : isExternal ? (
                          <span className="shrink-0 rounded-badge bg-surface-subtle px-1 py-0.5 text-[0.625rem] leading-none text-hint">
                            {t("insights.traffic.sourceExternalTag")}
                          </span>
                        ) : isUnidentified ? (
                          <span className="shrink-0 rounded-badge bg-surface-subtle px-1 py-0.5 text-[0.625rem] leading-none text-hint">
                            {t("insights.traffic.sourceUnidentifiedTag")}
                          </span>
                        ) : null}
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
                    onMouseEnter={() => onFocusChange({ kind: "device", id: node.id })}
                    onMouseLeave={() => onFocusChange(null)}
                    onFocus={() => onFocusChange({ kind: "device", id: node.id })}
                    onBlur={() => onFocusChange(null)}
                    className={cn(commonClass, "cursor-pointer hover:bg-surface-subtle")}
                  >
                    {inner}
                  </button>
                ) : (
                  <div
                    key={node.id}
                    tabIndex={0}
                    style={{ top: slot.y, height: slot.h }}
                    onMouseEnter={() => onFocusChange({ kind: "device", id: node.id })}
                    onMouseLeave={() => onFocusChange(null)}
                    onFocus={() => onFocusChange({ kind: "device", id: node.id })}
                    onBlur={() => onFocusChange(null)}
                    className={cn(commonClass, "cursor-default")}
                  >
                    {inner}
                  </div>
                );
              })
            )}
          </div>

          {/* Col 2: Device -> Flow Gradients */}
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
                  onMouseEnter={() => onFocusChange({ kind: "ribbon", id: item.ribbon.id })}
                  onMouseLeave={() => onFocusChange(null)}
                />
              );
            })}
          </svg>

          {/* Col 3: Flows */}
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
              const sharePct = totalMetricValue > 0 ? Math.round((metricVal / totalMetricValue) * 100) : 0;
              const canTrace = Boolean(route.sampleDomain) && !data.capture && !route.isOtherRoutes && !route.isUnattributed;
              const interactive = Boolean((onToggleFilter && !isIdle) || (!onToggleFilter && canTrace));
              const hasOutgoing = route.exitIds.length > 0;
              const idleLabel = unitMode === "bytes"
                ? t("overview.watershed.noRecordFlow")
                : t("overview.watershed.idleFlow");
              const primaryExitNode = route.exitIds.length ? exitById.get(route.exitIds[0]!) : null;
              const idleExitHint = route.blocked
                ? null
                : primaryExitNode
                  ? primaryExitNode.kind === "default"
                    ? t("overview.watershed.defaultExit")
                    : primaryExitNode.displayName
                  : null;
              const blockedHint = route.blocked ? ` · ${t("overview.flows.blockedExit")}` : "";
              const routeTip = isIdle
                ? `${routeName} · ${idleLabel}${blockedHint}${idleExitHint ? ` · → ${idleExitHint}` : ""}`
                : unitMode === "bytes" && route.connectCount !== undefined
                  ? `${routeName} · ↓ ${formatBytesInline(route.downloadBps)} · ↑ ${formatBytesInline(route.uploadBps)} · ${t("insights.traffic.connectionsCount", { count: formatNumber(route.connectCount) })}${blockedHint}`
                  : `${routeName} · ↓ ${formatBitRateInline(route.downloadBps)} · ↑ ${formatBitRateInline(route.uploadBps)}${blockedHint}`;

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

                  <button
                    type="button"
                    aria-pressed={onToggleFilter && !isIdle ? isSelected : undefined}
                    style={{ top: slot.y, height: slot.h }}
                    onClick={handleRouteClick}
                    onMouseEnter={() => onFocusChange({ kind: "route", id: route.id })}
                    onMouseLeave={() => onFocusChange(null)}
                    onFocus={() => onFocusChange({ kind: "route", id: route.id })}
                    onBlur={() => onFocusChange(null)}
                    className={cn(
                      "vista-watershed-row absolute right-1.5 left-3 flex flex-col justify-center rounded-[6px] px-2 text-left focus-visible:outline-2 focus-visible:outline-accent",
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
                        <span className="shrink-0 text-xs text-hint">{idleLabel}</span>
                      ) : (
                        <CompactMetric value={metricVal} unitMode={unitMode} className="shrink-0" />
                      )}
                    </div>
                    {route.blocked ? (
                      <p className="mt-0.5 flex items-center gap-1 text-xs text-muted">
                        <Ban className="size-3 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                        <span className="truncate">{t("overview.flows.blockedExit")}</span>
                        {!isIdle ? (
                          <span className="ml-auto shrink-0 text-hint tabular-nums">
                            {t("overview.watershed.flowMeta", { count: route.deviceCount, pct: sharePct })}
                          </span>
                        ) : null}
                      </p>
                    ) : isIdle ? (
                      idleExitHint ? (
                        <p className="mt-0.5 flex items-center gap-1 font-mono text-xs text-hint/80">
                          <ArrowRight className="size-3 shrink-0" strokeWidth={1.7} aria-hidden="true" />
                          <span className="truncate">{idleExitHint}</span>
                        </p>
                      ) : null
                    ) : (
                      <p className="mt-0.5 truncate text-xs text-hint tabular-nums">
                        {t("overview.watershed.flowMeta", { count: route.deviceCount, pct: sharePct })}
                      </p>
                    )}
                  </button>

                  {hasOutgoing ? (
                    <span
                      aria-hidden="true"
                      className="vista-watershed-bar pointer-events-none absolute -right-[3px] z-10 size-[6px] rounded-full"
                      style={{
                        top: slot.centerY - 3,
                        backgroundColor: isIdle ? FLOW_COLOR_CSS.slate : flowColor,
                        opacity: dimmed ? 0.15 : isIdle ? 0.45 : highlighted ? 1 : 0.85,
                      }}
                    />
                  ) : null}
                </div>
              );
            })}
          </div>

          {/* Col 4: Flow -> Exit Connectors */}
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
                ? FLOW_COLOR_CSS.slate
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

          {/* Col 5: Exits */}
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
                  : anchorInfo?.color ?? FLOW_COLOR_CSS.slate;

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
                      onMouseEnter={() => onFocusChange({ kind: "exit", id: exit.id })}
                      onMouseLeave={() => onFocusChange(null)}
                      onFocus={() => onFocusChange({ kind: "exit", id: exit.id })}
                      onBlur={() => onFocusChange(null)}
                      className={cn(baseClass, "cursor-pointer")}
                    >
                      <ExitRowContent exit={exit} />
                    </button>
                  ) : exit.kind === "idle-group" ? (
                    <button
                      type="button"
                      style={{ top: slot.y, height: slot.h }}
                      onClick={onExpandIdleExits}
                      onMouseEnter={() => onFocusChange({ kind: "exit", id: exit.id })}
                      onMouseLeave={() => onFocusChange(null)}
                      onFocus={() => onFocusChange({ kind: "exit", id: exit.id })}
                      onBlur={() => onFocusChange(null)}
                      className={cn(baseClass, "cursor-pointer")}
                    >
                      <ExitRowContent exit={exit} />
                    </button>
                  ) : (
                    <div
                      tabIndex={0}
                      style={{ top: slot.y, height: slot.h }}
                      onMouseEnter={() => onFocusChange({ kind: "exit", id: exit.id })}
                      onMouseLeave={() => onFocusChange(null)}
                      onFocus={() => onFocusChange({ kind: "exit", id: exit.id })}
                      onBlur={() => onFocusChange(null)}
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
  );
}
