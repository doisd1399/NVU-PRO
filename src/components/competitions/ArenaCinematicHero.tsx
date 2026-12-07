import React, { useEffect, useLayoutEffect, useRef } from "react";
import { ARENA_CINEMATIC_SCENES, type CinematicScene } from "./arenaCinematicCatalog";
import { createCinematicEngine } from "./arenaCinematicEngine";

/** Largura em que o cabeçalho do app fica transparente sobre a foto (celular). Acima disso o cabeçalho segue sólido. */
export const CINEMATIC_OVERLAY_QUERY = "(max-width: 767px)";
const HEADER_SELECTOR = ".nvu-native-header, .nvu-admin-header";
const INK_SELECTOR = "button, button svg, [data-nvu-layout-brand], [data-nvu-background-brand], .nvu-wordmark";

/**
 * Deixa o cabeçalho do app transparente (e os ícones claros) direto no elemento, com prioridade máxima: no Android nativo há regras de
 * tema com !important e alta especificidade que repintam o cabeçalho, e o estilo em linha é o único que vence todas elas sem mexer
 * nas outras telas. Tudo o que é aplicado aqui é desfeito ao rolar para baixo da foto e ao sair da Arena.
 */
function createHeaderChrome() {
  const touched = new Set<HTMLElement>();
  const HEADER_PROPS = ["background", "background-color", "background-image", "border-color", "box-shadow", "backdrop-filter", "-webkit-backdrop-filter"];
  let header: HTMLElement | null = null, observer: MutationObserver | null = null, on = false;
  const paint = () => {
    if (!header) return;
    header.style.setProperty("background", "transparent", "important");
    header.style.setProperty("border-color", "transparent", "important");
    header.style.setProperty("box-shadow", "none", "important");
    header.style.setProperty("backdrop-filter", "none", "important");
    header.style.setProperty("-webkit-backdrop-filter", "none", "important");
    header.style.setProperty("color", "#fff", "important");
    touched.add(header);
    header.querySelectorAll<HTMLElement>(INK_SELECTOR).forEach(el => {
      el.style.setProperty("color", "#fff", "important");
      // menu, avisos e avatar: ícone branco sobre fundo transparente (sem caixa, sem realce de toque)
      if (el.tagName === "BUTTON") { el.style.setProperty("background", "transparent", "important"); el.style.setProperty("box-shadow", "none", "important"); }
      touched.add(el);
    });
  };
  const clear = () => {
    touched.forEach(el => { HEADER_PROPS.forEach(prop => el.style.removeProperty(prop)); el.style.removeProperty("color"); });
    touched.clear();
  };
  return {
    set(next: boolean) {
      if (next === on && (!next || header?.isConnected)) return;
      on = next; observer?.disconnect(); observer = null; clear();
      if (!next) return;
      header = document.querySelector<HTMLElement>(HEADER_SELECTOR);
      if (!header) return;
      paint();
      // botões do cabeçalho que forem recriados (ex.: contador de avisos) recebem a mesma cor
      if (typeof MutationObserver === "function") { observer = new MutationObserver(paint); observer.observe(header, { childList: true, subtree: true }); }
    },
    dispose() { observer?.disconnect(); observer = null; clear(); on = false; },
  };
}

/**
 * Enquanto a área cinematográfica está na tela, marca o <html> com `data-nvu-arena-hero`:
 *  - "photo": celular, foto atrás do cabeçalho (cabeçalho transparente, ícones claros, barra de status com ícones claros);
 *  - "solid": celular, rolou para baixo da foto (cabeçalho volta a ser sólido);
 *  - "inline": telas largas (cabeçalho sólido de sempre; a foto ocupa toda a largura do conteúdo).
 * Ao sair da Arena a marca é removida: nenhuma outra tela é afetada.
 */
