import { useEffect, type RefObject } from "react";

/**
 * 1.0.712: resposta visual imediata ao toque na Central de gestão, como quer que ela tenha sido aberta.
 *
 * O :active do WebView do Android só aparece depois que o navegador decide que o toque não é uma rolagem, e some ao
 * levantar o dedo; a navegação seguinte é uma transição (a tela atual fica até a página nova estar pronta). Sem nada
 * no meio, um destino que ainda carrega parecia um botão que não respondeu. Aqui o estado vai direto no DOM, sem
 * renderizar o React: `data-pressed` já no pointerdown, e `data-pending` no botão de navegação tocado (com
 * `data-action`) até a Central sair de cena (active = false) ou, se a navegação não acontecer, por no máximo 2,5 s.
 */
export function usePressFeedback(ref: RefObject<HTMLElement | null>, active: boolean): void {
  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    let pressed: HTMLElement | null = null;
    let timer = 0;
    const target = (event: Event) => {
      const node = (event.target as Element | null)?.closest?.("button");
      return node instanceof HTMLElement && root.contains(node) && !(node as HTMLButtonElement).disabled ? node : null;
    };
    const release = () => { if (pressed) delete pressed.dataset.pressed; pressed = null; };
    const down = (event: PointerEvent) => {
      if (event.button > 0) return;
      const node = target(event);
      release();
      if (!node) return;
      pressed = node;
      node.dataset.pressed = "true";
    };
    const click = (event: MouseEvent) => {
      const node = target(event);
      if (!node?.dataset.action) return;
      root.querySelectorAll<HTMLElement>("[data-pending]").forEach(item => { delete item.dataset.pending; });
      node.dataset.pending = "true";
      window.clearTimeout(timer);
      timer = window.setTimeout(() => { delete node.dataset.pending; }, 2500);
    };
    root.addEventListener("pointerdown", down, { passive: true });
    // Levantar o dedo, arrastar (rolagem cancela o toque) ou sair do botão encerram o "pressionado".
    root.addEventListener("pointerup", release, { passive: true });
    root.addEventListener("pointercancel", release, { passive: true });
    root.addEventListener("pointerleave", release, { passive: true });
    root.addEventListener("click", click);
    return () => {
      // A página retida que sai de cena (Activity oculta) desmonta os efeitos: nada fica "abrindo" para a volta.
      window.clearTimeout(timer);
      release();
      root.querySelectorAll<HTMLElement>("[data-pending]").forEach(item => { delete item.dataset.pending; });
      root.removeEventListener("pointerdown", down);
      root.removeEventListener("pointerup", release);
      root.removeEventListener("pointercancel", release);
      root.removeEventListener("pointerleave", release);
      root.removeEventListener("click", click);
    };
  }, [ref]);
  // Voltar à Central (página retida) não deixa um botão "carregando" de antes.
  useEffect(() => {
    if (active) return;
    ref.current?.querySelectorAll<HTMLElement>("[data-pending], [data-pressed]").forEach(item => { delete item.dataset.pending; delete item.dataset.pressed; });
  }, [active, ref]);
}
