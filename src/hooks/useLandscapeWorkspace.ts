import { useSyncExternalStore } from "react";
import { Capacitor } from "@capacitor/core";
import { isMobileWebAndroidLike } from "../lib/mobileWebRuntime";

/**
 * Touch screens lying down whose page stayed narrower than 1024px (split screen, or an APK that ignores the page width asked by
 * index.html; every other one uses DESKTOP_QUERY). They get the desktop composition squeezed into the visible height (lateral rail on the left, two columns, lists scrolling inside
 * their card). The stylesheets repeat this exact expression (WorkspaceDock.css, DriverLandscape.css,
 * ManagementDashboard.css, HomeRota.css) and useVisibleListFit reads it.
 */
export const COMPACT_LANDSCAPE_QUERY = "(orientation: landscape) and (min-width: 640px) and (max-height: 700px) and (pointer: coarse) and (max-width: 1023.98px)";

/**
 * Horizontal workspace layouts apply to touch screens lying down, wide enough for two columns (720px, or 640px on a
 * short screen). Portrait, and very small landscape windows, keep the vertical layout. The same expression is mirrored
 * by the stylesheet only through the `nvu-landscape-dashboard` class that this query drives.
 *
 * From 1024px on, mouse or touch, the page uses the desktop frame instead (DESKTOP_QUERY, styles/desktop).
 */
export const LANDSCAPE_WORKSPACE_QUERY = `(orientation: landscape) and (min-width: 720px) and (pointer: coarse) and (max-width: 1023.98px), ${COMPACT_LANDSCAPE_QUERY}`;

/** Computers and phones/tablets lying down: index.html gives a phone lying down a page at least 1024px wide, drawn smaller, so it
 *  gets the same pages as the computer. The desktop stylesheets repeat this exact expression. */
export const DESKTOP_QUERY = "(orientation: landscape) and (min-width: 1024px)";

// Share one browser subscription per media query until the last route unmounts.
// A resize burst needs only one frame and one delayed Android recheck per query.
type ViewportGroup = {
  query: MediaQueryList;
  subscribers: Set<() => void>;
  dispose: () => void;
};
const groups = new Map<string, ViewportGroup>();

function readQuery(expression: string): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  try {
    return (groups.get(expression)?.query ?? window.matchMedia(expression)).matches;
  } catch {
    return false;
  }
}

export function readLandscapeWorkspace(): boolean {
  return readQuery(LANDSCAPE_WORKSPACE_QUERY);
}

function attachViewport(expression: string): ViewportGroup | undefined {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
  let query: MediaQueryList;
  try { query = window.matchMedia(expression); } catch { return; }
  const viewport = window.visualViewport;
  const subscribers = new Set<() => void>();
  let frame: number | undefined, settle: number | undefined;
  const notify = () => {
    for (const fn of Array.from(subscribers)) if (subscribers.has(fn)) fn();
  };
  const refresh = () => {
    if (frame === undefined) frame = window.requestAnimationFrame(() => {
      frame = undefined;
      notify();
    });
    if (settle !== undefined) window.clearTimeout(settle);
    // Android can update the CSS viewport after the orientation event itself.
    settle = window.setTimeout(() => { settle = undefined; notify(); }, 220);
  };
  if (typeof query.addEventListener === "function") query.addEventListener("change", refresh);
  else query.addListener(refresh);
  window.addEventListener("resize", refresh);
  window.addEventListener("orientationchange", refresh);
  window.addEventListener("nvu:viewport-insets", refresh);
  viewport?.addEventListener("resize", refresh);
  const dispose = () => {
    if (typeof query.removeEventListener === "function") query.removeEventListener("change", refresh);
    else query.removeListener(refresh);
    window.removeEventListener("resize", refresh);
    window.removeEventListener("orientationchange", refresh);
    window.removeEventListener("nvu:viewport-insets", refresh);
    viewport?.removeEventListener("resize", refresh);
    if (frame !== undefined) window.cancelAnimationFrame(frame);
    if (settle !== undefined) window.clearTimeout(settle);
  };
  return { query, subscribers, dispose };
}

function subscribeLandscapeWorkspace(onChange: () => void, expression = LANDSCAPE_WORKSPACE_QUERY): () => void {
  const group = groups.get(expression) ?? attachViewport(expression);
  if (!group) return () => undefined;
  groups.set(expression, group);
  const listener = () => onChange();
  group.subscribers.add(listener);
  return () => {
    if (!group.subscribers.delete(listener) || group.subscribers.size) return;
    group.dispose();
    groups.delete(expression);
  };
}

/** True while the viewport is landscape and at least 720px wide (640px on a short touch screen). */
export function useLandscapeWorkspace(): boolean {
  return useSyncExternalStore(subscribeLandscapeWorkspace, readLandscapeWorkspace, () => false);
}

// Only the A3 surfaces opt into the two-column layout on narrow landscape windows.
const horizontal = "(orientation: landscape) and (pointer: coarse) and (max-width: 1023.98px)";
const subscribeHorizontal = (notify: () => void) => subscribeLandscapeWorkspace(notify, horizontal);
const readHorizontal = () => readQuery(horizontal);
export function useHorizontalLayout() {
  return useSyncExternalStore(subscribeHorizontal, readHorizontal, () => false);
}

const subscribeDesktop = (notify: () => void) => subscribeLandscapeWorkspace(notify, DESKTOP_QUERY);
export const readDesktopLayout = () => readQuery(DESKTOP_QUERY);
/** True on a computer window: lateral navigation, panels sized to the window and dedicated views for the details. */
export function useDesktopLayout() {
  return useSyncExternalStore(subscribeDesktop, readDesktopLayout, () => false);
}

// Celular deitado na página de 1024px ou mais: tela de toque e baixa.
const shortTouch = "(max-height: 700px) and (pointer: coarse)";
const subscribeShortTouch = (notify: () => void) => subscribeLandscapeWorkspace(notify, shortTouch);
const readShortTouch = () => readQuery(shortTouch);
export function useShortTouchLayout() {
  return useSyncExternalStore(subscribeShortTouch, readShortTouch, () => false);
}

/** Visual de celular do Android (menu, barras e cartões de toque). Deitado, o Android usa a moldura e o visual do computador. */
export function useAndroidLook() {
  const desktop = useDesktopLayout();
  return !desktop && (Capacitor.isNativePlatform() || isMobileWebAndroidLike());
}
