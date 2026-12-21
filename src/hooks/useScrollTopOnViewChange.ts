import { useEffect, useRef } from "react";

/**
 * Leva a página ao topo quando a vista interna muda (ex.: lista → resultados).
 *
 * Na abertura da página não rola: a memória de rolagem do espaço de trabalho (WorkspaceScrollMemory) já posiciona
 * a página nova. Rolar aqui também forçava, dentro da abertura, o cálculo de estilo e layout da página inteira
 * (~180 ms com CPU lenta em Trabalhos ativos).
 */
export function useScrollTopOnViewChange(view: unknown): void {
  const previous = useRef(view);
  useEffect(() => {
    if (Object.is(previous.current, view)) return;
    previous.current = view;
    window.scrollTo?.({ top: 0 });
  }, [view]);
}
