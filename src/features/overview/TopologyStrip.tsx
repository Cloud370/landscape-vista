import type { CSSProperties } from "react";
import { ArrowDown, ArrowRight, ArrowUp, Network, Plus, Unplug } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { LinkArtwork } from "@/components/icons/LinkArtwork";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { IconTile } from "@/components/ui/icon-tile";
import { MetricValue, TrafficPair } from "@/components/ui/metric-value";
import { StatusDot } from "@/components/ui/status-dot";
import { Tooltip } from "@/components/ui/tooltip";
import { summarizeWanLinkCounts, type OverviewSnapshot, type WanLinkSummary } from "@/lib/domain/overview";
import {
  formatBitRateWithUnit,
  type SmoothedOverviewView,
} from "@/lib/domain/overview-smoothing";
import { useMediaQuery } from "@/lib/hooks/useMediaQuery";
import { cn, formatBitRateInline, formatLatency, formatNumber } from "@/lib/utils";
import { useInterpolatedValue, usePageHidden } from "./useOverviewMotion";

import { ROW_HEIGHT, ROW_STRIDE, measureTopologyRows, selectTopologyRows } from "./topology-strip-model";

interface TopologyStripProps {
  data: OverviewSnapshot;
  smoothed: SmoothedOverviewView;
  resetKey: string | null;
  onSelectWan: (link: WanLinkSummary) => void;
  onSelectLan: (ifaceName: string) => void;
  onConfigureNetwork: () => void;
}

function wanRoleKey(link: WanLinkSummary): string {
  if (link.role === "primary") return "status.primary";
  if (link.role === "backup") return "status.backup";
  if (link.defaultRoute) return "overview.topology.defaultRoute";
  return "status.secondary";
}

function WanNodeRow({
  link,
  smoothed,
  onSelect,
}: {
  link: WanLinkSummary;
  smoothed: SmoothedOverviewView["wanById"];
  onSelect: () => void;
}) {
  const { t } = useTranslation();
  const rate = smoothed.get(link.id);
  const isOffline = link.state === "offline";
  const isDegraded = link.state === "degraded";
  const isHealthy = link.state === "online";
  const isRunning = link.state === "running";
  const statusLabel = isRunning
    ? t(link.probeEnabled ? "overview.topology.runningUnverified" : "overview.topology.runningUnprobed")
    : t(`status.${link.state}`);
  const dlBps = rate?.smoothedDownloadBps ?? link.downloadBps;
  const ulBps = rate?.smoothedUploadBps ?? link.uploadBps;

  const tooltipLines = [
    `${link.name} (${link.ifaceName})`,
    statusLabel,
    link.addressHidden
      ? `${t("overview.wanDrawer.ipv4")}: ${t("overview.capture.hidden")}`
      : link.ipv4
        ? `${t("overview.wanDrawer.ipv4")}: ${link.ipv4}`
        : null,
    !isOffline && (link.downloadBps !== null || link.uploadBps !== null)
      ? `${t("overview.topology.instantRate")}: ↓ ${formatBitRateInline(link.downloadBps)} · ↑ ${formatBitRateInline(link.uploadBps)}`
      : null,
  ].filter(Boolean).join(" · ");

  return (
    <Tooltip content={tooltipLines}>
      <button
        type="button"
        onClick={onSelect}
        data-slot="topology-wan-link"
        data-wan-id={link.id}
        aria-label={`${t("overview.wanDrawer.open", { name: link.name })} · ${statusLabel}`}
        style={{ height: ROW_HEIGHT }}
        className={cn(
          "flex w-full cursor-pointer items-center gap-2.5 rounded-[8px] px-3.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/35",
          isOffline
            ? "border border-danger/25 bg-danger-soft opacity-55 hover:opacity-75"
            : isDegraded
              ? "border border-warn/25 bg-warn-soft hover:bg-warn-soft/80"
              : "border border-hairline/70 bg-surface-subtle hover:bg-hairline/45",
        )}
      >
        <IconTile size="md" tone="surface">
          {isOffline ? (
            <Unplug className="size-3.5 text-danger" strokeWidth={1.75} aria-hidden="true" />
          ) : (
            <LinkArtwork media={link.media} className="size-4" />
          )}
        </IconTile>

        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="flex h-4 min-w-0 items-center justify-between gap-1.5">
            <span className="flex min-w-0 items-center gap-1.5">
              <span className="truncate text-[0.8125rem] leading-tight font-semibold text-ink">
                {link.name}
              </span>
              <span className="shrink-0 rounded-[5px] bg-surface px-1.5 py-0.5 text-[0.6875rem] leading-none text-muted">
                {t(wanRoleKey(link))}
              </span>
            </span>
            <StatusDot
              tone={isOffline ? "danger" : isDegraded ? "warn" : isHealthy ? "healthy" : "hint"}
              size="md"
              hollow={isRunning}
              pulse={isOffline || isDegraded}
            />
          </span>

          <span className="flex h-4 min-w-0 items-center gap-2 text-xs leading-tight text-muted tabular-nums">
            {isOffline ? (
              <span className="truncate text-danger">{t("overview.topology.disconnected")}</span>
            ) : (
              <>
                <TrafficPair download={dlBps} upload={ulBps} />
                {link.probeEnabled && link.latencyMs !== null ? (
                  <span className={cn("ml-auto shrink-0 truncate text-[0.6875rem]", isDegraded ? "font-medium text-warn" : "text-hint")}>
                    {formatLatency(link.latencyMs)}
                  </span>
                ) : null}
              </>
            )}
          </span>
        </span>
      </button>
    </Tooltip>
  );
}

