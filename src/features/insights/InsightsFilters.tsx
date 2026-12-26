import { useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, SlidersHorizontal } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { DataToolbar, type ToolbarSortOption } from "@/components/ui/data-view/data-toolbar";
import { WorkbenchPopover } from "@/components/ui/workbench-popover";
import { ResponsiveDrawer } from "@/components/ui/drawer";
import { useMediaQuery } from "@/lib/hooks/useMediaQuery";
import type { ComputedFacet, SortSpec } from "@/lib/domain/collection";

export function InsightsFilterAction({ children, onOpenChange, footer }: {
  children: ReactNode | ((close: () => void) => ReactNode);
  onOpenChange?: (open: boolean) => void;
  footer?: ReactNode;
}) {
  const { t } = useTranslation();
  const desktop = useMediaQuery("(min-width: 768px)");
  const [open, setOpen] = useState(false);
  const changeOpen = (next: boolean) => {
    setOpen(next);
    onOpenChange?.(next);
  };

  const label = t("collection.filterAndSort");
  const caption = <><SlidersHorizontal className="size-3.5" aria-hidden="true" />{label}</>;
  if (desktop) {
    return <WorkbenchPopover label={label} width={footer === null ? "wide" : "compact"} opaque
      trigger={{ "data-action": "open-insight-filters", children: caption }} onOpenChange={onOpenChange}>
      {children}
    </WorkbenchPopover>;
  }

  return (
    <>
      <Button type="button" size="sm" data-action="open-insight-filters" aria-expanded={open}
        onClick={() => changeOpen(!open)}>{caption}</Button>
      <ResponsiveDrawer variant="sheet" open={open} onOpenChange={changeOpen} title={t("collection.mobileDrawerTitle")}
        closeLabel={t("collection.mobileDrawerClose")}
        footer={footer === undefined ? <Button size="sm" onClick={() => changeOpen(false)}>{t("collection.mobileDone")}</Button> : footer}>
        {typeof children === "function" ? children(() => changeOpen(false)) : children}
      </ResponsiveDrawer>
    </>
  );
}

export function InsightsFilters({ facets, toggleFacetValue, clearFacet, clearAllFacets, sort, sortOptions, toggleSort, onOpenChange, children }: {
  facets: readonly ComputedFacet[];
  toggleFacetValue: (id: string, value: string) => void;
  clearFacet: (id: string) => void;
  clearAllFacets?: () => void;
  sort?: SortSpec;
  sortOptions?: readonly ToolbarSortOption[];
  toggleSort?: (key: string) => void;
  onOpenChange: (open: boolean) => void;
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  const isDesktop = useMediaQuery("(min-width: 768px)");
  const DirectionIcon = sort?.dir === "asc" ? ArrowUp : ArrowDown;

  return (
    <InsightsFilterAction onOpenChange={onOpenChange}>
      <div className="space-y-4">
        {children}
        {isDesktop ? (
          <DataToolbar search={null} facets={facets} onToggleFacet={toggleFacetValue} onClearFacet={clearFacet} labels={{
            facetSearchPlaceholder: t("collection.facetSearch"),
            facetClear: t("collection.facetClear"),
            facetEmpty: t("collection.facetEmpty"),
            mobileFilterButton: t("collection.filterAndSort"),
            mobileDrawerTitle: t("collection.mobileDrawerTitle"),
            mobileDrawerClose: t("collection.mobileDrawerClose"),
            mobileSortTitle: t("collection.mobileSortTitle"),
            mobileClearAll: t("collection.mobileClearAll"),
            mobileDone: t("collection.mobileDone"),
          }} />
        ) : facets.filter((facet) => !facet.hidden).map((facet) => (
          <section key={facet.id} data-facet-group={facet.id} className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-medium text-muted">{facet.label}</h3>
              {facet.selected.length > 0 &&
                <Button size="xs" variant="ghost" onClick={() => clearFacet(facet.id)}>{t("collection.facetClear")}</Button>}
            </div>
            <div className="flex max-h-48 flex-wrap gap-1.5 overflow-y-auto">
              {facet.options.map((option) => {
                const selected = facet.selected.includes(option.value);
                return (
                  <Button key={option.value} size="xs" variant={selected ? "subtle" : "secondary"}
                    className="min-w-0 max-w-full" aria-pressed={selected}
                    onClick={() => toggleFacetValue(facet.id, option.value)}>
                    {option.color && <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full" style={{ backgroundColor: option.color }} />}
                    <span className="truncate">{option.label}</span>
                    <span className="text-hint tabular-nums">{option.count}</span>
                  </Button>
                );
              })}
            </div>
          </section>
        ))}
        {clearAllFacets && (
          <Button size="xs" variant="ghost" disabled={facets.every((facet) => facet.selected.length === 0)} onClick={clearAllFacets}>
            {t("collection.mobileClearAll")}
          </Button>
        )}
        {sort && sortOptions && toggleSort && <div className="grid gap-1.5">
          <h3 className="text-xs font-medium text-muted">{t("collection.mobileSortTitle")}</h3>
          <div className="flex flex-wrap gap-1.5">
            {sortOptions.map((option) => (
              <Button key={option.key} size="xs" variant={sort.key === option.key ? "subtle" : "ghost"}
                aria-pressed={sort.key === option.key} onClick={() => toggleSort(option.key)}>
                {option.label}
                {sort.key === option.key && <DirectionIcon aria-hidden="true" />}
              </Button>
            ))}
          </div>
        </div>}
      </div>
    </InsightsFilterAction>
  );
}
