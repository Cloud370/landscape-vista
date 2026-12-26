import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { TFunction } from "i18next";
import { flowColorForId } from "@/lib/domain/flow-colors";
import { FLOW_COLOR_CSS, isDefaultFlow } from "@/lib/domain/flow-identity";
import type { OverviewSnapshot, RouteTraffic } from "@/lib/domain/overview";
import {
  createOverviewSmootherState,
  stepOverviewSmoothing,
  type OverviewSmootherState,
  type SmoothedOverviewView,
} from "@/lib/domain/overview-smoothing";

const FLOW_PALETTE = [
  FLOW_COLOR_CSS["0"],
  FLOW_COLOR_CSS["1"],
  FLOW_COLOR_CSS["2"],
  FLOW_COLOR_CSS["3"],
  FLOW_COLOR_CSS["4"],
] as const;

export function formatFlowLabel(
  t: TFunction,
  flow: { flowId?: number; isDefault?: boolean; isUnattributed?: boolean; routeLabel?: string | null },
): string {
  if (flow.isUnattributed) return t("overview.flows.unattributed");
  const label = flow.routeLabel?.trim() ?? "";
  const isDef = isDefaultFlow(flow);
  if (isDef && (!label || label === "#0" || label === "Default" || label === "Direct")) {
    return t("overview.flows.defaultFlow");
  }
  if (label) return label;
  return flow.flowId !== undefined && flow.flowId !== 0
    ? `#${flow.flowId}`
    : t("overview.flows.defaultFlow");
}

export function buildFlowColorMap(
  routes: readonly Pick<RouteTraffic, "flowId" | "isDefault" | "isUnattributed" | "blocked" | "routeLabel">[],
): Map<string, string> {
  const colors = new Map<string, string>();
  let paletteIdx = 0;
  for (const route of routes) {
    const key = route.isUnattributed
      ? "unattributed"
      : route.flowId !== undefined
        ? `flow:${route.flowId}`
        : `label:${route.routeLabel}`;
    if (colors.has(key)) continue;
    if (route.isUnattributed) {
      colors.set(key, FLOW_COLOR_CSS.slate);
    } else if (route.flowId !== undefined) {
      colors.set(key, flowColorForId(route.flowId));
    } else if (route.blocked || isDefaultFlow(route)) {
      colors.set(key, FLOW_COLOR_CSS.slate);
    } else {
      colors.set(key, FLOW_PALETTE[paletteIdx % FLOW_PALETTE.length]!);
      paletteIdx++;
    }
  }
  return colors;
}

function subscribeVisibility(cb: () => void) {
  if (typeof document === "undefined") return () => {};
  document.addEventListener("visibilitychange", cb);
  return () => document.removeEventListener("visibilitychange", cb);
}

function getVisibilitySnapshot() {
  return typeof document !== "undefined" ? document.hidden : false;
}

export function usePageHidden(): boolean {
  return useSyncExternalStore(subscribeVisibility, getVisibilitySnapshot, () => false);
}

function subscribeReducedMotion(cb: () => void) {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return () => {};
  const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
}

function getReducedMotionSnapshot() {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function useReducedMotion(): boolean {
  return useSyncExternalStore(subscribeReducedMotion, getReducedMotionSnapshot, () => false);
}

// Evaluates cubic-bezier(0.2, 0.8, 0.2, 1) cleanly via bounded binary search on x(u).
function easeOutVista(x: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const cx = (u: number) => {
    const t = 1 - u;
    return 3 * t * t * u * 0.2 + 3 * t * u * u * 0.2 + u * u * u;
  };
  const cy = (u: number) => {
    const t = 1 - u;
    return 3 * t * t * u * 0.8 + 3 * t * u * u * 1.0 + u * u * u;
  };
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 12; i++) {
    const mid = (lo + hi) * 0.5;
    if (cx(mid) < x) lo = mid;
    else hi = mid;
  }
  return cy((lo + hi) * 0.5);
}

/**
 * Smoothly interpolates numeric values over 600ms cubic-bezier(.2,.8,.2,1).
 * Snaps immediately on first frame, resetKey changes, hidden tabs, or prefers-reduced-motion.
 */
export function useInterpolatedValue(
  target: number | null,
  durationMs = 600,
  resetKey?: string | null,
): number | null {
  const hidden = usePageHidden();
  const reduced = useReducedMotion();
  const [displayed, setDisplayed] = useState<number | null>(target);
  const currentRef = useRef<number | null>(target);
  const lastResetRef = useRef<string | null | undefined>(resetKey);

  useEffect(() => {
    const resetChanged = lastResetRef.current !== resetKey;
    lastResetRef.current = resetKey;
    const from = currentRef.current;

    if (
      target === null
      || !Number.isFinite(target)
      || from === null
      || !Number.isFinite(from)
      || resetChanged
      || hidden
      || reduced
      || Math.abs(target - from) < 1e-3
    ) {
      currentRef.current = target;
      setDisplayed(target);
      return;
    }

    let raf = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const progress = Math.min(1, (now - start) / durationMs);
      const next = from + (target - from) * easeOutVista(progress);
      currentRef.current = next;
      setDisplayed(next);
      if (progress < 1) {
        raf = window.requestAnimationFrame(tick);
      }
    };
    raf = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(raf);
  }, [target, durationMs, resetKey, hidden, reduced]);

  return target === null ? null : displayed;
}

export function useSmoothedOverview(
  snapshot: OverviewSnapshot | undefined,
  resetKey: string | null,
): SmoothedOverviewView | null {
  const [state, setState] = useState<OverviewSmootherState>(createOverviewSmootherState);
  if (!snapshot) return null;
  const stepped = stepOverviewSmoothing(state, snapshot, { resetKey });
  if (stepped.state !== state) {
    setState(stepped.state);
  }
  return stepped.view;
}