function LanNodeRow({
  port,
  smoothed,
  onSelect,
}: {
  port: OverviewSnapshot["lan"]["ports"][number];
  smoothed: SmoothedOverviewView["lanByIface"];
  onSelect: () => void;
}) {
  const { t } = useTranslation();
  const rate = smoothed.get(port.ifaceName);
  const dlBps = rate?.smoothedDownloadBps ?? port.downloadBps;
  const ulBps = rate?.smoothedUploadBps ?? port.uploadBps;
  const hasRates = dlBps !== null && ulBps !== null;
  const isIdle = hasRates && Math.round(dlBps) === 0 && Math.round(ulBps) === 0;

  const dhcpTag = port.dhcp === "running"
    ? t("overview.lan.dhcp")
    : port.dhcp === "disabled"
      ? t("overview.lan.dhcpState", { state: t("status.disabled") })
      : port.dhcp === "stopped"
        ? t("overview.lan.dhcpState", { state: t("status.stopped") })
        : null;

  const trafficTip = !hasRates
    ? `${port.ifaceName} · ${t("overview.lan.counts", { online: port.online, total: port.discovered })} · ${t("overview.topology.noRateStatsTip")}`
    : isIdle
      ? `${port.ifaceName} · ${t("overview.lan.counts", { online: port.online, total: port.discovered })} · ${t("overview.topology.idlePort")}`
      : `${port.ifaceName} · ${t("overview.lan.counts", { online: port.online, total: port.discovered })} · ${t("overview.topology.instantRate")}: ↓ ${formatBitRateInline(port.downloadBps)} · ↑ ${formatBitRateInline(port.uploadBps)}`;

  return (
    <Tooltip content={dhcpTag ? `${trafficTip} · ${dhcpTag}` : trafficTip}>
      <button
        type="button"
        aria-haspopup="dialog"
        style={{ height: ROW_HEIGHT }}
        data-slot="topology-lan-port"
        data-iface-name={port.ifaceName}
        onClick={onSelect}
        className={cn(
          "flex w-full cursor-pointer items-center gap-2.5 rounded-[8px] border border-hairline/70 bg-surface-subtle px-3.5 text-left transition-colors hover:bg-hairline/45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/35",
          isIdle && "opacity-75 hover:opacity-100",
        )}
      >
        <IconTile size="md" tone="surface">
          <Network
            className={cn("size-4", isIdle || !hasRates ? "text-muted" : "text-ink")}
            strokeWidth={1.65}
            aria-hidden="true"
          />
        </IconTile>

        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="flex h-4 min-w-0 items-center justify-between gap-1.5">
            <span className="flex min-w-0 items-center gap-1.5">
              <span className={cn("truncate font-mono text-[0.8125rem] leading-tight font-semibold", isIdle ? "text-muted" : "text-ink")}>
                {port.ifaceName}
              </span>
              {dhcpTag ? (
                <span className={cn(
                  "min-w-0 truncate text-[0.6875rem] leading-none",
                  port.dhcp === "stopped" ? "shrink-0 rounded-badge bg-warn-soft px-1.5 py-0.5 font-medium text-warn" : "text-hint",
                )}>
                  {dhcpTag}
                </span>
              ) : null}
            </span>
            <span className="shrink-0 text-xs leading-tight text-muted tabular-nums">
              {t("overview.topology.onlineCount", { count: port.online })}
            </span>
          </span>

          <span className="flex h-4 min-w-0 items-center gap-2 text-xs leading-tight text-muted tabular-nums">
            {!hasRates ? (
              <span className="block truncate text-xs leading-tight text-hint">
                {t("overview.topology.noRateStats")}
              </span>
            ) : isIdle ? (
              <span className="block truncate text-xs leading-tight text-hint">
                {t("overview.topology.idlePort")}
              </span>
            ) : (
              <TrafficPair download={dlBps} upload={ulBps} />
            )}
          </span>
        </span>
      </button>
    </Tooltip>
  );
}

