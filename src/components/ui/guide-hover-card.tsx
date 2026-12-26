import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ArrowRight, ArrowUpRight, BookOpen, Check, CircleHelp, Lightbulb, Link2 } from "lucide-react";
import { showGuide, useGuideSpotlight } from "./guide-navigation";
import { buildGuideLink, guides, type GuideTopic } from "@/lib/guide/registry";
import { cn } from "@/lib/utils";

type FactChip = { text: string; tone?: "default" | "accent" | "muted" | "warn" };

export type GuideFactData = { label: string } & (
  | { kind?: "metric"; value: ReactNode }
  | { kind: "tags"; chips: readonly FactChip[] }
  | { kind: "path"; chips: readonly [FactChip, FactChip, ...FactChip[]]; context?: string }
);

const chipTone = {
  default: "border-hairline bg-surface text-ink",
  accent: "border-accent/20 bg-accent-soft text-accent",
  muted: "border-hairline bg-surface-subtle text-muted",
  warn: "border-warn/20 bg-warn/10 text-warn",
};

function GuideChip({ text, tone = "default" }: FactChip) {
  return <span className={cn("min-w-0 max-w-full rounded-control border px-2 py-0.5 font-medium", chipTone[tone])}>{text}</span>;
}

function GuideFact({ fact }: { fact: GuideFactData }) {
  if (fact.kind === "tags" || fact.kind === "path") {
    const path = fact.kind === "path";
    return (
      <span data-guide-fact={fact.kind} className="block min-w-0">
        <span className="block text-[11px] text-hint">{fact.label}</span>
        <span className="mt-1 flex min-w-0 flex-wrap items-center gap-1.5">
          {fact.chips.map((chip, index) => path && index > 0 ? (
            <span key={index} className="inline-flex min-w-0 max-w-full items-center gap-1.5">
              <ArrowRight className="size-3.5 shrink-0 text-hint" aria-hidden="true" />
              <GuideChip {...chip} />
            </span>
          ) : (
            <span key={index} className="contents">
              <GuideChip {...chip} />
              {path && fact.context ? <span className="whitespace-nowrap text-muted">{fact.context}</span> : null}
            </span>
          ))}
        </span>
      </span>
    );
  }

  // A full-width character occupies roughly two Latin character cells.
  const width = (value: string) => value.replace(/[^\u0020-\u007e]/g, "xx").length;
  const short = (typeof fact.value === "number" || typeof fact.value === "string") &&
    !String(fact.value).includes("\n") && width(String(fact.value)) <= 22 &&
    width(fact.label) + width(String(fact.value)) <= 38;
  return (
    <span data-guide-fact={short ? "metric" : "stacked"} className={short ? "flex items-baseline justify-between gap-2" : "grid gap-0.5"}>
      <span className={short ? "text-muted" : "text-[11px] text-hint"}>{fact.label}</span>
      <span className={short ? "shrink-0 whitespace-nowrap text-right font-mono text-ink tabular-nums" : "min-w-0 text-ink"}>{fact.value}</span>
    </span>
  );
}
interface GuideProps {
  topic: GuideTopic;
  facts: readonly GuideFactData[];
  children?: ReactNode;
  variant?: "label" | "region";
  tip?: ReactNode;
  triggerSlot?: string;
}

interface ParsedDetailLine {
  label: string | null;
  body: string;
}

function parseDetailLines(raw: string): ParsedDetailLine[] {
  return raw
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const zhIdx = line.indexOf("：");
      if (zhIdx > 0 && zhIdx <= 12) {
        return { label: line.slice(0, zhIdx + 1), body: line.slice(zhIdx + 1).trim() };
      }
      const enIdx = line.indexOf(": ");
      if (enIdx > 0 && enIdx <= 26) {
        return { label: line.slice(0, enIdx + 1), body: line.slice(enIdx + 2).trim() };
      }
      return { label: null, body: line };
    });
}

