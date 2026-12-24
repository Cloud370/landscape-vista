import type { ReactElement } from "react";
import { LogOut, UserRound } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { signOut, useSession } from "@/lib/api/session";

function hideAppearancePopover() {
  const popover = document.getElementById("vista-appearance") as (HTMLElement & { hidePopover?: () => void }) | null;
  popover?.hidePopover?.();
}

export function SignOutControl({ variant = "sidebar" }: { variant?: "sidebar" | "menu" }) {
  const { t } = useTranslation();
  const { username } = useSession();
  const displayName = username ?? "";

  const dialog = (trigger: ReactElement) => (
    <ConfirmDialog
      title={t("auth.signOutTitle")}
      description={t("auth.signOutDescription")}
      confirmLabel={t("auth.signOut")}
      onConfirm={signOut}
      trigger={trigger}
    >
      <div className="mt-4 flex min-w-0 items-center gap-2 rounded-control border border-hairline bg-surface/70 px-3 py-2.5 text-[13px]">
        <UserRound className="size-4 shrink-0 text-muted" strokeWidth={1.6} />
        <span className="min-w-0 flex-1 font-medium">{displayName}</span>
        <span className="max-w-[65%] text-right font-mono text-xs text-muted">{window.location.host}</span>
      </div>
    </ConfirmDialog>
  );

  if (variant === "menu") {
    return (
      <div className="flex items-center justify-between gap-2 border-b border-hairline pb-2.5">
        <span className="flex min-w-0 items-center gap-2 text-xs font-medium text-ink">
          <UserRound className="size-3.5 shrink-0 text-muted" strokeWidth={1.6} />
          <span className="truncate">{displayName}</span>
        </span>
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

  return dialog(
    <button
      type="button"
      data-slot="account"
      aria-label={t("auth.account", { username: displayName })}
      className="flex h-11 w-full cursor-pointer items-center justify-between gap-2 border-t border-hairline px-4 text-xs font-medium text-muted outline-accent transition-colors hover:bg-surface/60 hover:text-ink focus-visible:outline-2"
    >
      <span className="flex min-w-0 items-center gap-2">
        <UserRound className="size-3.5 shrink-0 text-muted" strokeWidth={1.6} />
        <span className="truncate text-ink">{displayName}</span>
      </span>
      <LogOut className="size-3.5 shrink-0" strokeWidth={1.6} />
    </button>,
  );
}
