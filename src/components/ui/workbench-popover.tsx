import { useEffect, useId, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { Button } from "./button";
import { closeControlPopover, followControlPopover, positionControlPopover } from "./control-popover";

export function WorkbenchPopover({ trigger, label, width = "compact", onOpenChange, children }: {
  trigger: Omit<ComponentProps<typeof Button>, "ref" | "popoverTarget"> & { "data-action"?: string };
  label: string;
  width?: "compact" | "wide";
  onOpenChange?: (open: boolean) => void;
  children: ReactNode | ((close: () => void) => ReactNode);
}) {
  const id = useId();
  const anchorRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (open && panelRef.current && anchorRef.current) {
      return followControlPopover(panelRef.current, anchorRef.current);
    }
  }, [open]);
  const close = () => { if (panelRef.current) closeControlPopover(panelRef.current); };

  return (
    <>
      <Button type="button" variant="secondary" size="sm" {...trigger} ref={anchorRef} popoverTarget={id}
        aria-controls={id} aria-expanded={open} />
      <div id={id} ref={panelRef} popover="auto" data-slot="workbench-popover" role="group" aria-label={label}
        data-width={width}
        className="glass-surface invisible fixed inset-auto m-0 w-64 overflow-y-auto overscroll-contain rounded-card border border-hairline p-3 text-xs text-ink shadow-overlay data-[positioned]:visible data-[width=wide]:w-lg"
        onBeforeToggle={(event) => {
          if (event.target !== event.currentTarget) return;
          delete event.currentTarget.dataset.positioned;
          delete event.currentTarget.dataset.side;
        }}
        onToggle={(event) => {
          if (event.target !== event.currentTarget) return;
          const panel = event.currentTarget;
          const visible = panel.matches(":popover-open");
          setOpen(visible);
          onOpenChange?.(visible);
          if (visible && anchorRef.current && positionControlPopover(panel, anchorRef.current)) {
            panel.querySelector<HTMLElement>("button, input")?.focus({ preventScroll: true });
          }
        }}>
        {typeof children === "function" ? children(close) : children}
      </div>
    </>
  );
}
