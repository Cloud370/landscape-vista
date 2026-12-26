import { useRef, useState, type ReactNode, type Ref } from "react";
import { Link, useLocation } from "react-router";
import { Compass, Search } from "lucide-react";
import { useTranslation } from "react-i18next";
import { VistaLogo } from "@/components/icons/VistaLogo";
import { Button } from "@/components/ui/button";
import { StatusDot } from "@/components/ui/status-dot";
import { Tooltip } from "@/components/ui/tooltip";
import { TerminalEntry } from "@/features/terminal/TerminalEntry";
import { SignOutControl } from "@/features/auth/SignOutControl";
import {
  useOverviewSidebarIdentity,
  useOverviewSidebarPulse,
  type OverviewShellSummary,
} from "@/features/overview/useOverviewQuery";
import { cn } from "@/lib/utils";
import { defaultSectionPath, OBSERVE_ROUTES, TOP_ROUTES, type VistaSectionMeta } from "@/router/routes";
import {
  SIDEBAR_ID, SIDEBAR_MAX_WIDTH, SIDEBAR_MIN_WIDTH,
  sidebarModeForDrag, sidebarWidth, type SidebarMode,
} from "./sidebar-size";
import { SidebarToggle } from "./SidebarToggle";
import { SidebarIdentityCard, SidebarPulseCard } from "./SidebarVitalsCard";
import { useWorkspaceWanStatus } from "./WorkspaceHeader";

function SidebarIdentitySlot({ version }: { version?: string | null }) {
  const { data } = useOverviewSidebarIdentity();
  return data ? <SidebarIdentityCard identity={data} version={version} /> : null;
}

function SidebarPulseSlot() {
  const { data } = useOverviewSidebarPulse();
  return data ? <SidebarPulseCard pulse={data} /> : null;
}

