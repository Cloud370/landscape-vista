import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, Check, SlidersHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ResponsiveDrawer } from "@/components/ui/drawer";
import type { ComputedFacet, SortSpec } from "@/lib/domain/collection";
import { useMediaQuery } from "@/lib/hooks/useMediaQuery";
import { cn } from "@/lib/utils";
import { FacetPopover } from "./facet";

export interface ToolbarSortOption {
  key: string;
  label: string;
}

interface DataToolbarProps {
  search: ReactNode;
  facets: readonly ComputedFacet[];
  onToggleFacet: (facetId: string, value: string) => void;
  onClearFacet: (facetId: string) => void;
  onClearAllFacets?: () => void;
  onPopoverOpenChange?: (open: boolean) => void;
  sort?: SortSpec;
  sortOptions?: readonly ToolbarSortOption[];
  onToggleSort?: (key: string) => void;
  trailing?: ReactNode;
  labels: {
    facetSearchPlaceholder: string;
    facetClear: string;
    facetEmpty: string;
    mobileFilterButton: string;
    mobileDrawerTitle: string;
    mobileDrawerClose: string;
    mobileSortTitle: string;
    mobileClearAll: string;
    mobileDone: string;
  };
  className?: string;
}

export function DataToolbar({
  search,
  facets,
  onToggleFacet,
  onClearFacet,
  onClearAllFacets,
  onPopoverOpenChange,
  sort,
  sortOptions = [],
  onToggleSort,
  trailing,
  labels,
  className,
}: DataToolbarProps) {
  const isDesktop = useMediaQuery("(min-width: 768px)");
  const [openFacetId, setOpenFacetId] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);

  const visibleFacets = facets.filter((facet) => !facet.hidden);
  const activeFacetCount = facets.reduce((sum, facet) => sum + facet.selected.length, 0);

  // Centrally coordinate overlay open state across all desktop facets + mobile drawer
  // so sibling popovers never fight over the shared live-lock flag.
  const effectiveOpenFacetId =
    isDesktop && openFacetId && visibleFacets.some((f) => f.id === openFacetId) ? openFacetId : null;
  const anyOverlayOpen = effectiveOpenFacetId !== null || (!isDesktop && drawerOpen);

  const onPopoverOpenChangeRef = useRef(onPopoverOpenChange);
  onPopoverOpenChangeRef.current = onPopoverOpenChange;
  const prevOverlayOpenRef = useRef(false);

  useEffect(() => {
    if (prevOverlayOpenRef.current !== anyOverlayOpen) {
      prevOverlayOpenRef.current = anyOverlayOpen;
      onPopoverOpenChangeRef.current?.(anyOverlayOpen);
    }
  }, [anyOverlayOpen]);

  useEffect(() => {
    return () => {
      if (prevOverlayOpenRef.current) {
        prevOverlayOpenRef.current = false;
        onPopoverOpenChangeRef.current?.(false);
      }
    };
  }, []);

  const handleFacetOpen = useCallback((facetId: string, open: boolean) => {
    setOpenFacetId((prev) => {
      if (open) return facetId;
      return prev === facetId ? null : prev;
    });
  }, []);

  if (isDesktop) {
    return (
      <div
        data-slot="data-toolbar"
        className={cn("flex flex-wrap items-center justify-between gap-2", className)}
      >
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
          {search}
          {visibleFacets.map((facet) => (
            <FacetPopover
              key={facet.id}
              label={facet.label}
              options={facet.options}
              selected={facet.selected}
              multi={facet.multi}
              searchPlaceholder={labels.facetSearchPlaceholder}
              clearLabel={labels.facetClear}
              emptyLabel={labels.facetEmpty}
              onToggle={(val) => onToggleFacet(facet.id, val)}
              onClear={() => onClearFacet(facet.id)}
              onOpenChange={(open) => handleFacetOpen(facet.id, open)}
            />
          ))}
        </div>

        {trailing ? <div className="flex shrink-0 items-center gap-2">{trailing}</div> : null}
      </div>
    );
  }

  return (
    <div data-slot="data-toolbar" className={cn("space-y-2", className)}>
      <div className="flex min-w-0 items-center gap-2">
        <div className="min-w-0 flex-1">{search}</div>
        {visibleFacets.length > 0 || sortOptions.length > 0 ? (
          <Button
            variant={activeFacetCount > 0 ? "subtle" : "secondary"}
            size="sm"
            data-action="open-mobile-filters"
            onClick={() => setDrawerOpen(true)}
          >
            <SlidersHorizontal className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
            <span>{labels.mobileFilterButton}</span>
            {activeFacetCount > 0 ? (
              <span className="rounded-badge bg-accent px-1.5 py-0.5 text-[0.6875rem] leading-none font-semibold text-on-accent tabular-nums">
                {activeFacetCount}
              </span>
            ) : null}
          </Button>
        ) : null}
      </div>

      {trailing ? <div className="flex flex-wrap items-center justify-between gap-2">{trailing}</div> : null}

      <ResponsiveDrawer
        open={drawerOpen}
        onOpenChange={setDrawerOpen}
        title={labels.mobileDrawerTitle}
        closeLabel={labels.mobileDrawerClose}
        footer={
          <div className="flex items-center justify-between gap-2">
            {activeFacetCount > 0 && onClearAllFacets ? (
              <Button variant="ghost" size="sm" onClick={onClearAllFacets}>
                {labels.mobileClearAll}
              </Button>
            ) : (
              <span />
            )}
            <Button variant="primary" size="sm" onClick={() => setDrawerOpen(false)}>
              {labels.mobileDone}
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          {sort && sortOptions.length > 0 && onToggleSort ? (
            <div className="space-y-2">
              <h4 className="text-xs font-semibold text-muted">{labels.mobileSortTitle}</h4>
              <div className="grid grid-cols-2 gap-1.5">
                {sortOptions.map((opt) => {
                  const active = sort.key === opt.key;
                  const DirIcon = sort.dir === "asc" ? ArrowUp : ArrowDown;
                  return (
                    <button
                      key={opt.key}
                      type="button"
                      aria-pressed={active}
                      onClick={() => onToggleSort(opt.key)}
                      className={cn(
                        "flex h-9 cursor-pointer items-center justify-between gap-1.5 rounded-control border px-2.5 text-xs font-medium transition-colors",
                        active
                          ? "border-accent/25 bg-accent-soft text-accent"
                          : "border-hairline bg-surface text-ink hover:bg-surface-subtle",
                      )}
                    >
                      <span className="truncate">{opt.label}</span>
                      {active ? <DirIcon className="size-3.5 shrink-0" strokeWidth={2} aria-hidden="true" /> : null}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}

          {visibleFacets.map((facet) => (
            <div key={facet.id} data-facet-group={facet.id} className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-xs font-semibold text-muted">{facet.label}</h4>
                {facet.selected.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => onClearFacet(facet.id)}
                    className="cursor-pointer text-xs text-accent"
                  >
                    {labels.facetClear}
                  </button>
                ) : null}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {facet.options.map((opt) => {
                  const checked = facet.selected.includes(opt.value);
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      aria-pressed={checked}
                      onClick={() => onToggleFacet(facet.id, opt.value)}
                      className={cn(
                        "inline-flex max-w-full cursor-pointer items-center gap-1.5 rounded-control border px-2.5 py-1.5 text-xs font-medium transition-colors",
                        checked
                          ? "border-accent/25 bg-accent-soft text-accent"
                          : "border-hairline bg-surface-subtle/60 text-ink hover:bg-surface-subtle",
                      )}
                    >
                      {opt.color ? (
                        <span
                          aria-hidden="true"
                          className="size-1.5 shrink-0 rounded-full"
                          style={{ backgroundColor: opt.color }}
                        />
                      ) : null}
                      <span className="truncate">{opt.label}</span>
                      <span className="shrink-0 text-[0.6875rem] text-hint tabular-nums">{opt.count}</span>
                      {checked ? <Check className="size-3 shrink-0" strokeWidth={2.2} aria-hidden="true" /> : null}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </ResponsiveDrawer>
    </div>
  );
}
