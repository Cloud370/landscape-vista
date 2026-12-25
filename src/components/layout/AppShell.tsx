import { lazy, Suspense, useEffect, useLayoutEffect, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router";
import { useTranslation } from "react-i18next";
import { Compass, Search } from "lucide-react";
import { VistaLogo } from "@/components/icons/VistaLogo";
import { GuideNavigation, useGuideNavigation } from "@/components/ui/guide-navigation";
import { SignOutControl } from "@/features/auth/SignOutControl";
import {
  useOverviewQuery,
  useOverviewShellSummary,
  useOverviewSidebarIdentity,
  useOverviewSidebarPulse,
} from "@/features/overview/useOverviewQuery";
import { CompatibilityBanner, VersionPill } from "@/features/system/RouterCompatibility";
import { useRouterSystemQuery } from "@/features/system/useRouterSystemQuery";
import { guides } from "@/lib/guide/registry";
import { cn } from "@/lib/utils";
import { OBSERVE_ROUTES, TOP_ROUTES } from "@/router/routes";
import { SidebarIdentityCard, SidebarPulseCard } from "./SidebarVitalsCard";
import { WorkspaceHeader } from "./WorkspaceHeader";

const CommandPaletteDrawer = lazy(() =>
  import("./CommandPaletteDrawer").then((mod) => ({ default: mod.CommandPaletteDrawer })),
);
const DomainTraceDrawer = lazy(() =>
  import("@/features/diagnostics/DomainTraceDrawer").then((mod) => ({ default: mod.DomainTraceDrawer })),
);

function SidebarIdentitySlot({ version }: { version?: string | null }) {
  const { data } = useOverviewSidebarIdentity();
  return data ? <SidebarIdentityCard identity={data} version={version} /> : null;
}

function SidebarPulseSlot() {
  const { data } = useOverviewSidebarPulse();
  return data ? <SidebarPulseCard pulse={data} /> : null;
}

function SidebarVitalsSlot({ version }: { version?: string | null }) {
  const location = useLocation();
  return location.pathname === "/" ? <SidebarIdentitySlot version={version} /> : <SidebarPulseSlot />;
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
        {/* Desktop Fixed Left Sidebar */}
        <aside className="sticky top-0 hidden h-dvh w-[14.25rem] shrink-0 flex-col overflow-y-auto border-r border-hairline bg-sidebar md:flex xl:w-[14.75rem]">
          <div className="flex h-12 shrink-0 items-center gap-2 border-b border-hairline px-4">
            <NavLink to="/" className="flex min-w-0 items-center gap-2">
              <VistaLogo className="h-5 w-5 shrink-0" />
              <span className="truncate text-sm font-semibold tracking-tight text-ink">
                {t("brand.name")}
              </span>
            </NavLink>
          </div>

          <div className="px-3 pt-4 pb-3">
            <button
              type="button"
              onClick={() => setDrawer("command")}
              className="flex h-8 w-full cursor-pointer items-center justify-between gap-2 rounded-[var(--radius-control)] bg-surface px-2.5 text-xs text-muted transition-colors hover:text-ink"
            >
              <span className="flex min-w-0 items-center gap-1.5">
                <Search className="h-3.5 w-3.5 shrink-0 text-muted" strokeWidth={1.6} />
                <span className="truncate">{t("sidebar.searchPlaceholder")}</span>
              </span>
              <kbd className="shrink-0 rounded-[var(--radius-badge)] bg-surface-subtle px-1.5 py-0.5 font-mono text-xs leading-none text-hint">
                {t("command.shortcut")}
              </kbd>
            </button>
          </div>

          <nav aria-label={t("brand.name")} className="space-y-0.5 px-3 py-1">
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
                    "flex items-center justify-between gap-2 rounded-[var(--radius-control)] px-2.5 py-2 text-[0.8125rem] font-medium transition-colors",
                    isActive
                      ? "bg-accent-soft font-semibold text-accent"
                      : "text-muted hover:bg-surface/80 hover:text-ink",
                  )}
                >
                  <span className="flex min-w-0 items-center gap-2.5">
                    <Icon
                      className={cn("h-4 w-4 shrink-0", isActive ? "text-accent" : "text-muted")}
                      strokeWidth={isActive ? 1.9 : 1.5}
                    />
                    <span className="truncate">{t(route.labelKey)}</span>
                  </span>
                  {route.id === "devices" && shellSummary ? (
                    <span className={cn(
                      "shrink-0 rounded-full px-1.5 py-0.5 text-[0.6875rem] leading-none font-medium tabular-nums",
                      isActive ? "bg-accent/15 text-accent" : "bg-surface-subtle text-muted",
                    )}>
                      {shellSummary.onlineDevices}
                    </span>
                  ) : null}
                </NavLink>
              );
            })}
          </nav>

          <div className="mx-3 mt-3 space-y-0.5 border-t border-hairline pt-4">
            <p className="px-2.5 pb-1.5 text-xs font-medium text-hint">
              {t("sidebar.diagnostics")}
            </p>
            {OBSERVE_ROUTES.map((route) => {
              const Icon = route.icon;
              const isActive = location.pathname.startsWith(route.path);
              return (
                <NavLink
                  key={route.id}
                  to={route.path}
                  className={cn(
                    "flex items-center gap-2.5 rounded-[var(--radius-control)] px-2.5 py-2 text-[0.8125rem] font-medium transition-colors",
                    isActive
                      ? "bg-accent-soft font-semibold text-accent"
                      : "text-muted hover:bg-surface/80 hover:text-ink",
                  )}
                >
                  <Icon
                    className={cn("h-4 w-4 shrink-0", isActive ? "text-accent" : "text-muted")}
                    strokeWidth={isActive ? 1.9 : 1.5}
                  />
                  <span className="truncate">{t(route.labelKey)}</span>
                </NavLink>
              );
            })}
            <button
              type="button"
              onClick={openQuickTrace}
              className="flex w-full cursor-pointer items-center gap-2.5 rounded-[var(--radius-control)] px-2.5 py-2 text-left text-[0.8125rem] font-medium text-muted transition-colors hover:bg-surface/55 hover:text-ink"
            >
              <Compass className="h-4 w-4 shrink-0 text-muted" strokeWidth={1.6} />
              <span className="truncate">{t("sidebar.traceDomain")}</span>
            </button>
          </div>
          <div className="mt-auto">
            <SidebarVitalsSlot version={system.version} />
            <SignOutControl variant="sidebar" accessory={versionPill} />
          </div>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          <WorkspaceHeader
            summary={shellSummary}
            versionPill={versionPill}
            onCommand={() => setDrawer("command")}
            onTrace={openQuickTrace}
          />
          <main className={cn(
            "min-w-0 flex-1 pb-[calc(4rem+env(safe-area-inset-bottom))] md:pb-0",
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
