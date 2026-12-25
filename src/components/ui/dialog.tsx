import * as Dialog from "@radix-ui/react-dialog";
import { useTranslation } from "react-i18next";
import type { ReactElement, ReactNode } from "react";
import { cn } from "@/lib/utils";
import { Button } from "./button";

interface DialogProps {
  trigger: ReactElement;
  title: ReactNode;
  description: string;
  children?: ReactNode;
}

export const DialogClose = Dialog.Close;

export function ModalDialog({ trigger, title, description, children, footer, compact }: DialogProps & {
  footer: ReactNode;
  compact?: boolean;
}) {
  return (
    <Dialog.Root>
      <Dialog.Trigger asChild>{trigger}</Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay data-slot="dialog-overlay" className="fixed inset-0 z-40 glass-veil" />
        <Dialog.Content
          data-slot="dialog"
          className={cn(
            "fixed inset-0 z-50 m-auto h-fit max-h-[calc(100dvh-2rem)] overflow-y-auto overscroll-contain rounded-drawer border border-hairline glass-surface text-ink shadow-overlay outline-none",
            compact ? "w-[min(23rem,100vw-2rem)]" : "w-[min(29rem,100vw-2rem)]",
          )}
        >
          <div className="space-y-2 p-5 [overflow-wrap:anywhere]">
            <Dialog.Title className="text-base font-semibold tracking-tight">{title}</Dialog.Title>
            <Dialog.Description className="text-[13px] leading-5 text-muted">{description}</Dialog.Description>
            {children}
          </div>
          <div data-slot="dialog-footer" className="flex flex-wrap items-center justify-end gap-2 border-t border-hairline px-5 py-3">
            {footer}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function ConfirmDialog({ confirmLabel, onConfirm, ...props }: DialogProps & {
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
