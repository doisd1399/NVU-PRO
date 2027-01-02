import { isPagerActive } from "./pagerState";

/**
 * Abertura suave das páginas. A página já está montada e recebe toques desde o primeiro quadro: só a imagem dela chega
 * com suavidade, em opacity/transform (compositor), sem esperar nada e sem mexer no layout.
 *   abrir: uma página nova sobe um pouco e aparece;  voltar e trocar de aba: só aparece, mais rápido.
 * Um transform no pai muda a referência de quem é position: fixed, então páginas com elementos fixos só aparecem.
 */
export type PageOpening = "abrir" | "voltar" | "aba";

const FIXED = ".fixed, .iw-scene, .nvu-work-guide, .nvu-senior-review, .arena-pass, .arena-buy, .arena-pkpage";
const FEEL: Record<PageOpening, [from: number, rise: number, ms: number]> = { abrir: [.48, 14, 360], voltar: [.55, 0, 320], aba: [.55, 0, 320] };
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
    : [{ opacity: from }, { opacity: 1 }], { duration, easing: "cubic-bezier(.3,0,.2,1)" });
  running.set(page, animation);
  return animation;
}

let currentCapture: ViewTransition | undefined;

/** Uma captura por navegação. A página que sai cobre a que chega, inclusive
 * quando o destino tem conteúdo fixo. Não esconda as duas ao mesmo tempo. */
export function switchPage(update: () => void | Promise<void>, back: boolean, surface: HTMLElement | null) {
  const root = document.documentElement;
  let live = true;
  if (document.hidden || isPagerActive() || matchMedia("(prefers-reduced-motion: reduce)").matches) {
    void update();
    return;
  }
  if (!document.startViewTransition) {
    // WebViews antigos: manter o último quadro até o React confirmar a troca.
    const exit = surface?.animate?.([{ opacity: 1 }, { opacity: .64 }], {
      duration: 160, easing: "ease-in-out", fill: "forwards",
    });
    const swap = async () => {
      if (live) await update();
      exit?.cancel();
    };
    if (exit) exit.finished.then(swap, swap); else void swap();
    return () => { live = false; exit?.cancel(); };
  }

  root.dataset.nvuPageChange = back ? "back" : "forward";
  let cancelled = false;
  const change = document.startViewTransition(() => cancelled ? undefined : update());
  currentCapture = change;
  // Limite apenas da espera por código assíncrono. Se demorar, a entrada
  // local em Suspense volta a valer assim que a página estiver disponível.
  const timer = window.setTimeout(() => {
    if (live) { clear(); change.skipTransition(); }
  }, 450);
  function clear() {
    if (!live) return;
    live = false;
    clearTimeout(timer);
    if (currentCapture === change) {
      currentCapture = undefined;
      delete root.dataset.nvuPageChange;
    }
  }
  change.updateCallbackDone.then(() => clearTimeout(timer), clear);
  change.ready.catch(clear);
  change.finished.then(clear, clear);
  return () => { cancelled = true; if (live) { clear(); change.skipTransition(); } };
}