function RouterCoreCard({
  data,
  smoothed,
  resetKey,
  wanActiveCount,
  wanTotalCount,
  lanCount,
  className,
}: {
  data: OverviewSnapshot;
  smoothed: SmoothedOverviewView;
  resetKey: string | null;
  wanActiveCount: number;
  wanTotalCount: number;
  lanCount: number;
  className?: string;
}) {
  const { t } = useTranslation();
  const interpDl = useInterpolatedValue(smoothed.totalDownloadBps, 600, resetKey);
  const interpUl = useInterpolatedValue(smoothed.totalUploadBps, 600, resetKey);
  const dlDisplay = formatBitRateWithUnit(interpDl, smoothed.totalDownloadFormatted.unit);
  const ulDisplay = formatBitRateWithUnit(interpUl, smoothed.totalUploadFormatted.unit);

  const rawTip = `${t("overview.topology.instantRate")}: ↓ ${formatBitRateInline(smoothed.rawTotalDownloadBps)} · ↑ ${formatBitRateInline(smoothed.rawTotalUploadBps)}`;

  return (
    <div
      className={cn(
        "flex min-h-[108px] flex-col justify-between rounded-card border border-hairline bg-surface px-4 py-2.5 tabular-nums shadow-card",
        className,
      )}
    >
      <div className="flex items-center justify-between gap-2 text-xs text-hint">
        <GuideHoverCard
          topic="traffic"
          tip={data.capture ? t("overview.capture.scope") : undefined}
          facts={[
            { label: t("overview.download"), value: formatBitRateInline(smoothed.rawTotalDownloadBps) },
            { label: t("overview.upload"), value: formatBitRateInline(smoothed.rawTotalUploadBps) },
          ]}
        >
          {t("overview.lan.router")}
        </GuideHoverCard>
        {data.capture ? (
          <span className="truncate text-[0.6875rem] text-hint">
            {t("overview.capture.period", { minutes: data.capture.minutes })}
          </span>
        ) : null}
      </div>

      <Tooltip content={rawTip}>
        <div className="my-1.5 grid grid-cols-2 gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-1 text-[0.6875rem] font-medium text-muted">
              <ArrowDown className="size-3 shrink-0 text-download" strokeWidth={2.2} aria-hidden="true" />
              <span>{t("overview.download")}</span>
            </div>
            <div className="mt-1">
              <MetricValue value={dlDisplay.value} unit={dlDisplay.unit} size="hero" weight="semibold" />
            </div>
          </div>

          <div className="min-w-0 border-l border-hairline pl-3">
            <div className="flex items-center gap-1 text-[0.6875rem] font-medium text-muted">
              <ArrowUp className="size-3 shrink-0 text-upload" strokeWidth={2.2} aria-hidden="true" />
              <span>{t("overview.upload")}</span>
            </div>
            <div className="mt-1">
              <MetricValue value={ulDisplay.value} unit={ulDisplay.unit} size="hero" weight="semibold" />
            </div>
          </div>
        </div>
      </Tooltip>

      <p className="truncate text-xs text-hint">
        {t("overview.topology.coreSummary", {
          wanActive: wanActiveCount,
          wanTotal: wanTotalCount,
          lanCount,
          devices: formatNumber(data.lan.online),
        })}
      </p>
    </div>
  );
}

