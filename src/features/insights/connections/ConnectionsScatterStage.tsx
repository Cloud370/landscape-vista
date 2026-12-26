import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { MeterBar } from "@/components/ui/meter-bar";
import { cn, formatBitRateInline, formatNumber } from "@/lib/utils";
import { formatDurationText, formatProtoLabel } from "./ConnectionDetailModal";
import { formatEndpoint, type LiveConnectionRow } from "./model";
import {
  buildConnectionsScatterModel,
  findNearestScatterCluster,
  type MobileDurationBucketId,
  type ScatterCluster,
  type ScatterProtoShape,
  type ScatterRegionId,
  type ZeroRateDensityBin,
} from "./scatter-model";

interface ConnectionsScatterStageProps {
  rows: readonly LiveConnectionRow[];
  isDesktop: boolean;
  activeRegion: ScatterRegionId | null;
  activeDurationBucket: MobileDurationBucketId | null;
  selectedProtos: readonly string[];
  hoveredTableRowId: string | null;
  onToggleRegion: (region: ScatterRegionId) => void;
  onToggleDurationBucket: (bucket: MobileDurationBucketId) => void;
  onToggleProto: (protoKey: string) => void;
  onHoverRowIds: (ids: ReadonlySet<string> | null) => void;
  onSelectRow: (row: LiveConnectionRow) => void;
}

const PAD_LEFT = 42;
const PAD_RIGHT = 14;
const PAD_TOP = 10;
const ZERO_BAND_H = 24;
const BAND_GAP = 6;
const AXIS_BOTTOM_H = 18;

const PROTO_LEGEND: readonly { key: "tcp" | "udp" | "icmp" | "icmpv6"; shape: ScatterProtoShape; labelKey: string }[] = [
  { key: "tcp", shape: "circle", labelKey: "connections.proto.tcp" },
  { key: "udp", shape: "square", labelKey: "connections.proto.udp" },
  { key: "icmp", shape: "triangle", labelKey: "connections.proto.icmp" },
  { key: "icmpv6", shape: "triangle", labelKey: "connections.proto.icmpv6" },
];

type HoverPointer = { x: number; y: number };

type HoverTarget =
  | { kind: "cluster"; cluster: ScatterCluster; x: number; y: number }
  | { kind: "zeroBin"; bin: ZeroRateDensityBin; x: number; y: number };

function renderSvgShape(shape: ScatterProtoShape, x: number, y: number, r: number) {
  if (shape === "square") {
    return <rect x={x - r} y={y - r} width={r * 2} height={r * 2} rx={1.2} />;
  }
  if (shape === "triangle") {
    const h = r * 1.15;
    const pts = `${x},${y - h} ${x + h},${y + h * 0.85} ${x - h},${y + h * 0.85}`;
    return <polygon points={pts} />;
  }
  if (shape === "diamond") {
    const d = r * 1.18;
    const pts = `${x},${y - d} ${x + d},${y} ${x},${y + d} ${x - d},${y}`;
    return <polygon points={pts} />;
  }
  return <circle cx={x} cy={y} r={r} />;
}

function LegendShapeGlyph({ shape, active }: { shape: ScatterProtoShape; active: boolean }) {
  const fill = active ? "var(--vista-accent)" : "var(--vista-text-secondary)";
  return (
    <svg width="10" height="10" viewBox="0 0 10 10" className="shrink-0" aria-hidden="true">
      <g fill={fill}>{renderSvgShape(shape, 5, 5, 3.2)}</g>
    </svg>
  );
}

