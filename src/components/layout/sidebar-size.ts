export type SidebarMode = "hidden" | "rail" | "expanded";

export const SIDEBAR_ID = "vista-sidebar";
export const SIDEBAR_STORAGE_KEY = "landscape_vista_sidebar_v1";
const SIDEBAR_RAIL_WIDTH = 56;
export const SIDEBAR_DEFAULT_WIDTH = 236;
export const SIDEBAR_MIN_WIDTH = 216;
export const SIDEBAR_MAX_WIDTH = 280;

interface SidebarPreference {
  mode: SidebarMode;
  expandedWidth: number;
  expandedOnCompact?: boolean;
}

export const nextSidebarMode: Record<SidebarMode, SidebarMode> = {
  expanded: "rail",
  rail: "hidden",
  hidden: "expanded",
};

export function clampSidebarWidth(width: number) {
  return Math.min(SIDEBAR_MAX_WIDTH, Math.max(SIDEBAR_MIN_WIDTH, Math.round(width)));
}

export function sidebarModeForDrag(width: number): SidebarMode {
  if (width < 36) return "hidden";
  return width <= 140 ? "rail" : "expanded";
}

export function sidebarWidth(mode: SidebarMode, expandedWidth: number) {
  if (mode === "hidden") return 0;
  return mode === "rail" ? SIDEBAR_RAIL_WIDTH : clampSidebarWidth(expandedWidth);
}

export function resolveSidebarMode(preference: SidebarPreference | null, wide: boolean): SidebarMode {
  if (!preference) return wide ? "expanded" : "rail";
  if (preference.mode === "expanded" && !wide && !preference.expandedOnCompact) return "rail";
  return preference.mode;
}

export function parseSidebarPreference(raw: string | null): SidebarPreference | null {
  try {
    const saved = JSON.parse(raw ?? "null");
    if (saved?.mode !== "hidden" && saved?.mode !== "rail" && saved?.mode !== "expanded") return null;
    return {
      mode: saved.mode,
      expandedWidth: Number.isFinite(saved.expandedWidth)
        ? clampSidebarWidth(saved.expandedWidth)
        : SIDEBAR_DEFAULT_WIDTH,
      ...(saved.expandedOnCompact === true ? { expandedOnCompact: true } : {}),
    };
  } catch {
    return null;
  }
}
