import type { ReactElement, ReactNode } from "react";
import { LogOut, UserRound } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { signOut, useSession } from "@/lib/api/session";

function hideAppearancePopover() {
  const popover = document.getElementById("vista-appearance") as (HTMLElement & { hidePopover?: () => void }) | null;
  popover?.hidePopover?.();
}

export function SignOutControl({ variant = "sidebar", accessory }: {
  variant?: "sidebar" | "rail" | "menu" | "button";
  accessory?: ReactNode;
}) {
  const { t } = useTranslation();
  const { username } = useSession();
  const displayName = username ?? "";

  const dialog = (trigger: ReactElement, triggerTooltip?: string) => (
    <ConfirmDialog
      title={t("auth.signOutTitle")}
      description={t("auth.signOutDescription")}
      confirmLabel={t("auth.signOut")}
      onConfirm={signOut}
      trigger={trigger}
      triggerTooltip={triggerTooltip}
    >
      <div className="mt-4 flex min-w-0 items-center gap-2 rounded-control border border-hairline bg-surface/70 px-3 py-2.5 text-[13px]">
        <UserRound className="size-4 shrink-0 text-muted" strokeWidth={1.6} />
        <span className="min-w-0 flex-1 font-medium">{displayName}</span>
        <span className="max-w-[65%] text-right font-mono text-xs text-muted">{window.location.host}</span>
      </div>
    </ConfirmDialog>
  );

  if (variant === "button") {
    return dialog(
      <Button type="button" size="sm" data-action="sign-out">
        <LogOut className="size-3.5 text-muted" strokeWidth={1.6} />
        {t("auth.signOut")}
      </Button>,
    );
  }

  if (variant === "rail") {
    const label = t("auth.signOut");
    return dialog(
      <Button type="button" size="icon" variant="ghost" data-slot="account" aria-label={label}>
        <LogOut className="size-4.5" strokeWidth={1.6} aria-hidden="true" />
      </Button>,
      label,
    );
  }

  if (variant === "menu") {
    return (
      <div className="flex items-center justify-between gap-2 border-b border-hairline pb-2.5">
        <span className="flex min-w-0 flex-1 items-center gap-2 text-xs font-medium text-ink">
          <UserRound className="size-3.5 shrink-0 text-muted" strokeWidth={1.6} />
          <span className="truncate">{displayName}</span>
        </span>
        {accessory}
        {dialog(
          <Button
            type="button"
            size="xs"
            variant="secondary"
            data-slot="account"
            aria-label={t("auth.account", { username: displayName })}
            onClick={hideAppearancePopover}
          >
            <LogOut className="size-3.5 text-muted" strokeWidth={1.6} />
            <span>{t("auth.signOut")}</span>
          </Button>,
        )}
      </div>
    );
  }

  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto_2.75rem] items-center">
      {dialog(
        <button
          type="button"
          data-slot="account"
          aria-label={t("auth.account", { username: displayName })}
          className="col-span-full row-start-1 grid h-11 cursor-pointer grid-cols-subgrid items-center border-t border-hairline text-xs font-medium text-muted outline-accent transition-colors hover:bg-surface/60 hover:text-ink focus-visible:outline-2"
        >
          <span className="flex min-w-0 items-center gap-2 pr-2 pl-4">
            <UserRound className="size-3.5 shrink-0 text-muted" strokeWidth={1.6} />
            <span className="truncate text-ink">{displayName}</span>
          </span>
          <LogOut className="col-start-3 mr-4 size-3.5 justify-self-end" strokeWidth={1.6} />
        </button>,
      )}
      {accessory && <div className="relative col-start-2 row-start-1">{accessory}</div>}
    </div>
  );
}
