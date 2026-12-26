import { useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ledgerText } from "../table";
import { cn } from "@/lib/utils";
import { followControlPopover, positionControlPopover } from "../control-popover";

export function CellOverflow({ count, clipped, children }: { count: number; clipped?: boolean; children: ReactNode }) {
  const { t } = useTranslation();
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const visible = count > 0 || clipped;

  useLayoutEffect(() => {
    if (!visible || !open || !panel.current || !trigger.current) return;
    if (!positionControlPopover(panel.current, trigger.current)) return;
    return followControlPopover(panel.current, trigger.current);
  }, [open, visible]);

  if (!visible) return null;
  return (
    <>
      <button
        ref={trigger}
        type="button"
        data-slot="cell-overflow"
        popoverTarget={id}
        aria-controls={id}
        aria-expanded={open}
        aria-label={count > 0 ? t("chipOverflow.showMore", { count }) : t("chipOverflow.details")}
        className="shrink-0 cursor-pointer rounded-sm px-0.5 font-mono text-xs font-medium text-accent outline-accent hover:underline focus-visible:outline-2"
      >
        {count > 0 ? `+${count}` : "…"}
      </button>
      <div
        ref={panel}
        id={id}
        popover="auto"
        data-control-popover
        className="glass-surface invisible fixed inset-auto m-0 w-max max-w-72 overflow-y-auto overscroll-contain rounded-card border border-hairline p-2.5 text-xs text-ink shadow-overlay [overflow-wrap:anywhere] data-[positioned]:visible"
        onBeforeToggle={(event) => {
          delete event.currentTarget.dataset.positioned;
          delete event.currentTarget.dataset.side;
        }}
        onToggle={(event) => setOpen(event.currentTarget.matches(":popover-open"))}
      >
        {open ? children : null}
      </div>
    </>
  );
}

export function CellTextList({
  values,
  detailValues = values,
  limit,
  empty,
  lines = 2,
}: {
  values: readonly string[];
  detailValues?: readonly string[];
  limit: number;
  empty: string;
  lines?: 1 | 2;
}) {
  const hidden = Math.max(0, values.length - limit);
  const preview = values.slice(0, limit).join(", ");
  const text = useRef<HTMLSpanElement>(null);
  const [clipped, setClipped] = useState(false);
  useLayoutEffect(() => {
    const node = text.current;
    if (!node || hidden > 0) return;

    function update() {
      if (!node) return;
      setClipped(node.scrollWidth > node.clientWidth || node.scrollHeight > node.clientHeight);
    }
    update();
    const observer = new ResizeObserver(update);
    observer.observe(node);
    return () => observer.disconnect();
  }, [hidden, preview]);

  if (!values.length) return <span className="text-muted">{empty}</span>;
  return (
    <div className="flex min-w-0 items-end gap-1 leading-tight">
      <span ref={text} className={cn(ledgerText.reading, "min-w-0 [overflow-wrap:anywhere]", lines === 1 ? "truncate" : "line-clamp-2")}>{preview}</span>
      <CellOverflow count={hidden} clipped={clipped || detailValues !== values}>
        <ul className="space-y-1 font-mono">
          {detailValues.map((value, index) => <li key={index}>{value}</li>)}
        </ul>
      </CellOverflow>
    </div>
  );
}
