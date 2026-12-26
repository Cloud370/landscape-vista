import { ArrowDown, ArrowUp } from "lucide-react";
import { ledgerText } from "../table";
import type { TrafficDirection, TrafficUnitMode } from "@/lib/domain/watershed";
import { cn, formatCompactBitRate, formatCompactBytes } from "@/lib/utils";

interface RateStackProps {
  download: number | null;
  upload: number | null;
  unitMode: TrafficUnitMode;
  direction?: TrafficDirection;
  layout?: "inline" | "stacked";
  /** Live row with 0 bps right now but >= 1 active connection renders a quiet "Silent" state instead of "--". */
  silent?: boolean;
  silentLabel?: string;
  className?: string;
}

export function RateStack({
  download,
  upload,
  unitMode,
  direction = "total",
  layout = "inline",
  silent = false,
  silentLabel,
  className,
}: RateStackProps) {
  if (silent && silentLabel) {
    return (
      <span
        data-slot="rate-stack"
        data-state="silent"
        className={cn("inline-flex items-center text-xs whitespace-nowrap text-hint", className)}
      >
        {silentLabel}
      </span>
    );
  }

  const format = unitMode === "bytes" ? formatCompactBytes : formatCompactBitRate;
  const dl = format(download);
  const ul = format(upload);
  const dlEmphasized = direction === "download" || direction === "total";
  const ulEmphasized = direction === "upload";

  return (
    <span
      data-slot="rate-stack"
      className={cn("inline-flex whitespace-nowrap", layout === "stacked" ? "flex-col items-end gap-0.5" : "items-center gap-2", className)}
    >
      {[
        { key: "download", Icon: ArrowDown, reading: dl, emphasized: dlEmphasized, color: "text-download" },
        { key: "upload", Icon: ArrowUp, reading: ul, emphasized: ulEmphasized, color: "text-upload" },
      ].map(({ key, Icon, reading, emphasized, color }) => (
        <span key={key} className="inline-flex items-baseline gap-0.5">
          <Icon className={cn("size-3 shrink-0 self-center", color)} strokeWidth={1.75} aria-hidden="true" />
          <span className={emphasized ? ledgerText.reading : ledgerText.secondaryReading}>{reading.value}</span>
          {reading.unit && <span className="text-[11px] text-hint">{reading.unit}</span>}
        </span>
      ))}
    </span>
  );
}
