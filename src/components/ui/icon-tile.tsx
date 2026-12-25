import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

type IconTileSize = "xs" | "sm" | "md";
type IconTileTone = "subtle" | "surface" | "accent" | "dashed";

const SIZE_CLASS: Record<IconTileSize, string> = {
  xs: "size-5 rounded-[5px]",
  sm: "size-6 rounded-[6px]",
  md: "size-7 rounded-[8px]",
};

const TONE_CLASS: Record<IconTileTone, string> = {
  subtle: "bg-surface-subtle text-muted",
  surface: "bg-surface text-ink",
  accent: "bg-accent-soft text-accent",
  dashed: "border border-dashed border-hairline bg-transparent text-muted",
};

interface IconTileProps {
  size?: IconTileSize;
  tone?: IconTileTone;
  children: ReactNode;
  className?: string;
}

export function IconTile({
  size = "md",
  tone = "subtle",
  children,
  className,
}: IconTileProps) {
  return (
    <span
      data-slot="icon-tile"
      className={cn(
        "grid shrink-0 place-items-center",
        SIZE_CLASS[size],
        TONE_CLASS[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}
