import { isPagerActive } from "../../lib/pagerState";
import { startTransition, useContext, useState, type ReactNode, useLayoutEffect, useRef, type RefObject } from "react";
import { UNSAFE_LocationContext, useLocation, useNavigationType } from "react-router-dom";
import { openPage, type PageOpening } from "../../lib/pageOpening";

/** Fica dentro do mesmo Suspense da página: a abertura toca quando o conteúdo entra de fato, não na tela de carregamento.
 * `shown` guarda a última página que abriu; a primeira depois da abertura do app aparece direto. */
export function WorkspacePageOpening({ page, tab, shown, find }: { page: string; tab: boolean; shown: RefObject<string>; find: () => HTMLElement | null }) {
  const back = useNavigationType() === "POP";
  useLayoutEffect(() => {
    if (shown.current === page) return;
    shown.current = page;
    const animation = openPage(find(), (tab ? "aba" : back ? "voltar" : "abrir") satisfies PageOpening);
    return () => animation?.cancel();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a abertura toca só na troca de página
  }, [page]);
  return null;
}

let started = false;
/** Páginas de tela cheia (login, inscrição, diagnóstico…): marca invisível logo depois da raiz da página. */
export function FullPageOpening() {
  const mark = useRef<HTMLSpanElement>(null), back = useNavigationType() === "POP", { key, pathname } = useLocation();
  useLayoutEffect(() => {
    const first = !started && key === "default"; started = true;
    if (first) return; // a primeira tela do app aparece direto
    const animation = openPage(mark.current?.previousElementSibling as HTMLElement | null, back ? "voltar" : "abrir");
    return () => animation?.cancel();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- uma vez por página
  }, [pathname]);
  return <span ref={mark} hidden aria-hidden="true" />;
}


const entry = new Set(["/", "/login", "/select-profile"]);
/** Mantém a rota anterior apenas até o navegador fotografá-la. A página nova
 * continua interativa durante a saída, sem montar duas árvores de conteúdo. */
export function RouteMotion({ children }: { children: ReactNode }) {
  const route = useContext(UNSAFE_LocationContext);
  const [shown, show] = useState(route);
  const release = useRef<(() => void) | null>(null);
  const root = document.documentElement;
  const from = shown.location.pathname, to = route.location.pathname;
  const bypass = from === to || entry.has(from) || entry.has(to) || document.hidden || isPagerActive()
    || root.hasAttribute("data-nvu-saida") || root.classList.contains("nvu-role-transition-active")
    || matchMedia("(prefers-reduced-motion: reduce)").matches
    || (from.split("/")[1] !== to.split("/")[1] && /^\/(admin|driver)\//.test(from) && /^\/(admin|driver)\//.test(to));
  if (route !== shown && bypass) show(route);

  useLayoutEffect(() => { release.current?.(); }, [shown]);
  useLayoutEffect(() => {
    if (route === shown || bypass) return;
    let live = true;
    const page = document.querySelector<HTMLElement>("[data-nvu-active-route], .nvu-native-content, .nvu-route-content");
    if (!document.startViewTransition) {
      const exit = page?.animate?.([{ opacity: 1 }, { opacity: .6 }], { duration: 80, easing: "ease-out" });
      const done = () => { if (live) startTransition(() => show(route)); };
      if (exit) exit.finished.then(done, done); else done();
      return () => { live = false; exit?.cancel(); };
    }

    root.setAttribute("data-nvu-page-change", "");
    const change = document.startViewTransition(() => {
      if (!live) return;
      return new Promise<void>(resolve => {
        release.current = resolve;
        startTransition(() => show(route));
      });
    });
    // Não congelar uma tela se a próxima ainda estiver baixando seu código.
    const timer = window.setTimeout(() => { if (live) { change.skipTransition(); release.current?.(); } }, 160);
    const clear = () => {
      if (!live) return;
      clearTimeout(timer);
      release.current?.();
      release.current = null;
      root.removeAttribute("data-nvu-page-change");
    };
    change.ready.then(() => clearTimeout(timer), clear);
    change.finished.then(clear, clear);
    return () => { change.skipTransition(); clear(); live = false; };
    // Só uma navegação nova pode interromper a saída, inclusive em uma sequência rápida de toques.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route]);
  return <UNSAFE_LocationContext.Provider value={shown}>{children}</UNSAFE_LocationContext.Provider>;
}
