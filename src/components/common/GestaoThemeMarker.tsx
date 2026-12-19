import { useHorizontalLayout } from "../../hooks/useLandscapeWorkspace";

/** 1.0.706: marca a página como "gestão em pé". O fundo, o cabeçalho e a dock da Central de gestão (CentralPortrait.css) e o
 *  visual aprovado das páginas de gestão (GestaoPortrait.css) valem só com esta marca à vista; deitado nada muda. */
export function GestaoThemeMarker() {
  const horizontal = useHorizontalLayout();
  return horizontal ? null : <i hidden aria-hidden="true" data-gx="portrait" />;
}

/** Páginas que também abrem fora da Central (Viagens, Relatórios, NVU News, Encaminhar trabalho, Ranking): diz se a
 *  página é a raiz da gestão em pé, para pôr a marca e a classe nvu-gx-scope na própria raiz. */
export function useGestaoPortrait(enabled = true) {
  const horizontal = useHorizontalLayout();
  return enabled && !horizontal;
}
