import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ArrowUpRight, BookOpen, Check, CircleHelp, Lightbulb, Link2 } from "lucide-react";
import { showGuide, useGuideSpotlight } from "./guide-navigation";
import { buildGuideLink, guides, type GuideTopic } from "@/lib/guide/registry";
import { cn } from "@/lib/utils";

type Fact = { label: string; value: ReactNode };
interface GuideProps {
  topic: GuideTopic;
  facts: readonly Fact[];
  children?: ReactNode;
  variant?: "label" | "region";
  tip?: ReactNode;
}

export function GuideHoverCard({ topic, facts, children, tip, variant = "label" }: GuideProps) {
  const { t } = useTranslation();
  const { category, docsUrl } = guides[topic];
  const title = t(`guide.${topic}.title`);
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
        popoverTarget={id}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={variant === "region" ? undefined : t("guide.explain", { title })}
        className={cn(
          "relative cursor-help rounded-sm outline-accent transition-colors hover:text-accent focus-visible:outline-2",
          variant === "region" ? "block w-full text-left" : children
            ? "text-left hover:underline hover:decoration-accent/45 hover:decoration-dotted hover:underline-offset-4 focus-visible:underline focus-visible:decoration-accent/45 focus-visible:decoration-dotted focus-visible:underline-offset-4"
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
        className="vista-guide glass-surface fixed inset-auto m-0 max-h-[calc(100dvh-1.5rem)] w-[min(21rem,100vw-1.5rem)] overflow-y-auto overscroll-contain rounded-drawer border border-hairline p-3.5 text-left font-sans text-xs leading-relaxed font-normal tracking-normal whitespace-normal text-ink shadow-overlay [overflow-wrap:anywhere]"
      >
        <span className="flex items-center justify-between gap-3">
          <strong className="text-sm font-semibold">{title}</strong>
          <span className="shrink-0 rounded-badge bg-accent-soft px-1.5 py-0.5 text-[0.6875rem] font-medium text-accent">
            {t(`guide.${category}`)}
          </span>
        </span>
        <span className="mt-1.5 block text-muted">{t(`guide.${topic}.description`)}</span>
        <span className="my-2.5 block space-y-1.5 rounded-control border border-hairline bg-surface/65 px-2.5 py-2">
          {facts.map(({ label, value }, index) => (
            <span key={label} className="flex items-baseline gap-2">
              <span aria-hidden="true" className={cn("size-1.5 shrink-0 self-center rounded-full",
                ["bg-download", "bg-memory", "bg-upload", "bg-muted"][index])} />
              <span className="text-muted">{label}</span>
              <span className="ml-auto min-w-0 text-right font-medium tabular-nums">{value}</span>
            </span>
          ))}
        </span>
        <span className="flex items-start gap-1.5">
          <Lightbulb className="mt-0.5 size-3.5 shrink-0 text-muted" />
          <span>{tip ?? t(`guide.${topic}.tip`)}</span>
        </span>
        <span className="mt-2.5 flex items-center gap-1.5 border-t border-hairline pt-2 text-[0.6875rem] text-muted">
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
