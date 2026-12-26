import type { ReactNode } from "react";
import { RefreshCw } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "./button";
import { Card } from "./card";
import { Skeleton } from "./workbench-skeleton";

interface PageStateCardProps {
  kind: "loading" | "error";
  title?: string;
  description: string;
  retryLabel?: string;
  onRetry?: () => void;
  accessory?: ReactNode;
  className?: string;
}

export function PageStateCard({
  kind,
  title,
  description,
  retryLabel,
  onRetry,
  accessory,
  className,
}: PageStateCardProps) {
  return (
    <div
      data-slot="page-state-card"
      className={cn("mx-auto w-full max-w-[110rem] px-4 py-6 sm:px-6 lg:px-7", className)}
    >
      <Card>
        {kind === "loading" ? (
          <div role="status" aria-busy="true" aria-label={description} className="grid gap-4 py-3">
            <Skeleton className="h-4 w-36" />
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-3/4" />
          </div>
        ) : (
          <div className="flex flex-col items-center gap-3 py-12 text-center">
            {title ? <p className="text-sm font-semibold text-ink">{title}</p> : null}
            <p className="max-w-md text-xs text-muted">{description}</p>
            {onRetry || accessory ? (
              <div className="flex flex-wrap items-center justify-center gap-2">
                {onRetry && retryLabel ? (
                  <Button variant="primary" size="sm" onClick={onRetry}>
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                    {retryLabel}
                  </Button>
                ) : null}
                {accessory}
              </div>
            ) : null}
          </div>
        )}
      </Card>
    </div>
  );
}
