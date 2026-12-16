import { useEffect, useLayoutEffect, useRef } from "react";
import { useWorkspaceNavigation } from "../hooks/useWorkspaceNavigation";
import "./WorkspaceSwipeNavigation.css";

const pages = ["dashboard", "activity", "results", "news", "ranking", "profile"];
const hasDialog = () => Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"],[aria-modal="true"]')).some(node => node.getClientRects().length);
const reduced = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const surface = (ranking: boolean) => Array.from(document.querySelectorAll<HTMLElement>(
  ranking ? ".nvu-ranking-page .nvu-gamer-content" : "main,[data-nvu-retained-route]"
)).find(node => node.getClientRects().length && !node.closest("[inert],[hidden]"));

function ignore(node: EventTarget | null) {
  if (!(node instanceof Element) || node.closest('input,textarea,select,[contenteditable="true"],[role="slider"],[data-nvu-swipe-ignore],.nvu-driver-dock,[role="menu"],aside')) return true;
  for (let parent: Element | null = node; parent && parent !== document.body; parent = parent.parentElement) {
    if (parent.scrollWidth > parent.clientWidth + 4 && /auto|scroll/.test(getComputedStyle(parent).overflowX)) return true;
  }
  return false;
}

export function WorkspaceSwipeNavigation() {
  const navigation = useWorkspaceNavigation();
  const latest = useRef(navigation);
  latest.current = navigation;
  const pending = useRef<{ id: string; direction: number } | null>(null);
  const running = useRef<Animation | null>(null);
  const cancelGesture = useRef<(() => void) | null>(null);

  useLayoutEffect(() => {
    cancelGesture.current?.();
    running.current?.cancel();
    running.current = null;
    const arrival = pending.current;
    pending.current = null;
    if (!arrival || arrival.id !== navigation.active || reduced()) return;
    const node = surface(navigation.active === "ranking");
    if (node?.animate) running.current = node.animate(
      [{ translate: (-arrival.direction * 24) + "px 0", opacity: .96 }, { translate: "0 0", opacity: 1 }],
      { duration: 120, easing: "cubic-bezier(.2,.8,.2,1)" }
    );
  }, [navigation.active, navigation.role, navigation.currentUser?.id]);

  useEffect(() => {
    let start: { x: number; y: number; at: number; width: number; node: HTMLElement; index: number; active: string } | null = null;
    let recognized = false, suppressUntil = 0, dx = 0, frame = 0;
    const reset = () => {
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      start?.node.classList.remove("nvu-swiping");
      start?.node.style.removeProperty("--drag-x");
      start = null; recognized = false; dx = 0;
    };
    cancelGesture.current = reset;
    const paint = () => {
      frame = 0;
      if (!start || !recognized || reduced()) return;
      const limit = Math.min(96, start.width * .2);
      start.node.style.setProperty("--drag-x", Math.max(-limit, Math.min(limit, dx)) + "px");
      start.node.classList.add("nvu-swiping");
    };
    const onStart = (event: TouchEvent) => {
      reset();
      running.current?.cancel();
      running.current = null;
      const nav = latest.current;
      if (!nav.currentUser || !nav.active || event.touches.length !== 1 || hasDialog() || ignore(event.target)) return;
      const touch = event.touches[0];
      if (touch.clientX < 20 || touch.clientX > innerWidth - 20) return;
      const node = surface(nav.active === "ranking");
      const index = pages.indexOf(nav.active);
      if (node && index >= 0) start = { x: touch.clientX, y: touch.clientY, at: performance.now(), width: innerWidth, node, index, active: nav.active };
    };
    const onMove = (event: TouchEvent) => {
      if (!start || event.touches.length !== 1 || !start.node.isConnected) { reset(); return; }
      const x = event.touches[0].clientX - start.x, y = Math.abs(event.touches[0].clientY - start.y);
      if (!recognized) {
        if (y >= 7 && y >= Math.abs(x)) { reset(); return; }
        if (Math.abs(x) < 7 || Math.abs(x) < y * 1.3) return;
        recognized = true;
      }
      if (event.cancelable) event.preventDefault();
      const id = pages[start.index + (x < 0 ? 1 : -1)];
      dx = x * (id ? .55 : .12);
      // During touchmove there are no DOM copies, route preloads, layout reads
      // or synchronous React updates. One compositor write per rendered frame.
      if (!frame) frame = requestAnimationFrame(paint);
    };
    const onEnd = (event: TouchEvent) => {
      if (!start || !recognized || !event.changedTouches.length) { reset(); return; }
      const { x, at, width, node, index, active } = start;
      const distance = event.changedTouches[0].clientX - x;
      const next = pages[index + (distance < 0 ? 1 : -1)];
      const fast = Math.abs(distance) >= 32 && Math.abs(distance) / Math.max(1, performance.now() - at) >= .45;
      const offset = dx;
      suppressUntil = performance.now() + 120;
      const commit = Boolean(next && distance * dx > 0 && (fast || Math.abs(distance) >= width * .18) && active === latest.current.active && !hasDialog());
      // Never leave a translated page or a timer waiting for route preparation.
      reset();
      if (commit) {
        pending.current = { id: next, direction: Math.sign(distance) };
        latest.current.select(next);
      } else if (!reduced() && offset && node.isConnected && node.animate) {
        const limit = Math.min(96, width * .2);
        running.current = node.animate([{ translate: Math.max(-limit, Math.min(limit, offset)) + "px 0" }, { translate: "0 0" }],
          { duration: 100, easing: "ease-out" });
      }
    };
    const onClick = (event: MouseEvent) => { if (event.detail && performance.now() < suppressUntil) { event.preventDefault(); event.stopImmediatePropagation(); } };
    document.addEventListener("touchstart", onStart, { passive: true });
    document.addEventListener("touchmove", onMove, { passive: false });
    document.addEventListener("touchend", onEnd, { passive: true });
    document.addEventListener("touchcancel", reset, { passive: true });
    document.addEventListener("click", onClick, true);
    window.addEventListener("resize", reset);
    return () => {
      reset(); cancelGesture.current = null; pending.current = null; running.current?.cancel();
      document.removeEventListener("touchstart", onStart); document.removeEventListener("touchmove", onMove);
      document.removeEventListener("touchend", onEnd); document.removeEventListener("touchcancel", reset);
      document.removeEventListener("click", onClick, true); window.removeEventListener("resize", reset);
    };
  }, []);
  return null;
}
