import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ChevronDown, Moon, RotateCcw, SlidersHorizontal, Sun, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { setAppLocale } from "@/i18n";
import { defaults, updateAppearance, useAppearance } from "@/lib/theme";
import {
  AppearanceSliders,
  CustomColorEditor,
  ModeSwitch,
  PaletteGrid,
} from "./AppearanceControls";

export function AppearancePanel({ extra, account, accountOnDesktop = false, divider = true }: {
  extra?: ReactNode;
  account?: ReactNode;
  accountOnDesktop?: boolean;
  divider?: boolean;
}) {
  const { i18n, t } = useTranslation();
  const { palette, mode, custom } = useAppearance();
  const isZh = i18n.language === "zh-CN";
  const shortcuts = (
    <>
      <button type="button" onClick={() => setAppLocale(isZh ? "en-US" : "zh-CN")}
        className="size-8 cursor-pointer rounded-control font-medium text-muted hover:bg-surface-subtle hover:text-ink">
        {t("appearance.otherLanguage")}
      </button>
      <button type="button" aria-label={t("appearance.theme")}
        onClick={() => updateAppearance({ mode: mode === "dark" ? "light" : "dark" })}
        className="flex size-8 cursor-pointer items-center justify-center rounded-control text-muted hover:bg-surface-subtle hover:text-ink">
        {mode === "dark" ? <Sun className="size-3.5" /> : <Moon className="size-3.5" />}
      </button>
    </>
  );

  return (
    <div className="text-xs">
      <div className={`hidden items-center gap-1 lg:flex ${divider ? "mr-1 border-r border-hairline pr-2" : ""}`}>
        {extra}
        <button type="button" popoverTarget="vista-appearance"
          className="flex h-8 cursor-pointer items-center gap-1.5 rounded-control px-2 text-muted hover:bg-surface-subtle hover:text-ink">
          <span aria-hidden="true" data-vista-palette={custom ? undefined : palette} className="vista-swatch size-4 rounded-full" />
          {t("appearance.title")}
          <ChevronDown className="size-3" />
        </button>
        {shortcuts}
      </div>
      <div className="lg:hidden">
        <Button size="icon" popoverTarget="vista-appearance" aria-label={t("appearance.title")}>
          <SlidersHorizontal className="size-4 text-muted" strokeWidth={1.6} />
        </Button>
      </div>
      <div id="vista-appearance" popover="auto" aria-label={t("appearance.title")}
        className="fixed inset-auto top-14 right-3 m-0 max-h-[calc(100dvh-5rem)] w-[min(23rem,100vw-1.5rem)] space-y-3 overflow-y-auto overscroll-contain rounded-drawer border border-hairline glass-surface p-3.5 text-ink shadow-overlay lg:right-5">
        {account ? <div className={accountOnDesktop ? undefined : "md:hidden"}>{account}</div> : null}
        <div className="flex items-center gap-1 border-b border-hairline pb-2 lg:hidden">
          <div className="min-w-0 flex-1">{extra}</div>
          {shortcuts}
        </div>
        <div className="flex items-center gap-2">
          <h2 className="flex-1 text-sm font-semibold">{t("appearance.title")}</h2>
          <Button size="xs" variant="ghost" onClick={() => updateAppearance(defaults)}>
            <RotateCcw className="size-3" />
            {t("appearance.reset")}
          </Button>
          <Button size="icon" variant="ghost" popoverTarget="vista-appearance" popoverTargetAction="hide" aria-label={t("command.close")}>
            <X className="size-4" />
          </Button>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <SegmentedControl
            options={[{ value: "presets", label: t("appearance.presets") }, { value: "custom", label: t("appearance.custom") }]}
            value={custom ? "custom" : "presets"}
            ariaLabel={t("appearance.palette")}
            onChange={(value) => updateAppearance({ custom: value === "custom" })} />
          <ModeSwitch />
        </div>
        {custom ? <CustomColorEditor key={mode} /> : <PaletteGrid />}
        <AppearanceSliders />
      </div>
    </div>
  );
}
