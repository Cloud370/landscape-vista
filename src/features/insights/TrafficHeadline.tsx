import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { MetricValue } from "@/components/ui/metric-value";
import { StatusDot } from "@/components/ui/status-dot";
import { useInterpolatedValue } from "@/features/overview/useOverviewMotion";
import { formatBitRate, formatCompactBytes, formatNumber } from "@/lib/utils";

interface TrafficHeadlineProps {
  isLiveMode: boolean;
  livePaused: boolean;
  isSwitchingWindow: boolean;
  pageTitle: string;
  totalDownload: number | null;
  totalUpload: number | null;
  totalConnectCount: number | null;
  resetKey: string | null;
}

/**
 * Isolated leaf owning requestAnimationFrame interpolation so live KPI transitions
 * never re-render the Watershed SVG or Attribution Table on animation frames.
 */
export function TrafficHeadline({
  isLiveMode,
  livePaused,
  isSwitchingWindow,
  pageTitle,
  totalDownload,
  totalUpload,
  totalConnectCount,
  resetKey,
}: TrafficHeadlineProps) {
  const { t } = useTranslation();
  const interpolatedLiveDl = useInterpolatedValue(isLiveMode ? totalDownload : null, 500, resetKey);
  const interpolatedLiveUl = useInterpolatedValue(isLiveMode ? totalUpload : null, 500, resetKey);

  const dlFormatted = isLiveMode
    ? formatBitRate(interpolatedLiveDl ?? totalDownload)
    : formatCompactBytes(totalDownload);
  const ulFormatted = isLiveMode
    ? formatBitRate(interpolatedLiveUl ?? totalUpload)
    : formatCompactBytes(totalUpload);

  const guideFacts = [
    { label: t("overview.download"), value: `${dlFormatted.value}${dlFormatted.unit ? ` ${dlFormatted.unit}` : ""}` },
    { label: t("overview.upload"), value: `${ulFormatted.value}${ulFormatted.unit ? ` ${ulFormatted.unit}` : ""}` },
    ...(!isLiveMode && totalConnectCount !== null
      ? [{ label: t("insights.traffic.table.colConnections"), value: formatNumber(totalConnectCount) }]
      : []),
  ];

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-5 gap-y-2">
      <div className="flex items-center gap-2">
        {isLiveMode ? <StatusDot tone={livePaused ? "hint" : "healthy"} size="md" /> : null}
        <h2 className="text-sm font-semibold text-ink">
          <GuideHoverCard topic="trafficAttribution" facts={guideFacts}>
            {pageTitle}
          </GuideHoverCard>
        </h2>
        {isLiveMode && livePaused ? (
          <Badge variant="neutral">{t("insights.traffic.pausedBadge")}</Badge>
        ) : null}
        {!isLiveMode && isSwitchingWindow ? (
          <Badge variant="neutral">{t("insights.traffic.switchingWindow")}</Badge>
        ) : null}
      </div>

      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1.5 tabular-nums">
        <div className="flex items-baseline gap-1.5">
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted">
            <StatusDot tone="download" size="md" />
            {t("overview.download")}
          </span>
          <MetricValue value={dlFormatted.value} unit={dlFormatted.unit} size="xl" weight="semibold" />
        </div>

        <span aria-hidden="true" className="hidden h-4 w-px self-center bg-hairline sm:block" />

        <div className="flex items-baseline gap-1.5">
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted">
            <StatusDot tone="upload" size="md" />
            {t("overview.upload")}
          </span>
          <MetricValue value={ulFormatted.value} unit={ulFormatted.unit} size="xl" weight="semibold" />
        </div>

        {!isLiveMode && totalConnectCount !== null ? (
          <>
            <span aria-hidden="true" className="hidden h-4 w-px self-center bg-hairline sm:block" />
            <span className="text-xs text-muted">
              {t("insights.traffic.connectionsCount", {
                count: formatNumber(totalConnectCount),
              })}
            </span>
          </>
        ) : null}
      </div>
    </div>
  );
}
