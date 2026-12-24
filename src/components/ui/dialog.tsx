import * as Dialog from "@radix-ui/react-dialog";
import { useTranslation } from "react-i18next";
import type { ReactElement, ReactNode } from "react";
import { Button } from "./button";

interface ConfirmDialogProps {
  trigger: ReactElement;
  title: string;
  description: string;
  children?: ReactNode;
  confirmLabel: string;
  onConfirm: () => void;
}

export function ConfirmDialog({ trigger, title, description, children, confirmLabel, onConfirm }: ConfirmDialogProps) {
  const { t } = useTranslation();
  return (
    <Dialog.Root>
      <Dialog.Trigger asChild>{trigger}</Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay data-slot="dialog-overlay" className="fixed inset-0 z-40 glass-veil" />
        <Dialog.Content
          data-slot="dialog"
          className="fixed inset-0 z-50 m-auto h-fit max-h-[calc(100dvh-2rem)] w-[min(23rem,100vw-2rem)] overflow-y-auto overscroll-contain rounded-drawer border border-hairline glass-surface text-ink shadow-overlay outline-none"
        >
          <div className="space-y-2 p-5 [overflow-wrap:anywhere]">
            <Dialog.Title className="text-base font-semibold tracking-tight">{title}</Dialog.Title>
            <Dialog.Description className="text-[13px] leading-5 text-muted">{description}</Dialog.Description>
            {children}
          </div>
          <div data-slot="dialog-footer" className="flex flex-wrap justify-end gap-2 border-t border-hairline px-5 py-3">
            <Dialog.Close asChild>
              <Button type="button" size="sm">{t("forms.cancel")}</Button>
            </Dialog.Close>
            <Dialog.Close asChild>
              <Button type="button" size="sm" variant="primary" onClick={onConfirm}>{confirmLabel}</Button>
            </Dialog.Close>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
