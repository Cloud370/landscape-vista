import { useTranslation } from "react-i18next";
import { TerminalIcon } from "@/components/icons/TerminalIcon";
import { Button } from "@/components/ui/button";
import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { TERMINAL_DOCK_ID, useGlobalTerminal } from "./GlobalTerminalProvider";

export function TerminalEntry({ location }: { location: "header" | "rail" | "sidebar" | "containers" }) {
  const { t } = useTranslation();
  const { show, toggle, visible, mounted, liveCount, unread } = useGlobalTerminal();
  const expanded = location === "sidebar";
  const containers = location === "containers";
  const label = t("containers.terminal.title");
  const activity = [
    liveCount > 0 && t("containers.terminal.liveSessions", { count: liveCount }),
    unread && t("containers.terminal.unread"),
  ].filter(Boolean).join(" · ");
  const indicator = unread ? "unread" : liveCount > 0 ? "live" : undefined;
  const icon = (
    <span className="relative shrink-0">
      <TerminalIcon className={cn(containers ? "size-3.5" : "size-4.5", location === "header" && "size-4")} />
      {indicator && !expanded && (
        <span data-terminal-indicator={indicator} aria-hidden="true"
          className={cn("absolute -right-0.5 -top-0.5 size-1.5 rounded-full ring-1 ring-surface",
            unread ? "bg-accent" : "bg-healthy")} />
      )}
    </span>
  );
  if (expanded) {
    return (
      <Tooltip side="right" content={activity || label}>
        <button type="button" data-action="toggle-terminal-sidebar" aria-expanded={visible}
          aria-controls={mounted ? TERMINAL_DOCK_ID : undefined} aria-label={activity ? `${label} · ${activity}` : label}
          onClick={(event) => toggle(event.currentTarget)}
          className="flex w-full cursor-pointer items-center gap-2.5 rounded-control px-2.5 py-2 text-left text-[0.8125rem] font-medium text-muted outline-accent transition-colors hover:bg-surface/55 hover:text-ink focus-visible:outline-2 aria-expanded:text-accent">
          {icon}
          <span className="min-w-0 flex-1 truncate">{label}</span>
          {indicator && <span data-terminal-indicator={indicator} aria-hidden="true"
            className={cn("size-1.5 shrink-0 rounded-full", unread ? "bg-accent" : "bg-healthy")} />}
        </button>
      </Tooltip>
    );
  }
  return (
    <Tooltip side={location === "rail" ? "right" : undefined} content={activity ? `${label} · ${activity}` : label}>
      <Button type="button" variant={location === "header" || (containers && visible) ? "secondary" : "ghost"}
        size={containers ? "sm" : "icon"} className={location === "rail" ? "mx-auto flex" : undefined}
        data-action={containers ? "toggle-router-terminal" : `toggle-terminal-${location}`}
        aria-label={activity ? `${label} · ${activity}` : label} aria-expanded={visible}
        aria-controls={mounted ? TERMINAL_DOCK_ID : undefined} aria-keyshortcuts="Control+`"
        onClick={(event) => (containers ? show : toggle)(event.currentTarget)}>
        {icon}
        {containers && label}
      </Button>
    </Tooltip>
  );
}
