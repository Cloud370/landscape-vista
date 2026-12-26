import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ArrowDown, ArrowUp, ChevronDown, ChevronUp, Plus, RefreshCw } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { LiveLock } from "@/components/ui/data-view/live-lock";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { MetricValue } from "@/components/ui/metric-value";
import { StatusDot } from "@/components/ui/status-dot";
import { useMediaQuery } from "@/lib/hooks/useMediaQuery";
import { Tooltip } from "@/components/ui/tooltip";
import { cn, formatBitRate, formatBitRateInline, formatCompactBitRate } from "@/lib/utils";
import { DeviceIcon } from "./DeviceIcon";
import { formatLeaseRemainingLabel, IpSourceGlyph } from "./IpSourceGlyph";
import type { DeviceRowView } from "./devices-model";
import {
  computeRateBarSegments,
  DEFAULT_VISIBLE_SUBNET_LANES,
  formatChipShortName,
  SUBNET_PULSE_SLOTS,
  type DevicesStageSummary,
  type SubnetPresencePulse,
  type SubnetSwimlane,
} from "./devices-stage-model";

const CHIP_WIDTH_COMPACT_PX = 128;
const CHIP_WIDTH_WIDE_PX = 148;
const CHIP_GAP_PX = 6;
const OVERFLOW_PILL_PX = 44;

interface StageLiveLockProps {
  isFrozen: boolean;
  manualPaused: boolean;
  pendingReorderCount: number;
  toggleManualLock: () => void;
  applyPendingOrder: () => void;
}

interface DevicesStageProps {
  summary: DevicesStageSummary;
  lanes: readonly SubnetSwimlane[];
  selectedIfaceKeys: readonly string[];
  hasNonIfaceFilter: boolean;
  matchedDeviceIds: ReadonlySet<string>;
  highlightedDeviceId: string | null;
  nowMs: number;
  isFetching: boolean;
  liveLock: StageLiveLockProps;
  onToggleSubnet: (subnetKey: string) => void;
  onSelectDevice: (row: DeviceRowView) => void;
  onChipHoverChange: (deviceId: string | null) => void;
  onRefresh: () => void;
  onAddDevice: () => void;
}

function SubnetPulseSvg({
  pulse,
  hoveredSlot,
  onHoverSlot,
  compact = false,
}: {
  pulse: SubnetPresencePulse;
  hoveredSlot?: number | null;
  onHoverSlot?: (idx: number | null) => void;
  compact?: boolean;
}) {
  const barCount = pulse.slotCount || SUBNET_PULSE_SLOTS;
  const pitch = 144 / barCount;
  const barW = Math.max(2.4, pitch - 1.8);

  if (!pulse.known) {
    return (
      <svg
        viewBox="0 0 144 16"
        className={cn("block shrink-0", compact ? "h-3 w-full" : "h-3.5 w-full short:h-2.5")}
        aria-hidden="true"
      >
        {Array.from({ length: barCount }, (_, idx) => (
          <rect
            key={idx}
            x={idx * pitch + 0.5}
            y={12}
            width={barW}
            height={2}
            rx={0.75}
            fill="var(--vista-hairline)"
            fillOpacity={0.65}
          />
        ))}
      </svg>
    );
  }

  return (
    <svg
      viewBox="0 0 144 16"
      className={cn("block shrink-0", compact ? "h-3 w-full" : "h-3.5 w-full short:h-2.5")}
      aria-hidden="true"
      onMouseLeave={onHoverSlot ? () => onHoverSlot(null) : undefined}
    >
      {pulse.counts.map((count, idx) => {
        const observed = pulse.observedCounts[idx] ?? 0;
        const hasObservation = observed > 0;
        const denom = Math.max(1, observed);
        const active = hasObservation && count > 0;
        const barH = active ? Math.max(3.5, (count / denom) * 13.5) : hasObservation ? 2 : 1.5;
        const y = 15 - barH;
        const recencyAlpha = 0.42 + (idx / Math.max(1, barCount - 1)) * 0.48;
        const isHovered = hoveredSlot === idx;
        const dimmed = hoveredSlot !== null && hoveredSlot !== undefined && !isHovered;

        return (
          <g
            key={idx}
            onMouseEnter={onHoverSlot ? () => onHoverSlot(idx) : undefined}
          >
            {onHoverSlot ? (
              <rect
                x={idx * pitch}
                y={0}
                width={pitch}
                height={16}
                fill="transparent"
              />
            ) : null}
            <rect
              x={idx * pitch + 0.5}
              y={y}
              width={barW}
              height={barH}
              rx={1}
              fill={active ? "var(--vista-accent)" : "var(--vista-hairline)"}
              fillOpacity={
                !hasObservation
                  ? 0.3
                  : !active
                    ? dimmed
                      ? 0.4
                      : 0.75
                    : isHovered
                      ? 1
                      : dimmed
                        ? recencyAlpha * 0.45
                        : recencyAlpha
              }
            />
          </g>
        );
      })}
    </svg>
  );
}

