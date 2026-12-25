import { useState, type CSSProperties } from "react";
import { useTranslation } from "react-i18next";
import { Check, RotateCcw } from "lucide-react";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { setAppLocale } from "@/i18n";
import {
  currentColors,
  hexColor,
  palettes,
  roleGroups,
  setRoleColor,
  updateAppearance,
  useAppearance,
  type ColorRole,
} from "@/lib/theme";
import { cn } from "@/lib/utils";

type ControlLayout = "compact" | "studio";

export function LanguageSwitch({ size = "xs" }: { size?: "xs" | "sm" }) {
  const { i18n, t } = useTranslation();
  const value = i18n.language === "zh-CN" ? "zh-CN" : "en-US";
  return (
    <SegmentedControl
      size={size}
      value={value}
      ariaLabel={t("appearanceStudio.language")}
      options={[
        { value: "zh-CN", label: t("appearanceStudio.languageZh") },
        { value: "en-US", label: t("appearanceStudio.languageEn") },
      ]}
      onChange={(next: "zh-CN" | "en-US") => setAppLocale(next)}
    />
  );
}

export function ModeSwitch({ size = "xs" }: { size?: "xs" | "sm" }) {
  const { t } = useTranslation();
  const { mode } = useAppearance();
  return (
    <SegmentedControl
      size={size}
      value={mode}
      ariaLabel={t("appearance.mode")}
      options={[
        { value: "light", label: t("appearance.light") },
        { value: "dark", label: t("appearance.dark") },
      ]}
      onChange={(next: "light" | "dark") => updateAppearance({ mode: next })}
    />
  );
}

export function PaletteGrid({ layout = "compact" }: { layout?: ControlLayout }) {
  const { t } = useTranslation();
  const { palette, custom } = useAppearance();
  const isStudio = layout === "studio";
  return (
    <div
      className={cn("grid gap-2", isStudio ? "grid-cols-2 sm:grid-cols-3" : "grid-cols-3")}
      role="group"
      aria-label={t("appearance.palette")}
      data-slot="palette-grid"
    >
      {palettes.map((id) => {
        const active = palette === id && !custom;
        return (
          <button
            key={id}
            type="button"
            data-palette={id}
            aria-pressed={active}
            onClick={() => updateAppearance({ palette: id, custom: false })}
            className={cn(
              "relative flex cursor-pointer flex-col items-center gap-2 rounded-card border border-hairline bg-surface/70 font-medium outline-accent transition-colors hover:border-muted/50 focus-visible:outline-2 aria-pressed:border-accent aria-pressed:ring-1 aria-pressed:ring-accent",
              isStudio ? "px-3 py-3 text-xs" : "py-2.5",
            )}
          >
            {isStudio && active ? (
              <span
                aria-hidden="true"
                className="absolute top-2 right-2 grid size-4 place-items-center rounded-full bg-accent text-on-accent"
              >
                <Check className="size-2.5" strokeWidth={2.4} />
              </span>
            ) : null}
            <span aria-hidden="true" className="flex gap-1.5">
              <span className="vista-theme vista-swatch size-7 rounded-full" data-vista-palette={id} />
              <span className="vista-theme vista-swatch dark size-7 rounded-full" data-vista-palette={id} />
            </span>
            <span>{t(`appearance.${id}`)}</span>
          </button>
        );
      })}
    </div>
  );
}

