import type { CSSProperties } from "react";
import { ArrowDown, ArrowUp, Network, Plus, Unplug } from "lucide-react";
import { useTranslation } from "react-i18next";
import { LinkArtwork } from "@/components/icons/LinkArtwork";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { Tooltip } from "@/components/ui/tooltip";
import type { OverviewSnapshot, WanLinkSummary } from "@/lib/domain/overview";
import {
  formatBitRateWithUnit,
  type SmoothedOverviewView,
} from "@/lib/domain/overview-smoothing";
import { useMediaQuery } from "@/lib/hooks/useMediaQuery";
import { cn, formatBitRateInline, formatCompactBitRate, formatLatency, formatNumber } from "@/lib/utils";
import { useInterpolatedValue, usePageHidden } from "./useOverviewMotion";

const ROW_HEIGHT = 52;
const ROW_GAP = 12;
const ROW_STRIDE = ROW_HEIGHT + ROW_GAP;

interface TopologyStripProps {
  data: OverviewSnapshot;
  smoothed: SmoothedOverviewView;
  resetKey: string | null;
  onSelectWan: (link: WanLinkSummary) => void;
  onOpenDevices: () => void;
  onConfigureNetwork: () => void;
}

function sortVisibleWans(links: readonly WanLinkSummary[]): WanLinkSummary[] {
  const configured = links.filter((link) => link.state !== "unconfigured");
  const rank = (link: WanLinkSummary) => {
    if (link.state === "offline") return 3;
    if (link.role === "primary" || link.defaultRoute) return 0;
    if (link.role === "backup") return 1;
    return 2;
  };
  return [...configured].sort((a, b) => rank(a) - rank(b));
}

function wanRoleKey(link: WanLinkSummary): string {
  if (link.role === "primary") return "status.primary";
  if (link.role === "backup") return "status.backup";
  if (link.defaultRoute) return "overview.topology.defaultRoute";
  return "status.secondary";
}

