import { useLayoutEffect } from "react";
import { useHorizontalLayout } from "../../hooks/useLandscapeWorkspace";
import { syncRouteStateAttrs } from "../../lib/routeStateAttrs";

/** 1.0.706: marca a página como "gestão em pé". O fundo, o cabeçalho e a dock da Central de gestão (CentralPortrait.css) e o
 *  visual aprovado das páginas de gestão (GestaoPortrait.css) valem só com esta marca à vista; deitado nada muda. */
/** Valor do atributo data-gx-root que a raiz da página leva junto com a marca. O CSS da gestão em pé usa
 *  `[data-gx-root="portrait"]` na raiz, e não `:has(> [data-gx="portrait"])`: no Chrome todas as regras com :has()
 *  dividem uma única lista de invalidação, e estas (que terminam em span, div, * …) faziam cada troca de página
 *  recalcular o estilo do documento inteiro. A marca continua no DOM para as regras e testes que a procuram. */
export const gxRoot = (portrait: boolean) => (portrait ? "portrait" : undefined);

export function GestaoThemeMarker() {
  const horizontal = useHorizontalLayout();
  // A marca entrou ou saiu: o estado da página ativa (lib/routeStateAttrs) é publicado antes da pintura.
  useLayoutEffect(() => {
    syncRouteStateAttrs();
    return () => queueMicrotask(syncRouteStateAttrs);
  }, [horizontal]);
  return horizontal ? null : <i hidden aria-hidden="true" data-gx="portrait" />;
}

/** Páginas que também abrem fora da Central (Viagens, Relatórios, NVU News, Encaminhar trabalho, Ranking): diz se a
 *  página é a raiz da gestão em pé, para pôr a marca e a classe nvu-gx-scope na própria raiz. */
export function useGestaoPortrait(enabled = true) {
  const horizontal = useHorizontalLayout();
  return enabled && !horizontal;
}
