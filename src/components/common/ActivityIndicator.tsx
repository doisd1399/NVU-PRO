import { isRendered } from "../../lib/rendered";
import React, { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { activityStore, createBusyVisibility } from "../../lib/activity";
import "./ActivityIndicator.css";

export function ActivityIndicator() {
  const busy = useSyncExternalStore(activityStore.subscribe, activityStore.getSnapshot, activityStore.getServerSnapshot);
  const [visible, setVisible] = useState(false);
  const gate = useRef<ReturnType<typeof createBusyVisibility> | null>(null);
  useEffect(() => {
    const created = createBusyVisibility(setVisible);
    gate.current = created;
    created.busy(activityStore.getSnapshot());
    return () => { created.dispose(); gate.current = null; };
  }, []);
  useEffect(() => { gate.current?.busy(busy); }, [busy]);
  const root = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!visible || !root.current) return;
    const node = root.current;
    // Ranking is an overlay and can have a second header above the retained workspace.
    const place = () => {
      const bell = Array.from(document.querySelectorAll<HTMLElement>(".nvu-notification-trigger"))
        .reverse().find(el => isRendered(el) && !el.closest("[hidden],[inert]"));
      const star = bell?.closest(".nvu-notification-control")?.previousElementSibling;
      const anchor = star instanceof HTMLElement && star.matches(".nvu-driver-star") && isRendered(star) ? star : bell;
      const rect = anchor?.getBoundingClientRect();
      if (rect && rect.top >= 0 && rect.bottom <= innerHeight && rect.left >= 22) {
        node.style.setProperty("--activity-x", (rect.left - 12) + "px");
        node.style.setProperty("--activity-y", (rect.top + rect.height / 2) + "px");
      } else {
        node.style.removeProperty("--activity-x");
        node.style.removeProperty("--activity-y");
      }
    };
    let frame = 0;
    const request = () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; place(); }); };
    // B171: no próximo quadro, antes de pintar. Medir aqui calculava o estilo da página inteira no meio da troca de tela.
    request();
    const observer = new MutationObserver(request);
    observer.observe(document.body, { childList:true, subtree:true });
    window.addEventListener("resize", request);
    window.addEventListener("scroll", request, true);
    return () => {
      observer.disconnect(); cancelAnimationFrame(frame);
      window.removeEventListener("resize", request);
      window.removeEventListener("scroll", request, true);
    };
  }, [visible]);
  return <div ref={root} className={`nvu-activity${visible ? " is-on" : ""}`} role="status" aria-live="polite" aria-atomic="true" data-testid="activity-indicator" data-busy={visible ? "true" : "false"}>
    {visible && <><span className="nvu-activity-spinner" aria-hidden="true" /><span className="nvu-activity-label">Processando…</span></>}
  </div>;
}
