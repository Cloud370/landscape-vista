import { useRef, useState, type PointerEvent } from "react";
import { Columns2, House, Maximize2, Minimize2, Plus, Trash2, X, type LucideIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { RouterTerminalPane } from "./RouterTerminalPane";

type Split = readonly [number, number];

export function RouterTerminalDock({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const dock = useRef<HTMLElement>(null);
  const nextId = useRef(2);
  const drag = useRef<{ y: number; height: number } | null>(null);
  const [height, setHeight] = useState(300);
  const [maximized, setMaximized] = useState(false);
  const [sessions, setSessions] = useState([1]);
  const [active, setActive] = useState(1);
  const [split, setSplit] = useState<Split | null>(null);

  function select(id: number) {
    if (split && !split.includes(id)) setSplit(split[0] === active ? [id, split[1]] : [split[0], id]);
    setActive(id);
  }

  function addSession() {
    const id = nextId.current++;
    setSessions((current) => [...current, id]);
    return id;
  }

  function toggleSplit() {
    if (split) {
      setSplit(null);
      return;
    }
    const other = sessions.filter((id) => id !== active).at(-1) ?? addSession();
    setSplit([active, other]);
    setActive(other);
  }

  function removeActive() {
    const remaining = sessions.filter((id) => id !== active);
    const replacement = split?.find((id) => id !== active) ?? remaining.at(-1);
    if (replacement === undefined) {
      const id = nextId.current++;
      setSessions([id]);
      setActive(id);
    } else {
      setSessions(remaining);
      setActive(replacement);
    }
    setSplit(null);
  }

  function changeHeight(pixels: number) {
    setMaximized(false);
    setHeight(Math.round(Math.min(Math.max(160, pixels), Math.max(160, window.innerHeight * 0.72))));
  }

  function startDrag(event: PointerEvent<HTMLDivElement>) {
    if (!dock.current || event.button !== 0) return;
    drag.current = { y: event.clientY, height: dock.current.getBoundingClientRect().height };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  const label = (id: number) => t("containers.terminal.hostSession", { count: id });
  const order = split ?? [active];
  return (
    <section ref={dock} data-slot="router-terminal-dock" aria-label={t("containers.terminal.title")}
      className="@container/terminal-dock fixed inset-x-0 bottom-0 z-40 flex min-h-[160px] max-h-[72dvh] shrink-0 flex-col border-t border-hairline bg-surface pb-[env(safe-area-inset-bottom)] md:relative md:pb-0"
      style={{ height: maximized ? "72dvh" : height }}>
      <div role="separator" tabIndex={0} aria-orientation="horizontal" aria-label={t("containers.terminal.resize")}
        className="absolute inset-x-0 -top-[3px] z-10 h-1.5 touch-none cursor-row-resize outline-accent focus-visible:outline-2"
        onPointerDown={startDrag}
        onPointerMove={(event) => { if (drag.current) changeHeight(drag.current.height + drag.current.y - event.clientY); }}
        onLostPointerCapture={() => { drag.current = null; }}
        onKeyDown={(event) => {
          if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
          event.preventDefault();
          changeHeight((dock.current?.getBoundingClientRect().height ?? height) + (event.key === "ArrowUp" ? 24 : -24));
        }} />
      <div className="flex min-h-0 min-w-0 flex-1 flex-col @min-[1340px]/terminal-dock:flex-row">
        <div className="relative flex min-h-0 min-w-0 flex-1">
          <div data-slot="terminal-canvas" className="flex min-h-0 min-w-0 flex-1">
            {sessions.map((id) => (
              <div key={id} className={cn("flex min-h-0 min-w-0 flex-1", !order.includes(id) && "hidden", order[1] === id && "border-l border-hairline")}
                style={{ order: order.indexOf(id) }}>
                <RouterTerminalPane label={label(id)} active={id === active} visible={order.includes(id)}
                  onFocus={() => select(id)} onCloseDock={onClose} />
              </div>
            ))}
          </div>
        </div>

        <aside data-slot="terminal-rail" aria-label={t("containers.terminal.tools")}
          className="flex min-w-0 shrink-0 items-center gap-1 border-t border-hairline bg-surface @min-[1340px]/terminal-dock:w-[156px] @min-[1340px]/terminal-dock:flex-col @min-[1340px]/terminal-dock:items-stretch @min-[1340px]/terminal-dock:gap-0 @min-[1340px]/terminal-dock:border-t-0 @min-[1340px]/terminal-dock:border-l">
          <div className="order-2 flex h-7 shrink-0 items-center justify-end @min-[1340px]/terminal-dock:order-0 @min-[1340px]/terminal-dock:border-b @min-[1340px]/terminal-dock:border-hairline">
            <DockTool icon={Columns2} label={t("containers.terminal.split")} pressed={Boolean(split)} action="split-terminal" onClick={toggleSplit} />
            <DockTool icon={maximized ? Minimize2 : Maximize2} label={t(maximized ? "containers.terminal.compact" : "containers.terminal.expand")}
              pressed={maximized} action="maximize-terminal" onClick={() => setMaximized((current) => !current)} />
            <DockTool icon={Plus} label={t("containers.terminal.newSession")} action="new-terminal-session" onClick={() => select(addSession())} />
            <DockTool icon={Trash2} label={t("containers.terminal.endSession")} action="end-terminal-session" onClick={removeActive} />
            <DockTool icon={X} label={t("containers.terminal.close")} action="close-terminal" onClick={onClose} />
          </div>

          <div className="flex min-h-0 min-w-0 flex-1 items-center gap-0.5 overflow-auto ps-1 @min-[1340px]/terminal-dock:flex-col @min-[1340px]/terminal-dock:items-stretch @min-[1340px]/terminal-dock:px-1 @min-[1340px]/terminal-dock:py-1">
            {split ? (
              <button type="button" className="hidden h-[26px] shrink-0 cursor-pointer items-center gap-1.5 rounded-badge px-1.5 text-left text-xs text-muted outline-accent hover:bg-surface-subtle @min-[1340px]/terminal-dock:flex"
                onClick={toggleSplit}>
                <Columns2 className="size-3 shrink-0" aria-hidden="true" />
                {t("containers.terminal.splitCount", { count: split.length })}
              </button>
            ) : null}
            {sessions.map((id) => (
              <button key={id} type="button" data-slot="terminal-session" aria-pressed={id === active}
                className={cn("flex h-[26px] shrink-0 cursor-pointer items-center gap-1.5 rounded-badge px-1.5 text-left text-xs whitespace-nowrap outline-accent hover:bg-surface-subtle",
                  id === active ? "bg-surface-subtle font-medium text-ink" : "text-muted")}
                onClick={() => {
                  select(id);
                  const pane = dock.current?.querySelectorAll('[data-slot="terminal-pane"]')[sessions.indexOf(id)];
                  requestAnimationFrame(() => {
                    const target = pane?.querySelector<HTMLElement>("[data-action=connect-host-shell]") ?? pane?.querySelector("textarea");
                    target?.focus({ preventScroll: true });
                  });
                }}>
                <House className="size-3 shrink-0" aria-hidden="true" />
                <span className="flex-1">{label(id)}</span>
                <span aria-hidden="true" className={cn("size-1.5 shrink-0 rounded-full border border-current", id === active && "bg-current")} />
              </button>
            ))}
          </div>

          <div className="flex h-7 shrink-0 items-center gap-0.5 text-xs whitespace-nowrap text-muted @min-[1340px]/terminal-dock:border-t @min-[1340px]/terminal-dock:border-hairline @min-[1340px]/terminal-dock:px-1.5">
            <House className="hidden size-3 shrink-0 @min-[1340px]/terminal-dock:inline" aria-hidden="true" />
            <span className="max-w-14 truncate sm:max-w-none">{t(__VISTA_MOCK__ ? "containers.terminal.readOnly" : "containers.terminal.hostScope")}</span>
            <GuideHoverCard topic="routerHostPty" facts={[]} triggerSlot="field-hint" />
          </div>
        </aside>
      </div>
    </section>
  );
}

function DockTool({ icon: Icon, label, action, pressed, onClick }: {
  icon: LucideIcon;
  label: string;
  action: string;
  pressed?: boolean;
  onClick: () => void;
}) {
  return (
    <Tooltip content={label}>
      <button type="button" aria-label={label} aria-pressed={pressed} data-action={action}
        className="inline-flex size-7 shrink-0 cursor-pointer items-center justify-center border-l border-hairline text-muted outline-accent hover:bg-surface-subtle hover:text-ink focus-visible:-outline-offset-2 focus-visible:outline-2 aria-pressed:bg-surface-subtle aria-pressed:text-ink"
        onClick={onClick}>
        <Icon className="size-3.5" strokeWidth={1.5} aria-hidden="true" />
      </button>
    </Tooltip>
  );
}
