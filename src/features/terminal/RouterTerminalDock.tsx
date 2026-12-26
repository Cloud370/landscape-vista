import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from "react";
import { Columns2, Maximize2, Minimize2, Minus, PanelBottom, PanelRight, Plus, Rows2, Settings2, X, type LucideIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import { TerminalIcon } from "@/components/icons/TerminalIcon";
import { Button } from "@/components/ui/button";
import { GuideHoverCard } from "@/components/ui/guide-hover-card";
import { Input } from "@/components/ui/input";
import { Tooltip } from "@/components/ui/tooltip";
import { WorkbenchPopover } from "@/components/ui/workbench-popover";
import { cn } from "@/lib/utils";
import { TERMINAL_DOCK_ID, useGlobalTerminal } from "./GlobalTerminalProvider";
import { RouterTerminalPane, type TerminalState } from "./RouterTerminalPane";

type Split = readonly [number, number];

interface DockProps {
  edge: "bottom" | "right";
  desktop: boolean;
  touch: boolean;
  maximized: boolean;
  shell: string;
  onSize: (pixels: number) => void;
  onToggleEdge: () => void;
  onToggleMaximize: () => void;
  onShellChange: (shell: string) => void;
  onLiveCount: (count: number) => void;
  onOutput: () => void;
}

export default function RouterTerminalDock({
  edge, desktop, touch, maximized, shell, onSize, onToggleEdge, onToggleMaximize, onShellChange, onLiveCount, onOutput,
}: DockProps) {
  const { t } = useTranslation();
  const { visible, hide } = useGlobalTerminal();
  const dock = useRef<HTMLElement>(null);
  const canvas = useRef<HTMLDivElement>(null);
  const tabList = useRef<HTMLDivElement>(null);
  const nextId = useRef(2);
  const drag = useRef<{ start: number; size: number } | null>(null);
  const [sessions, setSessions] = useState([1]);
  const [active, setActive] = useState<number | null>(1);
  const [split, setSplit] = useState<Split | null>(null);
  const [states, setStates] = useState<Record<number, TerminalState>>({});
  const [reconnect, setReconnect] = useState<Record<number, number>>({});
  const right = edge === "right";
  const [shortViewport, setShortViewport] = useState(false);
  const [splitFits, setSplitFits] = useState(true);
  const canSplit = desktop && !shortViewport && splitFits;
  const displayed = canSplit && split ? split : [active];
  const liveCount = sessions.filter((id) => states[id] === "open").length;

  useEffect(() => { onLiveCount(liveCount); }, [liveCount, onLiveCount]);
  useEffect(() => {
    if (__VISTA_MOCK__ || liveCount === 0) return;
    const preventReload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener("beforeunload", preventReload);
    return () => window.removeEventListener("beforeunload", preventReload);
  }, [liveCount]);

  useLayoutEffect(() => {
    if (visible) tabList.current?.querySelector('[aria-pressed="true"]')
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [active, visible]);

  useLayoutEffect(() => {
    const node = dock.current;
    if (!visible || !node) return;
    const viewport = window.visualViewport;

    function followViewport() {
      if (!node) return;
      const height = viewport?.height ?? window.innerHeight;
      setShortViewport(height < 500);
      const bottom = (viewport?.offsetTop ?? 0) + height;
      node.style.setProperty("--terminal-viewport-top", `${viewport?.offsetTop ?? 0}px`);
      node.style.setProperty("--terminal-viewport-height", `${height}px`);
      node.style.setProperty("--terminal-viewport-inset", `${Math.max(0, window.innerHeight - bottom)}px`);
      node.toggleAttribute("data-keyboard-open", window.innerHeight - height > 100 && (viewport?.scale ?? 1) <= 1.01);
    }

    followViewport();
    viewport?.addEventListener("resize", followViewport);
    viewport?.addEventListener("scroll", followViewport);
    window.addEventListener("resize", followViewport);
    return () => {
      viewport?.removeEventListener("resize", followViewport);
      viewport?.removeEventListener("scroll", followViewport);
      window.removeEventListener("resize", followViewport);
      node.style.removeProperty("--terminal-viewport-top");
      node.style.removeProperty("--terminal-viewport-height");
      node.style.removeProperty("--terminal-viewport-inset");
      node.removeAttribute("data-keyboard-open");
    };
  }, [touch, visible]);

  useLayoutEffect(() => {
    const node = canvas.current;
    if (!visible || !node) return;
    const measure = () => {
      if (!node.clientWidth || !node.clientHeight) return;
      setSplitFits(right
        ? node.clientWidth >= 300 && node.clientHeight >= (touch ? 360 : 280)
        : node.clientWidth >= 640 && node.clientHeight >= (touch ? 176 : 120));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [visible, right, touch]);

  function recordState(id: number, state: TerminalState) {
    setStates((current) => current[id] === state ? current : { ...current, [id]: state });
  }

  function select(id: number) {
    if (split && !split.includes(id)) setSplit(split[0] === active ? [id, split[1]] : [split[0], id]);
    setActive(id);
  }

  function addSession() {
    const id = nextId.current++;
    setSessions((current) => [...current, id]);
    return id;
  }

  useEffect(() => {
    if (!visible || sessions.length > 0) return;
    const id = nextId.current++;
    setSessions([id]);
    setActive(id);
  }, [visible, sessions.length]);

  function toggleSplit() {
    if (split) {
      setSplit(null);
    } else if (active !== null) {
      const existing = sessions.at(-1) === active ? sessions.at(-2) : sessions.at(-1);
      const other = existing ?? addSession();
      setSplit([active, other]);
      setActive(other);
    }
  }

  function endSession(id: number) {
    const remaining = sessions.filter((session) => session !== id);
    setSessions(remaining);
    setStates((current) => omitSession(current, id));
    setReconnect((current) => omitSession(current, id));
    if (active === id) setActive(split?.find((session) => session !== id) ?? remaining.at(-1) ?? null);
    if (split?.includes(id)) setSplit(null);
    if (remaining.length === 0) hide();
  }

  function endAll() {
    setSessions([]);
    setStates({});
    setReconnect({});
    setActive(null);
    setSplit(null);
    hide();
  }

  function reconnectSession(id: number) {
    setReconnect((current) => ({ ...current, [id]: (current[id] ?? 0) + 1 }));
  }

  const measuredSize = () => {
    const rect = dock.current?.getBoundingClientRect();
    return (right ? rect?.width : rect?.height) ?? 0;
  };

  function resize(pixels: number) {
    const limit = right ? window.innerWidth * 0.52 : window.innerHeight * 0.72;
    const minimum = right ? 320 : 176;
    onSize(Math.round(Math.max(minimum, Math.min(limit, pixels))));
  }

  function startDrag(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return;
    drag.current = { start: right ? event.clientX : event.clientY, size: measuredSize() };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  const sessionLabel = (id: number) => t("containers.terminal.hostSession", { count: id });
  const activeState = active === null ? undefined : states[active];
  return (
    <section id={TERMINAL_DOCK_ID} ref={dock} data-slot="router-terminal-dock" data-edge={edge}
      data-maximized={maximized} data-touch={touch}
      aria-label={t("containers.terminal.title")} hidden={!visible} inert={!visible}
      className="router-terminal-dock fixed z-40 min-h-0 min-w-0 flex-col bg-surface text-ink">
      <div role="separator" tabIndex={0} aria-orientation={right ? "vertical" : "horizontal"}
        aria-label={t("containers.terminal.resize")}
        className={cn("absolute z-10 touch-none outline-accent focus-visible:outline-2",
          right ? "inset-y-0 -left-[3px] w-1.5 cursor-col-resize" : "inset-x-0 -top-[3px] h-1.5 cursor-row-resize")}
        onPointerDown={startDrag}
        onPointerMove={(event) => {
          if (drag.current) resize(drag.current.size + drag.current.start - (right ? event.clientX : event.clientY));
        }}
        onLostPointerCapture={() => { drag.current = null; }}
        onKeyDown={(event) => {
          const grow = right ? "ArrowLeft" : "ArrowUp";
          const shrink = right ? "ArrowRight" : "ArrowDown";
          if (event.key !== grow && event.key !== shrink) return;
          event.preventDefault();
          resize(measuredSize() + (event.key === grow ? 24 : -24));
        }} />

      <div data-slot="terminal-toolbar" className="flex h-10 min-w-0 shrink-0 items-center gap-1 border-b border-hairline px-1.5 sm:px-2">
        <TerminalIcon className="mx-1 hidden size-4 shrink-0 text-accent min-[360px]:block" />
        <div ref={tabList} className="flex min-w-0 items-center gap-0.5 overflow-x-auto [scrollbar-width:none]"
          aria-label={t("containers.terminal.sessions")} role="group">
          {sessions.map((id) => {
            const state = states[id];
            const selected = active === id;
            const stateLabel = state && t(`containers.terminal.states.${state}`);
            return (
              <div key={id} className={cn("flex h-7 shrink-0 items-center rounded-control",
                selected ? "bg-accent-soft text-ink" : "text-muted hover:bg-surface-subtle")}>
                <button type="button" data-slot="terminal-session" aria-pressed={selected}
                  aria-label={stateLabel ? `${sessionLabel(id)} · ${stateLabel}` : sessionLabel(id)}
                  className="flex min-w-0 cursor-pointer items-center gap-1.5 rounded-control px-1.5 text-xs whitespace-nowrap outline-accent focus-visible:outline-2"
                  onClick={() => {
                    select(id);
                    if (desktop) requestAnimationFrame(() => dock.current
                      ?.querySelector<HTMLElement>(`[data-terminal-session="${id}"] textarea`)?.focus({ preventScroll: true }));
                  }}>
                  <span aria-hidden="true" className={cn("size-1.5 shrink-0 rounded-full",
                    state === "open" ? "bg-healthy" : state === "error" ? "bg-danger"
                    : state === "connecting" || state === "demo" ? "bg-accent" : "bg-hint/60")} />
                  {sessionLabel(id)}
                </button>
                <DockTool icon={X} label={t("containers.terminal.closeSession", { session: sessionLabel(id) })}
                  action="close-terminal-session" compact onClick={() => endSession(id)} />
              </div>
            );
          })}
        </div>
        <DockTool icon={Plus} label={t("containers.terminal.newSession")} action="new-terminal-session"
          onClick={() => select(addSession())} />

        <div className="ml-auto flex shrink-0 items-center gap-0.5">
          {canSplit && <DockTool icon={right ? Rows2 : Columns2} label={t(split ? "containers.terminal.unsplit" : "containers.terminal.split")}
            action="split-terminal" pressed={Boolean(split)} onClick={toggleSplit} />}
          {desktop && <DockTool icon={right ? PanelBottom : PanelRight}
            label={t(right ? "containers.terminal.dockBottom" : "containers.terminal.dockRight")}
            action="switch-terminal-edge" onClick={onToggleEdge} />}
          <WorkbenchPopover label={t("containers.terminal.settings")} triggerTooltip={t("containers.terminal.settings")} opaque trigger={{
            "data-action": "terminal-settings",
            "aria-label": t("containers.terminal.settings"),
            variant: "ghost",
            size: "icon-sm",
            children: <Settings2 className="size-3.5" strokeWidth={1.6} aria-hidden="true" />,
          }}>
            {(close) => (
              <div className="grid gap-3">
                <div className="font-medium">
                  <GuideHoverCard topic="routerHostPty" facts={[]}>
                    {t("containers.terminal.hostScope")}
                  </GuideHoverCard>
                </div>
                <label className="grid gap-1.5 text-muted">
                  {t("containers.terminal.shell")}
                  <Input placeholder={t("containers.terminal.defaultShell")} value={shell} maxLength={128}
                    onChange={(event) => onShellChange(event.currentTarget.value)} spellCheck={false} />
                </label>
                <span className="text-hint">{t("containers.terminal.shellHint")}</span>
                <div className="grid gap-1.5">
                  <Button variant="secondary" size="sm" disabled={__VISTA_MOCK__ || active === null || activeState === "connecting"}
                    onClick={() => { if (active !== null) reconnectSession(active); close(); }}>
                    {t("containers.terminal.reconnectPrompt")}
                  </Button>
                  <Button variant="ghost" size="sm" disabled={active === null}
                    onClick={() => { if (active !== null) endSession(active); close(); }}>
                    {t("containers.terminal.endSession")}
                  </Button>
                  <Button variant="secondary" size="sm" disabled={sessions.length === 0} onClick={() => { close(); endAll(); }}>
                    {t("containers.terminal.endAll")}
                  </Button>
                </div>
              </div>
            )}
          </WorkbenchPopover>
          <DockTool icon={maximized ? Minimize2 : Maximize2}
            label={t(maximized ? "containers.terminal.compact" : "containers.terminal.expand")}
            action="maximize-terminal" pressed={maximized} onClick={onToggleMaximize} />
          <DockTool icon={Minus} label={t("containers.terminal.close")} action="close-terminal" onClick={hide} />
        </div>
      </div>

      <div ref={canvas} data-slot="terminal-canvas" className={cn("flex min-h-0 min-w-0 flex-1", right && "flex-col")}>
        {sessions.map((id) => (
          <RouterTerminalPane key={id} id={id} label={sessionLabel(id)} active={id === active}
            visible={visible && displayed.includes(id)} shown={displayed.includes(id)}
            order={displayed.indexOf(id)} stacked={right} split={canSplit && Boolean(split)} touch={touch}
            shell={shell} reconnect={reconnect[id] ?? 0} onReconnect={() => reconnectSession(id)}
            onFocus={() => select(id)} onState={(state) => recordState(id, state)} onOutput={onOutput} />
        ))}
      </div>
    </section>
  );
}

function omitSession<T>(current: Record<number, T>, id: number) {
  const next = { ...current };
  delete next[id];
  return next;
}

function DockTool({ icon: Icon, label, action, pressed, compact, onClick }: {
  icon: LucideIcon;
  label: string;
  action: string;
  pressed?: boolean;
  compact?: boolean;
  onClick: () => void;
}) {
  return (
    <Tooltip content={label}>
      <button type="button" aria-label={label} aria-pressed={pressed} data-action={action}
        className={cn("inline-flex shrink-0 cursor-pointer items-center justify-center rounded-control text-muted outline-accent hover:bg-surface-subtle hover:text-ink focus-visible:outline-2 aria-pressed:bg-accent-soft aria-pressed:text-accent",
          compact ? "mr-0.5 size-5" : "size-7")}
        onClick={onClick}>
        <Icon className={compact ? "size-3" : "size-3.5"} strokeWidth={1.6} aria-hidden="true" />
      </button>
    </Tooltip>
  );
}
