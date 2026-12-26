import { cn } from "@/lib/utils";

const skeletonSizes = { text: "h-3", title: "h-4", control: "h-8", field: "h-9 max-md:h-10" } as const;

export function Skeleton({ className, size }: { className?: string; size?: keyof typeof skeletonSizes }) {
  return <div aria-hidden="true" className={cn("rounded-control bg-surface-subtle motion-safe:animate-pulse", size && skeletonSizes[size], className)} />;
}

export function LedgerSkeleton({ label }: { label: string }) {
  return (
    <div data-slot="ledger-skeleton" role="status" aria-label={label}>
      <div aria-hidden="true" className="flex h-9 items-center gap-5 border-b border-hairline bg-surface px-4 sm:px-5">
        <Skeleton className="h-2 w-1/4" />
        <Skeleton className="h-2 w-1/5" />
        <Skeleton className="h-2 w-1/6" />
      </div>
      {[0, 1, 2, 3, 4].map((row) => (
        <div key={row} aria-hidden="true" className="grid min-h-13 grid-cols-[2fr_1fr_1fr] items-center gap-4 border-b border-hairline px-4 last:border-b-0 sm:px-5">
          <div className="grid gap-2">
            <Skeleton className="h-3 w-3/4 max-w-40" />
            <Skeleton className="h-2 w-1/2 max-w-28" />
          </div>
          <Skeleton className="h-3 w-full max-w-20" />
          <Skeleton className="h-3 w-full max-w-20" />
        </div>
      ))}
    </div>
  );
}

export function CanvasSkeleton({ label }: { label: string }) {
  return (
    <div data-slot="canvas-skeleton" role="status" aria-label={label} className="grid min-h-64 place-items-center px-4 py-8 sm:min-h-80">
      <div aria-hidden="true" className="grid w-full max-w-2xl grid-cols-3 items-center gap-3 sm:gap-8">
        <div className="space-y-4">
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
        </div>
        <Skeleton className="mx-auto h-16 w-full max-w-36" />
        <div className="space-y-4">
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
        </div>
      </div>
    </div>
  );
}
