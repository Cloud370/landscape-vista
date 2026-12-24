import { useSyncExternalStore } from "react";
import { z } from "zod";
import "./palettes.css";

export const palettes = ["vista", "sea", "pine", "rose", "sand", "iris"] as const;
export const roleGroups = {
  surfaces: ["canvas", "rail", "paper", "overlay", "line"],
  text: ["ink", "muted"],
  data: ["accent", "a", "b", "c"],
} as const;
const roles = Object.values(roleGroups).flat();
export type ColorRole = (typeof roles)[number];
export const hexColor = /^#[0-9a-f]{6}$/i;
const overrides = z.partialRecord(z.enum(roles), z.string().regex(hexColor));
const schema = z.object({
  palette: z.enum(palettes),
  mode: z.enum(["light", "dark"]),
  custom: z.boolean(),
  contrast: z.number().int().min(50).max(200),
  opacity: z.number().int().min(40).max(100),
  light: overrides,
  dark: overrides,
});
type Appearance = z.infer<typeof schema>;
export const defaults: Appearance = {
  mode: "light", palette: "vista", custom: false, contrast: 100, opacity: 80, light: {}, dark: {},
};

const key = "landscape_vista_appearance_v1";
const listeners = new Set<() => void>();
let current = defaults;

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useAppearance() {
  return useSyncExternalStore(subscribe, () => current);
}

function variable(role: ColorRole) {
  return role === "overlay" ? "--vista-surface-overlay" : `--palette-${role}`;
}

function apply(theme: Appearance) {
  current = theme;
  const root = document.documentElement;
  root.classList.toggle("dark", theme.mode === "dark");
  root.dataset.vistaPalette = theme.palette;
  root.style.setProperty("--vista-contrast", `${theme.contrast}%`);
  root.style.setProperty("--vista-glass-opacity", `${theme.opacity}%`);
  for (const filter of ["--vista-glass-filter", "--vista-veil-filter"]) {
    root.style.setProperty(filter, theme.opacity === 100 ? "none" : "");
  }
  for (const role of roles) {
    const color = theme.custom ? theme[theme.mode][role] : undefined;
    root.style.setProperty(variable(role), color ?? "");
  }
  for (const notify of listeners) notify();
}

export function initializeAppearance() {
  try {
    const saved = schema.safeParse(JSON.parse(localStorage.getItem(key) ?? "null"));
    apply(saved.success ? saved.data : defaults);
  } catch {
    apply(defaults);
  }
}

export function updateAppearance(patch: Partial<Appearance>) {
  apply({ ...current, ...patch });
  try {
    localStorage.setItem(key, JSON.stringify(current));
  } catch {
    // Storage can be disabled. Keep edits in memory for this tab.
  }
}

export function setRoleColor(role: ColorRole, color?: string) {
  const colors = { ...current[current.mode] };
  if (color === undefined) delete colors[role];
  else if (hexColor.test(color)) colors[role] = color;
  else return;
  updateAppearance({ [current.mode]: colors });
}

// The native color input needs sRGB hex, including for inherited CSS color-mix values.
export function currentColors() {
  const styles = getComputedStyle(document.documentElement);
  const ctx = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
  const colors = {} as Record<ColorRole, string>;
  for (const role of roles) {
    ctx.fillStyle = styles.getPropertyValue(variable(role)).trim();
    ctx.fillRect(0, 0, 1, 1);
    const [r = 0, g = 0, b = 0] = ctx.getImageData(0, 0, 1, 1).data;
    colors[role] = "#" + [r, g, b].map((c) => c.toString(16).padStart(2, "0")).join("");
  }
  return colors;
}
