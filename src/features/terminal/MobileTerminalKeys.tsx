import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";

const keys = [
  ["escape", "Esc"], ["tab", "Tab"], ["control", "Ctrl"], ["interrupt", "Ctrl+C"],
  ["up", "↑"], ["down", "↓"], ["left", "←"], ["right", "→"],
  ["tilde", "~"], ["pipe", "|"], ["slash", "/"], ["dash", "-"],
] as const;

export type MobileTerminalKey = (typeof keys)[number][0];

export function MobileTerminalKeys({ enabled, control, onKey }: {
  enabled: boolean;
  control: boolean;
  onKey: (key: MobileTerminalKey) => void;
}) {
  const { t } = useTranslation();

  return (
    <div data-slot="terminal-keybar" role="group" aria-label={t("containers.terminal.keyboard")}
      className="flex shrink-0 gap-0.5 overflow-x-auto overscroll-x-contain border-t border-hairline px-2 py-1.5 [scrollbar-width:none]">
      {keys.map(([id, label]) => (
        <button key={id} type="button" data-terminal-key={id} disabled={!enabled}
          aria-label={t(`containers.terminal.keys.${id}`)} aria-pressed={id === "control" ? control : undefined}
          className={cn("flex h-8 min-w-6 shrink-0 cursor-pointer items-center justify-center rounded-control border border-hairline bg-surface-subtle px-1 font-mono text-[0.6875rem] font-medium text-ink outline-accent active:bg-accent-soft focus-visible:outline-2 disabled:cursor-default disabled:text-hint",
            control && id === "control" && "border-accent/45 bg-accent-soft text-accent")}
          onPointerDown={(event) => event.preventDefault()}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => onKey(id)}>
          {label}
        </button>
      ))}
    </div>
  );
}
