import { useEffect, useRef } from "react";
import { registerPageBack } from "../lib/pageBackStack";

/** Liga o voltar (Android, seta do Windows, Alt+←, mouse) à tela interna aberta. Sem função, o voltar segue para a rota anterior.
 *  Páginas guardadas e ocultas (Activity) soltam o passo sozinhas: os efeitos delas param. */
export function usePageBack(back: (() => void) | null | undefined | false) {
  const latest = useRef(back);
  latest.current = back;
  const on = Boolean(back);
  useEffect(() => (on ? registerPageBack(() => { if (latest.current) latest.current(); }) : undefined), [on]);
}
