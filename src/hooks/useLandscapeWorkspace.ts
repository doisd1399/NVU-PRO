import { useSyncExternalStore } from "react";

/**
 * Smartphones and small tablets lying down: a short landscape screen with a touch pointer. These screens get the
 * desktop composition squeezed into the visible height (lateral rail on the left, two columns, lists scrolling inside
 * their card). The stylesheets repeat this exact expression (WorkspaceDock.css, DriverLandscape.css,
 * ManagementDashboard.css, HomeRota.css) and useVisibleListFit reads it.
 */
export const COMPACT_LANDSCAPE_QUERY = "(orientation: landscape) and (min-width: 640px) and (max-height: 700px) and (pointer: coarse)";

/**
 * Horizontal workspace layouts apply to landscape viewports wide enough for two
 * columns (720px, or 640px on a short touch screen). Portrait, and very small landscape windows, keep the vertical
 * layout. The same expression is mirrored by the stylesheet only through the
 * `nvu-landscape-dashboard` class that this query drives.
 */
export const LANDSCAPE_WORKSPACE_QUERY = `(orientation: landscape) and (min-width: 720px), ${COMPACT_LANDSCAPE_QUERY}`;

export function readLandscapeWorkspace(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  try {
    return window.matchMedia(LANDSCAPE_WORKSPACE_QUERY).matches;
  } catch {
    return false;
  }
}

function subscribeLandscapeWorkspace(onChange: () => void, expression = LANDSCAPE_WORKSPACE_QUERY): () => void {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return () => undefined;
  let query: MediaQueryList;
  try {
    query = window.matchMedia(expression);
  } catch {
    return () => undefined;
  }
  if (typeof query.addEventListener === "function") {
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }
  query.addListener(onChange);
  return () => query.removeListener(onChange);
}

/** True while the viewport is landscape and at least 720px wide (640px on a short touch screen). */
export function useLandscapeWorkspace(): boolean {
  return useSyncExternalStore(subscribeLandscapeWorkspace, readLandscapeWorkspace, () => false);
}

// Only the A3 surfaces opt into the two-column layout on narrow landscape windows.
const horizontal = "(orientation: landscape)";
const subscribeHorizontal = (notify: () => void) => subscribeLandscapeWorkspace(notify, horizontal);
const readHorizontal = () => typeof window !== "undefined" && Boolean(window.matchMedia?.(horizontal).matches);
export function useHorizontalLayout() {
  return useSyncExternalStore(subscribeHorizontal, readHorizontal, () => false);
}
