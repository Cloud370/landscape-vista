import { ArrowDown, ArrowUp } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ChipOverflow } from "@/components/ui/chip-overflow";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { StatusDot } from "@/components/ui/status-dot";
import { Tooltip } from "@/components/ui/tooltip";
import { WorkbenchPopover } from "@/components/ui/workbench-popover";
import { formatCompactBitRate } from "@/lib/utils";
import { cn } from "@/lib/utils";
import type { DeviceRowView } from "./devices-model";
import { computeSubnetPresencePulse, type SubnetSwimlane } from "./devices-stage-model";

export function subnetStatus({ onlineCount, totalCount }: SubnetSwimlane) {
  if (totalCount === 0) return "muted";
  if (onlineCount === 0) return "offline";
  return onlineCount === totalCount ? "healthy" : "degraded";
}

const dotTone = { healthy: "healthy", degraded: "warn", offline: "danger", muted: "hint" } as const;

function SubnetPulse({ pulse }: { pulse: SubnetSwimlane["pulse"] }) {
  const { t } = useTranslation();
  const { counts, observedCounts, slotCount, peakCount } = pulse;
  const bars = Array.from({ length: slotCount }, (_, index) => {
    const total = observedCounts[index] ?? 0;
    const active = counts[index] ?? 0;
    const height = active > 0 ? `${Math.max(19, (active / peakCount) * 100)}%` : "2px";
    const label = t(total > 0 ? "devices.stage.pulseSlotReadout" : "devices.stage.pulseSlotNoSample", {
      slot: index + 1, total: slotCount, active, tracked: total,
    });
    return (
      <Tooltip key={index} content={label}>
        <span data-scan-slot={index + 1} className="group flex h-full min-w-0 items-end px-px">
          <span
            className={cn("w-full rounded-t-sm", active > 0 ? "bg-healthy/65" : total > 0 ? "bg-muted/45" : "bg-hairline", "group-hover:bg-accent")}
            style={{ height }}
          />
        </span>
      </Tooltip>
    );
  });

  return (
    <div
      role="img"
      aria-label={pulse.known
        ? t("devices.stage.pulseSummaryTooltip", {
            slots: slotCount, peak: peakCount, latest: pulse.latestCount, tracked: pulse.trackedCount,
          })
        : t("devices.stage.pulseUnknownTooltip")}
      className="grid h-5 min-w-0 grid-flow-col auto-cols-fr"
    >
      {bars}
    </div>
  );
}

export function DevicesScanSummary({ rows, lanes, selectedKeys, trafficAvailable, onToggleSubnet }: {
  rows: readonly DeviceRowView[];
  lanes: readonly SubnetSwimlane[];
  selectedKeys: readonly string[];
  trafficAvailable: boolean;
  onToggleSubnet: (key: string) => void;
}) {
  const { t } = useTranslation();
  const selected = lanes.filter((lane) => selectedKeys.includes(lane.key));
  const pulse = selected.length === 1 && selected[0]
    ? selected[0].pulse
    : computeSubnetPresencePulse(selected.length ? rows.filter((row) => selectedKeys.includes(row.interfaceKey)) : rows);
  const subnetCount = lanes.filter((lane) => !lane.isUnassigned).length;
  return (
    <Card padding="sm" data-slot="devices-scan-summary">
      <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 sm:flex sm:flex-wrap">
        <div className="flex flex-wrap items-center gap-x-2 text-xs">
          <h2 className="font-semibold text-ink">{t("devices.stage.scanTitle")}</h2>
          <span className="text-muted">{t("devices.stage.subnetCount", { count: subnetCount })}</span>
        </div>
        <div className="col-span-2 row-start-2 flex min-w-0 flex-1 basis-56 flex-wrap items-center gap-x-3 gap-y-2">
          <div className="flex min-w-0 items-center gap-2">
            <div className="w-20 shrink-0"><SubnetPulse pulse={pulse} /></div>
            <span className="text-xs text-muted">{t("devices.stage.recentScans")}</span>
          </div>
          <ChipOverflow wrap maxVisible={3} selectedKey={selectedKeys[0]}
            items={lanes.map((lane) => ({
              key: lane.key,
              content: (
                <Button type="button" size="xs" variant={selectedKeys.includes(lane.key) ? "subtle" : "ghost"}
                  data-action="select-summary-subnet" aria-pressed={selectedKeys.includes(lane.key)}
                  onClick={() => onToggleSubnet(lane.key)}>
                  <StatusDot tone={dotTone[subnetStatus(lane)]} size="sm" />
                  <span className="max-w-24 truncate">{lane.name}</span>
                </Button>
              ),
            }))} />
        </div>
        <div>
          <WorkbenchPopover label={t("devices.stage.scanTitle")} width="wide" opaque trigger={{
            "data-action": "toggle-subnet-pulse",
            children: t("devices.stage.viewDetails"),
          }}>
            <DevicesStage lanes={lanes} selectedKeys={selectedKeys} trafficAvailable={trafficAvailable} onToggleSubnet={onToggleSubnet} />
          </WorkbenchPopover>
        </div>
      </div>
    </Card>
  );
}

