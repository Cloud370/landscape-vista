import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, type RefObject } from "react";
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
  const latest = useRef(location);
  useLayoutEffect(() => { latest.current = location; }, [location]);

  const dismiss = useCallback(() => {
    const { pathname, search, hash, state } = latest.current;
    const params = new URLSearchParams(search);
    if (pathname !== location.pathname || params.get("guide") !== param) return;
    params.delete("guide");
    void navigate({ pathname, search: params.toString(), hash }, { replace: true, preventScrollReset: true, state });
  }, [location.pathname, param, navigate]);

  useEffect(() => {
    if (param === null) return;
    if (!route) dismiss();
    else if (route !== location.pathname) {
      void navigate({ pathname: route, search: location.search, hash: location.hash }, { replace: true });
    }
  }, [param, route, location, dismiss, navigate]);

  const destination = useMemo(() => topic && location.pathname === route ? { topic, dismiss } : null,
    [topic, route, location.pathname, dismiss]);
  useEffect(() => {
    if (!destination) return;
    const { topic, dismiss } = destination;
    function check() {
      const anchor = visibleGuideAnchor(topic);
      const panelId = anchor?.getAttribute("popovertarget");
      if (panelId && document.getElementById(panelId)?.matches(":popover-open")) return;
      if (anchor?.hasAttribute("data-guide-settling")) {
        timer = window.setTimeout(check, 500);
        return;
      }
      const main = document.querySelector("main");
      const loading = '[data-slot="workspace-loading"], [data-slot="ledger-skeleton"], [data-slot="canvas-skeleton"], [aria-busy="true"]';
      if (main?.matches(loading) || main?.querySelector(loading)) timer = window.setTimeout(check, 4_000);
      else dismiss();
    }
    let timer = window.setTimeout(check, 4_000);
    return () => window.clearTimeout(timer);
  }, [destination]);
  return destination;
}

function visibleGuideAnchor(topic: GuideTopic) {
  return Array.from(document.querySelectorAll<HTMLElement>(`[data-guide="${topic}"]`)).find((node) =>
    node.getClientRects().length && getComputedStyle(node).visibility === "visible"
      && !node.closest('[hidden], [inert], [aria-hidden="true"]'),
  );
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
    let shown = false;

    function onToggle() {
      if (card?.matches(":popover-open")) return;
      trigger?.removeAttribute("data-guide-spotlight");
      target?.dismiss();
    }

    // Wait for both nested scrolling regions and the viewport to stop moving.
    function settle() {
      if (!trigger || !card || trigger !== visibleGuideAnchor(topic)) {
        trigger?.removeAttribute("data-guide-settling");
        return;
      }
      const top = trigger.getBoundingClientRect().top;
      stable = top === previous ? stable + 1 : 0;
      previous = top;
      if (stable < 3) {
        frame = requestAnimationFrame(settle);
        return;
      }
      trigger.removeAttribute("data-guide-settling");
      trigger.focus({ preventScroll: true });
      trigger.setAttribute("data-guide-spotlight", "");
      timer = window.setTimeout(() => trigger.removeAttribute("data-guide-spotlight"), 2400);
      card.addEventListener("toggle", onToggle);
      showGuide(trigger, card);
      shown = true;
    }

    trigger.setAttribute("data-guide-settling", "");
    frame = requestAnimationFrame(() => {
      // Repeated WAN cards share one topic. Only the first visible anchor owns this link.
      if (trigger !== visibleGuideAnchor(topic)) {
        trigger.removeAttribute("data-guide-settling");
        return;
      }
      const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      trigger.scrollIntoView({ behavior: reduced ? "instant" : "smooth", block: "center", inline: "nearest" });
      frame = requestAnimationFrame(settle);
    });

    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(timer);
      trigger.removeAttribute("data-guide-settling");
      trigger.removeAttribute("data-guide-spotlight");
      card.removeEventListener("toggle", onToggle);
      if (card.matches(":popover-open")) card.hidePopover();
      if (shown) {
        requestAnimationFrame(() => {
          if (!visibleGuideAnchor(topic)) target.dismiss();
        });
      }
    };
  }, [anchor, panel, target, topic]);

  // A stationary pointer can land on another anchor as the page scrolls or a drawer opens.
  // Suspend automatic hover for all guides until the linked one is dismissed.
  return target !== null;
}
