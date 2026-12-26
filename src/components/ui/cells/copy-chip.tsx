import { useEffect, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";
import { Tooltip } from "@/components/ui/tooltip";
import { ledgerText } from "../table";
import { cn } from "@/lib/utils";

interface CopyChipProps {
  value: string;
  display?: string;
  copyLabel: string;
  copiedLabel: string;
  size?: "xs" | "sm";
  layout?: "inline" | "track";
  className?: string;
}

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall back to execCommand when Clipboard API is restricted.
  }
  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.className = "sr-only";
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}

export function CopyChip({
  value,
  display,
  copyLabel,
  copiedLabel,
  size = "xs",
  layout = "inline",
  className,
}: CopyChipProps) {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  const handleCopy = (event: React.MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    void copyText(value).then((ok) => {
      if (!ok) return;
      setCopied(true);
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => {
        setCopied(false);
        timerRef.current = null;
      }, 600);
    });
  };

  const textContent = display !== undefined ? display : value;
  const iconOnly = textContent.length === 0;
  const track = layout === "track" && !iconOnly;

  return (
    <Tooltip content={copied ? copiedLabel : copyLabel}>
      <button
        type="button"
        data-slot="copy-chip"
        aria-label={copied ? copiedLabel : copyLabel}
        onClick={handleCopy}
        className={cn(
          "group/copy inline-flex max-w-full cursor-pointer items-center gap-1 rounded-badge font-mono transition-colors hover:bg-surface-subtle hover:text-ink focus-visible:outline-2 focus-visible:outline-accent",
          iconOnly ? "p-1" : track ? "w-full justify-between py-0.5" : "px-1 py-0.5",
          track ? ledgerText.reading : size === "sm" ? "text-xs text-muted" : "text-[0.6875rem] leading-tight text-hint",
          className,
        )}
      >
        {!iconOnly ? <span className="truncate">{textContent}</span> : null}
        {copied ? (
          <Check className="size-3 shrink-0 text-healthy" strokeWidth={2.2} aria-hidden="true" />
        ) : (
          <Copy
            className={cn(
              "size-3 shrink-0 transition-opacity",
              iconOnly
                ? "opacity-65 group-hover/copy:opacity-100 group-focus-visible/copy:opacity-100"
                : "size-2.5 opacity-0 group-hover/copy:opacity-100 group-focus-visible/copy:opacity-100",
            )}
            strokeWidth={1.75}
            aria-hidden="true"
          />
        )}
      </button>
    </Tooltip>
  );
}
