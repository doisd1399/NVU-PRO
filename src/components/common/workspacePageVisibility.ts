import { createContext } from "react";

/**
 * Verdadeiro enquanto a página retida (RetainedWorkspaceOutlet, Ranking) está oculta ou pré-renderizada.
 * Números e barras que nascem numa página oculta já aparecem com o valor final: quando a página entra (pelo arraste
 * lateral ou pela dock) ela é mostrada como está, sem voltar a zero; só um valor que muda de verdade é animado.
 */
export const WorkspacePageHiddenContext = createContext(false);