export function GuideHoverCard({ topic, facts, children, tip, triggerSlot, variant = "label" }: GuideProps) {
  const { t, i18n } = useTranslation();
  const { category, docsUrl } = guides[topic];
  const title = t(`guide.${topic}.title`);
  const detailKey = `guide.${topic}.detail`;
  const detailLines = i18n.exists(detailKey) ? parseDetailLines(t(detailKey)) : [];
  const id = useId();
  const anchor = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLSpanElement>(null);
  const timer = useRef<number | undefined>(undefined);
  const [open, setOpen] = useState(false);
  const locating = useGuideSpotlight(topic, anchor, panel);

  function cancel() {
    window.clearTimeout(timer.current);
  }

  function show() {
    cancel();
    const trigger = anchor.current;
    const card = panel.current;
    if (trigger && card) showGuide(trigger, card);
  }

  function leave() {
    cancel();
    if (locating) return;
    timer.current = window.setTimeout(() => {
      if (!panel.current?.matches(":focus-within") && !anchor.current?.matches(":focus-visible")) {
        panel.current?.hidePopover();
      }
    }, 180);
  }

  useEffect(() => {
    if (locating) cancel();
    return () => window.clearTimeout(timer.current);
  }, [locating]);
  useEffect(() => {
    if (!open) return;
    const card = panel.current;
    function dismiss(e: Event) {
      if (e.target instanceof Node && (card?.contains(e.target) || anchor.current?.contains(e.target))) return;
      card?.hidePopover();
    }
    function escape(e: KeyboardEvent) {
      if (e.key !== "Escape" || !card?.matches(":popover-open")) return;
      e.preventDefault();
      e.stopPropagation();
      if (card.contains(document.activeElement)) anchor.current?.focus();
      card.hidePopover();
    }
    window.addEventListener("scroll", dismiss, true);
    window.addEventListener("focusin", dismiss);
    window.addEventListener("resize", dismiss);
    window.addEventListener("keydown", escape, true);
    return () => {
      window.removeEventListener("scroll", dismiss, true);
      window.removeEventListener("focusin", dismiss);
      window.removeEventListener("resize", dismiss);
      window.removeEventListener("keydown", escape, true);
    };
  }, [open]);

  return (
    <>
      <button
        type="button"
        ref={anchor}
        data-guide={topic}
        data-slot={triggerSlot}
        popoverTarget={id}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={variant === "region" || children ? undefined : t("guide.explain", { title })}
        className={cn(
          "relative cursor-help rounded-sm outline-accent transition-colors hover:text-accent focus-visible:outline-2",
          variant === "region" ? "block w-full text-left" : children
            ? "text-left underline decoration-hint/45 decoration-dotted underline-offset-[5px] hover:decoration-accent/70 focus-visible:decoration-accent/70"
            : "inline-flex size-5 shrink-0 items-center justify-center align-middle text-hint",
        )}
        onPointerEnter={(e) => {
          if (!locating && e.pointerType !== "touch") {
            cancel();
            timer.current = window.setTimeout(show, 330);
          }
        }}
        onPointerLeave={(e) => { if (e.pointerType !== "touch") leave(); }}
        onFocus={(e) => { if (!locating && e.currentTarget.matches(":focus-visible")) show(); }}
        onClick={(e) => {
          e.preventDefault();
          cancel();
          if (panel.current?.matches(":popover-open")) panel.current.hidePopover();
          else show();
        }}
      >
        {children ?? <CircleHelp className="size-3.5" strokeWidth={1.65} />}
      </button>
      <span
        ref={panel}
        id={id}
        popover="auto"
        role="dialog"
        aria-label={title}
        onToggle={(e) => setOpen(e.currentTarget.matches(":popover-open"))}
        onPointerEnter={cancel}
        onPointerLeave={(e) => { if (e.pointerType !== "touch") leave(); }}
        className="vista-guide glass-surface fixed inset-auto m-0 max-h-[calc(100dvh-1.5rem)] w-[min(23.5rem,100vw-1.5rem)] overflow-y-auto overscroll-contain rounded-drawer border border-hairline p-4 text-left font-sans text-xs leading-relaxed font-normal tracking-normal whitespace-normal text-ink shadow-overlay [overflow-wrap:anywhere]"
      >
        <span className="flex items-center justify-between gap-3">
          <strong className="text-sm font-semibold tracking-tight text-ink">{title}</strong>
          <span className="shrink-0 rounded-badge bg-accent-soft px-2 py-0.5 text-[0.6875rem] font-medium text-accent">
            {t(`guide.${category}`)}
          </span>
        </span>
        <span className="mt-2 block text-[0.8125rem] leading-snug font-medium text-ink/90 [text-wrap:pretty]">
          {t(`guide.${topic}.description`)}
        </span>
        {detailLines.length > 0 ? (
          <span className="mt-2.5 block space-y-1.5 border-l-2 border-hairline pl-2.5 text-xs leading-relaxed text-muted">
            {detailLines.map((line, index) => (
              <span key={index} className="block">
                {line.label ? (
                  <strong className="font-semibold text-ink">{line.label} </strong>
                ) : null}
                <span>{line.body}</span>
              </span>
            ))}
          </span>
        ) : null}
        {facts.length > 0 ? (
          <span className="my-3 block space-y-1.5 rounded-control border border-hairline/80 bg-surface/75 px-3 py-2">
            {facts.map((fact) => <GuideFact key={fact.label} fact={fact} />)}
          </span>
        ) : null}
        <span className="mt-2.5 flex items-start gap-2 rounded-control border border-accent/20 bg-accent-soft/30 px-2.5 py-2 text-xs leading-relaxed text-ink/90">
          <Lightbulb className="mt-0.5 size-3.5 shrink-0 text-accent" strokeWidth={1.8} />
          <span>{tip ?? t(`guide.${topic}.tip`)}</span>
        </span>
        <span className="mt-3 flex items-center gap-1.5 border-t border-hairline/80 pt-2.5 text-[0.6875rem] text-muted">
          <BookOpen className="size-3.5" />
          {docsUrl ? (
            <a href={docsUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-medium text-accent hover:underline">
              {t("guide.docs")} <ArrowUpRight className="size-3" />
            </a>
          ) : t("guide.builtIn")}
          {open ? <CopyGuideLink topic={topic} /> : null}
        </span>
      </span>
    </>
  );
}

function CopyGuideLink({ topic }: { topic: GuideTopic }) {
  const { t } = useTranslation();
  const [status, setStatus] = useState<"idle" | "copied" | "manual">("idle");
  const url = new URL(window.location.href);
  url.search = "";
  url.hash = buildGuideLink(topic);

  useEffect(() => {
    if (status !== "copied") return;
    const timer = window.setTimeout(() => setStatus("idle"), 1800);
    return () => window.clearTimeout(timer);
  }, [status]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(url.href);
      setStatus("copied");
    } catch {
      // Some router origins lack clipboard access. Let users copy the same safe URL by hand.
      setStatus("manual");
    }
  }

  if (status === "manual") {
    return (
      <input
        autoFocus readOnly value={url.href} aria-label={t("guide.copyManually")}
        onFocus={(e) => e.currentTarget.select()}
        className="ml-auto min-w-0 flex-1 rounded-control border border-hairline bg-surface px-1 py-0.5 font-mono"
      />
    );
  }
  return (
    <button
      type="button"
      onClick={copy}
      className="ml-auto inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-sm font-medium outline-accent hover:text-accent focus-visible:outline-2"
    >
      {status === "copied" ? <Check className="size-3.5 text-healthy" /> : <Link2 className="size-3.5" />}
      <span aria-live="polite">{t(status === "copied" ? "guide.copied" : "guide.copyLink")}</span>
    </button>
  );
}
