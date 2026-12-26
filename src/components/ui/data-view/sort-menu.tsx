import { ArrowDown, ArrowUp } from "lucide-react";
import { useId } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { WorkbenchPopover } from "@/components/ui/workbench-popover";
import type { SortSpec } from "@/lib/domain/collection";
import type { ToolbarSortOption } from "./data-toolbar";

export function SortMenu({ sort, options, onSort, liveLock }: {
  sort: SortSpec;
  options: readonly ToolbarSortOption[];
  onSort: (key: string) => void;
  liveLock?: { manualPaused: boolean; toggleManualLock: () => void; applyPendingOrder: () => void };
}) {
  const { t } = useTranslation();
  const switchId = useId();
  const current = options.find((option) => option.key === sort.key);
  const Direction = sort.dir === "asc" ? ArrowUp : ArrowDown;

  return (
    <WorkbenchPopover label={t("collection.sortLabel")} trigger={{
      "data-action": liveLock ? "open-live-sort" : "open-sort",
      "aria-label": t("collection.currentSort", {
        field: current?.label ?? t("collection.sortLabel"),
        direction: t(sort.dir === "asc" ? "collection.sortAscending" : "collection.sortDescending"),
      }),
      children: <><span>{current?.label ?? t("collection.sortLabel")}</span><Direction className="size-3.5" aria-hidden="true" /></>,
    }}>
      {(close) => (
        <div className="grid gap-1">
          <h2 className="px-2 py-1 font-medium text-muted">{t("collection.sortLabel")}</h2>
          {options.map((option) => (
            <Button key={option.key} variant={option.key === sort.key ? "subtle" : "ghost"} size="sm"
              className="w-full justify-between" aria-pressed={option.key === sort.key}
              onClick={() => {
                onSort(option.key);
                if (!liveLock) close();
              }}>
              {option.label}
              {option.key === sort.key && <Direction className="size-3.5" aria-hidden="true" />}
            </Button>
          ))}
          {liveLock && <>
            <div className="mt-1 flex items-center justify-between gap-2 border-t border-hairline px-2 py-2">
              <label htmlFor={switchId}>{t("collection.autoSort")}</label>
              <Switch id={switchId} size="sm" checked={!liveLock.manualPaused} onCheckedChange={liveLock.toggleManualLock} />
            </div>
            <Button variant="ghost" size="sm" className="w-full justify-start"
              onClick={() => { liveLock.applyPendingOrder(); close(); }}>
              {t("collection.sortNow")}
            </Button>
          </>}
        </div>
      )}
    </WorkbenchPopover>
  );
}
