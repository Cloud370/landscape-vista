import { cn } from "@/lib/utils";

type StatusDotTone =
  | "healthy"
  | "warn"
  | "danger"
  | "hint"
  | "download"
  | "upload"
  | "latency";

type StatusDotSize = "sm" | "md";

const TONE_BG: Record<StatusDotTone, string> = {
  healthy: "bg-healthy",
  warn: "bg-warn",
  danger: "bg-danger",
  hint: "bg-hint",
  download: "bg-download",
  upload: "bg-upload",
  latency: "bg-latency",
};

const TONE_BORDER: Record<StatusDotTone, string> = {
  healthy: "border-healthy",
  warn: "border-warn",
  danger: "border-danger",
  hint: "border-hint",
  download: "border-download",
  upload: "border-upload",
  latency: "border-latency",
};

const SIZE_CLASS: Record<StatusDotSize, string> = {
  sm: "size-1.5",
  md: "size-2",
};

interface StatusDotProps {
  tone: StatusDotTone;
  size?: StatusDotSize;
  /** Hollow ring indicates a running link without active health probes. */
  hollow?: boolean;
  /** Gentle 2s pulse applies strictly to warning or danger states; normal healthy dots remain still. */
  pulse?: boolean;
  label?: string;
  className?: string;
}

export function StatusDot({
  tone,
  size = "md",
  hollow = false,
  pulse = false,
  label,
  className,
}: StatusDotProps) {
  const animatePulse = pulse && (tone === "warn" || tone === "danger");
  return (
    <span
      data-slot="status-dot"
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      className={cn(
        "inline-block shrink-0 rounded-full",
        SIZE_CLASS[size],
        hollow ? cn("border-[1.5px] bg-transparent", TONE_BORDER[tone]) : TONE_BG[tone],
        animatePulse && "vista-status-pulse",
        className,
      )}
    />
  );
}
