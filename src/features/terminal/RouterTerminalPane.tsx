import { useLayoutEffect, useRef, useState } from "react";
import { FitAddon } from "@xterm/addon-fit";
import { Terminal, type ITheme } from "@xterm/xterm";
import { useTranslation } from "react-i18next";
import "@xterm/xterm/css/xterm.css";
import { Button } from "@/components/ui/button";
import { openRouterPty } from "@/lib/api/router-pty";
import { useAppearance } from "@/lib/theme";
import { cn } from "@/lib/utils";
import { MobileTerminalKeys, type MobileTerminalKey } from "./MobileTerminalKeys";

export type TerminalState = "connecting" | "open" | "closed" | "error" | "demo";

const demoTranscript = "\x1b[1;32mroot@router-host\x1b[0m:\x1b[34m~\x1b[0m# ";

const ansi = {
  black: "black", red: "red", green: "green", yellow: "yellow", blue: "blue",
  magenta: "magenta", cyan: "cyan", white: "white",
  brightBlack: "bright-black", brightRed: "bright-red", brightGreen: "bright-green",
  brightYellow: "bright-yellow", brightBlue: "bright-blue", brightMagenta: "bright-magenta",
  brightCyan: "bright-cyan", brightWhite: "bright-white",
};

function terminalTheme(node: HTMLElement): ITheme {
  const style = getComputedStyle(node);
  const foreground = style.color;
  const background = style.backgroundColor;
  return {
    ...Object.fromEntries(Object.entries(ansi).map(([key, token]) => [
      key, style.getPropertyValue(`--vista-term-${token}`).trim(),
    ])),
    background, foreground, cursor: foreground, cursorAccent: background,
    selectionBackground: style.getPropertyValue("--vista-term-selection").trim(),
  };
}

const mobileSequences = {
  escape: "\x1b", tab: "\t", interrupt: "\x03", tilde: "~", pipe: "|", slash: "/", dash: "-",
} as const;
const cursorKeys = { up: "A", down: "B", right: "C", left: "D" } as const;

interface PaneProps {
  id: number;
  label: string;
  active: boolean;
  visible: boolean;
  shown: boolean;
  order: number;
  stacked: boolean;
  split: boolean;
  mobile: boolean;
  shell: string;
  reconnect: number;
  onReconnect: () => void;
  onFocus: () => void;
  onState: (state: TerminalState) => void;
  onOutput: () => void;
}

