import { ArrowDown, ArrowUp } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Card } from "@/components/ui/card";
import { ChipOverflow } from "@/components/ui/chip-overflow";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { Sparkline } from "@/components/ui/sparkline";
import { StatusDot } from "@/components/ui/status-dot";
import { Tooltip } from "@/components/ui/tooltip";
import { WorkbenchPopover } from "@/components/ui/workbench-popover";
import { cn, formatCompactBitRate } from "@/lib/utils";
import { pairScanRates, type SubnetSwimlane } from "./devices-stage-model";

export function subnetStatus({ onlineCount, totalCount }: SubnetSwimlane) {
  if (totalCount === 0) return "muted";
  if (onlineCount === 0) return "offline";
  return onlineCount === totalCount ? "healthy" : "degraded";
}

const dotTone = { healthy: "healthy", degraded: "warn", offline: "danger", muted: "hint" } as const;

function SubnetPulse({ pulse }: { pulse: SubnetSwimlane["pulse"] }) {
  const { t } = useTranslation();
  const label = pulse.known
    ? t("devices.stage.pulseSummaryTooltip", {
        slots: pulse.slotCount, peak: pulse.peakCount, latest: pulse.latestCount, tracked: pulse.trackedCount,
      })
    : t("devices.stage.pulseUnknownTooltip");
  return (
    <Tooltip content={label}>
      <span data-slot="subnet-scan-trend" role="img" aria-label={label} className="inline-flex shrink-0">
        <Sparkline variant="bars" points={pairScanRates(pulse.counts, pulse.observedCounts)}
          className={pulse.known ? undefined : "opacity-45"} />
      </span>
    </Tooltip>
  );
}

function SubnetRate({ value, direction }: { value: number | null; direction: "down" | "up" }) {
  const { t } = useTranslation();
  const rate = formatCompactBitRate(value);
  const Icon = direction === "down" ? ArrowDown : ArrowUp;
  return (
    <span className="inline-flex items-center gap-0.5 whitespace-nowrap tabular-nums">
      <Icon className={cn("size-3 shrink-0", direction === "down" ? "text-download" : "text-upload")} aria-hidden="true" />
      {value === null ? t("devices.modal.facts.none") : `${rate.value} ${rate.unit}`}
    </span>
  );
}

export function DevicesScanSummary({ lanes, selectedKeys, trafficAvailable, onToggleSubnet }: {
  lanes: readonly SubnetSwimlane[];
  selectedKeys: readonly string[];
  trafficAvailable: boolean;
  onToggleSubnet: (key: string) => void;
}) {
  const { t } = useTranslation();
  const subnetLanes = lanes.filter((lane) => !lane.isUnassigned);
  const subnetCount = subnetLanes.length;
  const onlineTotal = lanes.reduce((sum, lane) => sum + lane.onlineCount, 0);
  const deviceTotal = lanes.reduce((sum, lane) => sum + lane.totalCount, 0);
  const subnetFacts = [
    { label: t("devices.scope.label"), value: subnetCount },
    ...(lanes.length > 0 ? [{
      label: t("devices.stage.colSubnetPulse"),
      kind: "tags" as const,
      chips: lanes.slice(0, 4).map((lane) => ({
        text: `${lane.name} (${lane.onlineCount}/${lane.totalCount})`,
        tone: (selectedKeys.includes(lane.key) ? "accent" : lane.isUnassigned ? "muted" : "default") as "accent" | "muted" | "default",
      })),
    }] : []),
  ];

  return (
    <Card padding="sm" data-slot="devices-scan-summary">
      <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2">
        <div className="flex flex-wrap items-center gap-x-2 text-xs">
          <h2 className="font-semibold text-ink">
            <GuideHoverCard
              topic="devicePresence"
              facts={[
                { label: t("devices.presets.online"), value: `${onlineTotal}/${deviceTotal}` },
                { label: t("devices.scope.label"), value: subnetCount },
              ]}
            >
              {t("devices.stage.scanTitle")}
            </GuideHoverCard>
          </h2>
          <span className="text-muted">
            <GuideHoverCard topic="deviceSubnetSummary" facts={subnetFacts}>
              {t("devices.stage.subnetCount", { count: subnetCount })}
            </GuideHoverCard>
          </span>
        </div>
        <WorkbenchPopover label={t("devices.stage.scanTitle")} width="wide" opaque trigger={{
          "data-action": "toggle-subnet-pulse",
          size: "xs",
          children: t("devices.stage.viewDetails"),
        }}>
          <SubnetDetails lanes={lanes} selectedKeys={selectedKeys} trafficAvailable={trafficAvailable} onToggleSubnet={onToggleSubnet} />
        </WorkbenchPopover>
        <div className="col-span-2">
          <ChipOverflow maxVisible={3} selectedKey={selectedKeys[0]}
            items={lanes.map((lane) => {
              const selected = selectedKeys.includes(lane.key);
              return {
                key: lane.key,
                content: (
                  <button type="button" data-action="select-summary-subnet" aria-pressed={selected}
                    onClick={() => onToggleSubnet(lane.key)}
                    className="flex max-w-[calc(100vw-3rem)] cursor-pointer items-center gap-2.5 rounded-control border border-hairline bg-surface px-2 py-1 text-left text-xs outline-accent transition-colors hover:bg-surface-subtle focus-visible:outline-2 aria-pressed:border-accent/35 aria-pressed:bg-accent-soft">
                    <StatusDot tone={dotTone[subnetStatus(lane)]} size="sm" />
                    <span className="flex min-w-0 flex-col gap-0.5">
                      <span className="max-w-28 truncate font-medium text-ink">{lane.name}</span>
                      <span className="flex flex-wrap items-baseline gap-x-2 text-[0.6875rem] text-muted tabular-nums">
                        <span>{t("devices.stage.onlineShare", { online: lane.onlineCount, total: lane.totalCount })}</span>
                        <SubnetRate value={lane.downloadBps} direction="down" />
                      </span>
                    </span>
                    <SubnetPulse pulse={lane.pulse} />
                  </button>
                ),
              };
            })} />
        </div>
      </div>
    </Card>
  );
}

