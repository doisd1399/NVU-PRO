import { createContext } from "react";
import type { Location } from "react-router-dom";

/**
 * Local real da navegação. Com o Ranking aberto as rotas desenham a página de fundo (backgroundLocation), então
 * useLocation() dentro do layout devolve o fundo; a dock única do layout lê daqui para marcar o Ranking como ativo.
 */
export const RealLocationContext = createContext<Location | null>(null);

/** Verdadeiro dentro da sobreposição do Ranking: ali a dock só aparece se nenhum layout já mostrar a dock única. */
export const RankingOverlayDockContext = createContext(false);
