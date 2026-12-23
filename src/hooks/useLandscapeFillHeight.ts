import { isRendered } from "../lib/rendered";
import { useLayoutEffect, useRef, type RefObject } from "react";
import { afterFontsReady, freeHeightBelow } from "./useLandscapeBodyHeight";

/**
 * Lists of the horizontal driver profile (trips, daily results, operation history) scroll inside their own
 * card instead of scrolling the page. The height still free under the visible list is written to
 * `--nvu-fill-h` on the workspace; the stylesheet turns it into the card's max-height. A window too short
 * for `min` falls back to the normal page scroll.
 */
export function useLandscapeFillHeight(
  enabled: boolean,
  root: RefObject<HTMLElement | null>,
  selector: string | null,
  options: { min?: number; alignTo?: string; refresh?: string | number } = {},
) {
  // `refresh` re-measures when a retained page becomes the visible one without any node being added or removed.
  const { min = 240, alignTo, refresh } = options;
  const runs = useRef(0);
  useLayoutEffect(() => {
    const workspace = root.current;
    if (!enabled || !workspace) return;
    const run = ++runs.current;
    // Removing the height and writing it back on the next tab restyled the whole workspace twice per tab change.
    // It is only removed when no newer run took over: unmount or horizontal layout off. A tab without a list keeps
    // the last value, which only sizes the lists of the hidden panels.
    const release = () => queueMicrotask(() => { if (runs.current === run) workspace.style.removeProperty("--nvu-fill-h"); });
    if (!selector) return release;
    let frame = 0;
    let live = true;
    const apply = () => {
      frame = 0;
      // The active retained panel first; pages that are not in a RetainedPanel (retained routes) use the visible match.
      const target = workspace.querySelector<HTMLElement>(`[data-nvu-panel-active="true"] ${selector}`)
        ?? Array.from(workspace.querySelectorAll<HTMLElement>(selector)).find(node => isRendered(node)) ?? null;
      if (!target) { workspace.style.removeProperty("--nvu-fill-h"); return; }
      // A page keeps room for what follows the list (a notice, a footer) through --nvu-fill-reserve on the list itself.
      const reserve = Number.parseFloat(getComputedStyle(target).getPropertyValue("--nvu-fill-reserve")) || 0;
      let free = freeHeightBelow(target) - reserve;
      // Optionally end on the same line as a neighbouring card (the operation card beside the history).
      const neighbour = alignTo ? workspace.querySelector<HTMLElement>(`[data-nvu-panel-active="true"] ${alignTo}`) : null;
      if (neighbour) free = Math.min(free, Math.floor(neighbour.getBoundingClientRect().bottom - target.getBoundingClientRect().top));
      // The property is inherited by the whole workspace: writing it restyles every node below, so only write a change.
      const next = `${Math.max(min, free)}px`;
      if (workspace.style.getPropertyValue("--nvu-fill-h") !== next) workspace.style.setProperty("--nvu-fill-h", next);
    };
    // The fonts promise can settle after this run ended; a finished run must not write the height again.
    const schedule = () => { if (live && !frame) frame = window.requestAnimationFrame(apply); };
    apply();
    window.addEventListener("resize", schedule);
    window.visualViewport?.addEventListener("resize", schedule);
    const resize = typeof ResizeObserver === "function" ? new ResizeObserver(schedule) : null;
    resize?.observe(workspace);
    resize?.observe(document.body);
    // Lists mount after their data arrives; childList changes alone cannot move the list's top edge.
    const mutations = new MutationObserver(schedule);
    mutations.observe(workspace, { childList: true, subtree: true });
    afterFontsReady(schedule);
    return () => {
      live = false;
      if (frame) window.cancelAnimationFrame(frame);
      window.removeEventListener("resize", schedule);
      window.visualViewport?.removeEventListener("resize", schedule);
      resize?.disconnect();
      mutations.disconnect();
      release();
    };
  }, [enabled, root, selector, min, alignTo, refresh]);
}