function SubnetDetails({ lanes, selectedKeys, trafficAvailable, onToggleSubnet }: {
  lanes: readonly SubnetSwimlane[];
  selectedKeys: readonly string[];
  trafficAvailable: boolean;
  onToggleSubnet: (key: string) => void;
}) {
  const { t, i18n } = useTranslation();
  const percent = new Intl.NumberFormat(i18n.language, { style: "percent" });

  return (
    <section data-slot="devices-stage" aria-label={t("devices.stage.colSubnetPulse")} className="space-y-2">
      <div className="flex items-center gap-1.5">
        <h2 className="font-medium text-ink">{t("devices.stage.colSubnetPulse")}</h2>
        <GuideHoverCard
          topic="deviceSubnetSummary"
          facts={[
            { label: t("devices.scope.label"), value: lanes.filter((lane) => !lane.isUnassigned).length },
          ]}
        />
      </div>
      <p className="text-muted">{t("devices.stage.pulseExplanation")}</p>
      {lanes.length === 0 && <p className="py-2 text-muted">{t("devices.empty.title")}</p>}
      <ul className="divide-y divide-hairline">
        {lanes.map((lane) => {
          const selected = selectedKeys.includes(lane.key);
          return (
            <li key={lane.key} data-slot="subnet-pulse-row"
              className={cn("grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-3 py-2 text-xs",
                selected && "bg-accent-soft/40")}>
              <button type="button" data-action="filter-subnet" aria-pressed={selected} onClick={() => onToggleSubnet(lane.key)}
                className="flex min-w-0 cursor-pointer items-center gap-1.5 rounded-control text-left outline-accent focus-visible:outline-2">
                <StatusDot tone={dotTone[subnetStatus(lane)]} size="sm" />
                <span className="grid min-w-0 gap-0.5">
                  <span className="truncate font-medium text-ink">{lane.name}</span>
                  <span className="text-hint tabular-nums">
                    {lane.totalCount > 0
                      ? t("devices.stage.onlinePercent", { percent: percent.format(lane.onlineCount / lane.totalCount) })
                      : t("devices.stage.onlineShare", { online: lane.onlineCount, total: lane.totalCount })}
                  </span>
                </span>
              </button>
              <SubnetPulse pulse={lane.pulse} />
              <Tooltip content={t(
                !trafficAvailable ? "devices.stage.rateUnavailableTooltip"
                  : lane.measuredOnlineCount ? "devices.stage.subnetRateCoverage" : "devices.stage.subnetRateNoSamples",
                { measured: lane.measuredOnlineCount, online: lane.onlineCount },
              )}>
                <span className="grid justify-items-end gap-0.5 text-muted">
                  <SubnetRate value={lane.downloadBps} direction="down" />
                  <SubnetRate value={lane.uploadBps} direction="up" />
                </span>
              </Tooltip>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
