import { useLayoutEffect, useRef, type ReactNode } from "react";
import { NavLink, useLocation } from "react-router";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";
import type { VistaSectionMeta } from "@/router/routes";

export const workspaceContentClass = "mx-auto w-full max-w-[110rem] px-3 sm:px-5 lg:px-6";

export function SectionPage({ children }: { children: ReactNode }) {
  return (
    <div className="min-w-0">
      <div data-slot="section-page-content" className="mx-auto grid w-full max-w-[61rem] gap-3 p-3 sm:gap-4 sm:p-5 xl:p-6 2xl:pt-9">
        {children}
      </div>
    </div>
  );
}

export function SectionSubNav({ section, pendingPath }: { section: VistaSectionMeta; pendingPath?: string }) {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const navRef = useRef<HTMLElement | null>(null);
  const subRoutes = section.subRoutes;

  useLayoutEffect(() => {
    const nav = navRef.current;
    const activeLink = nav?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!nav || !activeLink) return;
    const link = activeLink.getBoundingClientRect();
    const strip = nav.getBoundingClientRect();
    nav.scrollLeft += link.left - strip.left + (link.width - strip.width) / 2;
  }, [pathname]);

  if (!subRoutes || subRoutes.length === 0) return null;

  return (
    <div data-slot="section-subnav-sticky" className="sticky top-[var(--workspace-top)] z-20 border-b border-hairline bg-surface/95 backdrop-blur-sm">
      <div className={workspaceContentClass}>
        <nav
          ref={navRef}
          data-slot="section-subnav"
          aria-label={t(section.labelKey)}
          className="flex h-11 flex-nowrap items-center gap-1 overflow-x-auto [scrollbar-width:none] sm:h-10 sm:gap-2"
        >
          {subRoutes.map((sub) => {
            const Icon = sub.icon;
            return (
              <NavLink
                key={sub.id}
                to={sub.path}
                data-pending={pendingPath === sub.path || undefined}
                className={({ isActive }) =>
                  cn(
                    "relative inline-flex h-full shrink-0 items-center gap-1.5 px-2.5 text-[0.8125rem] whitespace-nowrap transition-colors sm:px-2",
                    isActive
                      ? "font-medium text-accent after:absolute after:inset-x-1.5 after:bottom-0 after:h-0.5 after:rounded-full after:bg-accent"
                      : pendingPath === sub.path ? "bg-accent-soft/45 text-accent" : "text-muted hover:text-ink",
                  )
                }
              >
                <Icon className="hidden size-3.5 shrink-0 sm:inline-block" strokeWidth={1.6} />
                {sub.mobileLabelKey ? (
                  <>
                    <span className="sm:hidden">{t(sub.mobileLabelKey)}</span>
                    <span className="hidden sm:inline">{t(sub.labelKey)}</span>
                  </>
                ) : (
                  <span>{t(sub.labelKey)}</span>
                )}
              </NavLink>
            );
          })}
        </nav>
      </div>
    </div>
  );
}
