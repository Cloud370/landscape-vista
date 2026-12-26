import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  Maximize2,
  Minimize2,
  PlugZap,
  RotateCw,
  Send,
  ShieldAlert,
  Terminal,
  Trash2,
  Unplug,
  X,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { StatusDot } from "@/components/ui/status-dot";
import { connectWebPty } from "@/lib/api/containers";
import { cn } from "@/lib/utils";
import { appendTerminalOutput } from "./containers-workbench-model";

type PtyState = "idle" | "connecting" | "open" | "closed" | "error" | "demo";

const DEMO_SAMPLE_TRANSCRIPT = [
  "root@router-host:~# uname -srm",
  "Linux 6.12.48-amd64 x86_64",
  "root@router-host:~# ip -br addr show br-ldapps",
  "br-ldapps        UP             192.0.2.1/24",
  "root@router-host:~# ip netns list",
  "edge-proxy",
  "relay-hk",
  "root@router-host:~# ",
].join("\n");

interface RouterTerminalDockProps {
  onClose: () => void;
}

export function RouterTerminalDock({ onClose }: RouterTerminalDockProps) {
  const { t } = useTranslation();

  const [expanded, setExpanded] = useState(false);
  const [state, setState] = useState<PtyState>(() => (__VISTA_MOCK__ ? "demo" : "connecting"));
  const [output, setOutput] = useState<string>(() =>
    __VISTA_MOCK__ ? DEMO_SAMPLE_TRANSCRIPT : "",
  );
  const [command, setCommand] = useState("");
  const [sessionNonce, setSessionNonce] = useState(0);

  const socketRef = useRef<ReturnType<typeof connectWebPty> | null>(null);
  const viewportRef = useRef<HTMLPreElement | null>(null);
  const decoderRef = useRef<TextDecoder | null>(null);

  useEffect(() => {
    const el = viewportRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [output]);

  useEffect(() => {
    if (__VISTA_MOCK__) {
      setState("demo");
      return;
    }

    let cancelled = false;
    decoderRef.current = new TextDecoder();
    setState("connecting");
    setOutput((prev) =>
      appendTerminalOutput(
        prev,
        `${prev ? "\n" : ""}[${t("containers.terminal.connectingLine")}]\n`,
      ),
    );

    let socket: ReturnType<typeof connectWebPty> | null = null;
    try {
      socket = connectWebPty(
        { cols: 100, rows: 24 },
        {
          reconnect: false,
          onOpen: () => {
            if (cancelled) return;
            setState("open");
            setOutput((prev) =>
              appendTerminalOutput(prev, `[${t("containers.terminal.connectedLine")}]\n`),
            );
          },
          onMessage: (event) => {
            if (cancelled) return;
            const raw = event.data;
            if (typeof raw === "string") {
              setOutput((prev) => appendTerminalOutput(prev, raw));
            } else if (raw instanceof ArrayBuffer) {
              const decoded = decoderRef.current?.decode(raw, { stream: true }) ?? "";
              setOutput((prev) => appendTerminalOutput(prev, decoded));
            } else if (raw instanceof Blob) {
              void raw.text().then((text) => {
                if (!cancelled) setOutput((prev) => appendTerminalOutput(prev, text));
              });
            }
          },
          onClose: (event) => {
            if (cancelled) return;
            socketRef.current = null;
            setState("closed");
            setOutput((prev) =>
              appendTerminalOutput(
                prev,
                `\n[${t("containers.terminal.closedLine", { code: event.code })}]\n`,
              ),
            );
          },
          onError: () => {
            if (cancelled) return;
            setState("error");
            setOutput((prev) =>
              appendTerminalOutput(prev, `\n[${t("containers.terminal.errorLine")}]\n`),
            );
          },
        },
      );
      socketRef.current = socket;
    } catch {
      setState("error");
      setOutput((prev) =>
        appendTerminalOutput(prev, `\n[${t("containers.terminal.errorLine")}]\n`),
      );
    }

    return () => {
      cancelled = true;
      socket?.close();
      if (socketRef.current === socket) socketRef.current = null;
    };
  }, [sessionNonce, t]);

  function handleDisconnect() {
    if (__VISTA_MOCK__) return;
    socketRef.current?.close();
    socketRef.current = null;
    setState("closed");
  }

  function handleReconnect() {
    if (__VISTA_MOCK__) return;
    socketRef.current?.close();
    socketRef.current = null;
    setSessionNonce((n) => n + 1);
  }

  function handleClear() {
    setOutput("");
  }

  function handleSendCommand(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (__VISTA_MOCK__ || state !== "open" || !socketRef.current) return;
    const sent = socketRef.current.sendRaw(`${command}\n`);
    if (sent) {
      setCommand("");
    }
  }

  function sendControlChar(sequence: string) {
    if (__VISTA_MOCK__ || state !== "open" || !socketRef.current) return;
    socketRef.current.sendRaw(sequence);
  }

  const stateTone =
    state === "open"
      ? "healthy"
      : state === "connecting"
        ? "download"
        : state === "error"
          ? "danger"
          : state === "demo"
            ? "warn"
            : "hint";

  const isConnected = state === "open";

  return (
    <section
      data-slot="router-terminal-dock"
      data-state={state}
      aria-label={t("containers.terminal.title")}
      className={cn(
        "fixed inset-x-0 bottom-0 z-50 flex flex-col border-t border-hairline glass-surface text-ink shadow-overlay md:left-[14.25rem] xl:left-[14.75rem]",
        expanded ? "h-[min(74dvh,42rem)]" : "h-[min(22rem,54dvh)]",
      )}
    >
      {/* Header Bar */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-hairline px-4 py-2 sm:px-5">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <Terminal className="size-4 shrink-0 text-accent" strokeWidth={1.8} aria-hidden="true" />
          <h2 className="text-xs font-semibold tracking-tight text-ink sm:text-[13px]">
            {t("containers.terminal.title")}
          </h2>
          <span className="inline-flex items-center gap-1.5 rounded-badge border border-hairline bg-surface-subtle px-2 py-0.5 text-[0.6875rem] font-medium">
            <StatusDot
              tone={stateTone}
              size="sm"
              hollow={state === "idle" || state === "closed"}
              pulse={state === "error"}
            />
            <span>{t(`containers.terminal.states.${state}`)}</span>
          </span>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
          {!__VISTA_MOCK__ ? (
            isConnected ? (
              <Button
                type="button"
                variant="ghost"
                size="xs"
                data-action="terminal-disconnect"
                onClick={handleDisconnect}
              >
                <Unplug className="size-3.5 text-warn" strokeWidth={1.7} aria-hidden="true" />
                <span>{t("containers.terminal.disconnect")}</span>
              </Button>
            ) : (
              <Button
                type="button"
                variant="secondary"
                size="xs"
                data-action="terminal-reconnect"
                disabled={state === "connecting"}
                onClick={handleReconnect}
              >
                {state === "connecting" ? (
                  <RotateCw className="size-3.5 motion-safe:animate-spin" aria-hidden="true" />
                ) : (
                  <PlugZap className="size-3.5 text-accent" strokeWidth={1.7} aria-hidden="true" />
                )}
                <span>{t("containers.terminal.reconnect")}</span>
              </Button>
            )
          ) : null}

          <Button
            type="button"
            variant="ghost"
            size="xs"
            data-action="terminal-clear"
            onClick={handleClear}
          >
            <Trash2 className="size-3.5" strokeWidth={1.7} aria-hidden="true" />
            <span>{t("containers.terminal.clear")}</span>
          </Button>

          <Button
            type="button"
            variant="ghost"
            size="xs"
            aria-label={t(
              expanded ? "containers.terminal.compact" : "containers.terminal.expand",
            )}
            onClick={() => setExpanded((prev) => !prev)}
          >
            {expanded ? (
              <Minimize2 className="size-3.5" strokeWidth={1.7} aria-hidden="true" />
            ) : (
              <Maximize2 className="size-3.5" strokeWidth={1.7} aria-hidden="true" />
            )}
          </Button>

          <Button
            type="button"
            variant="ghost"
            size="xs"
            data-action="terminal-close"
            aria-label={t("containers.terminal.close")}
            onClick={onClose}
          >
            <X className="size-3.5" strokeWidth={1.8} aria-hidden="true" />
          </Button>
        </div>
      </div>

      {/* Explicit Honest Host Scope Banner */}
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-hairline bg-warn-soft/45 px-4 py-1.5 text-xs sm:px-5">
        <div className="flex min-w-0 items-center gap-1.5 text-ink">
          <ShieldAlert className="size-3.5 shrink-0 text-warn" strokeWidth={1.8} aria-hidden="true" />
          <span className="min-w-0 [overflow-wrap:anywhere]">
            {t("containers.terminal.hostWarning")}
          </span>
        </div>
      </div>

      {__VISTA_MOCK__ ? (
        <div
          data-slot="terminal-demo-notice"
          className="shrink-0 border-b border-hairline bg-surface-subtle/50 px-4 py-1.5 text-[0.6875rem] text-muted sm:px-5"
        >
          {t("containers.terminal.demoNotice")}
        </div>
      ) : null}

      {/* Scrollable Output Viewport */}
      <pre
        ref={viewportRef}
        data-slot="terminal-viewport"
        className="min-h-0 flex-1 overflow-auto bg-canvas/90 px-4 py-2.5 font-mono text-xs leading-5 whitespace-pre-wrap text-ink [overflow-wrap:anywhere] sm:px-5"
      >
        {output}
      </pre>

      {/* Command Input Bar */}
      <form
        onSubmit={handleSendCommand}
        className="flex shrink-0 flex-wrap items-center gap-2 border-t border-hairline bg-surface/80 px-4 py-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] sm:px-5"
      >
        <Input
          id="router-terminal-input"
          aria-label={t("containers.terminal.inputPlaceholder")}
          value={command}
          disabled={__VISTA_MOCK__ || !isConnected}
          placeholder={t(
            __VISTA_MOCK__
              ? "containers.terminal.demoInputPlaceholder"
              : "containers.terminal.inputPlaceholder",
          )}
          onChange={(event) => setCommand(event.currentTarget.value)}
          className="min-w-[12rem] flex-1"
        />

        {!__VISTA_MOCK__ ? (
          <>
            <Button
              type="button"
              variant="secondary"
              size="xs"
              disabled={!isConnected}
              onClick={() => sendControlChar("\x03")}
            >
              {t("containers.terminal.ctrlC")}
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="xs"
              disabled={!isConnected}
              onClick={() => sendControlChar("\x04")}
            >
              {t("containers.terminal.ctrlD")}
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="sm"
              disabled={!isConnected}
            >
              <Send className="size-3.5" strokeWidth={1.8} aria-hidden="true" />
              <span>{t("containers.terminal.send")}</span>
            </Button>
          </>
        ) : null}
      </form>
    </section>
  );
}
