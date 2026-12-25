import { useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Ban,
  ChevronDown,
  ChevronRight,
  CircleAlert,
  Globe,
  Info,
  Layers,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { DeviceArtwork } from "@/components/icons/DeviceArtwork";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { IconTile } from "@/components/ui/icon-tile";
import { Tooltip } from "@/components/ui/tooltip";
import { FLOW_COLOR_CSS } from "@/lib/domain/flow-identity";
import type { OverviewSnapshot, TopDeviceSummary, WanLinkSummary } from "@/lib/domain/overview";
import {
  nodeMetric,
  type TrafficUnitMode,
  type WatershedDeviceNode,
  type WatershedExitNode,
  type WatershedModel,
} from "@/lib/domain/watershed";
import { cn } from "@/lib/utils";
import { formatFlowLabel } from "../useOverviewMotion";
import {
  CompactMetric,
  ExitRowContent,
  type GuideFactItem,
} from "./watershed-shared";

interface WatershedMobileListProps {
  data: OverviewSnapshot;
  model: WatershedModel;
  unitMode: TrafficUnitMode;
  totalMetricValue: number;
  isEmpty: boolean;
  emptyTitleKey: string;
  emptyDescKey: string;
  scopeNote: string;
  flowGuideFacts: readonly GuideFactItem[];
  wanGuideFacts: readonly GuideFactItem[];
  deviceById: ReadonlyMap<string, WatershedDeviceNode>;
  exitById: ReadonlyMap<string, WatershedExitNode>;
  onExpandIdleExits: () => void;
  onSelectDevice: (device: TopDeviceSummary) => void;
  onSelectWan: (link: WanLinkSummary) => void;
}

export function WatershedMobileList({
  data,
  model,
  unitMode,
  totalMetricValue,
  isEmpty,
  emptyTitleKey,
  emptyDescKey,
  scopeNote,
  flowGuideFacts,
  wanGuideFacts,
  deviceById,
  exitById,
  onExpandIdleExits,
  onSelectDevice,
  onSelectWan,
}: WatershedMobileListProps) {
  const { t } = useTranslation();
  const [expandedRouteId, setExpandedRouteId] = useState<string | null>(null);

  return (
    <div>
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
                facts={[...flowGuideFacts]}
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
              const sharePct = totalMetricValue > 0 ? Math.round((metricVal / totalMetricValue) * 100) : 0;
              const barWidthPct = totalMetricValue > 0 && !isIdle ? Math.max(8, sharePct) : 0;

              const idleLabel = unitMode === "bytes"
                ? t("overview.watershed.noRecordFlow")
                : t("overview.watershed.idleFlow");
              const resolvedExits = route.exitIds
                .map((id) => exitById.get(id))
                .filter((node): node is WatershedExitNode => Boolean(node));
              const primaryExit = resolvedExits[0];
              const formatOneExit = (node: WatershedExitNode) =>
                node.kind === "default" ? t("overview.watershed.defaultExit") : node.displayName;
              const exitLabel = route.blocked
                ? t("overview.flows.blockedExit")
                : route.isUnattributed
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
                        <span className="shrink-0 text-xs text-hint">{idleLabel}</span>
                      ) : (
                        <CompactMetric value={metricVal} unitMode={unitMode} className="shrink-0" />
                      )}
                    </div>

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
                          ? idleLabel
                          : t("overview.watershed.flowMeta", { count: route.deviceCount, pct: sharePct })}
                      </span>
                      <span className={cn(
                        "inline-flex min-w-0 items-center gap-1 font-medium",
                        exitAlert === "danger" ? "text-danger" : exitAlert === "warn" ? "text-warn" : "text-muted",
                      )}>
                        {route.blocked ? (
                          <Ban className="size-3 shrink-0 text-muted" aria-hidden="true" />
                        ) : exitAlert === "danger" ? (
                          <CircleAlert className="size-3 shrink-0" aria-hidden="true" />
                        ) : exitAlert === "warn" ? (
                          <AlertTriangle className="size-3 shrink-0" aria-hidden="true" />
                        ) : (
                          <ArrowRight className="size-3 shrink-0 text-hint" aria-hidden="true" />
                        )}
                        <span className={cn("truncate", !route.blocked && primaryExit?.kind === "container" && "font-mono")}>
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
                        const isRouter = dev.sourceKind === "router";
                        const isExternal = dev.sourceKind === "external";
                        const isUnidentified = dev.sourceKind === "unidentified";
                        const devLabel = dev.kind === "other"
                          ? t("overview.watershed.otherDevices", { count: dev.otherCount ?? 0 })
                          : isRouter
                            ? t("insights.traffic.routerSelf")
                            : dev.displayName;
                        const rowContent = (
                          <div className="flex min-w-0 flex-1 items-center justify-between gap-2">
                            <span className="flex min-w-0 items-center gap-2">
                              <IconTile size="xs" tone="subtle">
                                {dev.kind === "other" ? (
                                  <Layers className="size-3 text-muted" aria-hidden="true" />
                                ) : isRouter ? (
                                  <DeviceArtwork kind="router" className="size-3" />
                                ) : isExternal ? (
                                  <Globe className="size-3 text-muted" aria-hidden="true" />
                                ) : (
                                  <DeviceArtwork kind={dev.kind} className="size-3" />
                                )}
                              </IconTile>
                              <span className="truncate text-xs font-medium text-ink">{devLabel}</span>
                              {isRouter ? (
                                <span className="shrink-0 rounded-badge bg-surface-subtle px-1 py-0.5 text-[0.625rem] leading-none text-muted">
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

      {model.exits.length > 0 ? (
        <div className="mt-3.5 border-t border-hairline pt-3">
          <div className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-hint">
            <GuideHoverCard topic="wan" facts={[...wanGuideFacts]}>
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
                    onClick={onExpandIdleExits}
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
  );
}
