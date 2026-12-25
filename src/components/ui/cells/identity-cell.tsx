import type { ReactNode } from "react";
import { IconTile } from "@/components/ui/icon-tile";
import { cn } from "@/lib/utils";
import { CopyChip } from "./copy-chip";
import { TruncateMiddle } from "./truncate-middle";

interface IdentityCellProps {
  icon: ReactNode;
  title: string;
  unnamed?: boolean;
  /** Secondary monospace value (typically IP) that supports 1-click copy. */
  copyValue?: string | null;
  copyLabel?: string;
  copiedLabel?: string;
  /** Optional quiet role or status tag (e.g. Router, External, Unnamed). */
  tag?: string;
  tagTone?: "muted" | "hint";
  onTitleClick?: () => void;
  className?: string;
}

export function IdentityCell({
  icon,
  title,
  unnamed = false,
  copyValue,
  copyLabel,
  copiedLabel,
  tag,
  tagTone = "hint",
  onTitleClick,
  className,
}: IdentityCellProps) {
  const showInlineCopy = Boolean(copyValue && copyLabel && copiedLabel);
  const titleMatchesCopy = Boolean(copyValue && title === copyValue);

  return (
    <div data-slot="identity-cell" className={cn("flex min-w-0 items-center gap-2", className)}>
      <IconTile size="sm" tone="subtle">
        {icon}
      </IconTile>

      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <div className="flex min-w-0 items-center gap-1.5">
          {onTitleClick ? (
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                onTitleClick();
              }}
              className="flex min-w-0 cursor-pointer items-center text-left text-[0.8125rem] leading-tight font-medium text-ink transition-colors hover:text-accent focus-visible:outline-2 focus-visible:outline-accent"
            >
              <TruncateMiddle
                value={title}
                maxLen={unnamed ? 26 : 24}
                mono={unnamed}
                tone="ink"
                className={cn(unnamed && "text-xs")}
              />
            </button>
          ) : (
            <TruncateMiddle
              value={title}
              maxLen={unnamed ? 26 : 24}
              mono={unnamed}
              tone="ink"
              className={cn("text-[0.8125rem] leading-tight font-medium", unnamed && "text-xs")}
            />
          )}

          {tag ? (
            <span
              className={cn(
                "shrink-0 rounded-badge bg-surface-subtle px-1.5 py-0.5 text-[0.6875rem] leading-none whitespace-nowrap",
                tagTone === "muted" ? "font-medium text-muted" : "text-hint",
              )}
            >
              {tag}
            </span>
          ) : null}

          {showInlineCopy && titleMatchesCopy ? (
            <CopyChip
              value={copyValue!}
              display=""
              copyLabel={copyLabel!}
              copiedLabel={copiedLabel!}
              className="shrink-0"
            />
          ) : null}
        </div>

        {showInlineCopy && !titleMatchesCopy ? (
          <div className="flex min-w-0 items-center">
            <CopyChip
              value={copyValue!}
              copyLabel={copyLabel!}
              copiedLabel={copiedLabel!}
              className="-ml-1"
            />
          </div>
        ) : null}
      </div>
    </div>
  );
}
