import { Tooltip } from "@/components/ui/tooltip";
import { middleEllipsis } from "@/lib/domain/watershed";
import { cn } from "@/lib/utils";

interface TruncateMiddleProps {
  value: string;
  maxLen?: number;
  mono?: boolean;
  tone?: "ink" | "muted" | "hint";
  className?: string;
}

const TONE_CLASS = {
  ink: "text-ink",
  muted: "text-muted",
  hint: "text-hint",
} as const;

export function TruncateMiddle({
  value,
  maxLen = 22,
  mono = false,
  tone = "ink",
  className,
}: TruncateMiddleProps) {
  const shortened = middleEllipsis(value, maxLen);
  const truncated = shortened !== value;

  const content = (
    <span
      data-slot="truncate-middle"
      className={cn(
        "min-w-0 truncate",
        mono && "font-mono",
        TONE_CLASS[tone],
        className,
      )}
    >
      {shortened}
    </span>
  );

  return truncated ? <Tooltip content={value}>{content}</Tooltip> : content;
}