export function useHeaderOverlay(rootRef: React.RefObject<HTMLElement | null>, enabled: boolean) {
  useLayoutEffect(() => {
    const html = document.documentElement, root = rootRef.current;
    if (!enabled || !root) return;
    const mq = typeof window.matchMedia === "function" ? window.matchMedia(CINEMATIC_OVERLAY_QUERY) : null;
    let frame = 0;
    const chrome = createHeaderChrome();
    const update = () => {
      frame = 0;
      if (!mq?.matches) { html.dataset.nvuArenaHero = "inline"; chrome.set(false); return; }
      const header = document.querySelector<HTMLElement>(HEADER_SELECTOR);
      const headerHeight = header?.getBoundingClientRect().height || 56;
      // Fica sobre a foto só enquanto o conteúdo (título e painel) não chega no cabeçalho: ao rolar, o título não passa por baixo
      // do cabeçalho transparente (antes ele encavalava com o "NVU"); o cabeçalho volta a ser sólido no instante em que o título encosta.
      const content = root.querySelector<HTMLElement>(".arena-cine-body");
      const contentTop = content ? content.getBoundingClientRect().top : root.getBoundingClientRect().bottom;
      const next = root.getBoundingClientRect().bottom > headerHeight + 28 && contentTop > headerHeight + 6 ? "photo" : "solid";
      if (html.dataset.nvuArenaHero !== next) html.dataset.nvuArenaHero = next;
      chrome.set(next === "photo");
    };
    const schedule = () => { if (!frame) frame = window.requestAnimationFrame(update); };
    update();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule, { passive: true });
    mq?.addEventListener?.("change", schedule);
    return () => {
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      mq?.removeEventListener?.("change", schedule);
      if (frame) window.cancelAnimationFrame(frame);
      chrome.dispose();
      delete html.dataset.nvuArenaHero;
    };
  }, [rootRef, enabled]);
}

/**
 * Área cinematográfica da Arena: fotografias locais em movimento (troca a cada 5 s, crossfade real entre duas camadas),
 * de ponta a ponta e por trás do cabeçalho do app. Só o fundo se move: o conteúdo (`children`) fica parado.
 */
export function ArenaCinematicHero({ scenes = ARENA_CINEMATIC_SCENES, overlayHeader = true, children, label = "Arena NVU" }: {
  scenes?: readonly CinematicScene[]; overlayHeader?: boolean; children: React.ReactNode; label?: string;
}) {
  const rootRef = useRef<HTMLElement>(null), a = useRef<HTMLImageElement>(null), b = useRef<HTMLImageElement>(null);
  useHeaderOverlay(rootRef, overlayHeader);

  useEffect(() => {
    const root = rootRef.current, layerA = a.current, layerB = b.current;
    if (!root || !layerA || !layerB) return;
    const reduced = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    root.dataset.motion = reduced ? "reduced" : "full";
    const engine = createCinematicEngine({ root, layers: [layerA, layerB], scenes, reducedMotion: reduced });
    let offscreen = false;
    const sync = () => { if (document.hidden || offscreen) engine.pause(); else engine.resume(); };
    document.addEventListener("visibilitychange", sync);
    const io = typeof IntersectionObserver === "function" ? new IntersectionObserver(entries => { offscreen = !entries[0]?.isIntersecting; sync(); }, { threshold: 0 }) : null;
    io?.observe(root);
    const ro = typeof ResizeObserver === "function" ? new ResizeObserver(() => engine.reframe()) : null;
    ro?.observe(root);
    sync();
    return () => { document.removeEventListener("visibilitychange", sync); io?.disconnect(); ro?.disconnect(); engine.destroy(); };
  }, [scenes]);

  return <section className="arena-cine" ref={rootRef} aria-label={label} data-ready="0" data-fallback="0" data-testid="arena-cinematic-hero">
    <div className="arena-cine-media" aria-hidden="true">
      <img ref={a} className="arena-cine-layer" alt="" decoding="async" draggable={false} fetchPriority="high" />
      <img ref={b} className="arena-cine-layer" alt="" decoding="async" draggable={false} />
    </div>
    <div className="arena-cine-shade" aria-hidden="true" />
    <div className="arena-cine-body">{children}</div>
  </section>;
}
