import { createContext, useCallback, useContext, useEffect, useMemo, type RefObject } from "react";
import { useLocation, useNavigate } from "react-router";
import { guides, listGuideTopics, type GuideTopic } from "@/lib/guide/registry";

interface Destination {
  topic: GuideTopic;
  dismiss: () => void;
}

export const GuideNavigation = createContext<Destination | null>(null);

export function useGuideNavigation(): Destination | null {
  const location = useLocation();
  const navigate = useNavigate();
  const param = new URLSearchParams(location.search).get("guide");
  const topic = param && listGuideTopics().find((id) => id === param);
  const route = topic && guides[topic].route;

  const dismiss = useCallback(() => {
    const params = new URLSearchParams(location.search);
    params.delete("guide");
    void navigate({ pathname: location.pathname, search: params.toString(), hash: location.hash },
      { replace: true, preventScrollReset: true, state: location.state });
  }, [location, navigate]);

  useEffect(() => {
    if (param === null) return;
    if (!route) dismiss();
    else if (route !== location.pathname) {
      void navigate({ pathname: route, search: location.search, hash: location.hash }, { replace: true });
    }
  }, [param, route, location, dismiss, navigate]);

  return useMemo(() => topic && location.pathname === route ? { topic, dismiss } : null,
    [topic, route, location.pathname, dismiss]);
}

export function showGuide(trigger: HTMLElement, card: HTMLElement) {
  if (card.matches(":popover-open")) return;
  card.showPopover();
  positionGuide(trigger, card);
}

export function positionGuide(trigger: HTMLElement, card: HTMLElement) {
  const rect = trigger.getBoundingClientRect();
  const above = rect.top - 20;
  const below = innerHeight - rect.bottom - 20;
  const up = card.scrollHeight > below && above > below;
  card.style.maxHeight = `${Math.max(0, up ? above : below)}px`;
  card.style.top = `${Math.max(12, up ? rect.top - card.offsetHeight - 8 : rect.bottom + 8)}px`;
  card.style.left = `${Math.max(12, Math.min(rect.left - 12, innerWidth - card.offsetWidth - 12))}px`;
}

// Mounting is the readiness signal, including delayed data and portalled drawer content.
export function useGuideSpotlight(
  topic: GuideTopic,
  anchor: RefObject<HTMLButtonElement | null>,
  panel: RefObject<HTMLSpanElement | null>,
) {
  const target = useContext(GuideNavigation);

  useEffect(() => {
    const trigger = anchor.current;
    const card = panel.current;
    if (target?.topic !== topic || !trigger || !card) return;

    let frame: number;
    let timer: number | undefined;
    let previous = Number.NaN;
    let stable = 0;

    function onToggle() {
      if (card?.matches(":popover-open")) return;
      trigger?.removeAttribute("data-guide-spotlight");
      target?.dismiss();
    }

    // Wait for both nested scrolling regions and the viewport to stop moving.
    function settle() {
      if (!trigger || !card) return;
      const top = trigger.getBoundingClientRect().top;
      stable = top === previous ? stable + 1 : 0;
      previous = top;
      if (stable < 3) {
        frame = requestAnimationFrame(settle);
        return;
      }
      trigger.focus({ preventScroll: true });
      trigger.setAttribute("data-guide-spotlight", "");
      timer = window.setTimeout(() => trigger.removeAttribute("data-guide-spotlight"), 2400);
      card.addEventListener("toggle", onToggle);
      showGuide(trigger, card);
    }

    frame = requestAnimationFrame(() => {
      // Repeated WAN cards share one topic. Only the first visible anchor owns this link.
      const anchors = document.querySelectorAll<HTMLElement>(`[data-guide="${topic}"]`);
      const first = Array.from(anchors).find((node) =>
        node.getClientRects().length && !node.closest('[inert], [aria-hidden="true"]'),
      );
      if (trigger !== first) return;
      const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      trigger.scrollIntoView({ behavior: reduced ? "instant" : "smooth", block: "center", inline: "nearest" });
      frame = requestAnimationFrame(settle);
    });

    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(timer);
      trigger.removeAttribute("data-guide-spotlight");
      card.removeEventListener("toggle", onToggle);
      if (card.matches(":popover-open")) card.hidePopover();
    };
  }, [anchor, panel, target, topic]);

  // A stationary pointer can land on another anchor as the page scrolls or a drawer opens.
  // Suspend automatic hover for all guides until the linked one is dismissed.
  return target !== null;
}