export function Sidebar({
  mode, expandedWidth, summary, pendingSection, version, versionPill, toggleRef, onChange, onCommand, onTrace,
}: {
  mode: SidebarMode;
  expandedWidth: number;
  summary?: OverviewShellSummary;
  pendingSection?: VistaSectionMeta["id"];
  version?: string | null;
  versionPill?: ReactNode;
  toggleRef: Ref<HTMLButtonElement>;
  onChange: (mode: SidebarMode, width?: number, focusToggle?: boolean) => void;
  onCommand: () => void;
  onTrace: () => void;
}) {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const { statusVariant, statusText } = useWorkspaceWanStatus(summary);
  const dragOffset = useRef(0);
  const [dragWidth, setDragWidth] = useState<number | null>(null);
  const dragging = dragWidth !== null;
  const visibleMode = dragging ? sidebarModeForDrag(dragWidth) : mode;
  const width = sidebarWidth(visibleMode, dragWidth ?? expandedWidth);
  const rail = visibleMode === "rail";
  const hidden = visibleMode === "hidden";

  function renderRoute(route: (typeof TOP_ROUTES)[number] | (typeof OBSERVE_ROUTES)[number]) {
    const Icon = route.icon;
    const label = t(route.labelKey);
    const active = route.path === "/" ? pathname === "/" : pathname.startsWith(route.path);
    const pending = pendingSection === route.id && !active;
    const link = (
      <Link
        key={route.id}
        to={defaultSectionPath(route)}
        aria-current={active ? "page" : undefined}
        data-pending={pending || undefined}
        aria-label={rail ? label : undefined}
        className={cn(
          "flex items-center gap-2.5 rounded-control text-[0.8125rem] font-medium outline-accent transition-colors focus-visible:outline-2",
          rail ? "mx-auto size-8 justify-center" : "justify-between px-2.5 py-2",
          active ? "bg-accent-soft font-semibold text-accent"
            : pending ? "bg-accent-soft/45 text-accent" : "text-muted hover:bg-surface/80 hover:text-ink",
        )}
      >
        <span className="flex min-w-0 items-center gap-2.5">
          <Icon className={cn("shrink-0", rail ? "size-4.5" : "size-4")} strokeWidth={active ? 1.9 : 1.5} aria-hidden="true" />
          {!rail ? <span className="truncate">{label}</span> : null}
        </span>
        {!rail && route.id === "devices" && summary ? (
          <span className={cn(
            "shrink-0 rounded-full px-1.5 py-0.5 text-[0.6875rem] leading-none font-medium tabular-nums",
            active ? "bg-accent/15 text-accent" : "bg-surface-subtle text-muted",
          )}>
            {summary.onlineDevices}
          </span>
        ) : null}
      </Link>
    );
    return rail ? <Tooltip key={route.id} side="right" content={label}>{link}</Tooltip> : link;
  }

  const brand = (
    <Link to="/" aria-label={rail ? t("brand.name") : undefined} className="flex min-w-0 items-center gap-2 rounded-control outline-accent focus-visible:outline-2">
      <VistaLogo className="size-5 shrink-0" />
      {!rail ? <span className="truncate text-sm font-semibold tracking-tight text-ink">{t("brand.name")}</span> : null}
    </Link>
  );
  const searchLabel = t("command.triggerLabel");
  const traceLabel = t("sidebar.traceDomain");

  return (
    <aside
      id={SIDEBAR_ID}
      data-slot="sidebar"
      data-mode={visibleMode}
      aria-hidden={hidden || undefined}
      className={cn("sticky top-0 z-20 hidden h-dvh shrink-0 bg-sidebar md:block", !hidden && "border-r border-hairline")}
      style={{ width }}
    >
      {!hidden ? (
        <div className="flex h-full flex-col overflow-y-auto overscroll-contain">
          <div className={cn(
            "flex shrink-0 items-center border-b border-hairline",
            rail ? "flex-col gap-1 py-2" : "h-12 justify-between gap-1 pr-2 pl-4",
          )}>
            {rail ? <Tooltip side="right" content={t("brand.name")}>{brand}</Tooltip> : brand}
            <SidebarToggle
              mode={visibleMode}
              buttonRef={toggleRef}
              onChange={(next) => onChange(next, undefined, true)}
            />
          </div>
          <div className={rail ? "mx-auto pt-2 pb-1" : "px-3 pt-4 pb-3"}>
            {rail ? (
              <Tooltip side="right" content={`${searchLabel} (${t("command.shortcut")})`}>
                <Button type="button" variant="ghost" size="icon" aria-label={searchLabel} onClick={onCommand}>
                  <Search className="size-4.5" strokeWidth={1.6} aria-hidden="true" />
                </Button>
              </Tooltip>
            ) : (
              <button type="button" onClick={onCommand} className="flex h-8 w-full cursor-pointer items-center justify-between gap-2 rounded-control bg-surface px-2.5 text-xs text-muted outline-accent transition-colors hover:text-ink focus-visible:outline-2">
                <span className="flex min-w-0 items-center gap-1.5">
                  <Search className="size-3.5 shrink-0" strokeWidth={1.6} aria-hidden="true" />
                  <span className="truncate">{t("sidebar.searchPlaceholder")}</span>
                </span>
                <kbd className="shrink-0 rounded-badge bg-surface-subtle px-1.5 py-0.5 font-mono text-xs leading-none text-hint">
                  {t("command.shortcut")}
                </kbd>
              </button>
            )}
          </div>
          <nav aria-label={t("brand.name")} className={cn("space-y-0.5 py-1", !rail && "px-3")}>
            {TOP_ROUTES.map(renderRoute)}
          </nav>
          <nav aria-label={t("sidebar.diagnostics")} className={cn(
            "space-y-0.5 border-t border-hairline", rail ? "mx-2 mt-1 pt-1" : "mx-3 mt-3 pt-4",
          )}>
            {!rail ? <p className="px-2.5 pb-1.5 text-xs font-medium text-hint">{t("sidebar.diagnostics")}</p> : null}
            {OBSERVE_ROUTES.map(renderRoute)}
            {rail ? (
              <Tooltip side="right" content={traceLabel}>
                <Button type="button" variant="ghost" size="icon" aria-label={traceLabel} onClick={onTrace} className="mx-auto flex">
                  <Compass className="size-4.5" strokeWidth={1.6} aria-hidden="true" />
                </Button>
              </Tooltip>
            ) : (
              <button type="button" onClick={onTrace} className="flex w-full cursor-pointer items-center gap-2.5 rounded-control px-2.5 py-2 text-left text-[0.8125rem] font-medium text-muted outline-accent transition-colors hover:bg-surface/55 hover:text-ink focus-visible:outline-2">
                <Compass className="size-4 shrink-0" strokeWidth={1.6} aria-hidden="true" />
                <span className="truncate">{traceLabel}</span>
              </button>
            )}
            <TerminalEntry location={rail ? "rail" : "sidebar"} />
          </nav>
          <div className={cn("mt-auto", rail && "flex flex-col items-center gap-1 px-2 pt-3 pb-2")}>
            {rail ? (
              <Tooltip side="right" content={statusText}>
                <Button asChild variant="ghost" size="icon" aria-label={statusText}>
                  <Link to="/">
                    <StatusDot tone={statusVariant === "neutral" ? "hint" : statusVariant} hollow={statusVariant === "neutral"} />
                  </Link>
                </Button>
              </Tooltip>
            ) : pathname === "/" ? <SidebarIdentitySlot version={version} /> : <SidebarPulseSlot />}
            {rail ? versionPill : null}
            <SignOutControl variant={rail ? "rail" : "sidebar"} accessory={versionPill} />
          </div>
        </div>
      ) : null}
      {!hidden || dragging ? (
        <div
          role="separator"
          data-slot="sidebar-splitter"
          tabIndex={hidden ? -1 : 0}
          aria-label={t("sidebar.resize")}
          aria-orientation="vertical"
          aria-controls={SIDEBAR_ID}
          aria-valuemin={0}
          aria-valuemax={SIDEBAR_MAX_WIDTH}
          aria-valuenow={width}
          className={cn(
            "absolute inset-y-0 -right-1 z-10 w-1.5 cursor-col-resize touch-none select-none outline-none",
            "after:pointer-events-none after:absolute after:inset-y-0 after:left-1/2 after:w-px hover:after:bg-accent focus-visible:after:bg-accent",
            dragging && "after:bg-accent",
          )}
          onPointerDown={(event) => {
            if (event.button !== 0 || !event.isPrimary) return;
            event.preventDefault();
            event.currentTarget.setPointerCapture(event.pointerId);
            dragOffset.current = width - event.clientX;
            setDragWidth(width);
          }}
          onPointerMove={(event) => {
            if (event.currentTarget.hasPointerCapture(event.pointerId)) {
              setDragWidth(event.clientX + dragOffset.current);
            }
          }}
          onPointerUp={(event) => {
            if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
            const next = event.clientX + dragOffset.current;
            const nextMode = sidebarModeForDrag(next);
            setDragWidth(null);
            if (next !== sidebarWidth(mode, expandedWidth)) onChange(nextMode, next, nextMode === "hidden");
          }}
          onLostPointerCapture={() => setDragWidth(null)}
          onKeyDown={(event) => {
            const key = event.key;
            if (key !== "ArrowLeft" && key !== "ArrowRight" && key !== "Home" && key !== "End") return;
            event.preventDefault();
            if (key === "Home") onChange("hidden", undefined, true);
            else if (key === "End") onChange("expanded", SIDEBAR_MAX_WIDTH);
            else if (rail) onChange(
              key === "ArrowRight" ? "expanded" : "hidden",
              undefined,
              key === "ArrowLeft",
            );
            else {
              const next = width + (key === "ArrowRight" ? 8 : -8);
              onChange(next < SIDEBAR_MIN_WIDTH ? "rail" : "expanded", next);
            }
          }}
        />
      ) : null}
    </aside>
  );
}