export function TopologyStrip({
  data,
  smoothed,
  resetKey,
  onSelectWan,
  onSelectLan,
  onConfigureNetwork,
}: TopologyStripProps) {
  const { t } = useTranslation();
  const pageHidden = usePageHidden();
  // Minimum wide 3-column width is 868px (260 + 36 + 260 + 36 + 276); with sidebar (228px)
  // and page/card paddings (112px), 77rem (1232px) ensures the wide layout always has clean margins.
  const isWide = useMediaQuery("(min-width: 77rem)");

  const isStacked = !useMediaQuery("(min-width: 48rem)");
  const { visibleWans, visibleLans, wans, lans, hiddenCount } =
    selectTopologyRows(data.wanLinks, data.lan.ports, isStacked);
  const unassignedCount = data.lan.unassignedCount ?? 0;

  const { online, degraded } = summarizeWanLinkCounts(wans);
  const wanActiveCount = online + degraded;
  const wanTotalCount = wans.length;
  const lanCount = lans.length;

  const trackHeight = measureTopologyRows(Math.max(2, visibleWans.length, visibleLans.length));
  const coreY = trackHeight / 2;

  const rowCenters = (count: number) => {
    const start = (trackHeight - measureTopologyRows(count)) / 2;
    return Array.from({ length: count }, (_, i) => start + i * ROW_STRIDE + ROW_HEIGHT / 2);
  };
  const wanCenters = rowCenters(visibleWans.length);
  const lanCenters = rowCenters(visibleLans.length);

  const lanGuideFacts = [
    { label: t("overview.lan.ports"), value: lanCount },
    { label: t("overview.lan.active"), value: data.lan.online },
    { label: t("overview.lan.discovered"), value: data.lan.discovered },
    { label: t("overview.lan.boundLabel"), value: data.lan.bound },
  ];
  const wanGuideFacts = [
    { label: t("overview.topology.wanColumn"), value: `${wanActiveCount}/${wanTotalCount}` },
    ...(wans.length > 0 ? [{
      label: t("overview.linkName"),
      kind: "tags" as const,
      chips: wans.slice(0, 4).map((link) => ({
        text: link.name,
        tone: (link.state === "offline" || link.state === "degraded"
          ? "warn"
          : link.state === "online" || link.state === "running"
            ? "accent"
            : "muted") as "accent" | "warn" | "muted",
      })),
    }] : []),
  ];

  return (
    <section
      data-slot="topology-strip"
      data-motion-paused={pageHidden ? "true" : undefined}
      className="rounded-card border border-hairline bg-surface px-5 py-3 shadow-card lg:px-6 lg:py-3.5"
    >
      {/* Single-mounted responsive topology strip so RouterCoreCard never runs duplicate rAF loops */}
      {isWide ? (
      <div>
        <div className="mx-auto w-full max-w-[1460px]">
          <div className="mb-2.5 flex items-center justify-between text-xs text-hint">
            <span className="w-[276px] shrink-0 pl-0.5 text-left @min-[82rem]/workspace:w-[312px]">
              <GuideHoverCard topic="lan" facts={lanGuideFacts}>
                {t("overview.topology.lanColumn")}
              </GuideHoverCard>
            </span>
            <span className="w-[260px] shrink-0 pl-0.5 text-left @min-[82rem]/workspace:w-[296px]">
              <GuideHoverCard topic="wan" facts={wanGuideFacts}>
                {t("overview.topology.wanColumn")}
              </GuideHoverCard>
            </span>
          </div>

          <div className="flex items-center" data-slot="topology-tracks" style={{ height: trackHeight }}>
            {/* Column 1 (Left): LAN Ports (Source) */}
            <div
              className="flex w-[276px] shrink-0 flex-col justify-center @min-[82rem]/workspace:w-[312px]"
              style={{ height: trackHeight, rowGap: ROW_STRIDE - ROW_HEIGHT }}
            >
              {visibleLans.map((port) => (
                <LanNodeRow
                  key={port.ifaceName}
                  port={port}
                  smoothed={smoothed.lanByIface}
                  onSelect={() => onSelectLan(port.ifaceName)}
                />
              ))}
            </div>

            {/* Left SVG Connector: LAN -> Core */}
            <div className="relative min-w-[40px] flex-1" style={{ height: trackHeight }} aria-hidden="true">
              <svg
                className="block size-full overflow-visible"
                viewBox={`0 0 120 ${trackHeight}`}
                preserveAspectRatio="none"
              >
                {visibleLans.map((port, idx) => {
                  const y = lanCenters[idx]!;
                  const path = `M 0 ${y} C 56 ${y}, 64 ${coreY}, 120 ${coreY}`;
                  const style = smoothed.lanByIface.get(port.ifaceName)?.flowStyle;
                  return (
                    <g key={port.ifaceName}>
                      <path
                        d={path}
                        fill="none"
                        stroke="var(--vista-hairline)"
                        strokeWidth={style?.animated ? 1.5 : 1}
                        vectorEffect="non-scaling-stroke"
                      />
                      {style?.animated ? (
                        <path
                          d={path}
                          fill="none"
                          stroke="var(--vista-upload)"
                          strokeWidth={style.strokeWidth}
                          strokeDasharray="2 8"
                          strokeLinecap="round"
                          vectorEffect="non-scaling-stroke"
                          className="vista-flow-line"
                          style={{ "--vista-flow-duration": `${style.durationSec}s` } as CSSProperties}
                        />
                      ) : null}
                    </g>
                  );
                })}
              </svg>
              {visibleLans.map((port, idx) => {
                const active = Boolean(smoothed.lanByIface.get(port.ifaceName)?.flowStyle.animated);
                return (
                  <span
                    key={`lan-dot-${port.ifaceName}`}
                    className={cn(
                      "pointer-events-none absolute -left-[3px] size-1.5 -translate-y-1/2 rounded-full",
                      active ? "bg-upload" : "bg-hairline",
                    )}
                    style={{ top: lanCenters[idx] }}
                  />
                );
              })}
              <span
                className={cn(
                  "pointer-events-none absolute -right-[3px] size-1.5 -translate-y-1/2 rounded-full",
                  visibleLans.some((port) => smoothed.lanByIface.get(port.ifaceName)?.flowStyle.animated)
                    ? "bg-upload"
                    : "bg-hairline",
                )}
                style={{ top: coreY }}
              />
            </div>

            {/* Column 2 (Center): Router Core Node */}
            <RouterCoreCard
              data={data}
              smoothed={smoothed}
              resetKey={resetKey}
              wanActiveCount={wanActiveCount}
              wanTotalCount={wanTotalCount}
              lanCount={lanCount}
              className="w-[260px] shrink-0 @min-[82rem]/workspace:w-[300px]"
            />

            {/* Right SVG Connector: Core -> WAN */}
            <div className="relative min-w-[40px] flex-1" style={{ height: trackHeight }} aria-hidden="true">
              <svg
                className="block size-full overflow-visible"
                viewBox={`0 0 120 ${trackHeight}`}
                preserveAspectRatio="none"
              >
                {visibleWans.length > 0 ? (
                  visibleWans.map((link, idx) => {
                    const y = wanCenters[idx]!;
                    const path = `M 0 ${coreY} C 56 ${coreY}, 64 ${y}, 120 ${y}`;
                    const isOffline = link.state === "offline";
                    const style = smoothed.wanById.get(link.id)?.flowStyle;
                    if (isOffline) {
                      return (
                        <path
                          key={link.id}
                          d={path}
                          fill="none"
                          stroke="var(--vista-hairline)"
                          strokeWidth={1}
                          strokeDasharray="4 4"
                          vectorEffect="non-scaling-stroke"
                        />
                      );
                    }
                    const strokeColor = link.state === "degraded" ? "var(--vista-warn)" : "var(--vista-download)";
                    return (
                      <g key={link.id}>
                        <path
                          d={path}
                          fill="none"
                          stroke="var(--vista-hairline)"
                          strokeWidth={style?.animated ? 1.5 : 1}
                          vectorEffect="non-scaling-stroke"
                        />
                        {style?.animated ? (
                          <path
                            d={path}
                            fill="none"
                            stroke={strokeColor}
                            strokeWidth={style.strokeWidth}
                            strokeDasharray="2 8"
                            strokeLinecap="round"
                            vectorEffect="non-scaling-stroke"
                            className="vista-flow-line"
                            style={{ "--vista-flow-duration": `${style.durationSec}s` } as CSSProperties}
                          />
                        ) : null}
                      </g>
                    );
                  })
                ) : (
                  <path
                    d={`M 0 ${coreY} L 120 ${coreY}`}
                    fill="none"
                    stroke="var(--vista-hairline)"
                    strokeWidth={1}
                    strokeDasharray="4 4"
                    vectorEffect="non-scaling-stroke"
                  />
                )}
              </svg>
              <span
                className={cn(
                  "pointer-events-none absolute -left-[3px] size-1.5 -translate-y-1/2 rounded-full",
                  visibleWans.some((link) => link.state !== "offline" && smoothed.wanById.get(link.id)?.flowStyle.animated)
                    ? visibleWans.every((link) => link.state === "degraded" || link.state === "offline")
                      ? "bg-warn"
                      : "bg-download"
                    : "bg-hairline",
                )}
                style={{ top: coreY }}
              />
              {visibleWans.map((link, idx) => (
                <span
                  key={`wan-dot-${link.id}`}
                  className={cn(
                    "pointer-events-none absolute -right-[3px] size-1.5 -translate-y-1/2 rounded-full",
                    link.state === "offline"
                      ? "bg-hairline"
                      : link.state === "degraded"
                        ? "bg-warn"
                        : "bg-download",
                  )}
                  style={{ top: wanCenters[idx] }}
                />
              ))}
            </div>

            {/* Column 3 (Right): Active WAN links (Egress) */}
            <div
              className="flex w-[260px] shrink-0 flex-col justify-center @min-[82rem]/workspace:w-[296px]"
              style={{ height: trackHeight, rowGap: ROW_STRIDE - ROW_HEIGHT }}
            >
              {visibleWans.length > 0 ? (
                visibleWans.map((link) => (
                  <WanNodeRow
                    key={link.id}
                    link={link}
                    smoothed={smoothed.wanById}
                    onSelect={() => onSelectWan(link)}
                  />
                ))
              ) : (
                <button
                  type="button"
                  onClick={onConfigureNetwork}
                  className="flex h-[52px] w-full cursor-pointer items-center justify-center gap-2 rounded-[8px] border border-dashed border-hairline bg-surface-subtle px-3 text-xs font-medium text-muted transition-colors hover:text-ink"
                >
                  <Plus className="size-3.5 shrink-0" aria-hidden="true" />
                  <span>{t("overview.configureNetwork")}</span>
                </button>
              )}
            </div>
          </div>

          {unassignedCount > 0 ? (
            <div className="mt-2 flex justify-start">
              <span className="text-xs text-hint">{t("overview.topology.unassigned", { count: unassignedCount })}</span>
            </div>
          ) : null}
        </div>
      </div>
      ) : (
      <div className="space-y-2.5 md:space-y-3">
        <RouterCoreCard
          data={data}
          smoothed={smoothed}
          resetKey={resetKey}
          wanActiveCount={wanActiveCount}
          wanTotalCount={wanTotalCount}
          lanCount={lanCount}
          className="w-full"
        />

        <div className="ml-2 grid gap-2.5 border-l border-hairline pl-3 md:ml-0 md:grid-cols-2 md:gap-3 md:border-l-0 md:pl-0">
          <div className="min-w-0 space-y-2">
            <p className="text-xs font-medium text-hint">
              <GuideHoverCard topic="lan" facts={lanGuideFacts}>
                {t("overview.topology.lanColumn")}
              </GuideHoverCard>
            </p>
            {visibleLans.map((port) => (
              <LanNodeRow
                key={port.ifaceName}
                port={port}
                smoothed={smoothed.lanByIface}
                onSelect={() => onSelectLan(port.ifaceName)}
              />
            ))}
            {unassignedCount > 0 ? (
              <span className="text-xs text-hint">{t("overview.topology.unassigned", { count: unassignedCount })}</span>
            ) : null}
          </div>

          <div className="min-w-0 space-y-2">
            <p className="text-xs font-medium text-hint">
              <GuideHoverCard topic="wan" facts={wanGuideFacts}>
                {t("overview.topology.wanColumn")}
              </GuideHoverCard>
            </p>
            {visibleWans.length > 0 ? (
              visibleWans.map((link) => (
                <WanNodeRow
                  key={link.id}
                  link={link}
                  smoothed={smoothed.wanById}
                  onSelect={() => onSelectWan(link)}
                />
              ))
            ) : (
              <button
                type="button"
                onClick={onConfigureNetwork}
                className="flex h-[52px] w-full cursor-pointer items-center justify-center gap-2 rounded-[8px] border border-dashed border-hairline bg-surface-subtle px-3 text-xs font-medium text-muted"
              >
                <Plus className="size-3.5 shrink-0" aria-hidden="true" />
                <span>{t("overview.configureNetwork")}</span>
              </button>
            )}
          </div>
        </div>
      </div>
      )}
      {hiddenCount > 0 ? (
        <div className="mx-auto mt-2.5 flex max-w-[1460px] justify-end border-t border-hairline pt-2 sm:mt-3">
          <Link
            to="/network/topology"
            data-slot="topology-overflow-link"
            className="inline-flex flex-wrap items-center gap-x-1.5 gap-y-0.5 rounded-control text-xs font-medium text-accent outline-accent hover:underline focus-visible:outline-2"
          >
            <span className="text-muted">{t("overview.topology.moreInterfaces", { count: hiddenCount })}</span>
            <ArrowRight className="size-3 shrink-0" aria-hidden="true" />
            <span>{t("overview.topology.openTopology")}</span>
          </Link>
        </div>
      ) : null}
    </section>
  );
}
