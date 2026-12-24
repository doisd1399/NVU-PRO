import { useLayoutEffect, useRef } from "react";
import { useLocation } from "react-router-dom";
import { workspacePageIdentity } from "../../lib/workspacePageIdentity";

let activeMemory: { scope: string; positions: Map<string, number> } | null = null;

/** Posição em que a página vai abrir (a mesma regra do efeito abaixo): usada pelo arraste lateral para mostrar a página
 * vizinha já na altura em que ela vai ficar, sem salto ao concluir. */
export function readWorkspaceScrollPosition(pathname: string, search: string, state: unknown): number {
  if (!activeMemory) return 0;
  return activeMemory.positions.get(`${activeMemory.scope}:${workspacePageIdentity(pathname, search, state)}`) || 0;
}

/** Keep the last visible offset before a shorter destination can clamp it. */
export function WorkspaceScrollMemory({ scope }: { scope: string }) {
  const location = useLocation();
  const positions = useRef(new Map<string, number>());
  const previousScope = useRef(scope);
  if (previousScope.current !== scope) { positions.current.clear(); previousScope.current = scope; }
  activeMemory = { scope, positions: positions.current };
  const key = `${scope}:${workspacePageIdentity(location.pathname, location.search, location.state)}`;
  const previousKey = useRef(key);
  // Última posição conhecida, atualizada pelo evento de rolagem (inclui o ajuste quando a página é mais curta).
  const lastKnown = useRef<number | null>(null);
  useLayoutEffect(() => {
    const original = history.scrollRestoration;
    history.scrollRestoration = "manual";
    return () => { history.scrollRestoration = original; };
  }, []);
  useLayoutEffect(() => {
    if (lastKnown.current === null) lastKnown.current = window.scrollY;
    const target = previousKey.current === key ? null : positions.current.get(key) || 0;
    previousKey.current = key;
    // Ler ou mudar a rolagem aqui força o layout da página nova inteira dentro do commit (até ~190 ms com
    // CPU lenta, medido no Ranking). Só rola quando a posição muda de fato.
    if (target !== null && target !== lastKnown.current) {
      // 1.0.716 B151: aplicada depois de todos os efeitos deste commit (microtarefa, ainda antes da pintura). Aqui a
      // página nova ainda está estacionada (RetainedWorkspaceOutlet a libera depois, no mesmo commit) ou posicionada
      // pelo arraste, sem altura no documento: rolar agora cortava a posição (voltar ao Histórico pela dock abria no
      // topo; pelo arraste, alguns cartões acima do ponto mostrado na prévia).
      const restoreKey = key;
      queueMicrotask(() => {
        if (previousKey.current !== restoreKey) return;
        window.scrollTo({ top: target, behavior: "auto" });
      });
      lastKnown.current = target;
    }
    let visibleOffset = lastKnown.current;
    const record = () => { visibleOffset = lastKnown.current = window.scrollY; };
    window.addEventListener("scroll", record, { passive: true });
    return () => {
      window.removeEventListener("scroll", record);
      positions.current.delete(key); positions.current.set(key, visibleOffset);
      if (positions.current.size > 64) positions.current.delete(positions.current.keys().next().value);
    };
  }, [key, location.key]);
  return null;
}
