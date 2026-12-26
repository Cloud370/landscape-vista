import { useCallback } from "react";

export function useVisualViewportBounds<T extends HTMLElement>() {
  return useCallback((element: T | null) => {
    const viewport = window.visualViewport;
    if (!element || !viewport) return;

    const update = () => {
      element.style.setProperty("--panel-viewport-height", `${viewport.height}px`);
      element.style.setProperty("--panel-viewport-bottom", `${Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop)}px`);
    };
    update();
    viewport.addEventListener("resize", update);
    viewport.addEventListener("scroll", update);
    return () => {
      viewport.removeEventListener("resize", update);
      viewport.removeEventListener("scroll", update);
    };
  }, []);
}
