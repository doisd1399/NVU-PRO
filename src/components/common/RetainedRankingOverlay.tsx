import { Activity, Suspense, startTransition, useContext, useEffect, useLayoutEffect, useRef, useState, type ContextType } from "react";
import { UNSAFE_LocationContext, useLocation, type Location } from "react-router-dom";
import { afterBootSettled } from "../../lib/bootScheduler";
import { WorkspacePageHiddenContext } from "./workspacePageVisibility";
import { lazyPages } from "../../lib/lazyPages";
import { preloadRoute } from "../../lib/routePreload";
import { workspaceDockActive, workspaceDockRole } from "../../lib/workspaceDock";
import { RankingOverlayDockContext } from "../../lib/realLocation";

type LocationValue = ContextType<typeof UNSAFE_LocationContext>;
const { RankingGlobal } = lazyPages;

/**
 * Ranking como página da dock que continua montada (oculta) depois da primeira visita, e pré-renderizada depois da
 * abertura: no arraste lateral ele entra junto com o dedo, sem montar nem buscar nada no meio do gesto.
 * Visível só em /ranking com a página de fundo (backgroundLocation), como antes. Oculto, usa o próprio local estável.
 */
export function RetainedRankingOverlay({ open, scope, activeRole, className }: { open: boolean; scope: string; activeRole: unknown; className: string }) {
  const location = useLocation();
  const locationContext = useContext(UNSAFE_LocationContext);
  const held = useRef<{ scope: string; context: LocationValue } | null>(null);
  const [, setPrerendered] = useState(0);
  if (held.current && held.current.scope !== scope) held.current = null;
  if (open) held.current = { scope, context: locationContext };

  const role = workspaceDockRole(location.pathname, location.state, activeRole);
  const onDockPage = Boolean(workspaceDockActive(location.pathname, location.state, role));
  useEffect(() => {
    if (!scope || held.current || !onDockPage) return;
    let cancelled = false;
    let cancelIdle: (() => void) | null = null;
    const cancelBoot = afterBootSettled("ranking-prerender", () => {
      const request = (window as Window & { requestIdleCallback?: (callback: () => void, options?: { timeout: number }) => number }).requestIdleCallback;
      const run = () => void preloadRoute("/ranking").then(() => {
        if (cancelled || held.current) return;
        const prerendered: Location = { pathname: "/ranking", search: "", hash: "", state: { workspaceDockRole: role }, key: "nvu-prerender-ranking" };
        held.current = { scope, context: { location: prerendered, navigationType: locationContext.navigationType } };
        startTransition(() => setPrerendered(value => value + 1));
      }, () => undefined);
      if (request) {
        const id = request(run, { timeout: 2500 });
        cancelIdle = () => (window as Window & { cancelIdleCallback?: (id: number) => void }).cancelIdleCallback?.(id);
      } else {
        const timer = window.setTimeout(run, 400);
        cancelIdle = () => window.clearTimeout(timer);
      }
    });
    return () => { cancelled = true; cancelBoot(); cancelIdle?.(); };
  }, [scope, onDockPage, role, locationContext.navigationType]);

  // Ranking aberto: a dock única do layout sobe acima da sobreposição (WorkspaceSwipeNavigation.css).
  useLayoutEffect(() => {
    if (!open) return;
    const root = document.documentElement;
    root.classList.add("nvu-ranking-open");
    return () => root.classList.remove("nvu-ranking-open");
  }, [open]);

  if (!held.current) return null;
  return <Activity mode={open ? "visible" : "hidden"}>
    <UNSAFE_LocationContext.Provider value={open ? locationContext : held.current.context}>
      <Suspense fallback={null}>
        <WorkspacePageHiddenContext.Provider value={!open}>
          <div className={className} data-nvu-swipe-page="ranking">
            <RankingOverlayDockContext.Provider value={true}>
              <RankingGlobal />
            </RankingOverlayDockContext.Provider>
          </div>
        </WorkspacePageHiddenContext.Provider>
      </Suspense>
    </UNSAFE_LocationContext.Provider>
  </Activity>;
}
