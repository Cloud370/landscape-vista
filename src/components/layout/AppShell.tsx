import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router";
import { useTranslation } from "react-i18next";
import { GuideNavigation, useGuideNavigation } from "@/components/ui/guide-navigation";
import {
  useOverviewQuery,
  useOverviewShellSummary,
} from "@/features/overview/useOverviewQuery";
import { CompatibilityBanner, VersionPill } from "@/features/system/RouterCompatibility";
import { useRouterSystemQuery } from "@/features/system/useRouterSystemQuery";
import { guides } from "@/lib/guide/registry";
import { useMediaQuery } from "@/lib/hooks/useMediaQuery";
import { cn } from "@/lib/utils";
import { TOP_ROUTES } from "@/router/routes";
import { Sidebar } from "./Sidebar";
import {
  clampSidebarWidth, parseSidebarPreference, resolveSidebarMode, SIDEBAR_DEFAULT_WIDTH, SIDEBAR_STORAGE_KEY,
  type SidebarMode,
} from "./sidebar-size";
import { WorkspaceHeader } from "./WorkspaceHeader";

const CommandPaletteDrawer = lazy(() =>
  import("./CommandPaletteDrawer").then((mod) => ({ default: mod.CommandPaletteDrawer })),
);
const DomainTraceDrawer = lazy(() =>
  import("@/features/diagnostics/DomainTraceDrawer").then((mod) => ({ default: mod.DomainTraceDrawer })),
);

function readSidebarPreference() {
  try {
    return parseSidebarPreference(localStorage.getItem(SIDEBAR_STORAGE_KEY));
  } catch {
    return null;
  }
}

function ShellDrawersSlot({
  drawer,
  hasTraceGuide,
  onCloseDrawer,
  onTraceOpenChange,
  onManageNetwork,
}: {
  drawer: "command" | "trace" | null;
  hasTraceGuide: boolean;
  onCloseDrawer: () => void;
  onTraceOpenChange: (open: boolean) => void;
  onManageNetwork: () => void;
}) {
  const { data } = useOverviewQuery({ paused: true });
  return (
    <>
      {drawer === "command" ? (
        <Suspense fallback={null}>
          <CommandPaletteDrawer data={data} onClose={onCloseDrawer} />
        </Suspense>
      ) : null}
      {data && (drawer === "trace" || hasTraceGuide) ? (
        <Suspense fallback={null}>
          <DomainTraceDrawer
            open
            onOpenChange={onTraceOpenChange}
            snapshot={data}
            initialDomain={__VISTA_MOCK__ ? "netflix.com" : undefined}
            onManageNetwork={onManageNetwork}
          />
        </Suspense>
      ) : null}
    </>
  );
}

