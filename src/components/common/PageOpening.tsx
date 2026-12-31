import { useLayoutEffect, useRef, type RefObject } from "react";
import { useLocation, useNavigationType } from "react-router-dom";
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
