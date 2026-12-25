import { cn } from "@/lib/utils";

export const meterColors = {
  cpu: "bg-cpu",
  core: "bg-cpu",
  hot: "bg-warn",
  memory: "bg-memory",
  tcp: "bg-tcp",
  udp: "bg-udp",
  other: "bg-muted/35",
  download: "bg-download",
  upload: "bg-upload",
  cache: "bg-cache",
  dnsMiss: "bg-dns-miss",
  dnsFilter: "bg-dns-filter",
  dnsBlock: "bg-dns-block",
  dnsError: "bg-danger",
};

type Tone = keyof typeof meterColors;
type Segment = { tone: Tone; value: number };
type MeterProps = {
  size?: "sm" | "md" | "lg";
  className?: string;
} & (
  | { tone: Tone; percent: number; segments?: never; gap?: never }
  | { segments: readonly Segment[]; percent?: number; tone?: never; gap?: "none" | "hairline" | "sm" }
);

// Percent sets total coverage. Segment values are relative weights inside that coverage.
export function MeterBar({ size = "md", className, percent, tone, segments, gap }: MeterProps) {
  const track = cn("overflow-hidden rounded-full bg-ink/10", { sm: "h-1", md: "h-1.5", lg: "h-2" }[size], className);
  const spacing = cn(gap === "hairline" && "gap-px", gap === "sm" && "gap-0.5");
  const slices = segments?.map(({ tone, value }, index) =>
    Number.isFinite(value) && value > 0
      ? <span key={index} className={meterColors[tone]} style={{ flexGrow: value }} />
      : null,
  );
  if (segments && percent === undefined) {
    return <span aria-hidden="true" className={cn("flex", track, spacing)}>{slices}</span>;
  }

  const width = percent != null && Number.isFinite(percent) ? Math.max(0, Math.min(100, percent)) : 0;
  return (
    <span aria-hidden="true" className={cn("block", track)}>
      <span className={cn(
        "vista-smooth-bar flex h-full overflow-hidden rounded-full", tone && meterColors[tone], spacing,
      )} style={{ width: `${width}%` }}>
        {slices}
      </span>
    </span>
  );
}
