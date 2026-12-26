import { useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { FitAddon } from "@xterm/addon-fit";
import { Terminal, type ITheme } from "@xterm/xterm";
import "@xterm/xterm/css/xterm.css";
import { openRouterPty } from "@/lib/api/router-pty";
import { useAppearance } from "@/lib/theme";
import { cn } from "@/lib/utils";

type PaneState = "idle" | "connecting" | "open" | "closed" | "error" | "demo";

const demoTranscript = "\x1b[32mroot@router-host\x1b[0m:\x1b[34m~\x1b[0m# ";

function terminalTheme(node: HTMLElement): ITheme {
  const style = getComputedStyle(node);
  const foreground = style.color;
  const background = style.backgroundColor;
  const scheme = style.getPropertyValue("--vista-cache-text").trim();
  const accent = style.getPropertyValue("--vista-accent").trim();
  return { background, foreground, cursor: foreground, cursorAccent: background, green: scheme, blue: accent };
}

export function RouterTerminalPane({ label, active, visible, onFocus, onCloseDock }: {
  label: string;
  active: boolean;
  visible: boolean;
  onFocus: () => void;
  onCloseDock: () => void;
}) {
  const { t } = useTranslation();
  const appearance = useAppearance();
  const [state, setState] = useState<PaneState>("idle");
  const [reconnectTop, setReconnectTop] = useState<number | null>(null);
  const host = useRef<HTMLDivElement>(null);
  const action = useRef<HTMLButtonElement>(null);
  const terminal = useRef<Terminal | null>(null);
  const fit = useRef<FitAddon | null>(null);
  const socket = useRef<ReturnType<typeof openRouterPty> | null>(null);
  const closed = useRef(false);
  const hasOutput = state !== "idle";

  useLayoutEffect(() => {
    const node = host.current;
    if (!node) return;
    const term = new Terminal({
      fontFamily: "ui-monospace, SFMono-Regular, Consolas, monospace",
      fontSize: 12,
      lineHeight: 1.15,
      scrollback: 3000,
      cursorStyle: "block",
      cursorInactiveStyle: "outline",
      screenReaderMode: true,
      disableStdin: true,
      theme: terminalTheme(node),
    });
    const addon = new FitAddon();
    term.loadAddon(addon);
    term.open(node);
    term.textarea?.setAttribute("aria-label", node.dataset.terminalLabel ?? "");
    term.textarea?.setAttribute("readonly", "");
    terminal.current = term;
    fit.current = addon;

    const observer = new ResizeObserver(() => {
      if (node.clientWidth && node.clientHeight) addon.fit();
    });
    observer.observe(node);
    const input = term.onData((data) => socket.current?.sendInput(data));
    const resize = term.onResize(({ cols, rows }) => socket.current?.resize(cols, rows));
    const render = term.onRender(() => {
      if (!closed.current) return;
      const { baseY, cursorY, viewportY } = term.buffer.active;
      const screenHeight = node.querySelector(".xterm-screen")?.getBoundingClientRect().height ?? node.clientHeight;
      const row = Math.min(term.rows - 1, baseY + cursorY - viewportY);
      setReconnectTop(Math.round(row * screenHeight / term.rows) + 6);
    });
    return () => {
      observer.disconnect();
      socket.current?.close();
      socket.current = null;
      input.dispose();
      resize.dispose();
      render.dispose();
      term.dispose();
      terminal.current = null;
      fit.current = null;
    };
  }, []);

  useLayoutEffect(() => {
    if (host.current && terminal.current) terminal.current.options.theme = terminalTheme(host.current);
  }, [appearance]);

  useLayoutEffect(() => {
    if (!active || !visible) return;
    if (document.activeElement === terminal.current?.textarea) return;
    // A selected session receives focus without scrolling the workspace.
    if (hasOutput) terminal.current?.focus();
    else action.current?.focus({ preventScroll: true });
  }, [active, visible, hasOutput]);

  function connect() {
    const term = terminal.current;
    if (!term || socket.current || state === "connecting") return;
    closed.current = false;
    setReconnectTop(null);
    term.reset();
    term.options.disableStdin = true;
    fit.current?.fit();
    if (state !== "idle") term.focus();
    if (__VISTA_MOCK__) {
      term.write(demoTranscript);
      setState("demo");
      return;
    }

    term.writeln(t("containers.terminal.scopeLine"));
    setState("connecting");
    const close = (failed: boolean) => {
      socket.current = null;
      closed.current = true;
      term.options.disableStdin = true;
      term.textarea?.setAttribute("readonly", "");
      // Restore the normal buffer so the close line remains visible after a full-screen program.
      term.write(`\x1b[?1049l\x1b[0m\x1b[?25l\r\n${t(failed ? "containers.terminal.connectionFailed" : "containers.terminal.sessionClosed")}\r\n`);
      setState(failed ? "error" : "closed");
      if (document.activeElement === term.textarea) requestAnimationFrame(() => action.current?.focus({ preventScroll: true }));
    };

    try {
      socket.current = openRouterPty(term.cols, term.rows, {
        onOpen: () => {
          term.options.disableStdin = false;
          term.textarea?.removeAttribute("readonly");
          socket.current?.resize(term.cols, term.rows);
          setState("open");
        },
        onData: (bytes) => term.write(bytes),
        onClose: close,
      });
    } catch {
      close(true);
    }
  }

  const disconnected = state === "idle" || state === "closed" || state === "error";
  return (
    <div data-slot="terminal-pane" data-terminal-input="true" data-state={state} data-active={active}
      aria-label={label} role="group"
      className={cn("relative min-h-0 min-w-0 flex-1 bg-surface", !visible && "hidden")}
      onFocus={onFocus}
      onKeyDown={(event) => {
        if (event.key === "Escape" && state !== "open" && state !== "connecting") {
          event.preventDefault();
          onCloseDock();
        }
        // Preserve shell control keys while typing in the pane.
        event.stopPropagation();
      }}>
      <div className="absolute inset-0 p-1.5">
        <div ref={host} data-terminal-label={label} data-slot="terminal-emulator"
          className={cn("h-full w-full bg-surface text-ink", !hasOutput && "invisible")} />
      </div>
      {disconnected || state === "connecting" ? (
        <div className={cn("pointer-events-none absolute inset-x-1.5 font-mono text-xs leading-[1.4] text-muted",
          state === "idle" ? "top-1.5" : reconnectTop === null && "bottom-1.5")}
          style={reconnectTop === null ? undefined : { top: reconnectTop }}>
          {state === "idle" ? <p>{t("containers.terminal.scopeLine")}</p> : null}
          {state === "connecting" ? <p role="status" className="inline bg-surface">{t("containers.terminal.states.connecting")}</p> : (
            <p className="inline-flex flex-wrap items-center gap-x-3 bg-surface">
              <button ref={action} type="button" data-action="connect-host-shell"
                className="pointer-events-auto cursor-pointer text-ink outline-accent hover:underline focus-visible:outline-2"
                onClick={connect}>
                {t(state === "closed" || state === "error" ? "containers.terminal.reconnectPrompt"
                  : __VISTA_MOCK__ ? "containers.terminal.previewPrompt" : "containers.terminal.connectPrompt")}
              </button>
              {state === "idle" ? <span>{t("containers.terminal.escapeClose")}</span> : null}
            </p>
          )}
        </div>
      ) : null}
    </div>
  );
}
