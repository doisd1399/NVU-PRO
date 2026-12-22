import { Activity, Suspense, memo, startTransition, useContext, useEffect, useRef, useState, type ContextType, type ReactNode } from "react";
import { UNSAFE_LocationContext, UNSAFE_RouteContext, useLocation, useOutlet, useRoutes, type Location, type RouteObject } from "react-router-dom";
import { PanelLoading } from "./RetainedPanel";
import { WorkspacePageHiddenContext } from "./workspacePageVisibility";
import { scheduleBackgroundWork } from "../../lib/backgroundWork";
import { workspaceDockActive, type WorkspaceDockRole } from "../../lib/workspaceDock";
import { WORKSPACE_RETAINED_SUBPAGES, workspaceEntryKey, workspacePrerenderQueue } from "../../lib/workspacePager";

const retainedPaths = new Set(["/admin/fleet", "/admin/history", "/admin/reports", "/admin/news", "/driver/profile", "/driver/history", "/driver/reports", "/driver/news",
  ...WORKSPACE_RETAINED_SUBPAGES.admin, ...WORKSPACE_RETAINED_SUBPAGES.driver]);

type LocationValue = ContextType<typeof UNSAFE_LocationContext>;
type RouteValue = ContextType<typeof UNSAFE_RouteContext>;
/** `prerendered`: a entrada nasceu oculta (pré-renderizada); ela aparece pronta, sem a entrada em cascata das listas. */
type Entry = { path: string; dock: string; context: LocationValue; prerendered?: boolean };

/** A entrada em cascata das listas (nvu-list-enter) toca uma vez por item: ao terminar o item fica marcado e não repete
 * quando a página volta do display: none (o navegador reiniciaria a animação a cada visita). */
let entranceWatch = false;
function watchListEntrances() {
  if (entranceWatch || typeof document === "undefined") return;
  entranceWatch = true;
  document.addEventListener("animationend", (event) => {
    if (!event.animationName.startsWith("nvu-list-enter")) return;
    (event.target as Element | null)?.setAttribute?.("data-nvu-entered", "");
  }, { capture: true, passive: true } as AddEventListenerOptions);
}

/** Cada entrada renderiza a própria rota com o próprio local estável: entradas ocultas não renderizam de novo quando
 * outra página navega, e a entrada pré-renderizada é a mesma árvore que fica visível depois (sem remontar). */
const EntryRoutes = memo(function EntryRoutes({ routes }: { routes: RouteObject[] }) {
  return useRoutes(routes);
});

/** Pede a pré-renderização imediata (ex.: o arraste começou antes de a página vizinha ficar pronta). */
export function requestWorkspacePrerender(): void {
  window.dispatchEvent(new Event("nvu:workspace-prerender"));
}

/** Bound the cache to workspace pages and the current authenticated company.
 * Activity preserves DOM/drafts and hides portals while suspending hidden effects.
 * Each inactive entry sees its own location, never another page's route state.
 * 1.0.699+: one entry per dock page (the driver Painel tabs and the company Central/Perfil are separate pages) and the
 * dock pages are pre-rendered in hidden Activity after the opening, nearest first, so the lateral swipe can show the
 * neighbour page under the finger from the first frame.
 * 1.0.713: the Central destinations listed in WORKSPACE_RETAINED_SUBPAGES are retained and pre-rendered the same way. */
/** `preload` carrega o código da página antes da pré-renderização (os layouts passam o routePreload; fica fora deste
 * módulo para ele não depender de todas as páginas do app). */