function DevicesStage({ lanes, selectedKeys, trafficAvailable, onToggleSubnet }: {
  lanes: readonly SubnetSwimlane[];
  selectedKeys: readonly string[];
  trafficAvailable: boolean;
  onToggleSubnet: (key: string) => void;
}) {
  const { t } = useTranslation();
  return (
    <section data-slot="devices-stage" aria-label={t("devices.stage.colSubnetPulse")}
      className="@container/subnet-pulse">
      <div className="flex items-center gap-1.5 px-2 py-1.5 text-xs sm:px-3">
        <h2 className="font-medium text-ink">{t("devices.stage.colSubnetPulse")}</h2>
        <GuideHoverCard topic="devicePresence" facts={[]} />
      </div>
      {lanes.length === 0 && <p className="px-3 py-3 text-xs text-muted">{t("devices.empty.title")}</p>}
      <ul className="divide-y divide-hairline">
        {lanes.map((lane) => {
          const selected = selectedKeys.includes(lane.key);
          const download = formatCompactBitRate(lane.downloadBps);
          const upload = formatCompactBitRate(lane.uploadBps);
          return (
            <li key={lane.key} data-slot="subnet-pulse-row"
              className={cn(
                "grid grid-cols-[minmax(0,1fr)_minmax(0,8.5rem)] items-center gap-x-2 gap-y-1 px-2 py-2 text-xs hover:bg-surface-subtle @min-[25rem]/subnet-pulse:grid-cols-[minmax(0,1fr)_minmax(0,8rem)_auto]",
                selected && "bg-accent-soft/40",
              )}>
              <button
                type="button"
                data-action="filter-subnet"
                aria-pressed={selected}
                onClick={() => onToggleSubnet(lane.key)}
                className="flex h-7 min-w-0 cursor-pointer items-center gap-1.5 rounded-control text-left focus-visible:outline-2 focus-visible:outline-accent"
              >
                <StatusDot tone={dotTone[subnetStatus(lane)]} size="sm" />
                <span className="truncate font-medium text-ink">{lane.name}</span>
                <span aria-label={t("devices.onlineCountBadge", { online: lane.onlineCount, total: lane.totalCount })}
                  className="shrink-0 text-hint tabular-nums">{lane.onlineCount}/{lane.totalCount}</span>
              </button>
              <div className="col-span-2 row-start-2 @min-[25rem]/subnet-pulse:col-span-1 @min-[25rem]/subnet-pulse:col-start-2 @min-[25rem]/subnet-pulse:row-start-1">
                <SubnetPulse pulse={lane.pulse} />
              </div>
              <Tooltip content={t(
                !trafficAvailable ? "devices.stage.rateUnavailableTooltip"
                  : lane.measuredOnlineCount ? "devices.stage.subnetRateCoverage" : "devices.stage.subnetRateNoSamples",
                { measured: lane.measuredOnlineCount, online: lane.onlineCount },
              )}>
                <div className="col-start-2 row-start-1 flex min-w-0 flex-col items-end whitespace-nowrap text-muted tabular-nums @min-[25rem]/subnet-pulse:col-start-3">
                  {lane.totalBps === null ? t("devices.modal.facts.none") : (
                    <>
                      <span className="inline-flex items-center gap-0.5">
                        <ArrowDown className="size-3 text-download" aria-hidden="true" />
                        {download.value} {download.unit}
                      </span>
                      <span className="inline-flex items-center gap-0.5">
                        <ArrowUp className="size-3 text-upload" aria-hidden="true" />
                        {upload.value} {upload.unit}
                      </span>
                    </>
                  )}
                </div>
              </Tooltip>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
