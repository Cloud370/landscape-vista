import { SlidersHorizontal } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { WorkbenchPopover } from "@/components/ui/workbench-popover";
import { FacetPopover } from "@/components/ui/data-view/facet";
import type { useDevicesCollection } from "./useDevicesCollection";

const secondaryViews = new Set(["offline", "unnamed", "mismatch"]);

export function DeviceFilters({ collection, presets }: ReturnType<typeof useDevicesCollection>) {
  const { t } = useTranslation();
  const filtered = collection.computedFacets.some((facet) => facet.selected.length > 0)
    || secondaryViews.has(collection.effectivePreset ?? "");

  return (
    <WorkbenchPopover label={t("collection.filterAndSort")} trigger={{
      "data-action": "open-device-filters",
      variant: filtered ? "subtle" : "secondary",
      children: <><SlidersHorizontal className="size-3.5" aria-hidden="true" />{t("collection.filterAndSort")}</>,
    }} onOpenChange={(open) => collection.liveLock.setAutoLock("popover", open)}>
      {(close) => (
        <div className="space-y-3">
          <section className="space-y-1.5">
            <h2 className="font-medium text-muted">{t("devices.presetsLabel")}</h2>
            <div className="flex flex-wrap gap-1">
              {presets.filter((preset) => secondaryViews.has(preset.id)).map((preset) => {
                const active = preset.id === collection.effectivePreset;
                return (
                  <Button key={preset.id} type="button" size="xs" variant={active ? "subtle" : "ghost"}
                    aria-pressed={active}
                    onClick={() => collection.setPreset(active ? "all" : preset.id)}>
                    {preset.label}
                  </Button>
                );
              })}
            </div>
          </section>
          {collection.computedFacets.some((facet) => !facet.hidden) && (
            <section className="flex flex-wrap gap-1.5 border-t border-hairline pt-2">
              {collection.computedFacets.filter((facet) => !facet.hidden).map((facet) => (
                <FacetPopover key={facet.id} label={facet.label} options={facet.options}
                  selected={facet.selected} multi={facet.multi}
                  searchPlaceholder={t("collection.facetSearch")}
                  clearLabel={t("collection.facetClear")}
                  emptyLabel={t("collection.facetEmpty")}
                  onToggle={(value) => collection.toggleFacetValue(facet.id, value)}
                  onClear={() => collection.clearFacet(facet.id)} />
              ))}
            </section>
          )}
          <div className="flex flex-wrap justify-end gap-2 border-t border-hairline pt-2">
            {filtered && <Button type="button" variant="ghost" size="xs" onClick={collection.clearAllFilters}>
              {t("collection.clearAll")}
            </Button>}
            <Button type="button" variant="secondary" size="xs"
              onClick={close}>
              {t("collection.mobileDone")}
            </Button>
          </div>
        </div>
      )}
    </WorkbenchPopover>
  );
}