export function AppShell() {
  const { t } = useTranslation();
  const location = useLocation();
  const navigate = useNavigate();
  const pageOwnsOverviewPolling =
    location.pathname === "/" || location.pathname.startsWith("/insights/traffic");
  const { data: shellSummary } = useOverviewShellSummary({ paused: pageOwnsOverviewPolling });
  const system = useRouterSystemQuery();
  const { notice } = system;
  const banner = notice && !notice.dismissed ? <CompatibilityBanner notice={notice} /> : null;
  const versionPill = notice?.dismissed ? <VersionPill notice={notice} /> : null;

  const wideSidebar = useMediaQuery("(min-width: 80rem)", false);
  const [sidebarPreference, setSidebarPreference] = useState(readSidebarPreference);
  const sidebarMode = resolveSidebarMode(sidebarPreference, wideSidebar);
  const expandedWidth = sidebarPreference?.expandedWidth ?? SIDEBAR_DEFAULT_WIDTH;
  const sidebarToggle = useRef<HTMLButtonElement>(null);
  const restoreSidebarFocus = useRef(false);

  useLayoutEffect(() => {
    if (restoreSidebarFocus.current) {
      restoreSidebarFocus.current = false;
      sidebarToggle.current?.focus({ preventScroll: true });
    }
  }, [sidebarMode]);

  function updateSidebar(mode: SidebarMode, width?: number, focusToggle = false) {
    const expandedOnCompact = mode === "expanded" && (!wideSidebar || sidebarPreference?.expandedOnCompact);
    const preference = {
      mode,
      expandedWidth: mode === "expanded" && width !== undefined ? clampSidebarWidth(width) : expandedWidth,
      ...(expandedOnCompact ? { expandedOnCompact: true } : {}),
    };
    restoreSidebarFocus.current = focusToggle && mode !== sidebarMode;
    setSidebarPreference(preference);
    try {
      localStorage.setItem(SIDEBAR_STORAGE_KEY, JSON.stringify(preference));
    } catch {
      // The current choice still applies when storage is unavailable.
    }
  }

  const [drawer, setDrawer] = useState<"command" | "trace" | null>(null);
  const target = useGuideNavigation();
  const traceGuide = target && guides[target.topic].surface === "trace" ? target : null;

  useLayoutEffect(() => {
    if (target) setDrawer(null);
  }, [target]);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setDrawer((prev) => (prev === "command" ? null : "command"));
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  function openQuickTrace() {
    setDrawer(shellSummary ? "trace" : "command");
  }

  return (
    <GuideNavigation.Provider value={target}>
      <div className="flex min-h-dvh bg-canvas text-ink">
        <Sidebar
          mode={sidebarMode}
          expandedWidth={expandedWidth}
          summary={shellSummary}
          version={system.version}
          versionPill={notice?.dismissed ? <VersionPill notice={notice} compact={sidebarMode === "rail"} /> : null}
          toggleRef={sidebarToggle}
          onChange={updateSidebar}
          onCommand={() => setDrawer("command")}
          onTrace={openQuickTrace}
        />

        <div className="flex min-w-0 flex-1 flex-col">
          <WorkspaceHeader
            summary={shellSummary}
            versionPill={versionPill}
            onCommand={() => setDrawer("command")}
            onTrace={openQuickTrace}
            sidebarToggle={sidebarMode === "hidden" ? {
              buttonRef: sidebarToggle,
              onExpand: () => updateSidebar("expanded", undefined, true),
            } : undefined}
          />
          <main className={cn(
            "min-w-0 flex-1 pb-[calc(4rem+env(safe-area-inset-bottom))] has-[>[data-slot=workspace-frame]]:bg-surface md:pb-0",
            "[--workspace-top:calc(3rem+var(--notice-height,0px))] [--workspace-height:calc(100dvh-var(--workspace-top))]",
            banner && "xl:[--notice-height:2.125rem]",
          )}>
            {banner}
            <Outlet context={system} />
          </main>
        </div>

        {/* Mobile Bottom 5-Tab Navigation */}
        <nav
          aria-label={t("brand.subtitle")}
          className="fixed inset-x-0 bottom-0 z-30 border-t border-hairline glass-surface pb-[env(safe-area-inset-bottom)] md:hidden"
        >
          <div className="grid h-14 grid-cols-5">
            {TOP_ROUTES.map((route) => {
              const Icon = route.icon;
              const isActive =
                route.path === "/"
                  ? location.pathname === "/"
                  : location.pathname.startsWith(route.path);
              return (
                <NavLink
                  key={route.id}
                  to={route.path}
                  className={cn(
                    "flex flex-col items-center justify-center gap-0.5 text-xs font-medium transition-colors",
                    isActive ? "font-semibold text-accent" : "text-muted",
                  )}
                >
                  <Icon className="h-[18px] w-[18px]" strokeWidth={isActive ? 2 : 1.5} />
                  <span className="truncate">{t(route.labelKey)}</span>
                </NavLink>
              );
            })}
          </div>
        </nav>

        {drawer !== null || Boolean(traceGuide) ? (
          <ShellDrawersSlot
            drawer={drawer}
            hasTraceGuide={Boolean(traceGuide)}
            onCloseDrawer={() => setDrawer(null)}
            onTraceOpenChange={(open) => {
              setDrawer(open ? "trace" : null);
              if (!open) traceGuide?.dismiss();
            }}
            onManageNetwork={() => navigate("/network/flows")}
          />
        ) : null}
      </div>
    </GuideNavigation.Provider>
  );
}
