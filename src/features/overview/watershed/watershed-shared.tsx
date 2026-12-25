import {
  AlertTriangle,
  ArrowRight,
  Box,
  ChevronRight,
  CircleAlert,
  Layers,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { LinkArtwork } from "@/components/icons/LinkArtwork";
import { IconTile } from "@/components/ui/icon-tile";
import { MetricValue, TrafficPair } from "@/components/ui/metric-value";
import { StatusDot } from "@/components/ui/status-dot";
import { Tooltip } from "@/components/ui/tooltip";
import type { TopDeviceSummary, WanLinkSummary } from "@/lib/domain/overview";
import type {
  computeWatershedGeometry,
  TrafficUnitMode,
  WatershedExitNode,
  WatershedFlowColorKey,
  WatershedModel,
} from "@/lib/domain/watershed";
import {
  cn,
  formatBitRateInline,
  formatBytesInline,
  formatCompactBitRate,
  formatCompactBytes,
  formatLatency,
} from "@/lib/utils";

export type WatershedFilter =
  | { kind: "device"; id: string; label: string; device: TopDeviceSummary | null }
  | { kind: "route"; id: string; label: string; flowId?: number; sampleDomain: string; isOtherRoutes?: boolean };

export type FocusTarget =
  | { kind: "device"; id: string }
  | { kind: "route"; id: string }
  | { kind: "exit"; id: string }
  | { kind: "ribbon"; id: string };

export interface ActiveGraph {
  devices: Set<string>;
  routes: Set<string>;
  exits: Set<string>;
  ribbons: Set<string>;
  exitEdges: Set<string>;
}

export type WatershedGeometry = ReturnType<typeof computeWatershedGeometry>;

export interface GuideFactItem {
  label: string;
  value: string | number;
}

export const FLOW_COLOR_KEYS: readonly WatershedFlowColorKey[] = ["0", "1", "2", "3", "4", "slate"];

export const WATERSHED_GRID = cn(
  "mx-auto grid w-full max-w-[1520px] items-stretch gap-0",
  "grid-cols-[204px_minmax(56px,1fr)_204px_minmax(44px,80px)_216px]",
  "@min-[56rem]/watershed:grid-cols-[224px_minmax(96px,1fr)_224px_clamp(60px,7cqw,112px)_240px]",
  "@min-[66rem]/watershed:grid-cols-[248px_minmax(108px,1fr)_240px_clamp(72px,9cqw,132px)_256px]",
  "@min-[82rem]/watershed:grid-cols-[272px_minmax(120px,500px)_256px_clamp(100px,10cqw,180px)_292px]",
);

export function computeActiveGraph(model: WatershedModel, focus: FocusTarget | null): ActiveGraph | null {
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

export function ribbonPath(y0a: number, y0b: number, y1a: number, y1b: number) {
  return `M 0 ${y0a} C 102 ${y0a}, 138 ${y1a}, 240 ${y1a} L 240 ${y1b} C 138 ${y1b}, 102 ${y0b}, 0 ${y0b} Z`;
}

export function exitCurvePath(srcY: number, dstY: number) {
  return `M 0 ${srcY} C 102 ${srcY}, 138 ${dstY}, 240 ${dstY}`;
}

export function formatInlineMetric(value: number, unitMode: TrafficUnitMode): string {
  return unitMode === "bytes" ? formatBytesInline(value) : formatBitRateInline(value);
}

export function CompactMetric({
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
    <MetricValue
      value={formatted.value}
      unit={formatted.unit}
      tone={mutedValue ? "hint" : "ink"}
      className={className}
    />
  );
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
        <StatusDot tone="healthy" size="sm" />
        {formatLatency(link.latencyMs)}
      </span>
    );
  }
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5 text-xs text-hint">
      {link.state === "online" || link.state === "running" ? (
        <StatusDot tone="healthy" size="sm" hollow={!link.probeEnabled} />
      ) : null}
      {t(`status.${link.state}`)}
    </span>
  );
}

export function ExitRowContent({ exit }: { exit: WatershedExitNode }) {
  const { t } = useTranslation();

  if (exit.kind === "wan" && exit.wanLink) {
    const link = exit.wanLink;
    const loss = link.packetLossPct;
    const isDegraded = link.state === "degraded";
    const isOffline = link.state === "offline";
    return (
      <div className="flex min-w-0 flex-1 items-center gap-2.5">
        <IconTile size="md" tone="subtle">
          <LinkArtwork media={link.media} className="size-4" />
        </IconTile>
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
            <TrafficPair
              download={link.downloadBps}
              upload={link.uploadBps}
              mutedValue={isOffline}
              className="min-w-0"
            />
            {isDegraded && loss !== null && loss > 0 ? (
              <span className="shrink-0 text-[0.6875rem] font-medium text-warn">
                {t("overview.packetLoss", { pct: loss })}
              </span>
            ) : isOffline ? (
              <span className="shrink-0 text-[0.6875rem] text-danger">{t("overview.noReply")}</span>
            ) : link.ifaceName && link.ifaceName !== link.name ? (
              <span className="shrink-0 font-mono text-[0.6875rem] text-hint">{link.ifaceName}</span>
            ) : null}
          </div>
        </div>
      </div>
    );
  }

  if (exit.kind === "container") {
    const fullName = exit.containerName ?? exit.name;
    return (
      <div className="flex min-w-0 flex-1 items-center gap-2.5">
        <IconTile size="md" tone="accent">
          <Box className="size-3.5" strokeWidth={1.85} aria-hidden="true" />
        </IconTile>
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
        <IconTile size="md" tone="subtle">
          <Layers className="size-3.5 text-hint" strokeWidth={1.7} aria-hidden="true" />
        </IconTile>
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
      <IconTile size="md" tone="dashed">
        <ArrowRight className="size-3.5" strokeWidth={1.8} aria-hidden="true" />
      </IconTile>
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
