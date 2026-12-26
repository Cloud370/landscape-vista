import { useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";
import { Button } from "./button";

interface ChipItem {
  key: string;
  content: ReactNode;
}

export function ChipOverflow({ items, maxVisible = 5, selectedKey, wrap = false }: {
  items: readonly ChipItem[];
  maxVisible?: number;
  selectedKey?: string;
  wrap?: boolean;
}) {
  const { t } = useTranslation();
  const listId = useId();
  const [expanded, setExpanded] = useState(false);
  const strip = useRef<HTMLUListElement>(null);
  const selection = useRef<HTMLLIElement>(null);
  const limit = Math.max(1, Math.floor(maxVisible));
  const extra = Math.max(0, items.length - limit);
  const showAll = expanded && extra > 0;
  const selectedIndex = items.findIndex(({ key }) => key === selectedKey);
  const shown = showAll || !extra ? items : items.slice(0, limit);
  const visible = !showAll && selectedIndex >= limit
    ? [...shown.slice(0, -1), items[selectedIndex]!]
    : shown;

  useLayoutEffect(() => {
    const list = strip.current;
    const selected = selection.current;
    if (showAll || wrap || !list || !selected) return;

    function revealSelection() {
      if (!list || !selected) return;
      const bounds = list.getBoundingClientRect();
      const item = selected.getBoundingClientRect();
      if (item.left < bounds.left) list.scrollLeft += item.left - bounds.left;
      else if (item.right > bounds.right) list.scrollLeft += item.right - bounds.right;
    }

    revealSelection();
    const observer = new ResizeObserver(revealSelection);
    observer.observe(list);
    observer.observe(selected);
    return () => observer.disconnect();
  }, [limit, selectedKey, selectedIndex, showAll, wrap]);

  if (!items.length) return null;

  return (
    <div data-slot="chip-overflow" className={cn("flex min-w-0 items-center gap-1.5", (showAll || wrap) && "flex-wrap")}>
      <ul ref={strip} id={listId} className={cn(
        "flex min-w-0 items-center gap-1.5",
        showAll || wrap ? "flex-wrap" : "overflow-x-auto overscroll-x-contain whitespace-nowrap",
      )}>
        {visible.map(({ key, content }) => <li key={key} ref={key === selectedKey ? selection : undefined} className="shrink-0">{content}</li>)}
      </ul>
      {extra > 0 ? (
        <Button
          type="button"
          variant="ghost"
          size="xs"
          aria-label={t(showAll ? "chipOverflow.showLess" : "chipOverflow.showMore", { count: extra })}
          aria-expanded={showAll}
          aria-controls={listId}
          onClick={() => setExpanded(!showAll)}
        >
          {showAll ? t("chipOverflow.less") : `+${extra}`}
        </Button>
      ) : null}
    </div>
  );
}
