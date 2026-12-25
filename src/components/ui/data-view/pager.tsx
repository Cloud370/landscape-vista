import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface LoadMoreBarProps {
  summary: string;
  remainingCount: number;
  canCollapse: boolean;
  loadMoreLabel: string;
  collapseLabel: string;
  onLoadMore: () => void;
  onCollapse: () => void;
  className?: string;
}

export function LoadMoreBar({
  summary,
  remainingCount,
  canCollapse,
  loadMoreLabel,
  collapseLabel,
  onLoadMore,
  onCollapse,
  className,
}: LoadMoreBarProps) {
  if (remainingCount <= 0 && !canCollapse) return null;

  return (
    <div
      data-slot="load-more-bar"
      className={cn(
        "flex flex-wrap items-center justify-between gap-2 border-t border-hairline px-4 pt-2.5 pb-1 text-xs sm:px-5 lg:px-6",
        className,
      )}
    >
      <span className="text-hint tabular-nums">{summary}</span>
      <div className="flex items-center gap-1.5">
        {remainingCount > 0 ? (
          <Button variant="ghost" size="xs" onClick={onLoadMore}>
            {loadMoreLabel}
          </Button>
        ) : null}
        {canCollapse ? (
          <Button variant="ghost" size="xs" onClick={onCollapse}>
            {collapseLabel}
          </Button>
        ) : null}
      </div>
    </div>
  );
}
