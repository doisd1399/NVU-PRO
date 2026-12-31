import { Activity, Suspense, memo, startTransition, useContext, useEffect, useLayoutEffect, useRef, useState, type ContextType, type ReactNode } from "react";
import { UNSAFE_LocationContext, UNSAFE_RouteContext, useLocation, useOutlet, useRoutes, type Location, type RouteObject } from "react-router-dom";
import { PanelLoading } from "./RetainedPanel";
import { WorkspacePageHiddenContext } from "./workspacePageVisibility";
import { scheduleBackgroundWork } from "../../lib/backgroundWork";
import { workspaceDockActive, type WorkspaceDockRole } from "../../lib/workspaceDock";
import { WORKSPACE_RETAINED_SUBPAGES, workspaceEntryKey, workspacePrerenderQueue } from "../../lib/workspacePager";
import { isPagerActive } from "../../lib/pagerState";
import { syncWorkspaceParking } from "../../lib/workspaceParking";
import { syncRouteStateAttrs } from "../../lib/routeStateAttrs";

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
export function requestWorkspacePrerender(id: string): void {
  window.dispatchEvent(new CustomEvent("nvu:workspace-prerender", { detail: id }));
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
    const queue = workspacePrerenderQueue(resolvedRole, activeDock)
      .filter(target => retainedPaths.has(target.pathname) && !cache.current.entries.has(target.key));
    const next = queue[0];
    if (!next) return;
    let cancelled = false;
    const loading = new Map<string, Promise<unknown>>();
    const load = (target: typeof next) => {
      if (cancelled || cache.current.entries.has(target.key)) return;
      if (loading.has(target.key)) return loading.get(target.key);
      const ready = preload ? preload(target.pathname, target.id, resolvedRole) : Promise.resolve();
      const task = ready.then(() => {
        if (cancelled || cache.current.scope !== scope || cache.current.entries.has(target.key)) return;
        const prerendered: Location = { pathname: target.pathname, search: "", hash: "", state: target.state ?? null, key: `nvu-prerender-${target.key}` };
        cache.current.entries.set(target.key, { path: target.pathname, dock: target.id, context: { location: prerendered, navigationType: locationContext.navigationType }, prerendered: true });
        startTransition(() => setPrerenderTick(value => value + 1));
      }, () => undefined).finally(() => loading.delete(target.key));
      loading.set(target.key, task);
      return task;
    };
    // As páginas da dock ficam prontas logo após a abertura, mesmo com a pessoa navegando; as subpáginas da Central depois.
    const dockPage = !WORKSPACE_RETAINED_SUBPAGES[resolvedRole].includes(next.pathname);
    const cancelIdle = scheduleBackgroundWork(`workspace-prerender:${next.pathname}`, () => load(next), { priority: dockPage ? "prepare" : "high" });
    // O gesto já indica o destino. Nunca montar uma subpágina da Central no lugar de uma aba.
    const now = (event: Event) => {
      const id = (event as CustomEvent<string>).detail;
      const target = queue.find(item => item.id === id && !WORKSPACE_RETAINED_SUBPAGES[resolvedRole].includes(item.pathname));
      if (target) void load(target);
    };
    window.addEventListener("nvu:workspace-prerender", now);
    return () => { cancelled = true; cancelIdle(); window.removeEventListener("nvu:workspace-prerender", now); };
  }, [retained, resolvedRole, activeDock, scope, prerenderTick, locationContext.navigationType, preload]);

  // Hidden entries stay laid out (content-visibility) instead of display:none, so showing one again does not rebuild
  // the whole page in a frame. Runs after every commit, before paint: the entry shown now is never parked.
  // O estado da página ativa (lib/routeStateAttrs) vai antes: o CSS da página nova já vale no mesmo quadro. Nos demais
  // commits as regras só rodam se algo de que elas dependem mudou; a cada navegação rodam de qualquer forma.
  // Fade only the destination, without moving fixed elements or delaying input.
  const activePage = useRef<HTMLDivElement>(null);
  const previousPage = useRef(currentKey);
  useLayoutEffect(() => {
    const changed = previousPage.current !== currentKey;
    previousPage.current = currentKey;
    if (!changed || isPagerActive() || document.hidden || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const page = activePage.current ?? document.querySelector<HTMLElement>(
      resolvedRole === "admin" ? ".nvu-admin-main > .nvu-route-content > div" : ".nvu-native-main > .nvu-native-content"
    );
    if (!page || page.hasAttribute("data-nvu-pager")) return;
    const reveal = page.animate?.([{ opacity: .72 }, { opacity: 1 }], {
      duration: 155, easing: "cubic-bezier(.2,.75,.3,1)",
    });
    return () => reveal?.cancel();
  }, [currentKey, resolvedRole]);

  const syncedLocation = useRef<unknown>(null);
  useLayoutEffect(() => {
    const navigated = syncedLocation.current !== locationContext.location;
    syncedLocation.current = locationContext.location;
    syncRouteStateAttrs(navigated);
    syncWorkspaceParking(scope, retained ? currentKey : "");
  });

  const routes = cache.current.routes;
  const parent = cache.current.parent;
  return <Suspense fallback={<PanelLoading />}>
    {routes && parent && [...cache.current.entries].map(([key, entry]) => {
      const active = retained && key === currentKey;
      return <Activity key={`${scope}:${key}`} mode={active ? "visible" : "hidden"}>
        <UNSAFE_RouteContext.Provider value={parent}>
          <UNSAFE_LocationContext.Provider value={active ? locationContext : entry.context}>
            <WorkspacePageHiddenContext.Provider value={!active}>
              <div ref={active ? activePage : undefined} data-nvu-active-route={active ? "true" : undefined} data-nvu-entry={key} data-nvu-entry-scope={scope}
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
