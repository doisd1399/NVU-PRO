import { isPagerActive } from "./pagerState";

/**
 * Abertura suave das páginas. A página já está montada e recebe toques desde o primeiro quadro: só a imagem dela chega
 * com suavidade, em opacity/transform (compositor), sem esperar nada e sem mexer no layout.
 *   abrir: uma página nova sobe um pouco e aparece;  voltar e trocar de aba: só aparece, mais rápido.
 * Um transform no pai muda a referência de quem é position: fixed, então páginas com elementos fixos só aparecem.
 */
export type PageOpening = "abrir" | "voltar" | "aba";

const FIXED = ".fixed, .iw-scene, .nvu-work-guide, .nvu-senior-review, .arena-pass, .arena-buy, .arena-pkpage";
const FEEL: Record<PageOpening, [from: number, rise: number, ms: number]> = { abrir: [.25, 8, 220], voltar: [.45, 0, 180], aba: [.45, 0, 180] };
const running = new WeakMap<HTMLElement, Animation>();

export function openPage(page: HTMLElement | null | undefined, how: PageOpening): Animation | undefined {
  if (!page?.animate || document.documentElement.hasAttribute("data-nvu-page-change") || document.hidden || isPagerActive() || page.hasAttribute("data-nvu-pager")
    || document.documentElement.hasAttribute("data-nvu-saida") // o retrato da entrada já faz a passagem
    || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
  running.get(page)?.cancel();
  const [from, rise, duration] = FEEL[how];
  const move = rise && !document.documentElement.hasAttribute("data-nvu-desktop") && !page.querySelector(FIXED);
  const animation = page.animate(move
    ? [{ opacity: from, transform: `translateY(${rise}px)` }, { opacity: 1, transform: "none" }]
    : [{ opacity: from }, { opacity: 1 }], { duration, easing: "cubic-bezier(.2,.8,.2,1)" });
  running.set(page, animation);
  return animation;
}