function DeviceChip({
  row,
  maxDeviceRateBps,
  nowMs,
  highlighted,
  dimmed,
  onSelect,
  onHoverChange,
}: {
  row: DeviceRowView;
  maxDeviceRateBps: number;
  nowMs: number;
  highlighted: boolean;
  dimmed: boolean;
  onSelect: (row: DeviceRowView) => void;
  onHoverChange: (deviceId: string | null) => void;
}) {
  const { t } = useTranslation();
  const shortName = formatChipShortName(row, t("devices.identity.unnamed"));
  const segments = computeRateBarSegments(row.downloadBps, row.uploadBps, maxDeviceRateBps);

  const sourceText =
    row.ipSource === "static"
      ? t("devices.source.static")
      : row.ipSource === "lease"
        ? formatLeaseRemainingLabel(t, row.leaseRemainingMs) ?? t("devices.source.lease")
        : row.ipSource === "arp"
          ? t("devices.source.arp")
          : null;

  const rateText =
    !row.online
      ? t("status.offline")
      : row.rateState === "active"
        ? `↓ ${formatBitRateInline(row.downloadBps)} · ↑ ${formatBitRateInline(row.uploadBps)}`
        : row.rateState === "silent"
          ? t("devices.rate.silent")
          : row.rateState === "idle"
            ? t("devices.rate.idle")
            : null;

  const tooltipLines = [
    row.identityKind === "unnamed" ? t("devices.identity.unnamed") : row.primaryName,
    [row.ipv4 ?? row.ipv6Addrs[0]?.ip ?? row.mac, sourceText].filter(Boolean).join(" · "),
    rateText,
  ].filter(Boolean);

  const tooltipContent = tooltipLines.join(" · ");

  return (
    <Tooltip content={tooltipContent}>
      <button
        type="button"
        data-slot="device-chip"
        data-device-id={row.id}
        data-online={row.online ? "true" : "false"}
        data-highlighted={highlighted ? "true" : undefined}
        onClick={(event) => {
          event.stopPropagation();
          onSelect(row);
        }}
        onMouseEnter={() => onHoverChange(row.id)}
        onMouseLeave={() => onHoverChange(null)}
        onFocus={() => onHoverChange(row.id)}
        onBlur={() => onHoverChange(null)}
        className={cn(
          "relative flex h-7 w-[8rem] shrink-0 cursor-pointer items-center gap-1.5 overflow-hidden rounded-control border px-2 text-left transition-colors focus-visible:outline-2 focus-visible:outline-accent 2xl:w-[9.25rem]",
          row.online
            ? "border-hairline bg-surface text-ink hover:border-accent/50 hover:bg-surface-subtle/50"
            : "border-dashed border-hairline bg-transparent text-muted hover:border-muted/50",
          dimmed && !highlighted && "bg-surface-subtle text-muted",
          highlighted && "border-accent bg-accent-soft/75 text-ink opacity-100 ring-1 ring-accent/35",
        )}
      >
        <DeviceIcon
          icon={row.record.binding?.icon}
          className="size-3.5 shrink-0"
        />
        <StatusDot tone={row.online ? "healthy" : "hint"} size="sm" hollow={!row.online} />
        <span
          className={cn(
            "min-w-0 flex-1 truncate text-xs leading-none",
            row.identityKind === "unnamed" ? "font-mono font-medium" : "font-medium",
          )}
        >
          {shortName}
        </span>
        <IpSourceGlyph row={row} nowMs={nowMs} className="size-3 shrink-0" />

        {segments.totalPct > 0 ? (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 flex h-[3px] bg-hairline/40"
          >
            {segments.downloadPct > 0 ? (
              <span
                className="vista-smooth-bar block h-full bg-download"
                style={{ width: `${segments.downloadPct}%` }}
              />
            ) : null}
            {segments.uploadPct > 0 ? (
              <span
                className="vista-smooth-bar block h-full bg-upload"
                style={{ width: `${segments.uploadPct}%` }}
              />
            ) : null}
          </span>
        ) : null}
      </button>
    </Tooltip>
  );
}

