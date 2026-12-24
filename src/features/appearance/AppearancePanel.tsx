import { useState, type CSSProperties, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ChevronDown, Moon, RotateCcw, SlidersHorizontal, Sun, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { setAppLocale } from "@/i18n";
import {
  currentColors, defaults, hexColor, palettes, roleGroups, setRoleColor, updateAppearance,
  useAppearance, type ColorRole,
} from "@/lib/theme";

function Slider({ setting, min, max }: { setting: "contrast" | "opacity"; min: number; max: number }) {
  const { t } = useTranslation();
  const value = useAppearance()[setting];
  const label = t(`appearance.${setting}`);
  return (
    <label className="grid grid-cols-[1fr_3rem_39%] items-center gap-2 py-2">
      {label}
      <span className="rounded-badge bg-surface-subtle px-1 py-0.5 text-center font-mono text-[0.6875rem]">
        {value}%
      </span>
      <input type="range" min={min} max={max} step={5} value={value} aria-label={label}
        aria-valuetext={`${value}%`} className="vista-slider h-5 w-full cursor-pointer accent-accent"
        style={{ "--progress": `${(100 * (value - min)) / (max - min)}%` } as CSSProperties}
        onChange={(e) => updateAppearance({ [setting]: e.currentTarget.valueAsNumber })} />
    </label>
  );
}

function ColorField({ role, value, changed }: { role: ColorRole; value: string; changed: boolean }) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState<string | null>(null);
  const label = t(`appearance.roles.${role}`);
  return (
    <div className="flex min-h-8 items-center gap-2">
      <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2">
        <span
          className="relative size-4 shrink-0 overflow-hidden rounded-badge ring-1 ring-ink/15"
          style={{ backgroundColor: value }}
        >
          <input type="color" className="absolute inset-0 size-full cursor-pointer opacity-0"
            aria-label={label} value={value} onChange={(e) => setRoleColor(role, e.target.value)} />
        </span>
        <span className="leading-tight">{label}</span>
      </label>
      <input
        aria-label={t("appearance.hex", { role: label })}
        className="w-[9ch] rounded-badge bg-surface-subtle px-1 py-0.5 text-center font-mono text-[0.6875rem] uppercase tabular-nums focus:outline-accent"
        spellCheck={false}
        maxLength={7}
        value={draft ?? value}
        onChange={(e) => {
          const next = e.target.value;
          setDraft(next);
          const hex = next.startsWith("#") ? next : `#${next}`;
          if (hexColor.test(hex)) setRoleColor(role, hex.toLowerCase());
        }}
        onFocus={(e) => e.currentTarget.select()}
        onBlur={() => setDraft(null)}
        onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
      />
      <button type="button" disabled={!changed} onClick={() => setRoleColor(role)}
        className="grid size-6 shrink-0 cursor-pointer place-items-center rounded-badge text-muted hover:bg-surface-subtle disabled:cursor-default disabled:opacity-25"
        aria-label={t("appearance.resetRole", { role: label })}>
        <RotateCcw className="size-3" />
      </button>
    </div>
  );
}

function CustomColors() {
  const { t } = useTranslation();
  const theme = useAppearance();
  const colors = currentColors();
  return (
    <div className="divide-y divide-hairline rounded-card border border-hairline bg-surface/75 px-3">
      {Object.entries(roleGroups).map(([group, roles]) => (
        <fieldset key={group} className="py-1.5">
          <legend className="float-left mb-1 w-full pt-1 text-[0.6875rem] font-medium text-muted">
            {t(`appearance.${group}`)}
          </legend>
          <div className="clear-both">
            {roles.map((role) => (
              <ColorField key={role} role={role} value={colors[role]} changed={!!theme[theme.mode][role]} />
            ))}
          </div>
        </fieldset>
      ))}
    </div>
  );
}

function PresetColors() {
  const { t } = useTranslation();
  const { palette } = useAppearance();
  return (
    <div className="grid grid-cols-3 gap-2" role="group" aria-label={t("appearance.palette")}>
      {palettes.map((id) => (
        <button key={id} type="button" aria-pressed={palette === id} onClick={() => updateAppearance({ palette: id })}
          className="flex cursor-pointer flex-col items-center gap-2 rounded-card border border-hairline bg-surface/70 py-2.5 font-medium hover:border-muted/50 aria-pressed:border-accent aria-pressed:ring-1 aria-pressed:ring-accent">
          <span aria-hidden="true" className="flex gap-1.5">
            <span className="vista-theme vista-swatch size-7 rounded-full" data-vista-palette={id} />
            <span className="vista-theme vista-swatch dark size-7 rounded-full" data-vista-palette={id} />
          </span>
          {t(`appearance.${id}`)}
        </button>
      ))}
    </div>
  );
}

export function AppearancePanel({ extra, account, divider = true }: {
  extra?: ReactNode;
  account?: ReactNode;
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
        {account ? <div className="md:hidden">{account}</div> : null}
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
          <SegmentedControl
            options={[{ value: "light", label: t("appearance.light") }, { value: "dark", label: t("appearance.dark") }]}
            value={mode} ariaLabel={t("appearance.mode")}
            onChange={(next: "light" | "dark") => updateAppearance({ mode: next })} />
        </div>
        {custom ? <CustomColors key={mode} /> : <PresetColors />}
        <div className="divide-y divide-hairline rounded-card border border-hairline bg-surface/60 px-2.5">
          <Slider setting="contrast" min={50} max={200} />
          <Slider setting="opacity" min={40} max={100} />
        </div>
      </div>
    </div>
  );
}
