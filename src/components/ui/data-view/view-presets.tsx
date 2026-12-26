import { Fragment, useLayoutEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";

export interface ViewPresetItem {
  id: string;
  label: string;
  count?: number;
  disabled?: boolean;
  dividerBefore?: boolean;
}

interface ViewPresetsProps {
  items: readonly ViewPresetItem[];
  value: string | null;
  onChange: (id: string) => void;
  ariaLabel: string;
  wrap?: boolean;
  className?: string;
}

export function ViewPresets({
  items,
  value,
  onChange,
  ariaLabel,
  wrap = false,
  className,
}: ViewPresetsProps) {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const [canScroll, setCanScroll] = useState({ left: false, right: false });

  useLayoutEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller || wrap) return;

    const update = () => {
      const left = scroller.scrollLeft > 1;
      const right = scroller.scrollWidth - scroller.clientWidth - scroller.scrollLeft > 1;
      setCanScroll((prev) => prev.left === left && prev.right === right ? prev : { left, right });
    };

    const observer = new ResizeObserver(update);
    observer.observe(scroller);
    Array.from(scroller.children).forEach((item) => observer.observe(item));
    scroller.addEventListener("scroll", update, { passive: true });
    update();
    return () => {
      observer.disconnect();
      scroller.removeEventListener("scroll", update);
    };
  }, [items, wrap]);

  if (items.length === 0) return null;

  return (
    <div className={cn("relative min-w-0 max-w-full", className)}>
      <div
        ref={scrollerRef}
        data-slot="view-presets"
        role="tablist"
        aria-label={ariaLabel}
        className={cn("flex max-w-full items-center gap-1 py-0.5",
          wrap ? "flex-wrap" : "overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
        )}
      >
        {items.map((item) => {
          const active = item.id === value;
          const disabled = Boolean(item.disabled && !active);
          return (
            <Fragment key={item.id}>
              {item.dividerBefore ? (
                <span
                  aria-hidden="true"
                  data-slot="view-preset-divider"
                  className="mx-1 h-4 w-px shrink-0 bg-hairline"
                />
              ) : null}
              <button
                type="button"
                role="tab"
                aria-selected={active}
                disabled={disabled}
                onClick={() => onChange(item.id)}
                className={cn(
                  "inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-control border px-2.5 text-xs font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-accent",
                  active
                    ? "border-accent/25 bg-accent-soft text-accent"
                    : "border-transparent bg-surface-subtle/75 text-muted hover:bg-surface-subtle hover:text-ink",
                  disabled && "cursor-not-allowed opacity-50 hover:bg-surface-subtle/75 hover:text-muted",
                )}
              >
                <span>{item.label}</span>
                {item.count !== undefined ? (
                  <span
                    className={cn(
                      "text-[0.6875rem] tabular-nums",
                      active ? "text-accent/80" : "text-hint",
                    )}
                  >
                    {item.count}
                  </span>
                ) : null}
              </button>
            </Fragment>
          );
        })}
      </div>
      {!wrap && canScroll.left ? (
        <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-0 w-5 bg-linear-to-r from-surface to-transparent" />
      ) : null}
      {!wrap && canScroll.right ? (
        <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 right-0 w-5 bg-linear-to-l from-surface to-transparent" />
      ) : null}
    </div>
  );
}