function InlineCompactRate({ bps, className }: { bps: number | null; className?: string }) {
  const { value, unit } = formatCompactBitRate(bps);
  return (
    <span className={cn("inline-flex items-baseline whitespace-nowrap tabular-nums", className)}>
      <span className="font-medium text-ink">{value}</span>
      {unit ? <span className="ml-0.5 text-[0.6875rem] text-hint">{unit}</span> : null}
    </span>
  );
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
  const isHealthy = link.state === "online" || link.state === "running";
  const dlBps = rate?.smoothedDownloadBps ?? link.downloadBps;
  const ulBps = rate?.smoothedUploadBps ?? link.uploadBps;

  const tooltipLines = [
    `${link.name} (${link.ifaceName})`,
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
        aria-label={t("overview.wanDrawer.open", { name: link.name })}
        className={cn(
          "flex h-[52px] w-full cursor-pointer items-center gap-2.5 rounded-[10px] px-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/35",
          isOffline
            ? "border border-danger/25 bg-danger-soft opacity-55 hover:opacity-75"
            : isDegraded
              ? "border border-warn/25 bg-warn-soft hover:bg-warn-soft/80"
              : "bg-surface-subtle hover:bg-hairline/45",
        )}
      >
        <span className="flex size-7 shrink-0 items-center justify-center rounded-[8px] bg-surface">
          {isOffline ? (
            <Unplug className="size-3.5 text-danger" strokeWidth={1.75} aria-hidden="true" />
          ) : (
            <LinkArtwork media={link.media} className="size-4" />
          )}
        </span>

        <span className="min-w-0 flex-1 space-y-0.5">
          <span className="flex items-center justify-between gap-1.5">
            <span className="flex min-w-0 items-center gap-1.5">
              <span className="truncate text-[0.8125rem] leading-tight font-semibold text-ink">
                {link.name}
              </span>
              <span className="shrink-0 rounded-[5px] bg-surface px-1.5 py-0.5 text-[0.6875rem] leading-none text-muted">
                {t(wanRoleKey(link))}
              </span>
            </span>
            <span
              aria-hidden="true"
              className={cn(
                "size-2 shrink-0 rounded-full",
                isOffline
                  ? "bg-danger vista-status-pulse"
                  : isDegraded
                    ? "bg-warn vista-status-pulse"
                    : isHealthy
                      ? "bg-healthy"
                      : "bg-hint",
              )}
            />
          </span>

          <span className="flex items-center gap-2 text-xs leading-tight text-muted tabular-nums">
            {isOffline ? (
              <span className="truncate text-danger">{t("overview.topology.disconnected")}</span>
            ) : (
              <>
                <span className="inline-flex items-center gap-0.5">
                  <ArrowDown className="size-3 shrink-0 text-download" strokeWidth={2} aria-hidden="true" />
                  <InlineCompactRate bps={dlBps} />
                </span>
                <span className="inline-flex items-center gap-0.5">
                  <ArrowUp className="size-3 shrink-0 text-upload" strokeWidth={2} aria-hidden="true" />
                  <InlineCompactRate bps={ulBps} />
                </span>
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
  onOpenDevices,
}: {
  port: OverviewSnapshot["lan"]["ports"][number];
  smoothed: SmoothedOverviewView["lanByIface"];
  onOpenDevices: () => void;
}) {
  const { t } = useTranslation();
  const rate = smoothed.get(port.ifaceName);
  const dlBps = rate?.smoothedDownloadBps ?? port.downloadBps;
  const ulBps = rate?.smoothedUploadBps ?? port.uploadBps;
  const hasRates = dlBps !== null && ulBps !== null;

  const dhcpTag = port.dhcp === "running"
    ? t("overview.lan.dhcp")
    : port.dhcp === "disabled"
      ? t("overview.lan.dhcpState", { state: t("status.disabled") })
      : null;

  const tooltipText = hasRates
    ? `${port.ifaceName} · ${t("overview.lan.counts", { online: port.online, total: port.discovered })} · ${t("overview.topology.instantRate")}: ↓ ${formatBitRateInline(port.downloadBps)} · ↑ ${formatBitRateInline(port.uploadBps)}`
    : `${port.ifaceName} · ${t("overview.lan.counts", { online: port.online, total: port.discovered })}`;

  return (
    <Tooltip content={tooltipText}>
      <button
        type="button"
        onClick={onOpenDevices}
        className="flex h-[52px] w-full cursor-pointer items-center gap-2.5 rounded-[10px] bg-surface-subtle px-2.5 text-left transition-colors hover:bg-hairline/45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/35"
      >
        <span className="flex size-7 shrink-0 items-center justify-center rounded-[8px] bg-surface">
          <Network className="size-4 text-ink" strokeWidth={1.65} aria-hidden="true" />
        </span>

        <span className="min-w-0 flex-1 space-y-0.5">
          <span className="flex items-center justify-between gap-1.5">
            <span className="flex min-w-0 items-center gap-1.5">
              <span className="truncate font-mono text-[0.8125rem] leading-tight font-semibold text-ink">
                {port.ifaceName}
              </span>
              {dhcpTag ? (
                <span className="shrink-0 rounded-[5px] bg-surface px-1.5 py-0.5 text-[0.6875rem] leading-none text-muted">
                  {dhcpTag}
                </span>
              ) : null}
            </span>
            <span className="shrink-0 text-xs leading-tight text-muted tabular-nums">
              {t("overview.topology.onlineCount", { count: port.online })}
            </span>
          </span>

          {hasRates ? (
            <span className="flex items-center gap-2.5 text-xs leading-tight text-muted tabular-nums">
              <span className="inline-flex items-center gap-0.5">
                <ArrowDown className="size-3 shrink-0 text-download" strokeWidth={2} aria-hidden="true" />
                <InlineCompactRate bps={dlBps} />
              </span>
              <span className="inline-flex items-center gap-0.5">
                <ArrowUp className="size-3 shrink-0 text-upload" strokeWidth={2} aria-hidden="true" />
                <InlineCompactRate bps={ulBps} />
              </span>
            </span>
          ) : null}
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
        "flex min-h-[116px] flex-col justify-between rounded-[14px] border border-hairline bg-surface px-4 py-3 tabular-nums shadow-card",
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
            <div className="mt-1 flex items-baseline">
              <strong className="text-[1.75rem] leading-none font-semibold tracking-[-0.025em] text-ink @min-[82rem]/workspace:text-[2rem]">
                {dlDisplay.value}
              </strong>
              {dlDisplay.unit ? (
                <span className="ml-1 text-[0.8125rem] font-medium text-hint">
                  {dlDisplay.unit}
                </span>
              ) : null}
            </div>
          </div>

          <div className="min-w-0 border-l border-hairline pl-3">
            <div className="flex items-center gap-1 text-[0.6875rem] font-medium text-muted">
              <ArrowUp className="size-3 shrink-0 text-upload" strokeWidth={2.2} aria-hidden="true" />
              <span>{t("overview.upload")}</span>
            </div>
            <div className="mt-1 flex items-baseline">
              <strong className="text-[1.75rem] leading-none font-semibold tracking-[-0.025em] text-ink @min-[82rem]/workspace:text-[2rem]">
                {ulDisplay.value}
              </strong>
              {ulDisplay.unit ? (
                <span className="ml-1 text-[0.8125rem] font-medium text-hint">
                  {ulDisplay.unit}
                </span>
              ) : null}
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
  onOpenDevices,
  onConfigureNetwork,
}: TopologyStripProps) {
  const { t } = useTranslation();
  const pageHidden = usePageHidden();
  const isWide = useMediaQuery("(min-width: 68.75rem)");

  const visibleWans = sortVisibleWans(data.wanLinks);
  const visibleLans = data.lan.ports.filter((port) => Boolean(port.ifaceName));
  const unassignedCount = data.lan.unassignedCount ?? 0;

  const wanActiveCount = visibleWans.filter((link) => link.state !== "offline").length;
  const wanTotalCount = visibleWans.length;
  const lanCount = visibleLans.length;

  const wanRows = Math.max(1, visibleWans.length);
  const lanRows = Math.max(1, visibleLans.length);
  const maxRows = Math.max(2, wanRows, lanRows);
  const trackHeight = maxRows * ROW_HEIGHT + (maxRows - 1) * ROW_GAP;
  const coreY = trackHeight / 2;

  const wanBlockH = wanRows * ROW_HEIGHT + (wanRows - 1) * ROW_GAP;
  const wanStartY = (trackHeight - wanBlockH) / 2;
  const wanCenters = visibleWans.map((_, i) => wanStartY + i * ROW_STRIDE + ROW_HEIGHT / 2);

  const lanBlockH = lanRows * ROW_HEIGHT + (lanRows - 1) * ROW_GAP;
  const lanStartY = (trackHeight - lanBlockH) / 2;
  const lanCenters = visibleLans.map((_, i) => lanStartY + i * ROW_STRIDE + ROW_HEIGHT / 2);

  return (
    <section
      data-slot="topology-strip"
      data-motion-paused={pageHidden ? "true" : undefined}
      className="rounded-card border border-hairline bg-surface px-4 py-3.5 shadow-card sm:px-5 lg:px-6 lg:py-4"
    >
      {/* Single-mounted responsive topology strip so RouterCoreCard never runs duplicate rAF loops */}
      {isWide ? (
      <div>
        <div className="mx-auto w-full max-w-[1460px]">
          <div className="mb-2 flex items-center justify-between text-xs text-hint">
            <span className="w-[240px] shrink-0 @min-[82rem]/workspace:w-[280px]">
              <GuideHoverCard
                topic="wan"
                facts={[
                  { label: t("overview.topology.wanColumn"), value: `${wanActiveCount}/${wanTotalCount}` },
                ]}
              >
                {t("overview.topology.wanColumn")}
              </GuideHoverCard>
            </span>
            <span className="w-[260px] shrink-0 text-right @min-[82rem]/workspace:w-[300px]">
              <GuideHoverCard
                topic="lan"
                facts={[
                  { label: t("overview.lan.ports"), value: lanCount },
                  { label: t("overview.lan.active"), value: data.lan.online },
                  { label: t("overview.lan.discovered"), value: data.lan.discovered },
                  { label: t("overview.lan.boundLabel"), value: data.lan.bound },
                ]}
              >
                {t("overview.topology.lanColumn")}
              </GuideHoverCard>
            </span>
          </div>

          <div className="flex items-center" style={{ height: trackHeight }}>
            {/* Column 1: Active WAN links */}
            <div
              className="flex w-[240px] shrink-0 flex-col justify-center gap-3 @min-[82rem]/workspace:w-[280px]"
              style={{ height: trackHeight }}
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
                  className="flex h-[52px] w-full cursor-pointer items-center justify-center gap-2 rounded-[10px] border border-dashed border-hairline bg-surface-subtle px-3 text-xs font-medium text-muted transition-colors hover:text-ink"
                >
                  <Plus className="size-3.5 shrink-0" aria-hidden="true" />
                  <span>{t("overview.configureNetwork")}</span>
                </button>
              )}
            </div>

            {/* Left SVG Connector: WAN -> Core */}
            <div className="relative min-w-[40px] flex-1" style={{ height: trackHeight }} aria-hidden="true">
              <svg
                className="block size-full overflow-visible"
                viewBox={`0 0 120 ${trackHeight}`}
                preserveAspectRatio="none"
              >
                {visibleWans.length > 0 ? (
                  visibleWans.map((link, idx) => {
                    const y = wanCenters[idx]!;
                    const path = `M 0 ${y} C 56 ${y}, 64 ${coreY}, 120 ${coreY}`;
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
                          strokeWidth={1.5}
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
              {visibleWans.map((link, idx) => (
                <span
                  key={`wan-dot-${link.id}`}
                  className={cn(
                    "pointer-events-none absolute -left-[3px] size-1.5 -translate-y-1/2 rounded-full",
                    link.state === "offline"
                      ? "bg-hairline"
                      : link.state === "degraded"
                        ? "bg-warn"
                        : "bg-download",
                  )}
                  style={{ top: wanCenters[idx] }}
                />
              ))}
              <span
                className={cn(
                  "pointer-events-none absolute -right-[3px] size-1.5 -translate-y-1/2 rounded-full",
                  visibleWans.some((link) => link.state !== "offline" && smoothed.wanById.get(link.id)?.flowStyle.animated)
                    ? visibleWans.every((link) => link.state === "degraded" || link.state === "offline")
                      ? "bg-warn"
                      : "bg-download"
                    : "bg-hairline",
                )}
                style={{ top: coreY }}
              />
            </div>

            {/* Column 2: Router Core Node */}
            <RouterCoreCard
              data={data}
              smoothed={smoothed}
              resetKey={resetKey}
              wanActiveCount={wanActiveCount}
              wanTotalCount={wanTotalCount}
              lanCount={lanCount}
              className="w-[260px] shrink-0 @min-[82rem]/workspace:w-[300px]"
            />

            {/* Right SVG Connector: Core -> LAN */}
            <div className="relative min-w-[40px] flex-1" style={{ height: trackHeight }} aria-hidden="true">
              <svg
                className="block size-full overflow-visible"
                viewBox={`0 0 120 ${trackHeight}`}
                preserveAspectRatio="none"
              >
                {visibleLans.map((port, idx) => {
                  const y = lanCenters[idx]!;
                  const path = `M 0 ${coreY} C 56 ${coreY}, 64 ${y}, 120 ${y}`;
                  const style = smoothed.lanByIface.get(port.ifaceName)?.flowStyle;
                  return (
                    <g key={port.ifaceName}>
                      <path
                        d={path}
                        fill="none"
                        stroke="var(--vista-hairline)"
                        strokeWidth={1.5}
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
              <span
                className={cn(
                  "pointer-events-none absolute -left-[3px] size-1.5 -translate-y-1/2 rounded-full",
                  visibleLans.some((port) => smoothed.lanByIface.get(port.ifaceName)?.flowStyle.animated)
                    ? "bg-upload"
                    : "bg-hairline",
                )}
                style={{ top: coreY }}
              />
              {visibleLans.map((port, idx) => {
                const active = Boolean(smoothed.lanByIface.get(port.ifaceName)?.flowStyle.animated);
                return (
                  <span
                    key={`lan-dot-${port.ifaceName}`}
                    className={cn(
                      "pointer-events-none absolute -right-[3px] size-1.5 -translate-y-1/2 rounded-full",
                      active ? "bg-upload" : "bg-hairline",
                    )}
                    style={{ top: lanCenters[idx] }}
                  />
                );
              })}
            </div>

            {/* Column 3: LAN Ports */}
            <div
              className="flex w-[260px] shrink-0 flex-col justify-center gap-3 @min-[82rem]/workspace:w-[300px]"
              style={{ height: trackHeight }}
            >
              {visibleLans.map((port) => (
                <LanNodeRow
                  key={port.ifaceName}
                  port={port}
                  smoothed={smoothed.lanByIface}
                  onOpenDevices={onOpenDevices}
                />
              ))}
            </div>
          </div>

          {unassignedCount > 0 ? (
            <div className="mt-2 flex justify-end">
              <button
                type="button"
                onClick={onOpenDevices}
                className="cursor-pointer text-xs text-hint transition-colors hover:text-ink"
              >
                {t("overview.topology.unassigned", { count: unassignedCount })}
              </button>
            </div>
          ) : null}
        </div>
      </div>
      ) : (
      <div className="space-y-3">
        <RouterCoreCard
          data={data}
          smoothed={smoothed}
          resetKey={resetKey}
          wanActiveCount={wanActiveCount}
          wanTotalCount={wanTotalCount}
          lanCount={lanCount}
          className="w-full"
        />

        <div className="ml-2 space-y-3 border-l border-hairline pl-3">
          <div className="space-y-2">
            <p className="text-xs font-medium text-hint">{t("overview.topology.wanColumn")}</p>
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
                className="flex h-[52px] w-full cursor-pointer items-center justify-center gap-2 rounded-[10px] border border-dashed border-hairline bg-surface-subtle px-3 text-xs font-medium text-muted"
              >
                <Plus className="size-3.5 shrink-0" aria-hidden="true" />
                <span>{t("overview.configureNetwork")}</span>
              </button>
            )}
          </div>

          <div className="space-y-2">
            <p className="text-xs font-medium text-hint">{t("overview.topology.lanColumn")}</p>
            {visibleLans.map((port) => (
              <LanNodeRow
                key={port.ifaceName}
                port={port}
                smoothed={smoothed.lanByIface}
                onOpenDevices={onOpenDevices}
              />
            ))}
            {unassignedCount > 0 ? (
              <button
                type="button"
                onClick={onOpenDevices}
                className="cursor-pointer px-1 text-xs text-hint transition-colors hover:text-ink"
              >
                {t("overview.topology.unassigned", { count: unassignedCount })}
              </button>
            ) : null}
          </div>
        </div>
      </div>
      )}
    </section>
  );
}
