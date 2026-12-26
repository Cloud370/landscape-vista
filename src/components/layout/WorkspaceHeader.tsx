import { lazy, Suspense, type ReactNode, type Ref } from "react";
import { NavLink, useLocation } from "react-router";
import { AlertTriangle, CircleAlert, Compass, Search } from "lucide-react";
import { useTranslation } from "react-i18next";
import { VistaLogo } from "@/components/icons/VistaLogo";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { AppearancePanel } from "@/features/appearance/AppearancePanel";
import { SignOutControl } from "@/features/auth/SignOutControl";
import { TerminalEntry } from "@/features/terminal/TerminalEntry";
import type { OverviewShellSummary } from "@/features/overview/useOverviewQuery";
import { findRouteMatch } from "@/router/routes";
import { SidebarToggle } from "./SidebarToggle";

const PreviewToolbar = __VISTA_MOCK__
  ? lazy(() =>
      import("@/dev/PreviewToolbar").then((mod) => ({ default: mod.PreviewToolbar })),
    )
  : null;

export function useWorkspaceWanStatus(summary?: OverviewShellSummary) {
  const { t } = useTranslation();
  const linkCounts = summary?.wanCounts ?? null;
  const issueCount = linkCounts ? linkCounts.degraded + linkCounts.offline : 0;

  let statusVariant: "healthy" | "warn" | "danger" | "neutral" = "neutral";
  let statusText = t("status.wanSummaryUnknown");

  if (linkCounts) {
    if (linkCounts.configured === 0) {
      statusVariant = "neutral";
      statusText = t("status.wanSummaryNone");
    } else if (linkCounts.offline > 0) {
      statusVariant = "danger";
      statusText = t("status.wanSummaryIssue", { issue: issueCount });
    } else if (linkCounts.degraded > 0) {
      statusVariant = "warn";
      statusText = t("status.wanSummaryIssue", { issue: issueCount });
    } else if (linkCounts.running > 0) {
      statusText = t("status.wanSummaryRunning", { count: linkCounts.online + linkCounts.running });
    } else if (linkCounts.online > 0) {
      statusVariant = "healthy";
      statusText = t("status.wanSummaryOnline", { online: linkCounts.online });
    }
  }

  if (summary?.capture) {
    statusVariant = "neutral";
    statusText = t("overview.capture.title", { minutes: summary.capture.minutes });
  }

  return { statusVariant, statusText };
}

export function WorkspaceHeader({ summary, pending, versionPill, onCommand, onTrace, sidebarToggle }: {
  summary?: OverviewShellSummary;
  pending?: boolean;
  versionPill?: ReactNode;
  onCommand: () => void;
  onTrace: () => void;
  sidebarToggle?: { buttonRef: Ref<HTMLButtonElement>; onExpand: () => void };
}) {
  const { t } = useTranslation();
  const location = useLocation();
  const { section, subRoute } = findRouteMatch(location.pathname);
  const { statusVariant, statusText } = useWorkspaceWanStatus(summary);
  const isAlert = statusVariant === "warn" || statusVariant === "danger";
  const statusIcon = statusVariant === "danger"
    ? <CircleAlert className="size-3.5 shrink-0" strokeWidth={1.8} aria-hidden="true" />
    : statusVariant === "warn"
      ? <AlertTriangle className="size-3.5 shrink-0" strokeWidth={1.8} aria-hidden="true" />
      : null;

  return (
    <header className="sticky top-0 z-30 flex h-12 items-center justify-between gap-2 border-b border-hairline glass-surface px-3 md:px-4 xl:px-6">
      {pending && (
        <div data-slot="workspace-route-progress" role="progressbar" aria-label={t("nav.loadingPage")}
          className="pointer-events-none absolute inset-x-0 bottom-0 h-0.5 bg-accent/30 motion-safe:animate-pulse" />
      )}
      {/* Mobile Brand */}
      <NavLink to="/" className="flex min-w-0 items-center gap-2 md:hidden">
        <VistaLogo className="h-5 w-5 shrink-0" />
        <span className="text-sm font-semibold tracking-tight text-ink max-[355px]:sr-only min-[355px]:truncate">
          {t("brand.name")}
        </span>
      </NavLink>

      {/* Desktop Page Title + Quiet WAN Status */}
      <div className="hidden min-w-0 items-center gap-3 md:flex">
        {sidebarToggle ? (
          <SidebarToggle mode="hidden" buttonRef={sidebarToggle.buttonRef} onChange={sidebarToggle.onExpand} />
        ) : null}
        <h1 className="flex min-w-0 items-center gap-1.5 truncate text-sm font-semibold text-ink">
          <span className="truncate">{t(section.labelKey)}</span>
          {subRoute && subRoute.labelKey !== section.labelKey ? (
            <>
              <span aria-hidden="true" className="text-hint">/</span>
              <span className="truncate font-medium text-muted">{t(subRoute.labelKey)}</span>
            </>
          ) : null}
        </h1>
        {isAlert ? (
          <Badge variant={statusVariant} size="md">
            {statusIcon}
            {statusText}
          </Badge>
        ) : statusVariant === "healthy" ? (
          <Badge variant="healthy" size="md" dot>
            {statusText}
          </Badge>
        ) : (
          <span className="text-xs text-muted">{statusText}</span>
        )}
        {summary?.capture ? (
          <span className="hidden text-xs text-hint xl:inline">
            {t("overview.capture.links", { running: summary.wanTotalLinks, idle: summary.capture.idleLinks })}
          </span>
        ) : null}
      </div>

      {/* Right Actions */}
      <div className="flex shrink-0 items-center gap-2">
        <AppearancePanel
          accountOnDesktop={Boolean(sidebarToggle)}
          account={<SignOutControl variant="menu" accessory={versionPill} />}
          extra={PreviewToolbar ? (
            <Suspense fallback={null}><PreviewToolbar /></Suspense>
          ) : null}
        />
        <div className="flex items-center gap-2 md:hidden">
          <Button
            variant="secondary"
            size="icon"
            onClick={onCommand}
            aria-label={t("command.triggerLabel")}
          >
            <Search className="h-4 w-4 text-muted" strokeWidth={1.6} />
          </Button>
          {isAlert ? (
            <Badge variant={statusVariant} size="sm">
              {statusIcon}
              {statusText}
            </Badge>
          ) : statusVariant === "healthy" ? (
            <Badge variant="healthy" size="sm" dot>
              {statusText}
            </Badge>
          ) : (
            <span className="text-xs text-muted">{statusText}</span>
          )}
        </div>

        <div className="hidden items-center gap-2 md:flex">
          <Button variant="secondary" size="xs" onClick={onTrace}>
            <Compass className="h-3.5 w-3.5 text-accent" strokeWidth={1.7} />
            <span className="lg:max-xl:sr-only">{t("sidebar.traceDomain")}</span>
          </Button>
        </div>
        <TerminalEntry location="header" />
      </div>
    </header>
  );
}