function ColorRoleField({
  role,
  value,
  changed,
  autoEnableCustom,
}: {
  role: ColorRole;
  value: string;
  changed: boolean;
  autoEnableCustom: boolean;
}) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState<string | null>(null);
  const label = t(`appearance.roles.${role}`);

  function applyHex(nextHex: string) {
    if (autoEnableCustom) updateAppearance({ custom: true });
    setRoleColor(role, nextHex);
  }

  return (
    <div className="flex min-h-8 items-center gap-2" data-color-role={role}>
      <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2">
        <span
          className="relative size-4 shrink-0 overflow-hidden rounded-badge ring-1 ring-ink/15"
          style={{ backgroundColor: value }}
        >
          <input
            type="color"
            className="absolute inset-0 size-full cursor-pointer opacity-0"
            aria-label={label}
            value={value}
            onChange={(e) => applyHex(e.target.value)}
          />
        </span>
        <span className="min-w-0 leading-tight [overflow-wrap:anywhere]">{label}</span>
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
          if (hexColor.test(hex)) applyHex(hex.toLowerCase());
        }}
        onFocus={(e) => e.currentTarget.select()}
        onBlur={() => setDraft(null)}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
        }}
      />
      <button
        type="button"
        disabled={!changed}
        onClick={() => setRoleColor(role)}
        className="grid size-6 shrink-0 cursor-pointer place-items-center rounded-badge text-muted outline-accent hover:bg-surface-subtle focus-visible:outline-2 disabled:cursor-default disabled:opacity-25"
        aria-label={t("appearance.resetRole", { role: label })}
      >
        <RotateCcw className="size-3" />
      </button>
    </div>
  );
}

export function CustomColorEditor({ layout = "compact" }: { layout?: ControlLayout }) {
  const { t } = useTranslation();
  const theme = useAppearance();
  const colors = currentColors();
  const isStudio = layout === "studio";
  return (
    <div
      data-slot="custom-color-editor"
      className={cn(
        "divide-y divide-hairline",
        isStudio ? "text-[13px]" : "rounded-card border border-hairline bg-surface/75 px-3",
      )}
    >
      {Object.entries(roleGroups).map(([group, roles]) => (
        <fieldset key={group} className={isStudio ? "py-3 first:pt-0 last:pb-0" : "py-1.5"}>
          <legend
            className={cn(
              "float-left w-full font-medium text-muted",
              isStudio ? "mb-2 text-xs" : "mb-1 pt-1 text-[0.6875rem]",
            )}
          >
            {t(`appearance.${group}`)}
          </legend>
          <div className={cn("clear-both", isStudio && "grid gap-x-6 gap-y-1 sm:grid-cols-2")}>
            {roles.map((role) => (
              <ColorRoleField
                key={role}
                role={role}
                value={colors[role]}
                changed={Boolean(theme[theme.mode][role])}
                autoEnableCustom={isStudio && !theme.custom}
              />
            ))}
          </div>
        </fieldset>
      ))}
    </div>
  );
}

function RangeSlider({
  setting,
  min,
  max,
  layout,
}: {
  setting: "contrast" | "opacity";
  min: number;
  max: number;
  layout: ControlLayout;
}) {
  const { t } = useTranslation();
  const value = useAppearance()[setting];
  const label = t(`appearance.${setting}`);
  return (
    <label
      className={cn(
        "grid items-center gap-2 py-2",
        layout === "studio"
          ? "grid-cols-[minmax(0,1fr)_3.25rem_minmax(7rem,46%)] text-[13px]"
          : "grid-cols-[1fr_3rem_39%]",
      )}
    >
      <span className="min-w-0 [overflow-wrap:anywhere]">{label}</span>
      <span className="rounded-badge bg-surface-subtle px-1 py-0.5 text-center font-mono text-[0.6875rem] tabular-nums">
        {value}%
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={5}
        value={value}
        aria-label={label}
        aria-valuetext={`${value}%`}
        data-setting={setting}
        className="vista-slider h-5 w-full cursor-pointer rounded-full accent-accent focus:outline-none focus-visible:ring-1 focus-visible:ring-accent"
        style={{ "--progress": `${(100 * (value - min)) / (max - min)}%` } as CSSProperties}
        onChange={(e) => updateAppearance({ [setting]: e.currentTarget.valueAsNumber })}
      />
    </label>
  );
}

export function AppearanceSliders({ layout = "compact" }: { layout?: ControlLayout }) {
  return (
    <div
      data-slot="appearance-sliders"
      className={cn(
        "divide-y divide-hairline",
        layout === "compact" && "rounded-card border border-hairline bg-surface/60 px-2.5",
      )}
    >
      <RangeSlider setting="contrast" min={50} max={200} layout={layout} />
      <RangeSlider setting="opacity" min={40} max={100} layout={layout} />
    </div>
  );
}
