import {
  createContext, lazy, Suspense, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState,
  type CSSProperties, type ReactNode,
} from "react";
import { useMediaQuery } from "@/lib/hooks/useMediaQuery";

const RouterTerminalDock = lazy(() => import("./RouterTerminalDock"));
export const TERMINAL_DOCK_ID = "router-terminal-dock";

type DockEdge = "bottom" | "right";
type TerminalPreference = { edge: DockEdge; bottom: number; right: number; shell: string };

const storageKey = "vista:terminal-dock";
const defaults: TerminalPreference = { edge: "bottom", bottom: 320, right: 440, shell: "" };

function readPreference(): TerminalPreference {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) ?? "null") as Partial<TerminalPreference> | null;
    const size = (edge: DockEdge) => {
      const value = saved?.[edge];
      return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : defaults[edge];
    };
    return {
      edge: saved?.edge === "right" ? "right" : "bottom",
      bottom: size("bottom"),
      right: size("right"),
      shell: typeof saved?.shell === "string" ? saved.shell : defaults.shell,
    };
  } catch {
    return defaults;
  }
}

const TerminalContext = createContext<{
  visible: boolean;
  mounted: boolean;
  maximized: boolean;
  rightDocked: boolean;
  liveCount: number;
  unread: boolean;
  show: (trigger?: HTMLElement) => void;
  hide: () => void;
  toggle: (trigger?: HTMLElement) => void;
} | null>(null);

export function useGlobalTerminal() {
  const terminal = useContext(TerminalContext);
  if (!terminal) throw new Error("The terminal requires the authenticated workspace");
  return terminal;
}

export function GlobalTerminalProvider({ children, sidebarWidth }: { children: ReactNode; sidebarWidth: number }) {
  const desktop = useMediaQuery("(min-width: 48rem)", false);
  const touchLayout = useMediaQuery("(pointer: coarse), (max-height: 500px)");
  const touch = !desktop || touchLayout;
  const [preference, setPreference] = useState(readPreference);
  const [maximized, setMaximized] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [visible, setVisible] = useState(false);
  const [liveCount, setLiveCount] = useState(0);
  const [unread, setUnread] = useState(false);
  const opener = useRef<HTMLElement>(null);
  const visibleRef = useRef(false);
  const edge = desktop ? preference.edge : "bottom";

  useEffect(() => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(preference));
    } catch {
      // Retain the preference for this workspace when storage is unavailable.
    }
  }, [preference]);

  const show = useCallback((trigger?: HTMLElement) => {
    const focused = document.activeElement;
    if (!visibleRef.current) {
      opener.current = trigger ?? (focused instanceof HTMLElement && focused !== document.body ? focused : null);
    }
    visibleRef.current = true;
    setMounted(true);
    setVisible(true);
    setUnread(false);
  }, []);

  const hide = useCallback(() => {
    visibleRef.current = false;
    setVisible(false);
    const target = opener.current;
    if (target?.isConnected && target.getClientRects().length) target.focus({ preventScroll: true });
    else document.querySelector<HTMLElement>('[data-action="toggle-terminal-header"]')?.focus({ preventScroll: true });
  }, []);

  const toggle = useCallback((trigger?: HTMLElement) => {
    if (visibleRef.current) hide();
    else show(trigger);
  }, [hide, show]);

  const onOutput = useCallback(() => {
    if (!visibleRef.current) setUnread(true);
  }, []);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented || event.repeat || event.isComposing
        || !event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || event.code !== "Backquote") return;
      const target = event.target;
      if (target instanceof Element && target.closest('input, textarea, select, [contenteditable], [data-terminal-input]')) return;
      if (document.querySelector('[role="dialog"][aria-modal="true"], :popover-open')) return;
      event.preventDefault();
      toggle();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [toggle]);

  // Portalled workspaces and the dock must reserve the same space.
  const size = preference[edge];
  useLayoutEffect(() => {
    if (!visible) return;
    const root = document.documentElement;
    root.style.setProperty("--terminal-size", `${size}px`);
    return () => { root.style.removeProperty("--terminal-size"); };
  }, [visible, size]);

  const terminal = useMemo(() => ({
    visible, mounted, liveCount, unread, show, hide, toggle,
    maximized: visible && maximized,
    rightDocked: visible && edge === "right",
  }), [visible, mounted, liveCount, unread, show, hide, toggle, maximized, edge]);

  return (
    <TerminalContext.Provider value={terminal}>
      <div data-slot="terminal-workspace" data-terminal-edge={visible ? edge : undefined}
        data-terminal-maximized={maximized}
        style={{ "--terminal-sidebar": `${sidebarWidth}px` } as CSSProperties}>
        {children}
        {mounted && <Suspense fallback={null}>
          <RouterTerminalDock edge={edge} desktop={desktop} touch={touch} maximized={maximized} shell={preference.shell}
            onSize={(pixels) => {
              setMaximized(false);
              setPreference((current) => ({ ...current, [edge]: pixels }));
            }}
            onToggleEdge={() => setPreference((current) => ({ ...current, edge: current.edge === "right" ? "bottom" : "right" }))}
            onToggleMaximize={() => setMaximized((current) => !current)}
            onShellChange={(shell) => setPreference((current) => ({ ...current, shell }))}
            onLiveCount={setLiveCount} onOutput={onOutput} />
        </Suspense>}
      </div>
    </TerminalContext.Provider>
  );
}
