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

const SIZE_CLASS: Record<StatusDotSize, string> = {
  sm: "size-1.5",
  md: "size-2",
};

interface StatusDotProps {
  tone: StatusDotTone;
  size?: StatusDotSize;
  /** Gentle 2s pulse applies strictly to warning or danger states; normal healthy dots remain still. */
  pulse?: boolean;
  label?: string;
  className?: string;
}

export function StatusDot({
  tone,
  size = "md",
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
        TONE_BG[tone],
        animatePulse && "vista-status-pulse",
        className,
      )}
    />
  );
}