export function RetainedWorkspaceOutlet({ scope, role, leading, preload, frame }: {
  scope: string; role?: WorkspaceDockRole; leading?: (pathname: string) => ReactNode;
  preload?: (pathname: string, id: string, role: WorkspaceDockRole) => Promise<unknown>;
  /** Moldura da página (as classes de moldura que o layout daria a esta rota): vai em `data-nvu-frame` (lib/workspaceFrame). */
  frame?: (pathname: string, state: unknown) => string;
}) {
  const outlet = useOutlet(), location = useLocation();
  const locationContext = useContext(UNSAFE_LocationContext);
  const routeContext = useContext(UNSAFE_RouteContext);
  const cache = useRef({ scope, entries: new Map<string, Entry>(), routes: null as RouteObject[] | null, parent: null as RouteValue | null, seen: new Set<string>(), last: "" });
  if (cache.current.scope !== scope) cache.current = { scope, entries: new Map(), routes: null, parent: null, seen: new Set(), last: "" };
  // As rotas filhas e o contexto do layout são capturados uma vez por escopo (as rotas do App são estáticas); assim as
  // entradas ocultas não renderizam de novo a cada navegação.
  if (!cache.current.routes) {
    const layoutMatch = routeContext.matches[routeContext.matches.length - 1];
    cache.current.routes = (layoutMatch?.route.children as RouteObject[] | undefined) ?? null;
    cache.current.parent = { outlet: null, matches: routeContext.matches, isDataRoute: routeContext.isDataRoute };
  }
  const resolvedRole: WorkspaceDockRole = role ?? (location.pathname.startsWith("/admin/") ? "admin" : "driver");
  const retained = retainedPaths.has(location.pathname) && Boolean(cache.current.routes);
  const currentKey = workspaceEntryKey(location.pathname, location.state, resolvedRole);
  if (retained) cache.current.entries.set(currentKey, {
    path: location.pathname,
    dock: workspaceDockActive(location.pathname, location.state, resolvedRole) ?? "",
    context: locationContext,
    prerendered: cache.current.entries.get(currentKey)?.prerendered,
  });

  // 1.0.709: uma página que já foi vista não repete a entrada dos cartões ao voltar (sair do display: none reinicia as
  // animações de entrada e os cartões piscavam a cada visita). Marcada quando deixa de ser a página visível.
  if (retained && cache.current.last !== currentKey) {
    if (cache.current.last) cache.current.seen.add(cache.current.last);
    cache.current.last = currentKey;
  }

  // Pré-renderização: uma página por vez, em tempo ocioso, depois da abertura; a mais próxima da atual primeiro.
  const [prerenderTick, setPrerenderTick] = useState(0);
  useEffect(watchListEntrances, []);
  const activeDock = workspaceDockActive(location.pathname, location.state, resolvedRole);
  useEffect(() => {
    if (!retained || !cache.current.routes) return;
    const next = workspacePrerenderQueue(resolvedRole, activeDock).find(target => retainedPaths.has(target.pathname) && !cache.current.entries.has(target.key));
    if (!next) return;
    let cancelled = false;
    let cancelIdle: (() => void) | null = null;
    const add = () => {
      if (cancelled || cache.current.entries.has(next.key)) return;
      const prerendered: Location = { pathname: next.pathname, search: "", hash: "", state: next.state ?? null, key: `nvu-prerender-${next.key}` };
      cache.current.entries.set(next.key, { path: next.pathname, dock: next.id, context: { location: prerendered, navigationType: locationContext.navigationType }, prerendered: true });
      startTransition(() => setPrerenderTick(value => value + 1));
    };
    // 1.0.716: pelo organizador único do trabalho de fundo (sem tempo-limite que force a montagem durante um toque).
    // As duas primeiras da fila (vizinhas da página atual) vêm antes; as demais esperam mais silêncio.
    const prerenderedCount = [...cache.current.entries.values()].filter(entry => entry.prerendered).length;
    const load = () => {
      if (cancelled) return undefined;
      // O código da página precisa estar carregado: uma entrada oculta não deve suspender a tela visível.
      return (preload ? preload(next.pathname, next.id, resolvedRole) : Promise.resolve()).then(add, () => undefined);
    };
    cancelIdle = scheduleBackgroundWork(`workspace-prerender:${next.pathname}`, load, { priority: prerenderedCount < 2 ? "normal" : "low" });
    // Arraste começou antes de a vizinha ficar pronta: monta já (a pessoa está esperando essa página).
    const now = () => { cancelIdle?.(); cancelIdle = null; void load(); };
    window.addEventListener("nvu:workspace-prerender", now);
    return () => { cancelled = true; cancelIdle?.(); window.removeEventListener("nvu:workspace-prerender", now); };
  }, [retained, resolvedRole, activeDock, scope, prerenderTick, locationContext.navigationType, preload]);

  const routes = cache.current.routes;
  const parent = cache.current.parent;
  return <Suspense fallback={<PanelLoading />}>
    {routes && parent && [...cache.current.entries].map(([key, entry]) => {
      const active = retained && key === currentKey;
      return <Activity key={`${scope}:${key}`} mode={active ? "visible" : "hidden"}>
        <UNSAFE_RouteContext.Provider value={parent}>
          <UNSAFE_LocationContext.Provider value={active ? locationContext : entry.context}>
            <WorkspacePageHiddenContext.Provider value={!active}>
              <div data-nvu-active-route={active ? "true" : undefined}
                data-nvu-panel={entry.path === "/driver/profile" && entry.dock === "dashboard" ? "driver" : undefined}
                data-nvu-retained-route={entry.path} data-nvu-swipe-page={entry.dock || undefined} data-nvu-prerendered={entry.prerendered ? "" : undefined}
                data-nvu-revisit={cache.current.seen.has(key) ? "" : undefined}
                data-nvu-frame={frame ? frame(entry.path, (active ? locationContext : entry.context).location.state) : undefined}>
                {leading?.(entry.path)}
                <EntryRoutes routes={routes} />
              </div>
            </WorkspacePageHiddenContext.Provider>
          </UNSAFE_LocationContext.Provider>
        </UNSAFE_RouteContext.Provider>
      </Activity>;
    })}
    {!retained && <>{leading?.(location.pathname)}{outlet}</>}
  </Suspense>;
}
