import { useMemo, useState } from "react";
import { Radio } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Card } from "@/components/ui/card";
import { SegmentedControl, type SegmentedOption } from "@/components/ui/segmented-control";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { selectTrafficView, summarizeTrafficStats, type OverviewSnapshot, type TimeRangeKey, type TopDeviceSummary } from "@/lib/domain/overview";
import { cn, formatBitRateInline, formatLatency } from "@/lib/utils";
import { ThroughputPlot, LatencyPlot } from "./TrafficPlots";
import { TrafficSummary } from "./TrafficSummary";
import { WanSelector } from "./WanSelector";

export function TrafficChartCard({ data, onSelectDevice }: {
  data: OverviewSnapshot;
  onSelectDevice: (device: TopDeviceSummary) => void;
}) {
  const { t } = useTranslation();
  const [timeRange, setTimeRange] = useState<TimeRangeKey>("15m");
  const [wanFilter, setWanFilter] = useState<string>("all");
  const rangeOptions: readonly SegmentedOption<TimeRangeKey>[] = useMemo(
    () => [
      { value: "15m", label: t("overview.ranges.15m") },
      { value: "1h", label: t("overview.ranges.1h") },
      { value: "24h", label: t("overview.ranges.24h") },
    ],
    [t],
  );
  const capture = data.capture;
  const trafficView = selectTrafficView(data, timeRange, wanFilter);
  const trafficStats = summarizeTrafficStats(trafficView.series);
  const activeWanLink =
    trafficView.activeWanId !== "all"
      ? (data.wanLinks.find((link) => link.id === trafficView.activeWanId) ?? null)
      : null;

  const primaryWan = data.wanLinks.find((link) => link.role === "primary");
  const activeDevices = data.topDevices.filter((device) => device.online);
  const latencyLink = activeWanLink ?? primaryWan;
  const probeOff = latencyLink?.probeEnabled === false;
  const latencyHot =
    (trafficView.latencyMs !== null && trafficView.latencyMs >= 100) ||
    activeWanLink?.state === "degraded";
  const latencyLabel = t(activeWanLink ? "overview.wanLatency" : "overview.latency");
  const latencyOffline = latencyLink?.state === "offline";

  return (
    <Card padding="md" className="@container/traffic flex min-w-0 flex-col @min-[65rem]/workspace:col-span-2">
      <div className={cn("flex items-center justify-between gap-x-3 gap-y-2", !capture && "flex-wrap")}>
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1">
          <h2 className="text-sm font-semibold text-ink">
            <GuideHoverCard topic="traffic" tip={capture ? t("overview.capture.scope") : undefined} facts={[
              { label: t("overview.download"), value: formatBitRateInline(trafficView.downloadBps) },
              { label: t("overview.upload"), value: formatBitRateInline(trafficView.uploadBps) },
            ]}>{t(capture ? "overview.capture.traffic" : "overview.liveTraffic")}</GuideHoverCard>
          </h2>
          {capture ? (
            <span className="text-xs text-muted tabular-nums">
              {t("overview.capture.period", { minutes: capture.minutes })}
            </span>
          ) : null}
          <span className={cn("text-xs text-muted tabular-nums", capture && "basis-full @min-[31rem]/traffic:basis-auto")}>
            {t("overview.peakDownload", { rate: formatBitRateInline(trafficStats.peakDownloadMbps === null ? null : trafficStats.peakDownloadMbps * 1_000_000) })}
          </span>
        </div>
        <div className={cn("flex min-w-0 items-center gap-2", capture ? "max-w-[45%] shrink-0" : "max-w-full")}>
          <WanSelector links={data.wanLinks} selected={activeWanLink} onSelect={setWanFilter} />
          {!("sample" in data.seriesByRange) ? <SegmentedControl
            options={rangeOptions}
            value={timeRange}
            onChange={setTimeRange}
            ariaLabel={t("overview.filterRange")}
          /> : null}
        </div>
      </div>

      <TrafficSummary
        downloadBps={trafficView.downloadBps}
        uploadBps={trafficView.uploadBps}
        devices={activeWanLink || data.isStale ? [] : activeDevices}
        separateSample={!!capture}
        onSelect={onSelectDevice}
      />
      <ThroughputPlot series={trafficView.series} capture={!!capture} />
      <div className="mt-2 border-t border-hairline pt-3 md:short:pt-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="flex min-w-24 flex-1 items-center gap-2 text-[0.8125rem] font-semibold whitespace-nowrap text-ink">
            <GuideHoverCard topic="latency" facts={[
              ...(activeWanLink ? [{ label: t("overview.linkName"), value: activeWanLink.name }] : []),
              { label: t("overview.wanDrawer.iface"), value: latencyLink?.session.physicalIface ?? "--" },
              { label: t("overview.probeLabel"), value: probeOff ? t("status.disabled") : formatLatency(trafficView.latencyMs) },
            ]}>{latencyLabel}</GuideHoverCard>
            {activeWanLink ? <span className="truncate text-xs font-normal text-muted">{activeWanLink.name}</span> : null}
          </span>
          <div className="flex items-center gap-3 text-xs tabular-nums">
            {trafficStats.minLatencyMs !== null && trafficStats.maxLatencyMs !== null ? (
              <span className="text-muted">
                {t("overview.latencyRange", {
                  min: trafficStats.minLatencyMs,
                  max: trafficStats.maxLatencyMs,
                })}
              </span>
            ) : null}
            <span
              className={cn(
                "font-mono text-[0.8125rem] font-semibold",
                latencyOffline ? "text-danger" : latencyHot ? "text-warn" : "text-ink",
              )}
            >
              {probeOff ? t("overview.probeOff") : latencyOffline && trafficView.latencyMs === null ? t("overview.noReply") : formatLatency(trafficView.latencyMs)}
            </span>
          </div>
        </div>
        {probeOff ? (
          <p className="mt-2 flex items-center gap-2 text-xs leading-relaxed text-muted">
            <Radio className="size-3.5 shrink-0" />{t("overview.noLatency")}
          </p>
        ) : <LatencyPlot series={trafficView.series} latencyLabel={latencyLabel} />}
      </div>
    </Card>
  );
}
