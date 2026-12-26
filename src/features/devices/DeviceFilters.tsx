import { useEffect, useId, useRef, useState } from "react";
import { ArrowDown, ArrowUp, SlidersHorizontal } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { closeControlPopover, followControlPopover, positionControlPopover } from "@/components/ui/control-popover";
import { FacetPopover } from "@/components/ui/data-view/facet";
import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import type { useDevicesCollection } from "./useDevicesCollection";

const secondaryViews = new Set(["offline", "unnamed", "mismatch"]);

export function DeviceFilters({ collection, presets, sortOptions }: ReturnType<typeof useDevicesCollection>) {
  const { t } = useTranslation();
  const id = useId();
  const panel = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const { setAutoLock } = collection.liveLock;
  const { dir, key } = collection.sort;
  const DirectionIcon = dir === "asc" ? ArrowUp : ArrowDown;
  const filtered = collection.computedFacets.some((facet) => facet.selected.length > 0)
    || secondaryViews.has(collection.effectivePreset ?? "");

  useEffect(() => {
    setAutoLock("popover", open);
    if (open && panel.current && trigger.current) {
      const cleanup = followControlPopover(panel.current, trigger.current);
      return () => {
        cleanup();
        setAutoLock("popover", false);
      };
    }
  }, [open, setAutoLock]);

  return (
    <>
      <Tooltip content={t("collection.filterAndSort")}>
        <Button ref={trigger} type="button" size="icon" variant={filtered ? "subtle" : "ghost"}
          data-action="open-device-filters" aria-label={t("collection.filterAndSort")}
          aria-controls={id} aria-expanded={open} popoverTarget={id}>
          <SlidersHorizontal className="size-4" strokeWidth={1.75} aria-hidden="true" />
        </Button>
      </Tooltip>
      <div id={id} ref={panel} popover="auto" aria-label={t("collection.filterAndSort")}
        className="glass-surface invisible fixed inset-auto m-0 w-[min(23rem,100vw-1.5rem)] overflow-y-auto overscroll-contain rounded-card border border-hairline p-3 text-xs text-ink shadow-overlay data-[positioned]:visible"
        onBeforeToggle={(event) => {
          delete event.currentTarget.dataset.positioned;
          delete event.currentTarget.dataset.side;
        }}
        onToggle={(event) => {
          const popup = event.currentTarget;
          const visible = popup.matches(":popover-open");
          setOpen(visible);
          if (visible && trigger.current && positionControlPopover(popup, trigger.current)) {
            popup.querySelector<HTMLButtonElement>("button")?.focus({ preventScroll: true });
          }
        }}>
        <div className="space-y-3">
          <section className="space-y-1.5">
            <h2 className="font-medium text-muted">{t("collection.mobileSortTitle")}</h2>
            <div className="grid grid-cols-2 gap-1">
              {sortOptions.map((option) => (
                <Button key={option.key} type="button" size="xs"
                  variant={option.key === key ? "subtle" : "ghost"}
                  aria-pressed={option.key === key}
                  className="min-w-0 justify-between"
                  onClick={() => collection.toggleSort(option.key)}>
                  <span className="truncate">{option.label}</span>
                  {option.key === key && <DirectionIcon className="size-3" aria-hidden="true" />}
                </Button>
              ))}
            </div>
          </section>
          <section className="space-y-1.5 border-t border-hairline pt-2">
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
          <div className={cn("flex justify-between gap-2 border-t border-hairline pt-2", !filtered && "justify-end")}>
            {filtered && <Button type="button" variant="ghost" size="xs" onClick={collection.clearAllFilters}>
              {t("collection.clearAll")}
            </Button>}
            <Button type="button" variant="secondary" size="xs"
              onClick={() => { if (panel.current) closeControlPopover(panel.current); }}>
              {t("collection.mobileDone")}
            </Button>
          </div>
        </div>
      </div>
    </>
  );
}