export function RouterTerminalPane({
  id, label, active, visible, shown, order, stacked, split, mobile, shell, reconnect, onReconnect, onFocus, onState, onOutput,
}: PaneProps) {
  const { t, i18n } = useTranslation();
  const appearance = useAppearance();
  const [state, setState] = useState<TerminalState>(__VISTA_MOCK__ ? "demo" : "connecting");
  const [control, setControl] = useState(false);
  const armedControl = useRef(false);
  const host = useRef<HTMLDivElement>(null);
  const terminal = useRef<Terminal>(null);
  const fit = useRef<FitAddon>(null);
  const socket = useRef<ReturnType<typeof openRouterPty>>(null);
  const handled = useRef<number>(null);
  const status = useRef(onState);
  const output = useRef(onOutput);

  useLayoutEffect(() => {
    status.current = onState;
    output.current = onOutput;
  }, [onState, onOutput]);

  useLayoutEffect(() => {
    const node = host.current;
    if (!node) return;
    const term = new Terminal({
      fontFamily: "ui-monospace, SFMono-Regular, Consolas, monospace",
      fontSize: 13,
      lineHeight: 1.38,
      scrollback: 3000,
      cursorBlink: true,
      cursorStyle: "block",
      cursorInactiveStyle: "outline",
      screenReaderMode: true,
      disableStdin: true,
      theme: terminalTheme(node),
    });
    const addon = new FitAddon();
    term.loadAddon(addon);
    term.open(node);
    const inputElement = term.textarea;
    inputElement?.setAttribute("readonly", "");
    inputElement?.setAttribute("autocapitalize", "off");
    inputElement?.setAttribute("autocorrect", "off");
    inputElement?.setAttribute("autocomplete", "off");
    inputElement?.setAttribute("spellcheck", "false");
    terminal.current = term;
    fit.current = addon;

    const observer = new ResizeObserver(() => {
      if (node.clientWidth && node.clientHeight) addon.fit();
    });
    observer.observe(node);
    const input = term.onData((data) => {
      if (armedControl.current && /^[a-z]$/i.test(data)) {
        armedControl.current = false;
        setControl(false);
        data = String.fromCharCode(data.charCodeAt(0) & 31);
      }
      socket.current?.sendInput(data);
    });
    const resize = term.onResize(({ cols, rows }) => socket.current?.resize(cols, rows));
    return () => {
      observer.disconnect();
      socket.current?.close();
      socket.current = null;
      input.dispose();
      resize.dispose();
      term.dispose();
      terminal.current = null;
      fit.current = null;
      handled.current = null;
    };
  }, []);

  useLayoutEffect(() => {
    if (host.current && terminal.current) terminal.current.options.theme = terminalTheme(host.current);
  }, [appearance]);

  useLayoutEffect(() => {
    terminal.current?.textarea?.setAttribute("aria-label", label);
  }, [label]);

  useLayoutEffect(() => {
    if (!visible || !active || mobile) return;
    const frame = requestAnimationFrame(() => terminal.current?.textarea?.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(frame);
  }, [active, mobile, visible]);

  useLayoutEffect(() => {
    const node = host.current;
    if (!visible || !node || handled.current === reconnect) return;

    function update(next: TerminalState) {
      setState(next);
      status.current(next);
    }

    function connect() {
      const term = terminal.current;
      if (!term || !node?.clientWidth || !node.clientHeight || handled.current === reconnect) return;
      fit.current?.fit();
      handled.current = reconnect;
      if (socket.current) {
        socket.current.close();
        socket.current = null;
        term.write("\x1b[?1049l\x1b[0m\r\n");
      }
      term.options.disableStdin = true;
      term.textarea?.setAttribute("readonly", "");

      if (__VISTA_MOCK__) {
        term.write(demoTranscript);
        update("demo");
        return;
      }

      update("connecting");
      // A shell may exit in the alternate screen. Return to the saved scrollback.
      const close = (next: "closed" | "error") => {
        socket.current = null;
        term.options.disableStdin = true;
        term.textarea?.setAttribute("readonly", "");
        term.write("\x1b[?1049l\x1b[0m\r\n");
        update(next);
        output.current();
      };
      try {
        socket.current = openRouterPty(term.cols, term.rows, {
          onOpen: () => {
            term.options.disableStdin = false;
            term.textarea?.removeAttribute("readonly");
            socket.current?.resize(term.cols, term.rows);
            update("open");
          },
          onData: (bytes) => {
            term.write(bytes);
            output.current();
          },
          onClose: (failed) => close(failed ? "error" : "closed"),
        }, shell.trim() || undefined);
      } catch {
        close("error");
      }
    }

    // Wait for the first visible geometry and let Strict Mode finish mounting the emulator.
    const frame = requestAnimationFrame(connect);
    const observer = new ResizeObserver(connect);
    observer.observe(node);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [visible, reconnect, shell]);

  useLayoutEffect(() => {
    if (visible && mobile && state === "open") return;
    armedControl.current = false;
    setControl(false);
  }, [mobile, state, visible]);

  function pressMobileKey(key: MobileTerminalKey) {
    const term = terminal.current;
    if (!term || state !== "open") return;
    if (key === "control") {
      armedControl.current = !armedControl.current;
      setControl(armedControl.current);
    } else if (key === "up" || key === "down" || key === "right" || key === "left") {
      term.input(`\x1b${term.modes.applicationCursorKeysMode ? "O" : "["}${cursorKeys[key]}`, true);
    } else {
      if (key === "interrupt") {
        armedControl.current = false;
        setControl(false);
      }
      term.input(mobileSequences[key], true);
    }
  }

  const disconnected = state === "closed" || state === "error";
  const readOnly = state === "demo";
  return (
    <div data-slot="terminal-pane" data-terminal-input="true" data-terminal-session={id} data-state={state}
      data-active={active} aria-label={label} role="group" hidden={!shown}
      style={{ order }}
      className={cn("relative flex min-h-0 min-w-0 flex-1 flex-col bg-[var(--vista-term-background)]",
        !shown && "hidden", order === 1 && (stacked ? "border-t border-hairline" : "border-l border-hairline"),
        split && active && "before:pointer-events-none before:absolute before:inset-0 before:z-10 before:border before:border-accent/45 before:content-['']")}
      onFocus={onFocus}
      onKeyDown={(event) => event.stopPropagation()}>
      <div className="relative min-h-0 flex-1">
        <div className="absolute inset-x-3.5 inset-y-2.5">
          <div ref={host} data-slot="terminal-emulator" lang={i18n.language}
            className="h-full w-full bg-[var(--vista-term-background)] text-[var(--vista-term-foreground)]" />
        </div>
      </div>
      {(disconnected || readOnly || state === "connecting") && (
        <div className="flex shrink-0 items-center justify-between gap-2 border-t border-hairline px-3.5 py-1 text-xs text-muted">
          <span role="status">{t(`containers.terminal.states.${state}`)}</span>
          {disconnected && <Button type="button" variant="link" size="xs" data-action="reconnect-host-shell" onClick={onReconnect}>
            {t("containers.terminal.reconnectPrompt")}
          </Button>}
        </div>
      )}
      {mobile && shown && <MobileTerminalKeys enabled={state === "open"} control={control} onKey={pressMobileKey} />}
    </div>
  );
}
