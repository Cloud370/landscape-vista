import { ArrowDown, ArrowUp, ChevronRight } from "lucide-react";
import { MeterBar } from "@/components/ui/meter-bar";
import { useTranslation } from "react-i18next";
import { DeviceArtwork } from "@/components/icons/DeviceArtwork";
import type { TopDeviceSummary } from "@/lib/domain/overview";
import { cn, formatBitRate, formatBitRateInline } from "@/lib/utils";

type TrafficShare = Pick<TopDeviceSummary, "downloadBps" | "uploadBps" | "sharePct">;

export function TrafficShareBar({ share }: { share: TrafficShare }) {
  const { downloadBps, uploadBps, sharePct } = share;
  return (
    <MeterBar size="sm" className="w-full" percent={sharePct} segments={[
      { tone: "download", value: downloadBps },
      { tone: "upload", value: uploadBps },
    ]} />
  );
}

interface TrafficSummaryProps {
  downloadBps: number | null;
  uploadBps: number | null;
  devices: readonly TopDeviceSummary[];
  separateSample?: boolean;
  onSelect: (device: TopDeviceSummary) => void;
}

export function TrafficSummary({ downloadBps, uploadBps, devices, onSelect, separateSample }: TrafficSummaryProps) {
  const { t } = useTranslation();
  const directions = [
    { key: "downloadBps", icon: ArrowDown, total: downloadBps, label: t("overview.download") },
    { key: "uploadBps", icon: ArrowUp, total: uploadBps, label: t("overview.upload") },
  ] as const;

  return (
    <div className="mt-3 grid grid-cols-2 items-center gap-x-3 tabular-nums @min-[37rem]/workspace:grid-cols-[auto_auto_minmax(0,1fr)] @min-[37rem]/workspace:gap-x-10 sm:mt-4 md:short:mt-2">
      {directions.map(({ key, icon: Icon, label, total }) => {
        const rate = formatBitRate(total);
        return (
          <div key={key}>
            <div className="flex items-center gap-1 text-xs font-medium text-muted">
              <Icon className={cn("size-3.5", key === "downloadBps" ? "text-download" : "text-upload")} />
              {label}
            </div>
            <div className="mt-0.5 flex items-baseline gap-1.5">
              <span className="text-[26px] leading-tight font-semibold tracking-tight sm:text-[1.875rem]">
                {rate.value}
              </span>
              <span className="text-[0.8125rem] text-muted">{rate.unit}</span>
            </div>
          </div>
        );
      })}
      <div className="col-span-2 grid min-w-0 grid-cols-2 gap-x-3 empty:hidden @min-[37rem]/workspace:col-span-1 @min-[37rem]/workspace:ml-auto @min-[37rem]/workspace:grid-cols-1">
        {directions.map(({ key, label, total }) => {
          const device = devices.reduce<TopDeviceSummary | undefined>(
            (best, next) => (next[key] > (best?.[key] ?? 0) ? next : best),
            undefined,
          );
          if (!device || total === null || (!separateSample && (total <= 0 || device[key] > total))) return null;
          const pct = total > 0 ? Math.round((device[key] / total) * 100) || "<1" : 0;
          const share = separateSample
            ? t("overview.capture.deviceRate", { direction: label, rate: formatBitRateInline(device[key]) })
            : t("overview.deviceShare", { direction: label, pct });
          return (
            <button
              key={key}
              type="button"
              onClick={() => onSelect(device)}
              aria-label={`${device.name} · ${share}`}
              className={cn(
                "group flex min-w-0 cursor-pointer items-center gap-1.5 rounded-badge py-1 text-left text-xs hover:text-accent @min-[37rem]/workspace:gap-2",
                key === "uploadBps" && "col-start-2 @min-[37rem]/workspace:col-start-1",
              )}
            >
              <DeviceArtwork kind={device.kind} className="hidden size-4 shrink-0 @min-[24rem]/workspace:block" />
              <span className="min-w-0 text-left font-medium max-[360px]:tracking-tight max-[360px]:[overflow-wrap:anywhere] min-[361px]:truncate">{device.name}</span>
              <span className="ml-auto hidden shrink-0 pl-2 text-muted @min-[37rem]/workspace:block">
                {share}
              </span>
              <span className="shrink-0 text-muted @min-[37rem]/workspace:hidden">{separateSample ? formatBitRateInline(device[key]) : `${pct}%`}</span>
              <ChevronRight className="hidden size-3 shrink-0 text-muted group-hover:text-accent @min-[37rem]/workspace:block" />
            </button>
          );
        })}
      </div>
    </div>
  );
}
