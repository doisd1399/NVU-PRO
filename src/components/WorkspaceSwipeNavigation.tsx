import { useEffect, useLayoutEffect, useRef } from "react";
import { useWorkspaceNavigation } from "../hooks/useWorkspaceNavigation";
import { workspaceDockTarget } from "../lib/workspaceDock";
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
  const finish = useRef<(() => void) | null>(null);
  useLayoutEffect(() => { finish.current?.(); }, [navigation.active, navigation.role, navigation.currentUser?.id]);

  useEffect(() => {
    let start: { x: number; y: number; at: number; width: number; node: HTMLElement } | null = null;
    let next = "", recognized = false, suppressUntil = 0, dx = 0, timer = 0;
    let preview: HTMLElement | null = null, dock: HTMLElement | undefined;
    let animation: Animation | undefined;
    const reset = () => {
      clearTimeout(timer);
      start?.node.classList.remove("nvu-swiping");
      start?.node.style.removeProperty("--drag-x");
      preview?.remove(); preview = null;
      dock?.style.removeProperty("--drag-progress");
      dock = undefined; start = null; next = ""; recognized = false; dx = 0;
      finish.current = null;
    };
    const settle = (commit: boolean) => {
      if (!start) return;
      const distance = commit ? dx - Math.sign(dx) * start.width : dx;
      const node = commit ? surface(latest.current.active === "ranking") : start.node;
      reset();
      if (!reduced() && distance && node?.animate) {
        animation = node.animate([{ translate: distance + "px 0" }, { translate: "0 0" }],
          { duration: commit ? 175 : 145, easing: "cubic-bezier(.2,.8,.2,1)" });
      }
    };
    const prepare = (id: string) => {
      preview?.remove(); preview = null;
      dock?.style.removeProperty("--drag-progress");
      next = id;
      const index = pages.indexOf(id);
      const nav = latest.current;
      const bar = Array.from(document.querySelectorAll<HTMLElement>(".nvu-driver-dock")).reverse().find(el => el.getClientRects().length);
      dock = bar?.querySelectorAll<HTMLElement>(".nvu-driver-dock-item")[index];
      if (!id || !start) return;
      nav.prepare(id);
      preview = document.createElement("div");
      preview.className = "nvu-swipe-preview";
      preview.inert = true;
      preview.setAttribute("aria-hidden","true");
      preview.style.top = Math.max(0, start.node.getBoundingClientRect().top) + "px";
      const title = document.createElement("strong");
      title.textContent = dock?.getAttribute("aria-label") || "NVU";
      preview.appendChild(title);
      // Only preview an already mounted destination in this workspace. Never
      // activate hidden effects, copy forms or mount a second Firebase listener.
      const target = workspaceDockTarget(nav.role, id);
      const key = target?.pathname;
      const retained = key === "/driver/profile"
        ? document.querySelector<HTMLElement>(`[data-swipe-tab="${id}"][data-nvu-panel-active="false"]`)
        : key && key !== "/admin/fleet" && key !== "/ranking"
          ? document.querySelector<HTMLElement>(`[data-nvu-retained-route="${key}"]`) : null;
      if (retained && !retained.getClientRects().length && !retained.querySelector("input,textarea,select,iframe,video,audio,canvas")
          && retained.getElementsByTagName("*").length < 450) {
        const copy = retained.cloneNode(true) as HTMLElement;
        copy.removeAttribute("data-nvu-retained-route");
        copy.removeAttribute("data-swipe-tab");
        copy.style.display = "block";
        copy.querySelectorAll("[id],[data-testid]").forEach(el => { el.removeAttribute("id"); el.removeAttribute("data-testid"); });
        preview.appendChild(copy);
      } else preview.appendChild(document.createElement("i"));
      (start.node.closest(".nvu-ranking-page") ?? document.body).appendChild(preview);
    };
    const onStart = (event: TouchEvent) => {
      animation?.cancel(); reset();
      if (!latest.current.currentUser || !latest.current.active || event.touches.length !== 1 || hasDialog() || ignore(event.target)) return;
      const touch = event.touches[0];
      if (touch.clientX < 20 || touch.clientX > innerWidth - 20) return;
      const node = surface(latest.current.active === "ranking");
      if (node) start = { x: touch.clientX, y: touch.clientY, at: performance.now(), width: innerWidth, node };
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
      const index = pages.indexOf(latest.current.active || "");
      const id = pages[index + (x < 0 ? 1 : -1)] || "";
      if (id !== next) prepare(id);
      dx = id ? x : x * .12;
      start.node.style.setProperty("--drag-x", dx + "px");
      start.node.classList.add("nvu-swiping");
      if (preview) preview.style.translate = (dx - Math.sign(x || 1) * start.width) + "px 0";
      dock?.style.setProperty("--drag-progress", String(Math.min(1, Math.abs(dx) / start.width * 3)));
    };
    const onEnd = (event: TouchEvent) => {
      if (!start || !recognized || !event.changedTouches.length) { reset(); return; }
      suppressUntil = performance.now() + 220;
      const distance = event.changedTouches[0].clientX - start.x;
      const fast = Math.abs(distance) >= 32 && Math.abs(distance) / Math.max(1, performance.now() - start.at) >= .45;
      if (!next || distance * dx <= 0 || (!fast && Math.abs(distance) < start.width * .25) || hasDialog()) { settle(false); return; }
      finish.current = () => settle(true);
      timer = window.setTimeout(() => settle(false), 650);
      latest.current.select(next);
    };
    const onClick = (event: MouseEvent) => { if (event.detail && performance.now() < suppressUntil) { event.preventDefault(); event.stopImmediatePropagation(); } };
    document.addEventListener("touchstart", onStart, { passive: true });
    document.addEventListener("touchmove", onMove, { passive: false });
    document.addEventListener("touchend", onEnd, { passive: true });
    document.addEventListener("touchcancel", reset, { passive: true });
    document.addEventListener("click", onClick, true);
    window.addEventListener("resize", reset);
    return () => {
      reset(); animation?.cancel();
      document.removeEventListener("touchstart", onStart); document.removeEventListener("touchmove", onMove);
      document.removeEventListener("touchend", onEnd); document.removeEventListener("touchcancel", reset);
      document.removeEventListener("click", onClick, true); window.removeEventListener("resize",reset);
    };
  }, []);
  return null;
}