function SubnetChipStrip({
  lane,
  maxDeviceRateBps,
  nowMs,
  hasNonIfaceFilter,
  matchedDeviceIds,
  highlightedDeviceId,
  canFilterSubnet,
  onToggleSubnet,
  onSelectDevice,
  onChipHoverChange,
}: {
  lane: SubnetSwimlane;
  maxDeviceRateBps: number;
  nowMs: number;
  hasNonIfaceFilter: boolean;
  matchedDeviceIds: ReadonlySet<string>;
  highlightedDeviceId: string | null;
  canFilterSubnet: boolean;
  onToggleSubnet: (subnetKey: string) => void;
  onSelectDevice: (row: DeviceRowView) => void;
  onChipHoverChange: (deviceId: string | null) => void;
}) {
  const { t } = useTranslation();
  const containerRef = useRef<HTMLDivElement>(null);
  const [stripWidth, setStripWidth] = useState<number>(0);

  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    setStripWidth(el.clientWidth);
  }, []);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver((entries) => {
      const next = entries[0]?.contentRect.width ?? el.clientWidth;
      setStripWidth((prev) => (Math.abs(prev - next) >= 2 ? next : prev));
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const visibleCount = useMemo(() => {
    const total = lane.devices.length;
    if (total === 0) return 0;
    const width = stripWidth > 0 ? stripWidth : 640;
    const chipW = width >= 820 ? CHIP_WIDTH_WIDE_PX : CHIP_WIDTH_COMPACT_PX;
    const allWidth = total * chipW + (total - 1) * CHIP_GAP_PX;
    if (allWidth <= width) return total;
    const available = Math.max(0, width - OVERFLOW_PILL_PX - CHIP_GAP_PX);
    return Math.max(1, Math.floor((available + CHIP_GAP_PX) / (chipW + CHIP_GAP_PX)));
  }, [lane.devices.length, stripWidth]);

  const visibleDevices = lane.devices.slice(0, visibleCount);
  const hiddenDevices = lane.devices.slice(visibleCount);
  const hiddenHasHighlight =
    highlightedDeviceId !== null && hiddenDevices.some((d) => d.id === highlightedDeviceId);
  const hiddenOfflineCount = hiddenDevices.filter((d) => !d.online).length;

  return (
    <div ref={containerRef} className="flex min-w-0 items-center gap-1.5 overflow-hidden">
      {visibleDevices.map((device) => (
        <DeviceChip
          key={device.id}
          row={device}
          maxDeviceRateBps={maxDeviceRateBps}
          nowMs={nowMs}
          highlighted={highlightedDeviceId === device.id}
          dimmed={hasNonIfaceFilter && !matchedDeviceIds.has(device.id)}
          onSelect={onSelectDevice}
          onHoverChange={onChipHoverChange}
        />
      ))}

      {hiddenDevices.length > 0 ? (
        <Tooltip
          content={
            hiddenOfflineCount > 0
              ? t("devices.stage.overflowWithOfflineTooltip", {
                  count: hiddenDevices.length,
                  offline: hiddenOfflineCount,
                })
              : t("devices.stage.overflowTooltip", { count: hiddenDevices.length })
          }
        >
          <button
            type="button"
            disabled={!canFilterSubnet}
            onClick={(event) => {
              event.stopPropagation();
              if (canFilterSubnet) onToggleSubnet(lane.key);
            }}
            className={cn(
              "inline-flex h-7 shrink-0 items-center justify-center rounded-control border px-2 text-xs font-medium whitespace-nowrap tabular-nums transition-colors focus-visible:outline-2 focus-visible:outline-accent",
              canFilterSubnet ? "cursor-pointer" : "cursor-default",
              hiddenHasHighlight
                ? "border-accent bg-accent-soft text-accent ring-1 ring-accent/35"
                : "border-hairline bg-surface-subtle/70 text-muted hover:border-accent/40 hover:text-ink",
            )}
          >
            +{hiddenDevices.length}
          </button>
        </Tooltip>
      ) : null}
    </div>
  );
}

function DesktopSubnetLane({
  lane,
  summary,
  isSelected,
  hasNonIfaceFilter,
  canFilterSubnet,
  matchedDeviceIds,
  highlightedDeviceId,
  nowMs,
  onToggleSubnet,
  onSelectDevice,
  onChipHoverChange,
}: {
  lane: SubnetSwimlane;
  summary: DevicesStageSummary;
  isSelected: boolean;
  hasNonIfaceFilter: boolean;
  canFilterSubnet: boolean;
  matchedDeviceIds: ReadonlySet<string>;
  highlightedDeviceId: string | null;
  nowMs: number;
  onToggleSubnet: (subnetKey: string) => void;
  onSelectDevice: (row: DeviceRowView) => void;
  onChipHoverChange: (deviceId: string | null) => void;
}) {
  const { t } = useTranslation();
  const [hoveredSlot, setHoveredSlot] = useState<number | null>(null);

  const containsHighlight =
    highlightedDeviceId !== null && lane.devices.some((d) => d.id === highlightedDeviceId);
  const rateSegments = computeRateBarSegments(
    lane.downloadBps,
    lane.uploadBps,
    summary.maxSubnetRateBps,
  );
  const dl = formatCompactBitRate(lane.downloadBps);
  const ul = formatCompactBitRate(lane.uploadBps);

  const hoveredObserved =
    hoveredSlot !== null ? (lane.pulse.observedCounts[hoveredSlot] ?? 0) : 0;

  const pulseTooltip = lane.pulse.known
    ? hoveredSlot !== null && lane.pulse.counts[hoveredSlot] !== undefined
      ? hoveredObserved > 0
        ? t("devices.stage.pulseSlotReadout", {
            slot: hoveredSlot + 1,
            total: lane.pulse.slotCount,
            active: lane.pulse.counts[hoveredSlot],
            tracked: hoveredObserved,
          })
        : t("devices.stage.pulseSlotNoSample", {
            slot: hoveredSlot + 1,
            total: lane.pulse.slotCount,
          })
      : t("devices.stage.pulseSummaryTooltip", {
          slots: lane.pulse.slotCount,
          peak: lane.pulse.peakCount,
          latest: lane.pulse.latestCount,
          tracked: lane.pulse.trackedCount,
        })
    : t("devices.stage.pulseUnknownTooltip");

  const rateTooltip = !summary.trafficAvailable
    ? t("devices.stage.rateUnavailableTooltip")
    : lane.measuredOnlineCount > 0
      ? t("devices.stage.subnetRateCoverage", {
          measured: lane.measuredOnlineCount,
          online: lane.onlineCount,
        })
      : t("devices.stage.subnetRateNoSamples");

  const pulseCaption =
    hoveredSlot !== null && lane.pulse.known && lane.pulse.counts[hoveredSlot] !== undefined
      ? hoveredObserved > 0
        ? t("devices.stage.pulseSlotShort", {
            slot: hoveredSlot + 1,
            active: lane.pulse.counts[hoveredSlot],
            tracked: hoveredObserved,
          })
        : t("devices.presence.unknown")
      : lane.pulse.known
        ? null
        : t("devices.presence.unknown");

  return (
    <div
      data-slot="subnet-swimlane"
      data-subnet-key={lane.key}
      data-selected={isSelected ? "true" : undefined}
      onClick={(event) => {
        if (!canFilterSubnet) return;
        const target = event.target as HTMLElement | null;
        if (target?.closest("button, a")) return;
        onToggleSubnet(lane.key);
      }}
      className={cn(
        "grid grid-cols-[12.5rem_minmax(0,1fr)_9.75rem] items-center gap-3 rounded-control border px-3 py-1.5 transition-colors 2xl:grid-cols-[14rem_minmax(0,1fr)_11rem] short:py-1",
        canFilterSubnet && "cursor-pointer",
        isSelected
          ? "border-accent/45 bg-accent-soft/45"
          : containsHighlight
            ? "border-accent/35 bg-surface-subtle/55"
            : "border-hairline/80 bg-surface-subtle/30 hover:border-hairline hover:bg-surface-subtle/55",
      )}
    >
      <div className="min-w-0 space-y-0.5">
        <div className="flex min-w-0 items-center justify-between gap-2">
          <button
            type="button"
            data-action="filter-subnet"
            aria-pressed={isSelected}
            disabled={!canFilterSubnet}
            onClick={(event) => {
              event.stopPropagation();
              if (canFilterSubnet) onToggleSubnet(lane.key);
            }}
            className={cn(
              "flex min-w-0 items-baseline gap-1.5 rounded-badge text-left focus-visible:outline-2 focus-visible:outline-accent",
              canFilterSubnet ? "cursor-pointer" : "cursor-default",
            )}
          >
            <span
              className={cn(
                "truncate text-xs font-semibold",
                isSelected ? "text-accent" : "text-ink",
              )}
            >
              {lane.name}
            </span>
            {lane.ifaceName && lane.ifaceName !== lane.name ? (
              <span className="shrink-0 font-mono text-[0.6875rem] text-hint">
                {lane.ifaceName}
              </span>
            ) : null}
          </button>
          <span className="shrink-0 font-mono text-[0.6875rem] font-medium text-muted tabular-nums">
            {lane.onlineCount}/{lane.totalCount}
          </span>
        </div>

        <Tooltip content={pulseTooltip}>
          <div className="flex min-w-0 items-center gap-2">
            <div className="min-w-0 flex-1">
              <SubnetPulseSvg
                pulse={lane.pulse}
                hoveredSlot={hoveredSlot}
                onHoverSlot={setHoveredSlot}
              />
            </div>
            <span className="shrink-0 text-[0.625rem] whitespace-nowrap text-hint tabular-nums">
              {pulseCaption}
            </span>
          </div>
        </Tooltip>
      </div>

      <SubnetChipStrip
        lane={lane}
        maxDeviceRateBps={summary.maxDeviceRateBps}
        nowMs={nowMs}
        hasNonIfaceFilter={hasNonIfaceFilter}
        matchedDeviceIds={matchedDeviceIds}
        highlightedDeviceId={highlightedDeviceId}
        canFilterSubnet={canFilterSubnet}
        onToggleSubnet={onToggleSubnet}
        onSelectDevice={onSelectDevice}
        onChipHoverChange={onChipHoverChange}
      />

      {/* Right segment: subnet attributable rate total + shared-scale Sapphire/Cyan bar */}
      <Tooltip content={rateTooltip}>
        <div className="min-w-0 space-y-1 text-right tabular-nums short:space-y-0.5">
          {lane.totalBps !== null && lane.totalBps > 0 ? (
            <div className="flex items-baseline justify-end gap-2 text-xs whitespace-nowrap">
              <span className="inline-flex items-baseline gap-0.5">
                <ArrowDown className="size-2.5 shrink-0 self-center text-download" strokeWidth={2.2} aria-hidden="true" />
                <MetricValue value={dl.value} unit={dl.unit} size="sm" weight="semibold" tone="ink" />
              </span>
              <span className="inline-flex items-baseline gap-0.5">
                <ArrowUp className="size-2.5 shrink-0 self-center text-upload" strokeWidth={2.2} aria-hidden="true" />
                <MetricValue value={ul.value} unit={ul.unit} size="sm" weight="medium" tone="muted" />
              </span>
            </div>
          ) : lane.totalBps === 0 ? (
            <div className="text-xs text-hint">{t("devices.rate.idle")}</div>
          ) : (
            <div className="font-mono text-xs text-hint">{t("devices.modal.facts.none")}</div>
          )}

          <div
            aria-hidden="true"
            className="flex h-1.5 w-full overflow-hidden rounded-full bg-hairline/55"
          >
            {rateSegments.downloadPct > 0 ? (
              <span
                className="vista-smooth-bar block h-full bg-download"
                style={{ width: `${rateSegments.downloadPct}%` }}
              />
            ) : null}
            {rateSegments.uploadPct > 0 ? (
              <span
                className="vista-smooth-bar block h-full bg-upload"
                style={{ width: `${rateSegments.uploadPct}%` }}
              />
            ) : null}
          </div>
        </div>
      </Tooltip>
    </div>
  );
}

export function DevicesStage({
  summary,
  lanes,
  selectedIfaceKeys,
  hasNonIfaceFilter,
  matchedDeviceIds,
  highlightedDeviceId,
  nowMs,
  isFetching,
  liveLock,
  onToggleSubnet,
  onSelectDevice,
  onChipHoverChange,
  onRefresh,
  onAddDevice,
}: DevicesStageProps) {
  const { t } = useTranslation();
  const [expandedLanes, setExpandedLanes] = useState(false);
  const [chipsExpanded, setChipsExpanded] = useState<boolean | null>(null);
  const roomy = useMediaQuery("(min-width: 1280px) and (min-height: 801px)");
  const showDeviceChips = chipsExpanded ?? roomy;

  const selectedSet = useMemo(() => new Set(selectedIfaceKeys), [selectedIfaceKeys]);
  const hasIfaceFilter = selectedSet.size > 0;
  const canFilterSubnet = lanes.length > 1 || hasIfaceFilter;

  const { visibleLanes, hiddenLaneCount } = useMemo(() => {
    if (expandedLanes || lanes.length <= DEFAULT_VISIBLE_SUBNET_LANES) {
      return { visibleLanes: lanes, hiddenLaneCount: 0 };
    }
    const head = lanes.slice(0, DEFAULT_VISIBLE_SUBNET_LANES);
    const extrasSelected = lanes
      .slice(DEFAULT_VISIBLE_SUBNET_LANES)
      .filter((lane) => selectedSet.has(lane.key));
    const combined = [...head, ...extrasSelected];
    return {
      visibleLanes: combined,
      hiddenLaneCount: lanes.length - combined.length,
    };
  }, [expandedLanes, lanes, selectedSet]);

  const totalDl = formatBitRate(summary.totalDownloadBps);
  const totalUl = formatBitRate(summary.totalUploadBps);

  const liveLockTooltip =
    liveLock.isFrozen && liveLock.pendingReorderCount > 0
      ? t("devices.liveLock.tipPending", { count: liveLock.pendingReorderCount })
      : liveLock.isFrozen
        ? t("devices.liveLock.tipLocked")
        : t("devices.liveLock.tipLive");

  const rateScopeTooltip = !summary.trafficAvailable
    ? t("devices.stage.rateUnavailableTooltip")
    : t("devices.stage.rateCoverageTooltip", {
        measured: summary.measuredOnlineCount,
        online: summary.onlineCount,
      });

  return (
    <div data-slot="devices-stage" className="min-w-0">
      {/* Hero header bar */}
      <div className="flex flex-wrap items-baseline justify-between gap-x-5 gap-y-2 border-b border-hairline px-4 py-2.5 sm:px-5 lg:px-6 short:py-1">
        {/* 1. Online count hero */}
        <div className="order-1 flex items-baseline gap-2">
          <span className="inline-flex items-baseline gap-1.5">
            <MetricValue value={String(summary.onlineCount)} size="2xl" weight="semibold" />
            <span className="text-xs font-medium text-muted tabular-nums">
              {t("devices.stage.ofTotal", { total: summary.totalCount })}
            </span>
          </span>
          <GuideHoverCard
            topic="deviceIpSource"
            facts={[
              {
                label: t("devices.presets.online"),
                value: `${summary.onlineCount} / ${summary.totalCount}`,
              },
              { label: t("devices.presets.static"), value: summary.staticCount },
              ...(summary.trafficAvailable
                ? [
                    {
                      label: t("devices.stage.attributableCoverage"),
                      value: `${summary.measuredOnlineCount} / ${summary.onlineCount}`,
                    },
                  ]
                : []),
            ]}
          />
        </div>

        {/* 2. Single-instance action controls (row 1 right on mobile, far right on desktop) */}
        <div className="order-2 flex shrink-0 items-center gap-1.5 md:order-3 md:gap-2">
          <LiveLock
            isFrozen={liveLock.isFrozen}
            manualPaused={liveLock.manualPaused}
            pendingReorderCount={liveLock.pendingReorderCount}
            liveLabel={t("devices.liveLock.live")}
            frozenLabel={t("devices.liveLock.locked")}
            pendingLabel={t("devices.liveLock.pending", { count: liveLock.pendingReorderCount })}
            tooltip={liveLockTooltip}
            onToggleManual={liveLock.toggleManualLock}
            onApplyOrder={liveLock.applyPendingOrder}
            className="hidden md:inline-flex"
          />
          <Button
            type="button"
            variant="secondary"
            size="xs"
            data-action="refresh-devices"
            aria-label={t("devices.refresh")}
            disabled={isFetching}
            onClick={onRefresh}
          >
            <RefreshCw
              className={cn("size-3.5", isFetching && "motion-safe:animate-spin")}
              strokeWidth={1.7}
              aria-hidden="true"
            />
            <span className="hidden sm:inline">{t("devices.refresh")}</span>
          </Button>
          <Button
            type="button"
            variant="primary"
            size="xs"
            data-action="add-device"
            onClick={onAddDevice}
          >
            <Plus className="size-3.5" strokeWidth={2} aria-hidden="true" />
            <span>{t("devices.addDevice")}</span>
          </Button>
        </div>

        {/* 3. Attributable LAN total rate (row 2 on mobile, inline beside Hero on desktop) */}
        <Tooltip content={rateScopeTooltip}>
          <div className="order-3 flex w-full items-baseline justify-between gap-3 tabular-nums md:order-2 md:mr-auto md:w-auto md:justify-start md:border-l md:border-hairline md:pl-5">
            <div className="flex flex-wrap items-baseline gap-x-3.5 gap-y-1">
              <div className="flex items-baseline gap-1">
                <ArrowDown className="size-3.5 shrink-0 self-center text-download" strokeWidth={2.2} aria-hidden="true" />
                <MetricValue
                  value={totalDl.value}
                  unit={totalDl.unit}
                  size="2xl"
                  weight="semibold"
                  tone={summary.totalDownloadBps !== null ? "ink" : "hint"}
                />
              </div>
              <div className="flex items-baseline gap-1">
                <ArrowUp className="size-3.5 shrink-0 self-center text-upload" strokeWidth={2.2} aria-hidden="true" />
                <MetricValue
                  value={totalUl.value}
                  unit={totalUl.unit}
                  size="2xl"
                  weight="semibold"
                  tone={summary.totalUploadBps !== null ? "ink" : "hint"}
                />
              </div>
            </div>
            <span className="text-[0.6875rem] text-hint md:hidden xl:inline">
              {t("devices.stage.attributableLabel")}
            </span>
          </div>
        </Tooltip>
      </div>

      {/* Subnet swimlanes */}
      {lanes.length > 0 ? (
        <div className="px-4 py-2 sm:px-5 lg:px-6 short:py-1">
          {/* Desktop micro-column header (hidden in short viewports to stay inside 150-185px budget) */}
          <div className="mb-1 hidden items-center justify-between gap-2 px-3 text-[0.6875rem] font-medium text-muted md:flex">
            <div className="flex items-center gap-1">
              <span>{t("devices.stage.colSubnetPulse")}</span>
              <GuideHoverCard
                topic="devicePresence"
                facts={[
                  { label: t("devices.presets.online"), value: `${summary.onlineCount} / ${summary.totalCount}` },
                ]}
              />
            </div>
            <button
              type="button"
              aria-expanded={showDeviceChips}
              onClick={() => setChipsExpanded(!showDeviceChips)}
              className="inline-flex cursor-pointer items-center gap-1 rounded-control px-1.5 text-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-accent"
            >
              {showDeviceChips ? <ChevronUp className="size-3" aria-hidden="true" /> : <ChevronDown className="size-3" aria-hidden="true" />}
              {t(showDeviceChips ? "devices.stage.hideDeviceChips" : "devices.stage.showDeviceChips")}
            </button>
          </div>

          {showDeviceChips ? (
            <div className="hidden space-y-1 md:block">
              {visibleLanes.map((lane) => (
                <DesktopSubnetLane
                  key={lane.key}
                  lane={lane}
                  summary={summary}
                  isSelected={selectedSet.has(lane.key)}
                  hasNonIfaceFilter={hasNonIfaceFilter}
                  canFilterSubnet={canFilterSubnet}
                  matchedDeviceIds={matchedDeviceIds}
                  highlightedDeviceId={highlightedDeviceId}
                  nowMs={nowMs}
                  onToggleSubnet={onToggleSubnet}
                  onSelectDevice={onSelectDevice}
                  onChipHoverChange={onChipHoverChange}
                />
              ))}
            </div>
          ) : null}

          <div className={cn(
            "grid auto-cols-[minmax(6rem,1fr)] grid-flow-col gap-1.5 overflow-x-auto p-0.5 md:auto-cols-[minmax(9rem,1fr)]",
            showDeviceChips && "md:hidden",
          )}>
            {visibleLanes.map((lane) => {
              const isSelected = selectedSet.has(lane.key);
              const totalFmt = formatCompactBitRate(lane.totalBps);
              return (
                <button
                  key={lane.key}
                  type="button"
                  data-slot="subnet-pulse-strip"
                  data-subnet-key={lane.key}
                  aria-pressed={isSelected}
                  disabled={!canFilterSubnet}
                  onClick={() => {
                    if (canFilterSubnet) onToggleSubnet(lane.key);
                  }}
                  className={cn(
                    "grid min-w-0 content-start items-center gap-x-2 gap-y-0.5 rounded-control border px-2 py-1.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-accent md:grid-cols-[minmax(0,1fr)_auto]",
                    canFilterSubnet ? "cursor-pointer" : "cursor-default",
                    isSelected
                      ? "border-accent/45 bg-accent-soft/45"
                      : "border-hairline/80 bg-surface-subtle/35",
                  )}
                >
                  <span className={cn("truncate text-xs leading-tight font-semibold md:col-span-2", isSelected ? "text-accent" : "text-ink")}>
                    {lane.name}
                  </span>
                  <SubnetPulseSvg pulse={lane.pulse} compact />
                  <span className="flex items-baseline justify-between gap-1 font-mono text-[0.625rem] leading-tight whitespace-nowrap text-muted tabular-nums md:gap-2 md:text-[0.6875rem]">
                    <span>{lane.onlineCount}/{lane.totalCount}</span>
                    <span>
                      {lane.totalBps !== null && lane.totalBps > 0
                        ? `${totalFmt.value}${totalFmt.unit ? ` ${totalFmt.unit}` : ""}`
                        : lane.totalBps === 0
                          ? t("devices.rate.idle")
                          : t("devices.modal.facts.none")}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>

          {lanes.length > DEFAULT_VISIBLE_SUBNET_LANES ? (
            <div className="mt-2 flex justify-center">
              <button
                type="button"
                data-action="toggle-more-subnets"
                aria-expanded={expandedLanes}
                onClick={() => setExpandedLanes((prev) => !prev)}
                className="inline-flex cursor-pointer items-center gap-1 rounded-control px-2.5 py-1 text-xs font-medium text-muted transition-colors hover:bg-surface-subtle hover:text-ink focus-visible:outline-2 focus-visible:outline-accent"
              >
                {expandedLanes ? (
                  <>
                    <ChevronUp className="size-3.5" strokeWidth={1.8} aria-hidden="true" />
                    <span>{t("devices.stage.collapseSubnets")}</span>
                  </>
                ) : (
                  <>
                    <ChevronDown className="size-3.5" strokeWidth={1.8} aria-hidden="true" />
                    <span>{t("devices.stage.expandSubnets", { count: hiddenLaneCount })}</span>
                  </>
                )}
              </button>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
