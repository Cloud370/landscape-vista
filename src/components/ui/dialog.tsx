import * as Dialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useCallback, useRef, type ReactElement, type ReactNode } from "react";
import { useVisualViewportBounds } from "@/lib/hooks/useVisualViewportBounds";
import { cn } from "@/lib/utils";
import { consumeControlEscape } from "./control-popover";
import { Button } from "./button";
import { Tooltip } from "./tooltip";

type ModalSize = "compact" | "default" | "wide";

interface DialogProps {
  trigger?: ReactElement;
  triggerTooltip?: string;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  title: ReactNode;
  description?: ReactNode;
  closeLabel?: string;
  children?: ReactNode;
}

export const DialogClose = Dialog.Close;

export function ModalDialog({
  trigger,
  triggerTooltip,
  open,
  onOpenChange,
  title,
  description,
  closeLabel,
  children,
  footer,
  compact,
  size,
}: DialogProps & {
  footer?: ReactNode;
  compact?: boolean;
  size?: ModalSize;
}) {
  const contentRef = useRef<HTMLDivElement>(null);
  const viewportRef = useVisualViewportBounds<HTMLDivElement>();
  const setContent = useCallback((element: HTMLDivElement | null) => {
    contentRef.current = element;
    const stop = viewportRef(element);
    return () => {
      stop?.();
      contentRef.current = null;
    };
  }, [viewportRef]);
  const previousFocus = useRef<HTMLElement | null>(null);
  const resolvedSize: ModalSize = size ?? (compact ? "compact" : "default");
  const isWide = resolvedSize === "wide";
  const triggerButton = trigger ? <Dialog.Trigger asChild>{trigger}</Dialog.Trigger> : null;

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      {triggerTooltip && triggerButton ? (
        <Tooltip content={triggerTooltip}>{triggerButton}</Tooltip>
      ) : triggerButton}
      <Dialog.Portal>
        <Dialog.Overlay data-slot="dialog-overlay" className="fixed inset-0 z-40 glass-veil" />
        <Dialog.Content
          ref={setContent}
          onOpenAutoFocus={() => {
            const focused = document.activeElement;
            previousFocus.current = !trigger && focused instanceof HTMLElement ? focused : null;
          }}
          onCloseAutoFocus={(event) => {
            const focused = previousFocus.current;
            previousFocus.current = null;
            if (focused?.isConnected) {
              event.preventDefault();
              focused.focus({ preventScroll: true });
            }
          }}
          onEscapeKeyDown={(event) => consumeControlEscape(contentRef.current, event)}
          data-slot="dialog"
          data-size={resolvedSize}
          className={cn(
            "fixed z-50 border border-hairline glass-surface text-ink shadow-overlay outline-none",
            isWide
              ? "inset-x-0 bottom-[var(--panel-viewport-bottom,0px)] flex max-h-[calc(var(--panel-viewport-height,100dvh)*.88)] flex-col rounded-t-[var(--radius-drawer)] border-x-0 border-b-0 md:inset-0 md:m-auto md:h-fit md:max-h-[min(86dvh,46rem)] md:w-[min(38rem,100vw-2rem)] md:rounded-[var(--radius-drawer)] md:border"
              : cn(
                  "inset-0 m-auto h-fit max-h-[calc(100dvh-2rem)] overflow-y-auto overscroll-contain rounded-drawer",
                  resolvedSize === "compact" ? "w-[min(23rem,100vw-2rem)]" : "w-[min(29rem,100vw-2rem)]",
                ),
          )}
        >
          {isWide ? (
            <>
              <div className="flex shrink-0 justify-center pt-2 pb-0.5 md:hidden">
                <span aria-hidden="true" className="h-1 w-8 rounded-full bg-hairline" />
              </div>
              <div className="flex shrink-0 items-start justify-between gap-3 border-b border-hairline px-5 py-3.5">
                <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                  <Dialog.Title className="text-base font-semibold tracking-tight">{title}</Dialog.Title>
                  {description ? (
                    <Dialog.Description className="mt-0.5 text-xs leading-5 text-muted">
                      {description}
                    </Dialog.Description>
                  ) : null}
                </div>
                {closeLabel ? (
                  <Dialog.Close
                    aria-label={closeLabel}
                    className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-[var(--radius-control)] text-muted transition-colors hover:bg-surface-subtle hover:text-ink focus:outline-none focus-visible:ring-1 focus-visible:ring-accent"
                  >
                    <X className="h-3.5 w-3.5" />
                  </Dialog.Close>
                ) : null}
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4 [overflow-wrap:anywhere]">
                {children}
              </div>
            </>
          ) : (
            <div className="space-y-2 p-5 [overflow-wrap:anywhere]">
              <div className="flex items-start justify-between gap-3">
                <Dialog.Title className="min-w-0 flex-1 text-base font-semibold tracking-tight">
                  {title}
                </Dialog.Title>
                {closeLabel ? (
                  <Dialog.Close
                    aria-label={closeLabel}
                    className="-mr-1 -mt-0.5 flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-[var(--radius-control)] text-muted transition-colors hover:bg-surface-subtle hover:text-ink focus:outline-none focus-visible:ring-1 focus-visible:ring-accent"
                  >
                    <X className="h-3.5 w-3.5" />
                  </Dialog.Close>
                ) : null}
              </div>
              {description ? (
                <Dialog.Description className="text-[13px] leading-5 text-muted">
                  {description}
                </Dialog.Description>
              ) : null}
              {children}
            </div>
          )}
          {footer ? (
            <div
              data-slot="dialog-footer"
              className={cn(
                "flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-hairline px-5 py-3",
                isWide && "pb-[max(0.75rem,env(safe-area-inset-bottom))] md:py-3",
              )}
            >
              {footer}
            </div>
          ) : null}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function ConfirmDialog({ confirmLabel, onConfirm, ...props }: DialogProps & {
  description: string;
  confirmLabel: string;
  onConfirm: () => void;
}) {
  const { t } = useTranslation();
  return (
    <ModalDialog
      {...props}
      compact
      footer={
        <>
          <DialogClose asChild>
            <Button type="button" size="sm">{t("forms.cancel")}</Button>
          </DialogClose>
          <DialogClose asChild>
            <Button type="button" size="sm" variant="primary" onClick={onConfirm}>{confirmLabel}</Button>
          </DialogClose>
        </>
      }
    />
  );
}
