import { Activity, Suspense, startTransition, useContext, useEffect, useLayoutEffect, useRef, useState, type ContextType } from "react";
import { UNSAFE_LocationContext, useLocation, type Location } from "react-router-dom";
import { scheduleBackgroundWork } from "../../lib/backgroundWork";
import { WorkspacePageHiddenContext } from "./workspacePageVisibility";
import { lazyPages } from "../../lib/lazyPages";
import { preloadRoute } from "../../lib/routePreload";
import { workspaceDockActive, workspaceDockRole } from "../../lib/workspaceDock";
import { RankingOverlayDockContext } from "../../lib/realLocation";
import { openPage } from "../../lib/pageOpening";
import { setWorkspaceOverlayPage } from "../../lib/workspaceParking";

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
  const active = workspaceDockActive(location.pathname, location.state, role);
  const onDockPage = Boolean(active);
  useEffect(() => {
    if (!scope || held.current || !onDockPage) return;
    let cancelled = false;
    // 1.0.716: pelo organizador único do trabalho de fundo (sem tempo-limite que force a montagem durante um toque).
    let loading: Promise<void> | undefined;
    const load = () => loading ??= preloadRoute("/ranking").then(() => {
      if (cancelled || held.current) return;
      const prerendered: Location = { pathname: "/ranking", search: "", hash: "", state: { workspaceDockRole: role }, key: "nvu-prerender-ranking" };
      held.current = { scope, context: { location: prerendered, navigationType: locationContext.navigationType } };
      startTransition(() => setPrerendered(value => value + 1));
    }, () => { loading = undefined; });
    const cancel = scheduleBackgroundWork("ranking-prerender", load, { priority: "prepare" });
    const now = (event: Event) => {
      if ((event as CustomEvent<string>).detail === "ranking") void load();
    };
    window.addEventListener("nvu:workspace-prerender", now);
    return () => { cancelled = true; cancel(); window.removeEventListener("nvu:workspace-prerender", now); };
  }, [scope, onDockPage, role, locationContext.navigationType]);

  // Ranking aberto: a dock única do layout sobe acima da sobreposição (WorkspaceSwipeNavigation.css).
  useLayoutEffect(() => {
    if (!open) return;
    const root = document.documentElement;
    root.classList.add("nvu-ranking-open");
    setWorkspaceOverlayPage("ranking");
    return () => { root.classList.remove("nvu-ranking-open"); setWorkspaceOverlayPage(null); };
  }, [open]);

  // Ranking abre e fecha com a mesma suavidade das outras páginas da dock (no arraste ele já entra com o dedo).
  const overlay = useRef<HTMLDivElement>(null), wasOpen = useRef(open);
  useLayoutEffect(() => {
    if (wasOpen.current === open) return;
    wasOpen.current = open;
    const animation = openPage(open ? overlay.current : document.querySelector<HTMLElement>("[data-nvu-active-route]"), "aba");
    return () => { animation?.cancel(); };
  }, [open]);

  if (!held.current) return null;
  return <Activity mode={open ? "visible" : "hidden"}>
    <UNSAFE_LocationContext.Provider value={open ? locationContext : held.current.context}>
      <Suspense fallback={null}>
        <WorkspacePageHiddenContext.Provider value={!open}>
          <div ref={overlay} className={className} data-nvu-swipe-page="ranking">
            <RankingOverlayDockContext.Provider value={true}>
              <RankingGlobal />
            </RankingOverlayDockContext.Provider>
          </div>
        </WorkspacePageHiddenContext.Provider>
      </Suspense>
    </UNSAFE_LocationContext.Provider>
  </Activity>;
}