export function ConnectionsScatterStage({
  rows,
  isDesktop,
  activeRegion,
  activeDurationBucket,
  selectedProtos,
  hoveredTableRowId,
  onToggleRegion,
  onToggleDurationBucket,
  onToggleProto,
  onHoverRowIds,
  onSelectRow,
}: ConnectionsScatterStageProps) {
  const { t } = useTranslation();
  const [containerEl, setContainerEl] = useState<HTMLDivElement | null>(null);
  const [size, setSize] = useState({ width: 920, height: 184 });
  const [hoverPointer, setHoverPointer] = useState<HoverPointer | null>(null);
  const [hoveredQuadrant, setHoveredQuadrant] = useState<ScatterRegionId | null>(null);

  useEffect(() => {
    if (!isDesktop || !containerEl || typeof ResizeObserver === "undefined") return;
    const measure = () => {
      const rect = containerEl.getBoundingClientRect();
      if (rect.width > 120 && rect.height > 80) {
        setSize((prev) =>
          Math.abs(prev.width - rect.width) > 2 || Math.abs(prev.height - rect.height) > 2
            ? { width: Math.round(rect.width), height: Math.round(rect.height) }
            : prev,
        );
      }
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(containerEl);
    return () => observer.disconnect();
  }, [isDesktop, containerEl]);

  const plotW = Math.max(160, size.width - PAD_LEFT - PAD_RIGHT);
  const plotH = Math.max(72, size.height - PAD_TOP - ZERO_BAND_H - BAND_GAP - AXIS_BOTTOM_H);
  const zeroBandY = PAD_TOP + plotH + BAND_GAP;
  const axisY = zeroBandY + ZERO_BAND_H + 13;

  const plotRows = useMemo(
    () => (selectedProtos.length > 0 ? rows.filter((row) => selectedProtos.includes(row.protoKey)) : rows),
    [rows, selectedProtos],
  );

  const model = useMemo(
    () => buildConnectionsScatterModel(plotRows, { width: plotW, height: plotH, cellPx: 12 }),
    [plotRows, plotW, plotH],
  );

  // Map rowId -> clusterId for instant O(1) table-row -> scatter-point highlight.
  const clusterIdByRowId = useMemo(() => {
    const map = new Map<string, string>();
    for (const cluster of model.clusters) {
      for (const id of cluster.rowIds) map.set(id, cluster.id);
    }
    return map;
  }, [model.clusters]);

  const zeroBinIndexByRowId = useMemo(() => {
    const map = new Map<string, number>();
    for (const bin of model.zeroBins) {
      for (const id of bin.rowIds) map.set(id, bin.index);
    }
    return map;
  }, [model.zeroBins]);

  const tableHighlightedClusterId = hoveredTableRowId ? (clusterIdByRowId.get(hoveredTableRowId) ?? null) : null;
  const tableHighlightedZeroBinIdx = hoveredTableRowId ? (zeroBinIndexByRowId.get(hoveredTableRowId) ?? null) : null;

  const protoTotals = useMemo(() => {
    let tcp = 0;
    let udp = 0;
    let icmp = 0;
    let icmpv6 = 0;
    let other = 0;
    for (const row of rows) {
      if (row.l4Proto === 6) tcp++;
      else if (row.l4Proto === 17) udp++;
      else if (row.l4Proto === 1) icmp++;
      else if (row.l4Proto === 58) icmpv6++;
      else other++;
    }
    return { tcp, udp, icmp, icmpv6, other };
  }, [rows]);

  const plotEndedCount = useMemo(
    () => plotRows.reduce((count, row) => count + (row.status === "disabled" ? 1 : 0), 0),
    [plotRows],
  );

  const hoverTarget = useMemo<HoverTarget | null>(() => {
    if (!isDesktop || !hoverPointer) return null;
    const { x, y } = hoverPointer;
    if (x >= PAD_LEFT && x <= PAD_LEFT + plotW && y >= zeroBandY && y <= zeroBandY + ZERO_BAND_H) {
      const normX = (x - PAD_LEFT) / plotW;
      const hitBin = model.zeroBins.find((b) => normX >= b.x0Norm && normX <= b.x1Norm) ?? null;
      return hitBin ? { kind: "zeroBin", bin: hitBin, x, y } : null;
    }
    if (x >= PAD_LEFT && x <= PAD_LEFT + plotW && y >= PAD_TOP && y <= PAD_TOP + plotH) {
      const hit = findNearestScatterCluster(model.clusters, x - PAD_LEFT, y - PAD_TOP, 8);
      return hit ? { kind: "cluster", cluster: hit, x, y } : null;
    }
    return null;
  }, [isDesktop, hoverPointer, model, plotW, plotH, zeroBandY]);

  useEffect(() => {
    if (!hoverTarget) {
      onHoverRowIds(null);
      return;
    }
    const ids = hoverTarget.kind === "cluster" ? hoverTarget.cluster.rowIds : hoverTarget.bin.rowIds;
    onHoverRowIds(new Set(ids));
  }, [hoverTarget, onHoverRowIds]);

  const highlightedClusterIds = useMemo(() => {
    const highSet = new Set<string>();
    const ranked = [...model.clusters]
      .sort((a, b) => b.primaryRow.totalBps - a.primaryRow.totalBps)
      .slice(0, 30);
    for (const c of ranked) {
      if (c.primaryRow.totalBps >= 500_000) highSet.add(c.id);
    }
    return highSet;
  }, [model.clusters]);

  if (rows.length === 0) return null;

  // Mobile (< 768px): compact duration-bucket bar chart + protocol composition strip.
  if (!isDesktop) {
    const maxBucket = Math.max(...model.durationBuckets.map((b) => b.count), 1);
    const protoSegments = [
      { tone: "tcp" as const, value: protoTotals.tcp },
      { tone: "udp" as const, value: protoTotals.udp },
      { tone: "other" as const, value: protoTotals.icmp + protoTotals.icmpv6 + protoTotals.other },
    ];
    return (
      <div
        data-slot="connections-scatter-mobile"
        className="border-t border-hairline px-4 py-3 tabular-nums"
      >
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="font-medium text-ink">{t("connections.scatter.mobileDurationTitle")}</span>
          <span className="text-[0.6875rem] text-hint">
            {t("connections.scatter.mobileCounts", {
              active: formatNumber(model.positiveCount),
              zero: formatNumber(model.zeroRateCount),
            })}
          </span>
        </div>

        <div className="mt-2.5 grid grid-cols-5 gap-1.5">
          {model.durationBuckets.map((bucket) => {
            const isSelected = activeDurationBucket === bucket.id;
            const barH = bucket.count > 0 ? Math.max(14, Math.round((bucket.count / maxBucket) * 100)) : 4;
            return (
              <button
                key={bucket.id}
                type="button"
                aria-pressed={isSelected}
                onClick={() => onToggleDurationBucket(bucket.id)}
                className={cn(
                  "flex cursor-pointer flex-col items-center gap-1 rounded-control border px-1 py-1.5 transition-colors focus-visible:outline-2 focus-visible:outline-accent",
                  isSelected
                    ? "border-accent/40 bg-accent-soft text-accent"
                    : "border-hairline bg-surface-subtle/40 text-muted hover:bg-surface-subtle",
                )}
              >
                <span className="text-[0.6875rem] font-semibold text-ink">{formatNumber(bucket.count)}</span>
                <span className="flex h-9 w-full items-end justify-center px-1.5">
                  <span
                    className={cn(
                      "w-full rounded-t-[3px] transition-all",
                      isSelected ? "bg-accent" : bucket.count > 0 ? "bg-download/70" : "bg-hairline",
                    )}
                    style={{ height: `${barH}%` }}
                  />
                </span>
                <span className="text-[0.625rem] whitespace-nowrap text-hint">
                  {t(`connections.scatter.buckets.${bucket.id}`)}
                </span>
              </button>
            );
          })}
        </div>

        <div className="mt-2.5 space-y-1.5">
          <MeterBar segments={protoSegments} gap="hairline" size="sm" />
          <div className="flex flex-wrap items-center gap-1.5">
            {PROTO_LEGEND.map((item) => {
              const count = protoTotals[item.key];
              if (count === 0) return null;
              const selected = selectedProtos.includes(item.key);
              return (
                <button
                  key={item.key}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => onToggleProto(item.key)}
                  className={cn(
                    "inline-flex cursor-pointer items-center gap-1 rounded-badge border px-2 py-0.5 text-[0.6875rem] font-medium transition-colors",
                    selected
                      ? "border-accent/40 bg-accent-soft text-accent"
                      : "border-hairline bg-surface text-muted",
                  )}
                >
                  <span>{t(item.labelKey)}</span>
                  <span className="text-hint">{formatNumber(count)}</span>
                </button>
              );
            })}
            {model.zeroRateCount > 0 ? (
              <button
                type="button"
                aria-pressed={activeRegion === "zero"}
                onClick={() => onToggleRegion("zero")}
                className={cn(
                  "inline-flex cursor-pointer items-center gap-1 rounded-badge border px-2 py-0.5 text-[0.6875rem] font-medium transition-colors",
                  activeRegion === "zero"
                    ? "border-accent/40 bg-accent-soft text-accent"
                    : "border-hairline bg-surface text-muted",
                )}
              >
                <span>{t("connections.scatter.zeroBandShort")}</span>
                <span className="text-hint">{formatNumber(model.zeroRateCount)}</span>
              </button>
            ) : null}
          </div>
        </div>
      </div>
    );
  }

  const threshX = PAD_LEFT + model.thresholdXNorm * plotW;
  const threshY = PAD_TOP + (1 - model.thresholdYNorm) * plotH;

  const quadrants: {
    id: Exclude<ScatterRegionId, "zero">;
    x: number;
    y: number;
    w: number;
    h: number;
    labelX: number;
    labelY: number;
    anchor: "start" | "end";
  }[] = [
    {
      id: "short-high",
      x: PAD_LEFT,
      y: PAD_TOP,
      w: Math.max(0, threshX - PAD_LEFT),
      h: Math.max(0, threshY - PAD_TOP),
      labelX: PAD_LEFT + 7,
      labelY: PAD_TOP + 13,
      anchor: "start",
    },
    {
      id: "long-high",
      x: threshX,
      y: PAD_TOP,
      w: Math.max(0, PAD_LEFT + plotW - threshX),
      h: Math.max(0, threshY - PAD_TOP),
      labelX: PAD_LEFT + plotW - 7,
      labelY: PAD_TOP + 13,
      anchor: "end",
    },
    {
      id: "short-low",
      x: PAD_LEFT,
      y: threshY,
      w: Math.max(0, threshX - PAD_LEFT),
      h: Math.max(0, PAD_TOP + plotH - threshY),
      labelX: PAD_LEFT + 7,
      labelY: PAD_TOP + plotH - 7,
      anchor: "start",
    },
    {
      id: "long-low",
      x: threshX,
      y: threshY,
      w: Math.max(0, PAD_LEFT + plotW - threshX),
      h: Math.max(0, PAD_TOP + plotH - threshY),
      labelX: PAD_LEFT + plotW - 7,
      labelY: PAD_TOP + plotH - 7,
      anchor: "end",
    },
  ];

  const resolvePointerCoords = (event: React.PointerEvent<SVGSVGElement> | React.MouseEvent<SVGSVGElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  };

  const handlePointerMove = (event: React.PointerEvent<SVGSVGElement>) => {
    const { x, y } = resolvePointerCoords(event);

    if (x >= PAD_LEFT && x <= PAD_LEFT + plotW && y >= zeroBandY && y <= zeroBandY + ZERO_BAND_H) {
      setHoveredQuadrant("zero");
      setHoverPointer({ x, y });
      return;
    }

    if (x >= PAD_LEFT && x <= PAD_LEFT + plotW && y >= PAD_TOP && y <= PAD_TOP + plotH) {
      const qId: Exclude<ScatterRegionId, "zero"> =
        y < threshY ? (x < threshX ? "short-high" : "long-high") : x < threshX ? "short-low" : "long-low";
      setHoveredQuadrant(qId);
      setHoverPointer({ x, y });
      return;
    }

    setHoveredQuadrant(null);
    setHoverPointer(null);
  };

  const handlePointerLeave = () => {
    setHoveredQuadrant(null);
    setHoverPointer(null);
  };

  const handleSvgClick = (event: React.MouseEvent<SVGSVGElement>) => {
    const { x, y } = resolvePointerCoords(event);

    // Zero-rate band click filters zero-rate connections.
    if (x >= PAD_LEFT && x <= PAD_LEFT + plotW && y >= zeroBandY && y <= zeroBandY + ZERO_BAND_H) {
      onToggleRegion("zero");
      return;
    }

    // Plot area: clicking a point/cluster opens its lead connection; clicking background toggles quadrant filter.
    if (x >= PAD_LEFT && x <= PAD_LEFT + plotW && y >= PAD_TOP && y <= PAD_TOP + plotH) {
      const hit = findNearestScatterCluster(model.clusters, x - PAD_LEFT, y - PAD_TOP, 7);
      if (hit) {
        onSelectRow(hit.primaryRow);
        return;
      }
      const qId: Exclude<ScatterRegionId, "zero"> =
        y < threshY ? (x < threshX ? "short-high" : "long-high") : x < threshX ? "short-low" : "long-low";
      onToggleRegion(qId);
    }
  };

  const activeHoverClusterId = hoverTarget?.kind === "cluster" ? hoverTarget.cluster.id : null;
  const activeHoverZeroIdx = hoverTarget?.kind === "zeroBin" ? hoverTarget.bin.index : null;
  const hasAnyPointFocus = Boolean(activeHoverClusterId || tableHighlightedClusterId);

  return (
    <div
      data-slot="connections-scatter-stage"
      className="border-t border-hairline px-4 pt-2.5 pb-2 sm:px-5 lg:px-6"
    >
      {/* Compact instrument header: clickable protocol shapes + threshold reference */}
      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 font-medium text-ink">{t("connections.scatter.title")}</span>
          {PROTO_LEGEND.map((item) => {
            const count = protoTotals[item.key as keyof typeof protoTotals];
            if (count === 0) return null;
            const active = selectedProtos.includes(item.key);
            return (
              <button
                key={item.key}
                type="button"
                aria-pressed={active}
                onClick={() => onToggleProto(item.key)}
                className={cn(
                  "inline-flex cursor-pointer items-center gap-1.5 rounded-badge border px-1.5 py-0.5 text-[0.6875rem] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-accent",
                  active
                    ? "border-accent/40 bg-accent-soft text-accent"
                    : "border-transparent bg-surface-subtle/70 text-muted hover:border-hairline hover:text-ink",
                )}
              >
                <LegendShapeGlyph shape={item.shape} active={active} />
                <span>{t(item.labelKey)}</span>
                <span className={active ? "text-accent/80" : "text-hint"}>{formatNumber(count)}</span>
              </button>
            );
          })}
          {protoTotals.other > 0 ? (
            <span className="inline-flex items-center gap-1.5 rounded-badge bg-surface-subtle/50 px-1.5 py-0.5 text-[0.6875rem] text-hint">
              <LegendShapeGlyph shape="diamond" active={false} />
              <span>{t("connections.scatter.protoOther", { count: formatNumber(protoTotals.other) })}</span>
            </span>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[0.6875rem] text-hint">
          <span>{t("connections.scatter.thresholdNote")}</span>
          <span aria-hidden="true" className="text-hairline">·</span>
          <span>
            {t("connections.scatter.axisLegend", {
              positive: formatNumber(model.positiveCount),
              zero: formatNumber(model.zeroRateCount),
            })}
          </span>
          {plotEndedCount > 0 ? (
            <>
              <span aria-hidden="true" className="text-hairline">·</span>
              <span>{t("connections.scatter.includesInactive", { count: formatNumber(plotEndedCount) })}</span>
            </>
          ) : null}
        </div>
      </div>

      {/* Main precision SVG stage: 1366px (~182px), 1920px+ (~236px) */}
      <div
        ref={setContainerEl}
        className="relative h-[182px] w-full select-none 2xl:h-[236px]"
      >
        <svg
          width={size.width}
          height={size.height}
          viewBox={`0 0 ${size.width} ${size.height}`}
          role="group"
          aria-label={t("connections.scatter.ariaLabel")}
          className={cn("block h-full w-full", hoverTarget ? "cursor-pointer" : "cursor-crosshair")}
          onPointerMove={handlePointerMove}
          onPointerLeave={handlePointerLeave}
          onClick={handleSvgClick}
        >
          {/* Plot background surface */}
          <rect
            x={PAD_LEFT}
            y={PAD_TOP}
            width={plotW}
            height={plotH}
            rx={6}
            fill="var(--vista-surface-subtle)"
            fillOpacity={0.35}
            stroke="var(--vista-hairline)"
            strokeWidth={1}
          />

          {/* Four honest measurement quadrant washes */}
          {quadrants.map((q) => {
            const isSelected = activeRegion === q.id;
            const isHovered = hoveredQuadrant === q.id && !hoverTarget;
            return (
              <rect
                key={q.id}
                x={q.x}
                y={q.y}
                width={q.w}
                height={q.h}
                fill="var(--vista-accent)"
                fillOpacity={isSelected ? 0.08 : isHovered ? 0.035 : 0}
              />
            );
          })}

          {/* Horizontal Y-axis graticule & tick labels */}
          {model.yTicks.map((tick) => {
            const ty = PAD_TOP + (1 - tick.norm) * plotH;
            return (
              <g key={`y-${tick.value}`}>
                <line
                  x1={PAD_LEFT}
                  x2={PAD_LEFT + plotW}
                  y1={ty}
                  y2={ty}
                  stroke="var(--vista-hairline)"
                  strokeOpacity={0.55}
                  strokeWidth={1}
                />
                <text
                  x={PAD_LEFT - 6}
                  y={ty + 3}
                  textAnchor="end"
                  fill="var(--vista-text-tertiary)"
                  fontSize="10"
                  fontFamily="var(--font-mono)"
                >
                  {tick.label}
                </text>
              </g>
            );
          })}

          {/* Vertical X-axis graticule & shared duration tick labels */}
          {model.xTicks.map((tick) => {
            const tx = PAD_LEFT + tick.norm * plotW;
            return (
              <g key={`x-${tick.value}`}>
                <line
                  x1={tx}
                  x2={tx}
                  y1={PAD_TOP}
                  y2={PAD_TOP + plotH}
                  stroke="var(--vista-hairline)"
                  strokeOpacity={0.55}
                  strokeWidth={1}
                />
                <text
                  x={tx}
                  y={axisY}
                  textAnchor="middle"
                  fill="var(--vista-text-tertiary)"
                  fontSize="10"
                  fontFamily="var(--font-mono)"
                >
                  {tick.label}
                </text>
              </g>
            );
          })}

          {/* Fixed honest measurement threshold crosshairs: 5 min & 1 Mbps */}
          <line
            x1={threshX}
            x2={threshX}
            y1={PAD_TOP}
            y2={PAD_TOP + plotH}
            stroke="var(--vista-text-tertiary)"
            strokeOpacity={0.55}
            strokeWidth={1}
            strokeDasharray="3 3"
          />
          <line
            x1={PAD_LEFT}
            x2={PAD_LEFT + plotW}
            y1={threshY}
            y2={threshY}
            stroke="var(--vista-text-tertiary)"
            strokeOpacity={0.55}
            strokeWidth={1}
            strokeDasharray="3 3"
          />

          {/* Quadrant measurement zone corner labels (keyboard-accessible toggle targets) */}
          {quadrants.map((q) => {
            const count = model.quadrantCounts[q.id];
            const isSelected = activeRegion === q.id;
            const text = `${t(`connections.scatter.quadrants.${q.id}`)} · ${formatNumber(count)}`;
            return (
              <g
                key={`label-${q.id}`}
                role="button"
                tabIndex={0}
                aria-pressed={isSelected}
                aria-label={text}
                onClick={(event) => {
                  event.stopPropagation();
                  onToggleRegion(q.id);
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    onToggleRegion(q.id);
                  }
                }}
                className="cursor-pointer focus-visible:outline-2 focus-visible:outline-accent"
              >
                <text
                  x={q.labelX}
                  y={q.labelY}
                  textAnchor={q.anchor}
                  fill={isSelected ? "var(--vista-accent)" : "var(--vista-text-tertiary)"}
                  fontSize="10"
                  fontWeight={isSelected ? 600 : 500}
                >
                  {text}
                </text>
              </g>
            );
          })}

          {/* Positive-rate scatter clusters & individual points */}
          <g>
            {model.clusters.map((cluster) => {
              const cx = PAD_LEFT + cluster.x;
              const cy = PAD_TOP + cluster.y;
              const isRegionMuted = activeRegion !== null && activeRegion !== cluster.region;
              const isDirectlyFocused =
                activeHoverClusterId === cluster.id || tableHighlightedClusterId === cluster.id;
              const isFocusMuted = hasAnyPointFocus && !isDirectlyFocused;
              const isProminent = (!cluster.isDefaultOnly && !cluster.mixedFlow) || highlightedClusterIds.has(cluster.id);
              const visualRadius =
                !isProminent && !cluster.isCluster
                  ? Math.min(3, cluster.radius)
                  : !isProminent && cluster.isCluster
                    ? Math.min(6.4, cluster.radius * 0.85)
                    : cluster.radius;
              const baseFillOpacity = isProminent
                ? cluster.isCluster
                  ? 0.56
                  : 0.9
                : cluster.isCluster
                  ? 0.24
                  : 0.28;
              const opacity = isDirectlyFocused ? 1 : isRegionMuted ? 0.14 : isFocusMuted ? 0.22 : 1;

              return (
                <g key={cluster.id} opacity={opacity}>
                  {isDirectlyFocused ? (
                    <circle
                      cx={cx}
                      cy={cy}
                      r={visualRadius + 4}
                      fill="none"
                      stroke="var(--vista-accent)"
                      strokeWidth={1.75}
                    />
                  ) : null}
                  <g
                    fill={cluster.color}
                    fillOpacity={baseFillOpacity}
                    stroke={isProminent || isDirectlyFocused ? cluster.color : "none"}
                    strokeWidth={isProminent || isDirectlyFocused ? (cluster.isCluster ? 1.25 : 0.75) : 0}
                    strokeOpacity={isProminent ? 0.95 : 0}
                  >
                    {renderSvgShape(cluster.shape, cx, cy, visualRadius)}
                  </g>
                  {cluster.isCluster && isProminent && visualRadius >= 7.2 ? (
                    <text
                      x={cx}
                      y={cy + 3}
                      textAnchor="middle"
                      fill="var(--vista-text-primary)"
                      fontSize="9"
                      fontWeight={600}
                      fontFamily="var(--font-mono)"
                      className="pointer-events-none"
                    >
                      {cluster.count}
                    </text>
                  ) : null}
                </g>
              );
            })}
          </g>

          {/* Bottom zero-rate density band (0 bps quiescent connections, never dropped) */}
          <g
            role="button"
            tabIndex={0}
            aria-pressed={activeRegion === "zero"}
            aria-label={`${t("connections.scatter.zeroBandLabel")} · ${formatNumber(model.zeroRateCount)}`}
            onClick={(event) => {
              event.stopPropagation();
              onToggleRegion("zero");
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                onToggleRegion("zero");
              }
            }}
            className="cursor-pointer focus-visible:outline-2 focus-visible:outline-accent"
          >
            <rect
              x={PAD_LEFT}
              y={zeroBandY}
              width={plotW}
              height={ZERO_BAND_H}
              rx={5}
              fill={activeRegion === "zero" ? "var(--vista-accent-soft)" : "var(--vista-surface-subtle)"}
              fillOpacity={activeRegion === "zero" ? 0.85 : hoveredQuadrant === "zero" ? 0.75 : 0.48}
              stroke={activeRegion === "zero" ? "var(--vista-accent)" : "var(--vista-hairline)"}
              strokeWidth={1}
            />
            <text
              x={PAD_LEFT - 6}
              y={zeroBandY + ZERO_BAND_H / 2 + 3.5}
              textAnchor="end"
              fill={activeRegion === "zero" ? "var(--vista-accent)" : "var(--vista-text-tertiary)"}
              fontSize="10"
              fontFamily="var(--font-mono)"
            >
              {t("connections.scatter.zeroAxis")}
            </text>

            {/* Density capsules along the shared log1p duration X axis */}
            {model.zeroBins.map((bin) => {
              const bx = PAD_LEFT + bin.x0Norm * plotW + 1.5;
              const bw = Math.max(4, (bin.x1Norm - bin.x0Norm) * plotW - 3);
              const bh = Math.max(5, Math.round(5 + bin.density * (ZERO_BAND_H - 9)));
              const by = zeroBandY + (ZERO_BAND_H - bh) / 2;
              const isBinFocused =
                activeHoverZeroIdx === bin.index || tableHighlightedZeroBinIdx === bin.index;
              const isMuted = activeRegion !== null && activeRegion !== "zero";
              return (
                <rect
                  key={`zb-${bin.index}`}
                  x={bx}
                  y={by}
                  width={bw}
                  height={bh}
                  rx={2.5}
                  fill={isBinFocused || activeRegion === "zero" ? "var(--vista-accent)" : bin.color}
                  fillOpacity={isMuted ? 0.12 : isBinFocused ? 0.88 : 0.14 + bin.density * 0.32}
                />
              );
            })}

            <rect
              x={PAD_LEFT + plotW - 108}
              y={zeroBandY + 3}
              width={104}
              height={ZERO_BAND_H - 6}
              rx={4}
              fill="var(--vista-surface)"
              fillOpacity={0.92}
              stroke={activeRegion === "zero" ? "var(--vista-accent)" : "var(--vista-hairline)"}
              strokeOpacity={0.85}
              strokeWidth={0.75}
              className="pointer-events-none"
            />
            <text
              x={PAD_LEFT + plotW - 10}
              y={zeroBandY + ZERO_BAND_H / 2 + 3.5}
              textAnchor="end"
              fill={activeRegion === "zero" ? "var(--vista-accent)" : "var(--vista-text-secondary)"}
              fontSize="10"
              fontWeight={activeRegion === "zero" ? 600 : 500}
              className="pointer-events-none"
            >
              {`${t("connections.scatter.zeroBandShort")} · ${formatNumber(model.zeroRateCount)}`}
            </text>
          </g>
        </svg>

        {/* Single unified floating frosted-glass tooltip (zero per-point React Popovers) */}
        {hoverTarget ? (
          <div
            data-slot="scatter-tooltip"
            className="glass-surface pointer-events-none absolute z-20 w-60 rounded-control border border-hairline px-2.5 py-2 text-xs shadow-float tabular-nums"
            style={{
              left:
                hoverTarget.x > size.width * 0.56
                  ? Math.max(8, hoverTarget.x - 252)
                  : Math.min(size.width - 248, hoverTarget.x + 14),
              top:
                hoverTarget.y > size.height * 0.55
                  ? Math.max(4, hoverTarget.y - 104)
                  : Math.min(size.height - 88, hoverTarget.y + 10),
            }}
          >
            {hoverTarget.kind === "cluster" ? (
              hoverTarget.cluster.isCluster ? (
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <strong className="font-semibold text-ink">
                      {t("connections.scatter.tooltipClusterTitle", {
                        count: formatNumber(hoverTarget.cluster.count),
                      })}
                    </strong>
                    <span className="font-mono text-[0.6875rem] text-muted">
                      {formatBitRateInline(hoverTarget.cluster.maxBps)}
                    </span>
                  </div>
                  <p className="text-[0.6875rem] text-muted">
                    {[
                      hoverTarget.cluster.protoBreakdown.tcp > 0
                        ? `${t("connections.proto.tcp")} ${hoverTarget.cluster.protoBreakdown.tcp}`
                        : null,
                      hoverTarget.cluster.protoBreakdown.udp > 0
                        ? `${t("connections.proto.udp")} ${hoverTarget.cluster.protoBreakdown.udp}`
                        : null,
                      hoverTarget.cluster.protoBreakdown.icmp > 0
                        ? `${t("connections.proto.icmp")} ${hoverTarget.cluster.protoBreakdown.icmp}`
                        : null,
                      hoverTarget.cluster.protoBreakdown.other > 0
                        ? `${t("connections.scatter.otherShort")} ${hoverTarget.cluster.protoBreakdown.other}`
                        : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[0.6875rem] text-hint">
                    {hoverTarget.cluster.flowBreakdown.slice(0, 3).map((fl) => (
                      <span key={fl.flowId} className="inline-flex items-center gap-1">
                        <span
                          aria-hidden="true"
                          className="size-1.5 rounded-full"
                          style={{ backgroundColor: fl.color }}
                        />
                        <span className="max-w-[7rem] truncate text-ink">{fl.label}</span>
                        <span>{fl.count}</span>
                      </span>
                    ))}
                  </div>
                  <p className="text-[0.6875rem] text-hint">
                    {`${formatDurationText(t, hoverTarget.cluster.minDurationMs)} ~ ${formatDurationText(t, hoverTarget.cluster.maxDurationMs)}`}
                  </p>
                </div>
              ) : (
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-medium text-ink">
                      {hoverTarget.cluster.primaryRow.srcDeviceName ?? hoverTarget.cluster.primaryRow.srcIp}
                    </span>
                    <span className="shrink-0 font-mono text-[0.6875rem] text-muted">
                      {formatProtoLabel(t, hoverTarget.cluster.primaryRow.l4Proto)}
                    </span>
                  </div>
                  <p className="truncate font-mono text-[0.6875rem] text-muted">
                    {formatEndpoint(
                      hoverTarget.cluster.primaryRow.dstIp,
                      hoverTarget.cluster.primaryRow.dstPort,
                      hoverTarget.cluster.primaryRow.l4Proto,
                    )}
                  </p>
                  <div className="flex items-center justify-between gap-2 text-[0.6875rem]">
                    <span className="font-mono text-ink">
                      {`↓ ${formatBitRateInline(hoverTarget.cluster.primaryRow.ingressBps)} · ↑ ${formatBitRateInline(hoverTarget.cluster.primaryRow.egressBps)}`}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-[0.6875rem] text-hint">
                    <span className="inline-flex min-w-0 items-center gap-1">
                      <span
                        aria-hidden="true"
                        className="size-1.5 shrink-0 rounded-full"
                        style={{ backgroundColor: hoverTarget.cluster.primaryRow.flowColor }}
                      />
                      <span className="truncate">{hoverTarget.cluster.primaryRow.flowLabel}</span>
                    </span>
                    <span className="shrink-0">
                      {formatDurationText(t, hoverTarget.cluster.primaryRow.durationMs)}
                    </span>
                  </div>
                </div>
              )
            ) : (
              <div className="space-y-1">
                <strong className="font-semibold text-ink">
                  {t("connections.scatter.tooltipZeroTitle", {
                    count: formatNumber(hoverTarget.bin.count),
                  })}
                </strong>
                <p className="text-[0.6875rem] text-muted">
                  {`${formatDurationText(t, hoverTarget.bin.minDurationMs)} ~ ${formatDurationText(t, hoverTarget.bin.maxDurationMs)}`}
                </p>
                <p className="text-[0.6875rem] text-hint">{t("connections.scatter.tooltipZeroHint")}</p>
              </div>
            )}
          </div>
        ) : null}
      </div>
    </div>
  );
}
