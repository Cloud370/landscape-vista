import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import { useVisualViewportBounds } from "@/lib/hooks/useVisualViewportBounds";
import { cn } from "@/lib/utils";
import { consumeControlEscape } from "./control-popover";

interface ResponsiveDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  subtitle?: string;
  headingActions?: ReactNode;
  earlySide?: boolean;
  flush?: boolean;
  closeLabel: string;
  size?: "default" | "compact";
  onCloseAutoFocus?: ComponentProps<typeof DialogPrimitive.Content>["onCloseAutoFocus"];
  children: ReactNode;
  footer?: ReactNode;
  variant?: "responsive" | "sheet";
}

export function ResponsiveDrawer({
  open,
  onOpenChange,
  title,
  subtitle,
  headingActions,
  earlySide = false,
  flush = false,
  closeLabel,
  size = "default",
  onCloseAutoFocus,
  children,
  footer,
  variant = "responsive",
}: ResponsiveDrawerProps) {
  const contentRef = useVisualViewportBounds<HTMLDivElement>();
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-40 glass-veil transition-opacity" />
        <DialogPrimitive.Content
          ref={contentRef}
          data-slot="drawer"
          data-size={size}
          onCloseAutoFocus={onCloseAutoFocus}
          onEscapeKeyDown={(event) => consumeControlEscape(
            event.target instanceof HTMLElement ? event.target.closest('[data-slot="drawer"]') : null, event,
          )}
          className={cn(
            "fixed inset-x-0 bottom-[var(--panel-viewport-bottom,0px)] z-50 flex max-h-[calc(var(--panel-viewport-height,100dvh)*.85)] flex-col rounded-t-[var(--radius-drawer)] border-t border-hairline glass-surface shadow-overlay outline-none",
            variant === "responsive" && (earlySide
              ? "sm:inset-y-2.5 sm:right-2.5 sm:left-auto sm:max-h-none sm:rounded-[var(--radius-drawer)] sm:border"
              : "md:inset-y-2.5 md:right-2.5 md:left-auto md:max-h-none md:rounded-[var(--radius-drawer)] md:border"),
            variant === "responsive" && (earlySide ? "sm:w-[400px]" : size === "compact" ? "md:w-[380px]" : "md:w-[400px]"),
          )}
        >
          <div className={cn("flex shrink-0 justify-center pt-2 pb-0.5", variant === "responsive" && (earlySide ? "sm:hidden" : "md:hidden"))}>
            <span aria-hidden="true" className="h-1 w-8 rounded-full bg-hairline" />
          </div>
          <div className="flex shrink-0 items-start justify-between gap-3 border-b border-hairline px-4 py-3">
            <div className="min-w-0 flex-1">
              <DialogPrimitive.Title className="[overflow-wrap:anywhere] text-sm font-semibold text-ink">
                {title}
              </DialogPrimitive.Title>
              {subtitle ? (
                <DialogPrimitive.Description className="mt-0.5 [overflow-wrap:anywhere] text-xs text-muted">
                  {subtitle}
                </DialogPrimitive.Description>
              ) : null}
            </div>
            {headingActions}
            <DialogPrimitive.Close
              aria-label={closeLabel}
              className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-[var(--radius-control)] text-muted transition-colors hover:bg-surface-subtle hover:text-ink"
            >
              <X className="h-3.5 w-3.5" />
            </DialogPrimitive.Close>
          </div>

          <div className={cn("min-h-0 flex-1", flush ? "flex flex-col" : "overflow-y-auto px-4 py-3.5")}>
            {children}
          </div>

          {footer ? (
            <div className="shrink-0 border-t border-hairline px-4 py-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] [&_>_div]:flex-wrap">
              {footer}
            </div>
          ) : null}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
