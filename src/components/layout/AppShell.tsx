import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { Link, Outlet, useLocation, useNavigate, useNavigation, useNavigationType } from "react-router";
import { useTranslation } from "react-i18next";
import { GuideNavigation, useGuideNavigation } from "@/components/ui/guide-navigation";
import {
  useOverviewQuery,
  useOverviewShellSummary,
} from "@/features/overview/useOverviewQuery";
import { CompatibilityBanner, VersionPill } from "@/features/system/RouterCompatibility";
import { useRouterSystemQuery } from "@/features/system/useRouterSystemQuery";
import { GlobalTerminalProvider } from "@/features/terminal/GlobalTerminalProvider";
import { guides } from "@/lib/guide/registry";
import { useMediaQuery } from "@/lib/hooks/useMediaQuery";
import { cn } from "@/lib/utils";
import { defaultSectionPath, findRouteMatch, TOP_ROUTES } from "@/router/routes";
import { SectionSubNav } from "./SectionSubNav";
import { Sidebar } from "./Sidebar";
import {
  clampSidebarWidth, parseSidebarPreference, resolveSidebarMode, sidebarWidth, SIDEBAR_DEFAULT_WIDTH, SIDEBAR_STORAGE_KEY,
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

function usePendingWorkspacePath() {
  const { pathname } = useLocation();
  const navigation = useNavigation();
  const pending = navigation.state === "loading" && navigation.location.pathname !== pathname
    ? navigation.location : null;
  const [visibleKey, setVisibleKey] = useState<string>();
  const pendingKey = pending?.key;

  useEffect(() => {
    if (!pendingKey) return;
    const timer = window.setTimeout(() => setVisibleKey(pendingKey), 150);
    return () => window.clearTimeout(timer);
  }, [pendingKey]);

  return pending && pendingKey === visibleKey ? pending.pathname : undefined;
}

function useWorkspaceScroll(contentRef: RefObject<HTMLElement | null>) {
  const { pathname, key } = useLocation();
  const action = useNavigationType();
  const lastPath = useRef(pathname);
  const positions = useRef(new Map<string, number>());

  useLayoutEffect(() => {
    const previous = lastPath.current;
    lastPath.current = pathname;
    const entry = `${pathname}:${key}`;
    const restoreTo = pathname !== previous && action === "POP" ? positions.current.get(entry) ?? 0 : 0;
    const content = contentRef.current;
    let stopRestoring = () => {};
    let restoring = false;
    if (pathname !== previous) window.scrollTo(0, restoreTo);

    // Some pages can only reach the saved offset once their first readings arrive.
    if (content && window.scrollY < restoreTo) {
      restoring = true;
      const observer = new ResizeObserver(() => {
        window.scrollTo(0, restoreTo);
        if (window.scrollY >= restoreTo) stopRestoring();
      });
      observer.observe(content);
      const timer = window.setTimeout(() => stopRestoring(), 1500);
      stopRestoring = () => {
        observer.disconnect();
        window.clearTimeout(timer);
        window.removeEventListener("pointerdown", stopRestoring, true);
        window.removeEventListener("wheel", stopRestoring, true);
        window.removeEventListener("keydown", stopRestoring, true);
        restoring = false;
      };
      window.addEventListener("pointerdown", stopRestoring, true);
      window.addEventListener("wheel", stopRestoring, { capture: true, passive: true });
      window.addEventListener("keydown", stopRestoring, true);
    }
    const save = () => { if (!restoring) positions.current.set(entry, window.scrollY); };
    save();
    window.addEventListener("scroll", save, { passive: true });
    return () => {
      stopRestoring();
      window.removeEventListener("scroll", save);
    };
  }, [action, pathname, key, contentRef]);

  useEffect(() => {
    const mode = window.history.scrollRestoration;
    window.history.scrollRestoration = "manual";
    return () => { window.history.scrollRestoration = mode; };
  }, []);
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
  const mainRef = useRef<HTMLElement>(null);
  useWorkspaceScroll(mainRef);
  const { section } = findRouteMatch(location.pathname);
  const pendingPath = usePendingWorkspacePath();
  const pendingSection = pendingPath ? findRouteMatch(pendingPath).section.id : undefined;
  const navigate = useNavigate();
  const pageOwnsOverviewPolling =
    location.pathname === "/" || location.pathname.startsWith("/insights/traffic");
  const { data: shellSummary } = useOverviewShellSummary({ paused: pageOwnsOverviewPolling });
  const system = useRouterSystemQuery();
  const { notice } = system;
  const showBanner = Boolean(notice && !notice.dismissed);
  const bannerRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const main = mainRef.current;
    const banner = bannerRef.current;
    if (!main || !banner) return;
    const measure = () => main.style.setProperty("--notice-height", `${banner.offsetHeight}px`);
    const observer = new ResizeObserver(measure);
    measure();
    observer.observe(banner);
    return () => {
      observer.disconnect();
      main.style.removeProperty("--notice-height");
    };
  }, [showBanner]);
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

  const workspace = (
    <GuideNavigation.Provider value={target}>
      <div className="flex min-h-dvh bg-canvas text-ink">
        <Sidebar
          mode={sidebarMode}
          pendingSection={pendingSection}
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
            pending={Boolean(pendingPath)}
            versionPill={versionPill}
            onCommand={() => setDrawer("command")}
            onTrace={openQuickTrace}
            sidebarToggle={sidebarMode === "hidden" ? {
              buttonRef: sidebarToggle,
              onExpand: () => updateSidebar("expanded", undefined, true),
            } : undefined}
          />
          <main ref={mainRef} data-slot="workspace-main" className={cn(
            "min-w-0 flex-1 bg-canvas pb-[calc(4rem+env(safe-area-inset-bottom))] [overflow-anchor:none] md:pb-0",
            "[--workspace-top:calc(3rem+var(--notice-height,0px))] [--workspace-content-top:calc(var(--workspace-top)+var(--workspace-subnav-height,0px))] [--workspace-height:calc(100dvh-var(--workspace-content-top)-var(--terminal-bottom,0px))]",
            section.subRoutes?.length && "[--workspace-subnav-height:calc(2.75rem+1px)] sm:[--workspace-subnav-height:calc(2.5rem+1px)]",
          )}>
            {showBanner && notice && <CompatibilityBanner ref={bannerRef} notice={notice} />}
            {section.subRoutes?.length ? <SectionSubNav key={section.id} section={section} pendingPath={pendingPath} /> : null}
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
              const isPending = pendingSection === route.id && !isActive;
              return (
                <Link
                  key={route.id}
                  to={defaultSectionPath(route)}
                  aria-current={isActive ? "page" : undefined}
                  data-pending={isPending || undefined}
                  className={cn(
                    "flex flex-col items-center justify-center gap-0.5 text-xs font-medium transition-colors",
                    isActive ? "font-semibold text-accent" : isPending ? "bg-accent-soft/45 text-accent" : "text-muted",
                  )}
                >
                  <Icon className="h-[18px] w-[18px]" strokeWidth={isActive ? 2 : 1.5} />
                  <span className="truncate">{t(route.labelKey)}</span>
                </Link>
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

  return <GlobalTerminalProvider sidebarWidth={sidebarWidth(sidebarMode, expandedWidth)}>{workspace}</GlobalTerminalProvider>;
}
