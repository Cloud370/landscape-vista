import { useMemo } from "react";
import { ChevronRight } from "lucide-react";
import { useNavigate } from "react-router";
import { useTranslation } from "react-i18next";
import { DeviceArtwork } from "@/components/icons/DeviceArtwork";
import { Button } from "@/components/ui/button";
import { IconTile } from "@/components/ui/icon-tile";
import { TrafficPair } from "@/components/ui/metric-value";
import { Sparkline } from "@/components/ui/sparkline";
import { Tooltip } from "@/components/ui/tooltip";
import { FLOW_COLOR_CSS } from "@/lib/domain/flow-identity";
import type { OverviewSnapshot, TopDeviceSummary } from "@/lib/domain/overview";
import {
  flowStableKey,
  type SmoothedFlowItem,
  type SmoothedTopDevice,
} from "@/lib/domain/overview-smoothing";
import { isIpv4Address, stripLanSuffix } from "@/lib/domain/watershed";
import { cn, formatBitRateInline, formatNumber } from "@/lib/utils";
import { buildFlowColorMap, formatFlowLabel } from "./useOverviewMotion";

interface TopDevicesCardProps {
  data: OverviewSnapshot;
  items: readonly SmoothedTopDevice[];
  idleDeviceCount: number;
  flows: readonly SmoothedFlowItem[];
  onSelectDevice: (device: TopDeviceSummary) => void;
  className?: string;
}

export function TopDevicesCard({
  data,
  items,
  idleDeviceCount,
  flows,
  onSelectDevice,
  className,
}: TopDevicesCardProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();

  const colorByKey = useMemo(
    () => buildFlowColorMap(flows.map((item) => item.route)),
    [flows],
  );

  const metricsUnavailable =
    data.kpis.tcpConnections === null
    && data.lan.ports.every((port) => port.downloadBps === null);

  return (
    <section
      className={cn(
        "flex min-w-0 flex-col gap-2.5 rounded-card border border-hairline bg-surface p-3.5 shadow-card tabular-nums",
        className,
      )}
    >
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-[0.875rem] font-semibold text-ink">{t("overview.topDevices")}</h2>
        <span className="text-xs text-hint">
          {t("overview.lan.counts", { online: data.lan.online, total: data.lan.discovered })}
        </span>
      </div>

      {items.length === 0 ? (
        <p className="flex-1 py-6 text-xs text-muted">
          {t(metricsUnavailable ? "overview.noMetrics" : "overview.emptyDevices")}
        </p>
      ) : (
        <ul className="flex-1 divide-y divide-hairline">
          {items.map((entry) => {
            const { device } = entry;
            const cleanName = stripLanSuffix(device.name);
            const unnamed = Boolean(device.isUnnamed || isIpv4Address(cleanName));
            const primaryShare = device.routeShares?.[0];
            const hasFlow = Boolean(primaryShare || device.routeLabel);
            const flowLabel = hasFlow
              ? formatFlowLabel(t, {
                flowId: primaryShare?.flowId,
                isDefault: primaryShare?.isDefault,
                isUnattributed: primaryShare?.isUnattributed,
                routeLabel: primaryShare?.routeLabel ?? device.routeLabel,
              })
              : null;
            const flowKey = flowStableKey({
              flowId: primaryShare?.flowId,
              isUnattributed: primaryShare?.isUnattributed,
              routeLabel: primaryShare?.routeLabel ?? device.routeLabel,
            });
            const flowColor = colorByKey.get(flowKey) ?? FLOW_COLOR_CSS.slate;
            const tooltip = `${cleanName} · ↓ ${formatBitRateInline(entry.rawDownloadBps)} · ↑ ${formatBitRateInline(entry.rawUploadBps)}`;

            return (
              <li
                key={device.entryId}
                className="group relative flex items-center gap-2.5 py-2 first:pt-1"
              >
                <Tooltip content={tooltip}>
                  <button
                    type="button"
                    onClick={() => onSelectDevice(device)}
                    className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 rounded-[8px] px-1 -mx-1 py-0.5 text-left transition-colors hover:bg-surface-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/35"
                  >
                    <IconTile size="md" tone="subtle">
                      <DeviceArtwork kind={device.kind} className="size-4" />
                    </IconTile>

                    <span className="min-w-0 flex-1 space-y-0.5">
                      <span className="flex items-center gap-1.5">
                        <span
                          className={cn(
                            "truncate text-[0.8125rem] leading-tight font-medium text-ink",
                            unnamed && "font-mono",
                          )}
                        >
                          {cleanName}
                        </span>
                        {unnamed ? (
                          <span className="shrink-0 rounded-[5px] bg-surface-subtle px-1.5 py-0.5 text-[0.6875rem] leading-none text-hint">
                            {t("overview.unnamedDevice")}
                          </span>
                        ) : null}
                      </span>

                      <span className="flex items-center gap-2 text-xs leading-tight text-muted">
                        {flowLabel ? (
                          <span className="inline-flex max-w-[5.5rem] items-center gap-1 rounded-[5px] bg-surface-subtle px-1.5 py-0.5 text-[0.6875rem] leading-none text-muted">
                            <span
                              aria-hidden="true"
                              className="size-1.5 shrink-0 rounded-full"
                              style={{ backgroundColor: flowColor }}
                            />
                            <span className="truncate">{flowLabel}</span>
                          </span>
                        ) : null}
                        <TrafficPair
                          download={entry.smoothedDownloadBps}
                          upload={entry.smoothedUploadBps}
                        />
                      </span>
                    </span>

                    <Sparkline points={entry.historyBps} variant="mini" tone="accent" size="sm" />
                  </button>
                </Tooltip>

                {unnamed ? (
                  <button
                    type="button"
                    onClick={() => navigate("/devices")}
                    className="pointer-events-none absolute top-1/2 right-0 -translate-y-1/2 cursor-pointer rounded-[6px] border border-accent/25 bg-accent-soft px-2 py-1 text-[0.6875rem] font-medium text-accent opacity-0 shadow-control transition-opacity group-hover:pointer-events-auto group-hover:opacity-100 focus-visible:pointer-events-auto focus-visible:opacity-100"
                  >
                    {t("overview.bindDeviceName")}
                  </button>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}

      <div className="mt-auto flex items-center justify-between gap-2 border-t border-hairline pt-2 text-xs text-hint">
        <span>{t("overview.topDevicesIdle", { count: formatNumber(idleDeviceCount) })}</span>
        <Button variant="ghost" size="xs" onClick={() => navigate("/devices")}>
          {t("overview.viewAllDevices")}
          <ChevronRight className="size-3.5" />
        </Button>
      </div>
    </section>
  );
}
